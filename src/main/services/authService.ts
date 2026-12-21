import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  AUTH_POLICY,
  AuthServiceError,
  ChangeOwnPasswordInputSchema,
  CreateSalesmanInputSchema,
  DEFAULT_SALESMAN_PERMISSIONS,
  LoginCredentialsInputSchema,
  OwnerBootstrapInputSchema,
  RecoverOwnerInputSchema,
  ResetSalesmanPasswordInputSchema,
  RotateRecoveryCodeInputSchema,
  SetSalesmanPermissionsInputSchema,
  SetUserActiveStatusInputSchema,
  UpdateSecuritySettingsInputSchema,
  UpdateUserDisplayNameInputSchema,
  VerifyRecoveryCodeInputSchema,
  type OwnerBootstrapResult,
  type PublicUserDto,
  type RotateRecoveryCodeResult,
  type SecuritySettingsDto,
  type UserWithPermissionsDto
} from '../../shared/auth'
import { appendAuditEvent } from '../database/auditRepository'
import {
  commitFailedLoginWithAudit,
  commitSuccessfulLoginWithAudit,
  findUserById,
  findUserByUsername,
  getSecuritySettings,
  hasOwnerAccount,
  insertFirstOwnerWithRecovery,
  listActiveRecoveryCodes,
  listAllUsers,
  rotateRecoveryCodeAtomic,
  toPublicUserDto,
  updateInactivityTimeoutInDb
} from '../database/authRepository'
import {
  isDelegablePermission,
  listUserGrantedPermissionKeys,
  replaceSalesmanPermissionsAtomic
} from './permissionService'
import {
  refreshActiveSessionPermissions,
  revokeSessionIfUserMatches,
  setActiveSessionMustChangePassword,
  updateActiveSessionTimeout
} from './authSession'
import {
  generateRecoveryCode,
  hashPassword,
  hashRecoveryCode,
  verifyPassword,
  verifyRecoveryCode
} from './passwordHasher'

const GENERIC_LOGIN_ERROR = 'Invalid username or password. Please try again.'

let bootstrapInProgress = false

/**
 * Checks whether the database still needs initial first-time Owner setup.
 */
export function getBootstrapStatus(db: Database.Database): { needsOwnerSetup: boolean } {
  return { needsOwnerSetup: !hasOwnerAccount(db) }
}

/**
 * Race-safe, one-time First Owner bootstrap foundation.
 * - Uses in-process guard + SQLite BEGIN IMMEDIATE + unique partial index `uq_users_single_owner`.
 * - No default username or password.
 * - Plaintext recovery code is returned ONCE and stored strictly as a hash.
 */
export function bootstrapFirstOwner(
  db: Database.Database,
  rawInput: unknown,
  options?: { beforeAudit?: () => void }
): OwnerBootstrapResult {
  if (bootstrapInProgress) {
    throw new AuthServiceError(
      'OWNER_ALREADY_EXISTS',
      'Owner setup is already in progress.'
    )
  }

  const parsed = OwnerBootstrapInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid Owner setup details.'
    )
  }

  bootstrapInProgress = true
  try {
    if (hasOwnerAccount(db)) {
      appendAuditEvent(db, {
        eventType: 'auth.setup.rejected',
        targetType: 'users',
        outcome: 'failure',
        details: { reason: 'Owner account already exists' }
      })
      throw new AuthServiceError(
        'OWNER_ALREADY_EXISTS',
        'An Owner account already exists for this installation.'
      )
    }

    const passwordHash = hashPassword(parsed.data.password)
    const recoveryCode = generateRecoveryCode()
    const recoveryCodeHash = hashRecoveryCode(recoveryCode)

    // Atomic transaction: Owner row + recovery-code hash + auth.setup.completed audit row
    const ownerRecord = insertFirstOwnerWithRecovery(db, {
      displayName: parsed.data.displayName,
      username: parsed.data.username,
      passwordHash,
      recoveryCodeHash,
      beforeAudit: options?.beforeAudit
    })

    return {
      owner: toPublicUserDto(ownerRecord),
      recoveryCode
    }
  } catch (err) {
    if (err instanceof AuthServiceError) throw err
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('OWNER_ALREADY_EXISTS') || msg.includes('UNIQUE constraint failed')) {
      throw new AuthServiceError(
        'OWNER_ALREADY_EXISTS',
        'An Owner account already exists for this installation.'
      )
    }
    throw err
  } finally {
    bootstrapInProgress = false
  }
}

/**
 * Verifies user credentials against SQLite with fixed 5-attempt / 15-minute lockout
 * and generic error messages for unknown, wrong-password, and disabled accounts (Decisions B & E).
 *
 * NOTE: Subphase 9.1 does NOT create a persistent authenticated session.
 * Session lifecycle integration belongs to Subphase 9.2.
 */
export function verifyLoginCredentials(
  db: Database.Database,
  rawInput: unknown,
  nowMs: number = Date.now()
): PublicUserDto {
  const parsed = LoginCredentialsInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR)
  }

  const normalizedUsername = parsed.data.username.trim().toLowerCase()
  const user = findUserByUsername(db, normalizedUsername)

  if (!user) {
    appendAuditEvent(db, {
      eventType: 'auth.login.failure',
      targetType: 'username',
      outcome: 'failure',
      details: { reason: 'unknown_username' }
    })
    throw new AuthServiceError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR)
  }

  // Disabled account: ALWAYS return generic invalid-credentials error BEFORE lockout
  // checks or expensive scrypt verification (Decision B). No account-state mutation.
  if (!user.isActive) {
    appendAuditEvent(db, {
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      eventType: 'auth.login.failure',
      targetType: 'user',
      targetId: user.id,
      outcome: 'failure',
      details: { reason: 'account_disabled' }
    })
    throw new AuthServiceError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR)
  }

  // Enforce active lockout even if correct password is supplied (active accounts only).
  // If lockout has expired, evaluate the new attempt as a fresh 5-attempt cycle
  // purely in memory first — database mutation happens atomically with audit commit.
  let effectiveAttempts = user.failedLoginAttempts
  if (user.lockedUntilUtc) {
    const lockUntilMs = Date.parse(user.lockedUntilUtc)
    if (!Number.isNaN(lockUntilMs) && nowMs < lockUntilMs) {
      appendAuditEvent(db, {
        actorUserId: user.id,
        actorUsername: user.username,
        actorRole: user.role,
        eventType: 'auth.login.locked',
        targetType: 'user',
        targetId: user.id,
        outcome: 'failure',
        details: { reason: 'active_lockout' }
      })
      throw new AuthServiceError(
        'ACCOUNT_LOCKED',
        `Account temporarily locked due to ${AUTH_POLICY.MAX_FAILED_LOGIN_ATTEMPTS} consecutive failed attempts. Try again later.`,
        user.lockedUntilUtc
      )
    }
    // Lockout window expired -> start fresh cycle (committed atomically with audit below)
    effectiveAttempts = 0
  }

  // Expensive scrypt verification executes STRICTLY outside any SQLite transaction.
  const passwordOk = verifyPassword(parsed.data.password, user.passwordHash)

  if (!passwordOk) {
    const nextAttempts = effectiveAttempts + 1
    const shouldLock = nextAttempts >= AUTH_POLICY.MAX_FAILED_LOGIN_ATTEMPTS
    const lockedUntilUtc = shouldLock
      ? new Date(nowMs + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000).toISOString()
      : null

    commitFailedLoginWithAudit(db, {
      user: { id: user.id, username: user.username, role: user.role },
      nextAttempts,
      lockedUntilUtc,
      shouldLock
    })

    if (shouldLock && lockedUntilUtc) {
      throw new AuthServiceError(
        'ACCOUNT_LOCKED',
        `Account temporarily locked due to ${AUTH_POLICY.MAX_FAILED_LOGIN_ATTEMPTS} consecutive failed attempts. Try again in ${AUTH_POLICY.LOCKOUT_DURATION_MINUTES} minutes.`,
        lockedUntilUtc
      )
    }
    throw new AuthServiceError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR)
  }

  const refreshed = commitSuccessfulLoginWithAudit(db, {
    id: user.id,
    username: user.username,
    role: user.role
  })
  return toPublicUserDto(refreshed)
}

/**
 * Verifies whether a candidate recovery code matches an active (unused, non-superseded)
 * recovery code hash for the sole Owner account.
 */
export function verifyOwnerRecoveryCode(
  db: Database.Database,
  ownerUserId: string,
  rawInput: unknown
): boolean {
  const parsed = VerifyRecoveryCodeInputSchema.safeParse(rawInput)
  if (!parsed.success) return false

  const owner = findUserById(db, ownerUserId)
  if (!owner || owner.role !== 'owner' || !owner.isActive) return false

  const activeCodes = listActiveRecoveryCodes(db, owner.id)
  for (const record of activeCodes) {
    if (verifyRecoveryCode(parsed.data.recoveryCode, record.codeHash)) {
      return true
    }
  }
  return false
}

/**
 * Rotates the Owner's one-time recovery code (Decision F):
 * - Requires recent Owner password re-authentication.
 * - Atomically supersedes all previous unused codes and inserts new hashed code.
 * - Audits event without logging plaintext code or hash.
 */
export function rotateOwnerRecoveryCode(
  db: Database.Database,
  rawInput: unknown,
  options?: { beforeCommit?: () => void }
): RotateRecoveryCodeResult {
  const parsed = RotateRecoveryCodeInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid recovery rotation request.'
    )
  }

  const owner = findUserById(db, parsed.data.ownerUserId)
  if (!owner || owner.role !== 'owner' || !owner.isActive) {
    throw new AuthServiceError('OWNER_NOT_FOUND', 'Active Owner account not found.')
  }

  const reauthOk = verifyPassword(parsed.data.currentPassword, owner.passwordHash)
  if (!reauthOk) {
    appendAuditEvent(db, {
      actorUserId: owner.id,
      actorUsername: owner.username,
      actorRole: owner.role,
      eventType: 'auth.recovery.regeneration_failed',
      targetType: 'owner_recovery_codes',
      targetId: owner.id,
      outcome: 'failure',
      details: { reason: 'reauth_failed' }
    })
    throw new AuthServiceError(
      'REAUTH_FAILED',
      'Owner password verification failed. Recovery code was not rotated.'
    )
  }

  const newRecoveryCode = generateRecoveryCode()
  const newCodeHash = hashRecoveryCode(newRecoveryCode)

  // Atomic transaction: supersede old code(s) + insert new hash + auth.recovery.regenerated audit row
  const rotated = rotateRecoveryCodeAtomic(
    db,
    { id: owner.id, username: owner.username, role: owner.role },
    newCodeHash,
    options?.beforeCommit
  )

  return {
    recoveryCode: newRecoveryCode,
    supersededCount: rotated.supersededCount,
    rotatedAt: rotated.rotatedAt
  }
}

function getActorRecord(db: Database.Database, actorUserId: string) {
  const actor = findUserById(db, actorUserId)
  if (!actor || !actor.isActive) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Active actor account not found.')
  }
  return actor
}

export function listUsersForOwner(db: Database.Database): UserWithPermissionsDto[] {
  return listAllUsers(db).map((u) => ({
    ...toPublicUserDto(u),
    permissions:
      u.role === 'owner' ? ['*'] : listUserGrantedPermissionKeys(db, u.id),
    failedLoginAttempts: u.failedLoginAttempts,
    lockedUntilUtc: u.lockedUntilUtc
  }))
}

export function createSalesmanAccount(
  db: Database.Database,
  actorUserId: string,
  rawInput: unknown
): UserWithPermissionsDto {
  const parsed = CreateSalesmanInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid Salesman details.'
    )
  }

  const actor = getActorRecord(db, actorUserId)
  if (actor.role !== 'owner') {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Only the Owner can create Salesman accounts.')
  }

  const requestedKeys = parsed.data.permissions ?? [...DEFAULT_SALESMAN_PERMISSIONS]
  const uniqueKeys = [...new Set(requestedKeys)]
  for (const key of uniqueKeys) {
    if (!isDelegablePermission(key)) {
      throw new AuthServiceError(
        'VALIDATION_ERROR',
        `Non-delegable permission cannot be assigned to a Salesman: ${key}`
      )
    }
  }

  if (findUserByUsername(db, parsed.data.username)) {
    throw new AuthServiceError('USERNAME_ALREADY_EXISTS', 'Username is already in use.')
  }

  const passwordHash = hashPassword(parsed.data.temporaryPassword)

  const tx = db.transaction(() => {
    const userId = randomUUID()
    const now = new Date().toISOString()

    db.prepare(
      `INSERT INTO users (
         id, username, display_name, role, password_hash, is_active,
         must_change_password, failed_login_attempts, locked_until_utc,
         last_login_at, password_changed_at, created_at, updated_at, created_by_user_id
       ) VALUES (?, ?, ?, 'salesman', ?, 1, 1, 0, NULL, NULL, ?, ?, ?, ?)`
    ).run(userId, parsed.data.username, parsed.data.displayName, passwordHash, now, now, now, actor.id)

    const insPerm = db.prepare(
      `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    for (const key of uniqueKeys) {
      insPerm.run(randomUUID(), userId, key, actor.id, now)
    }

    appendAuditEvent(db, {
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      eventType: 'user.created',
      targetType: 'user',
      targetId: userId,
      outcome: 'success',
      details: { username: parsed.data.username, role: 'salesman', grantedKeys: uniqueKeys }
    })

    return findUserById(db, userId)!
  })

  const created = tx.immediate()
  return {
    ...toPublicUserDto(created),
    permissions: uniqueKeys,
    failedLoginAttempts: 0,
    lockedUntilUtc: null
  }
}

export function updateUserDisplayName(
  db: Database.Database,
  actorUserId: string,
  rawInput: unknown
): PublicUserDto {
  const parsed = UpdateUserDisplayNameInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid display name.'
    )
  }

  const actor = getActorRecord(db, actorUserId)
  const target = findUserById(db, parsed.data.userId)
  if (!target) {
    throw new AuthServiceError('VALIDATION_ERROR', 'User account not found.')
  }

  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    db.prepare(`UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?`).run(
      parsed.data.displayName,
      now,
      target.id
    )
    appendAuditEvent(db, {
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      eventType: 'user.updated',
      targetType: 'user',
      targetId: target.id,
      outcome: 'success',
      details: { username: target.username, field: 'display_name' }
    })
    return findUserById(db, target.id)!
  })

  return toPublicUserDto(tx.immediate())
}

export function setSalesmanActiveStatus(
  db: Database.Database,
  actorUserId: string,
  rawInput: unknown
): PublicUserDto {
  const parsed = SetUserActiveStatusInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError('VALIDATION_ERROR', 'Invalid account status request.')
  }

  const actor = getActorRecord(db, actorUserId)
  const target = findUserById(db, parsed.data.userId)
  if (!target) {
    throw new AuthServiceError('VALIDATION_ERROR', 'User account not found.')
  }
  if (target.role === 'owner' && !parsed.data.isActive) {
    throw new AuthServiceError('VALIDATION_ERROR', 'The Owner account cannot be deactivated.')
  }

  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    db.prepare(`UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?`).run(
      parsed.data.isActive ? 1 : 0,
      now,
      target.id
    )
    appendAuditEvent(db, {
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      eventType: parsed.data.isActive ? 'user.reactivated' : 'user.deactivated',
      targetType: 'user',
      targetId: target.id,
      outcome: 'success',
      details: { username: target.username }
    })
    return findUserById(db, target.id)!
  })

  const updated = tx.immediate()
  if (!parsed.data.isActive) {
    revokeSessionIfUserMatches(target.id)
  }
  return toPublicUserDto(updated)
}

export function resetSalesmanPassword(
  db: Database.Database,
  actorUserId: string,
  rawInput: unknown
): PublicUserDto {
  const parsed = ResetSalesmanPasswordInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid password reset input.'
    )
  }

  const actor = getActorRecord(db, actorUserId)
  const target = findUserById(db, parsed.data.userId)
  if (!target || target.role !== 'salesman') {
    throw new AuthServiceError('VALIDATION_ERROR', 'Salesman account not found.')
  }

  const newHash = hashPassword(parsed.data.temporaryPassword)

  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE users
       SET password_hash = ?, must_change_password = 1, failed_login_attempts = 0,
           locked_until_utc = NULL, password_changed_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(newHash, now, now, target.id)

    appendAuditEvent(db, {
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      eventType: 'password.reset',
      targetType: 'user',
      targetId: target.id,
      outcome: 'success',
      details: { username: target.username, mustChangePassword: true }
    })
    return findUserById(db, target.id)!
  })

  const updated = tx.immediate()
  revokeSessionIfUserMatches(target.id)
  return toPublicUserDto(updated)
}

export function setSalesmanPermissions(
  db: Database.Database,
  actorUserId: string,
  rawInput: unknown
): string[] {
  const parsed = SetSalesmanPermissionsInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError('VALIDATION_ERROR', 'Invalid permissions payload.')
  }

  const actor = getActorRecord(db, actorUserId)
  const target = findUserById(db, parsed.data.userId)
  if (!target || target.role !== 'salesman') {
    throw new AuthServiceError('VALIDATION_ERROR', 'Salesman account not found.')
  }

  const granted = replaceSalesmanPermissionsAtomic(db, {
    actor: { id: actor.id, username: actor.username, role: actor.role },
    targetUserId: target.id,
    targetUsername: target.username,
    permissionKeys: parsed.data.permissions
  })

  refreshActiveSessionPermissions(target.id, target.role, granted)
  return granted
}

export function changeOwnPassword(
  db: Database.Database,
  userId: string,
  rawInput: unknown
): PublicUserDto {
  const parsed = ChangeOwnPasswordInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid password change input.'
    )
  }

  const user = findUserById(db, userId)
  if (!user || !user.isActive) {
    throw new AuthServiceError('INVALID_CREDENTIALS', 'Active user account not found.')
  }

  const currentOk = verifyPassword(parsed.data.currentPassword, user.passwordHash)
  if (!currentOk) {
    appendAuditEvent(db, {
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      eventType: 'password.change_failed',
      targetType: 'user',
      targetId: user.id,
      outcome: 'failure',
      details: { reason: 'wrong_current_password' }
    })
    throw new AuthServiceError('REAUTH_FAILED', 'Current password is incorrect.')
  }

  const newHash = hashPassword(parsed.data.newPassword)

  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE users
       SET password_hash = ?, must_change_password = 0, password_changed_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(newHash, now, now, user.id)

    appendAuditEvent(db, {
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      eventType: 'password.changed',
      targetType: 'user',
      targetId: user.id,
      outcome: 'success',
      details: { selfService: true }
    })
    return findUserById(db, user.id)!
  })

  const updated = tx.immediate()
  setActiveSessionMustChangePassword(user.id, false)
  return toPublicUserDto(updated)
}

export function updateInactivityTimeout(
  db: Database.Database,
  actorUserId: string,
  rawInput: unknown
): SecuritySettingsDto {
  const parsed = UpdateSecuritySettingsInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      'Inactivity timeout must be 5, 10, 15, or 30 minutes.'
    )
  }

  const actor = getActorRecord(db, actorUserId)
  const tx = db.transaction(() => {
    const updated = updateInactivityTimeoutInDb(
      db,
      parsed.data.inactivityTimeoutMinutes,
      actor.id
    )
    appendAuditEvent(db, {
      actorUserId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      eventType: 'security.settings.updated',
      targetType: 'security_settings',
      targetId: '1',
      outcome: 'success',
      details: { inactivityTimeoutMinutes: parsed.data.inactivityTimeoutMinutes }
    })
    return updated
  })

  const settings = tx.immediate()
  updateActiveSessionTimeout(settings.inactivityTimeoutMinutes)
  return settings
}

export function readSecuritySettings(db: Database.Database): SecuritySettingsDto {
  return getSecuritySettings(db)
}

/**
 * Consumes an active unused Owner recovery code to reset the Owner's password.
 * Marks the recovery code used atomically with password update + audit event.
 * Subject to the same 5-attempt / 15-minute lockout on the Owner account.
 */
export function consumeOwnerRecoveryCode(
  db: Database.Database,
  rawInput: unknown,
  nowMs: number = Date.now()
): PublicUserDto {
  const parsed = RecoverOwnerInputSchema.safeParse(rawInput)
  if (!parsed.success) {
    throw new AuthServiceError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid recovery request.'
    )
  }

  const owner = db
    .prepare(
      `SELECT id FROM users WHERE role = 'owner' AND is_active = 1 LIMIT 1`
    )
    .get() as { id: string } | undefined
  if (!owner) {
    throw new AuthServiceError('INVALID_RECOVERY_CODE', 'Recovery code is invalid.')
  }

  const ownerRec = findUserById(db, owner.id)!
  let effectiveAttempts = ownerRec.failedLoginAttempts
  if (ownerRec.lockedUntilUtc) {
    const lockUntilMs = Date.parse(ownerRec.lockedUntilUtc)
    if (!Number.isNaN(lockUntilMs) && nowMs < lockUntilMs) {
      throw new AuthServiceError(
        'ACCOUNT_LOCKED',
        `Account temporarily locked. Try again later.`,
        ownerRec.lockedUntilUtc
      )
    }
    effectiveAttempts = 0
  }

  const activeCodes = listActiveRecoveryCodes(db, ownerRec.id)
  let matchedCodeId: string | null = null
  for (const record of activeCodes) {
    if (verifyRecoveryCode(parsed.data.recoveryCode, record.codeHash)) {
      matchedCodeId = record.id
      break
    }
  }

  if (!matchedCodeId) {
    const nextAttempts = effectiveAttempts + 1
    const shouldLock = nextAttempts >= AUTH_POLICY.MAX_FAILED_LOGIN_ATTEMPTS
    const lockedUntilUtc = shouldLock
      ? new Date(nowMs + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000).toISOString()
      : null
    commitFailedLoginWithAudit(db, {
      user: { id: ownerRec.id, username: ownerRec.username, role: ownerRec.role },
      nextAttempts,
      lockedUntilUtc,
      shouldLock
    })
    throw new AuthServiceError('INVALID_RECOVERY_CODE', 'Recovery code is invalid.')
  }

  const newHash = hashPassword(parsed.data.newPassword)

  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    const mark = db
      .prepare(
        `UPDATE owner_recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL AND superseded_at IS NULL`
      )
      .run(now, matchedCodeId)
    if (mark.changes !== 1) {
      throw new AuthServiceError('INVALID_RECOVERY_CODE', 'Recovery code has already been used.')
    }

    db.prepare(
      `UPDATE users
       SET password_hash = ?, must_change_password = 0, failed_login_attempts = 0,
           locked_until_utc = NULL, password_changed_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(newHash, now, now, ownerRec.id)

    appendAuditEvent(db, {
      actorUserId: ownerRec.id,
      actorUsername: ownerRec.username,
      actorRole: ownerRec.role,
      eventType: 'auth.recovery.used',
      targetType: 'owner_recovery_codes',
      targetId: matchedCodeId,
      outcome: 'success',
      details: { method: 'recovery_code' }
    })

    return findUserById(db, ownerRec.id)!
  })

  const updated = tx.immediate()
  revokeSessionIfUserMatches(ownerRec.id)
  return toPublicUserDto(updated)
}
