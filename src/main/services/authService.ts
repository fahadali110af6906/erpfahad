import type Database from 'better-sqlite3'
import {
  AUTH_POLICY,
  AuthServiceError,
  LoginCredentialsInputSchema,
  OwnerBootstrapInputSchema,
  RotateRecoveryCodeInputSchema,
  VerifyRecoveryCodeInputSchema,
  type OwnerBootstrapResult,
  type PublicUserDto,
  type RotateRecoveryCodeResult
} from '../../shared/auth'
import { appendAuditEvent } from '../database/auditRepository'
import {
  findUserById,
  findUserByUsername,
  hasOwnerAccount,
  insertFirstOwnerWithRecovery,
  listActiveRecoveryCodes,
  recordFailedLoginAttempt,
  resetLoginSuccessState,
  rotateRecoveryCodeAtomic,
  toPublicUserDto
} from '../database/authRepository'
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

  // Enforce active lockout even if correct password is supplied.
  // If lockout has expired, start a fresh 5-attempt cycle before evaluating this attempt.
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
    // Lockout window expired -> reset counter and clear lock before new attempt
    effectiveAttempts = 0
    recordFailedLoginAttempt(db, user.id, 0, null)
  }

  const passwordOk = verifyPassword(parsed.data.password, user.passwordHash)

  // Disabled account: NEVER disclose disabled status (Decision B)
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

  if (!passwordOk) {
    const nextAttempts = effectiveAttempts + 1
    const shouldLock = nextAttempts >= AUTH_POLICY.MAX_FAILED_LOGIN_ATTEMPTS
    const lockedUntilUtc = shouldLock
      ? new Date(nowMs + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000).toISOString()
      : null

    recordFailedLoginAttempt(db, user.id, nextAttempts, lockedUntilUtc)
    appendAuditEvent(db, {
      actorUserId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      eventType: shouldLock ? 'auth.login.locked' : 'auth.login.failure',
      targetType: 'user',
      targetId: user.id,
      outcome: 'failure',
      details: {
        reason: shouldLock ? 'max_attempts_reached' : 'bad_password',
        attemptCount: nextAttempts
      }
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

  resetLoginSuccessState(db, user.id)
  appendAuditEvent(db, {
    actorUserId: user.id,
    actorUsername: user.username,
    actorRole: user.role,
    eventType: 'auth.login.success',
    targetType: 'user',
    targetId: user.id,
    outcome: 'success',
    details: { method: 'password' }
  })

  const refreshed = findUserById(db, user.id) ?? user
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
