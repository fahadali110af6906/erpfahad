import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import type { AuthRole, PublicUserDto, SecuritySettingsDto } from '../../shared/auth'
import { appendAuditEvent } from './auditRepository'

/**
 * Internal-only row representation containing secret hashes.
 * NEVER return this across IPC boundaries.
 */
export interface UserAuthRecord {
  id: string
  username: string
  displayName: string
  role: AuthRole
  passwordHash: string
  isActive: boolean
  mustChangePassword: boolean
  failedLoginAttempts: number
  lockedUntilUtc: string | null
  lastLoginAt: string | null
  passwordChangedAt: string
  createdAt: string
  updatedAt: string
  createdByUserId: string | null
}

interface RawUserRow {
  id: string
  username: string
  display_name: string
  role: AuthRole
  password_hash: string
  is_active: number
  must_change_password: number
  failed_login_attempts: number
  locked_until_utc: string | null
  last_login_at: string | null
  password_changed_at: string
  created_at: string
  updated_at: string
  created_by_user_id: string | null
}

function mapUserRow(row: RawUserRow): UserAuthRecord {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    passwordHash: row.password_hash,
    isActive: row.is_active === 1,
    mustChangePassword: row.must_change_password === 1,
    failedLoginAttempts: row.failed_login_attempts,
    lockedUntilUtc: row.locked_until_utc,
    lastLoginAt: row.last_login_at,
    passwordChangedAt: row.password_changed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdByUserId: row.created_by_user_id
  }
}

export function toPublicUserDto(record: UserAuthRecord): PublicUserDto {
  return {
    id: record.id,
    username: record.username,
    displayName: record.displayName,
    role: record.role,
    isActive: record.isActive,
    mustChangePassword: record.mustChangePassword,
    lastLoginAt: record.lastLoginAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  }
}

export function hasOwnerAccount(db: Database.Database): boolean {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner'`)
    .get() as { cnt: number }
  return row.cnt > 0
}

export function hasActiveOwnerAccount(db: Database.Database): boolean {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner' AND is_active = 1`)
    .get() as { cnt: number }
  return row.cnt > 0
}

export function findUserByUsername(
  db: Database.Database,
  username: string
): UserAuthRecord | null {
  const row = db
    .prepare(
      `SELECT id, username, display_name, role, password_hash, is_active,
              must_change_password, failed_login_attempts, locked_until_utc,
              last_login_at, password_changed_at, created_at, updated_at, created_by_user_id
       FROM users
       WHERE username = ? COLLATE NOCASE`
    )
    .get(username) as RawUserRow | undefined
  return row ? mapUserRow(row) : null
}

export function findUserById(db: Database.Database, id: string): UserAuthRecord | null {
  const row = db
    .prepare(
      `SELECT id, username, display_name, role, password_hash, is_active,
              must_change_password, failed_login_attempts, locked_until_utc,
              last_login_at, password_changed_at, created_at, updated_at, created_by_user_id
       FROM users
       WHERE id = ?`
    )
    .get(id) as RawUserRow | undefined
  return row ? mapUserRow(row) : null
}

export function insertFirstOwnerWithRecovery(
  db: Database.Database,
  params: {
    displayName: string
    username: string
    passwordHash: string
    recoveryCodeHash: string
    beforeAudit?: () => void
  }
): UserAuthRecord {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'owner'`)
      .get() as { cnt: number }
    if (existing.cnt > 0) {
      throw new Error('OWNER_ALREADY_EXISTS')
    }

    const userId = randomUUID()
    const now = new Date().toISOString()

    db.prepare(
      `INSERT INTO users (
         id, username, display_name, role, password_hash, is_active,
         must_change_password, failed_login_attempts, locked_until_utc,
         last_login_at, password_changed_at, created_at, updated_at, created_by_user_id
       ) VALUES (?, ?, ?, 'owner', ?, 1, 0, 0, NULL, NULL, ?, ?, ?, NULL)`
    ).run(userId, params.username, params.displayName, params.passwordHash, now, now, now)

    db.prepare(
      `INSERT INTO owner_recovery_codes (
         id, owner_user_id, code_hash, created_at, used_at, superseded_at
       ) VALUES (?, ?, ?, ?, NULL, NULL)`
    ).run(randomUUID(), userId, params.recoveryCodeHash, now)

    params.beforeAudit?.()

    appendAuditEvent(db, {
      actorUserId: userId,
      actorUsername: params.username,
      actorRole: 'owner',
      eventType: 'auth.setup.completed',
      targetType: 'user',
      targetId: userId,
      outcome: 'success',
      details: { recoveryCodeIssued: true }
    })

    const created = findUserById(db, userId)
    if (!created) throw new Error('Failed to load newly created Owner account.')
    return created
  })

  return tx.immediate()
}

export function insertSalesmanUser(
  db: Database.Database,
  params: {
    displayName: string
    username: string
    passwordHash: string
    createdByUserId: string
    mustChangePassword?: boolean
  }
): UserAuthRecord {
  const userId = randomUUID()
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO users (
       id, username, display_name, role, password_hash, is_active,
       must_change_password, failed_login_attempts, locked_until_utc,
       last_login_at, password_changed_at, created_at, updated_at, created_by_user_id
     ) VALUES (?, ?, ?, 'salesman', ?, 1, ?, 0, NULL, NULL, ?, ?, ?, ?)`
  ).run(
    userId,
    params.username,
    params.displayName,
    params.passwordHash,
    params.mustChangePassword === false ? 0 : 1,
    now,
    now,
    now,
    params.createdByUserId
  )
  const created = findUserById(db, userId)
  if (!created) throw new Error('Failed to load newly created Salesman account.')
  return created
}

export function updateUserActiveStatus(
  db: Database.Database,
  userId: string,
  isActive: boolean
): void {
  const now = new Date().toISOString()
  db.prepare(`UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?`).run(
    isActive ? 1 : 0,
    now,
    userId
  )
}

export function updateUserPasswordHash(
  db: Database.Database,
  userId: string,
  passwordHash: string,
  mustChangePassword: boolean
): void {
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE users
     SET password_hash = ?, must_change_password = ?, password_changed_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(passwordHash, mustChangePassword ? 1 : 0, now, now, userId)
}

export function recordFailedLoginAttempt(
  db: Database.Database,
  userId: string,
  nextAttempts: number,
  lockedUntilUtc: string | null
): void {
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE users
     SET failed_login_attempts = ?, locked_until_utc = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextAttempts, lockedUntilUtc, now, userId)
}

export function resetLoginSuccessState(db: Database.Database, userId: string): void {
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE users
     SET failed_login_attempts = 0, locked_until_utc = NULL, last_login_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(now, now, userId)
}

/**
 * Atomically updates failed-login count / lockout state AND appends the matching
 * `auth.login.failure` or `auth.login.locked` audit event inside ONE BEGIN IMMEDIATE tx.
 */
export function commitFailedLoginWithAudit(
  db: Database.Database,
  params: {
    user: { id: string; username: string; role: AuthRole }
    nextAttempts: number
    lockedUntilUtc: string | null
    shouldLock: boolean
  }
): void {
  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE users
       SET failed_login_attempts = ?, locked_until_utc = ?, updated_at = ?
       WHERE id = ?`
    ).run(params.nextAttempts, params.lockedUntilUtc, now, params.user.id)

    appendAuditEvent(db, {
      actorUserId: params.user.id,
      actorUsername: params.user.username,
      actorRole: params.user.role,
      eventType: params.shouldLock ? 'auth.login.locked' : 'auth.login.failure',
      targetType: 'user',
      targetId: params.user.id,
      outcome: 'failure',
      details: {
        reason: params.shouldLock ? 'max_attempts_reached' : 'bad_password',
        attemptCount: params.nextAttempts
      }
    })
  })

  tx.immediate()
}

/**
 * Atomically resets failed attempts, clears lockout, updates last_login_at,
 * AND appends `auth.login.success` inside ONE BEGIN IMMEDIATE tx.
 */
export function commitSuccessfulLoginWithAudit(
  db: Database.Database,
  user: { id: string; username: string; role: AuthRole }
): UserAuthRecord {
  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    db.prepare(
      `UPDATE users
       SET failed_login_attempts = 0, locked_until_utc = NULL, last_login_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(now, now, user.id)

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

    const refreshed = findUserById(db, user.id)
    if (!refreshed) throw new Error('Failed to load user after login.')
    return refreshed
  })

  return tx.immediate()
}

export function listAllUsers(db: Database.Database): UserAuthRecord[] {
  const rows = db
    .prepare(
      `SELECT id, username, display_name, role, password_hash, is_active,
              must_change_password, failed_login_attempts, locked_until_utc,
              last_login_at, password_changed_at, created_at, updated_at, created_by_user_id
       FROM users
       ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, created_at ASC`
    )
    .all() as RawUserRow[]
  return rows.map(mapUserRow)
}

export function updateUserDisplayNameInDb(
  db: Database.Database,
  userId: string,
  displayName: string
): void {
  const now = new Date().toISOString()
  db.prepare(`UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?`).run(
    displayName,
    now,
    userId
  )
}

export function updateInactivityTimeoutInDb(
  db: Database.Database,
  timeoutMinutes: 5 | 10 | 15 | 30,
  updatedByUserId: string
): SecuritySettingsDto {
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE security_settings
     SET inactivity_timeout_minutes = ?, updated_at = ?, updated_by_user_id = ?
     WHERE id = 1`
  ).run(timeoutMinutes, now, updatedByUserId)
  return getSecuritySettings(db)
}

export function getSecuritySettings(db: Database.Database): SecuritySettingsDto {
  const row = db
    .prepare(
      `SELECT inactivity_timeout_minutes, max_failed_login_attempts,
              lockout_duration_minutes, min_password_length, updated_at, updated_by_user_id
       FROM security_settings
       WHERE id = 1`
    )
    .get() as {
    inactivity_timeout_minutes: 5 | 10 | 15 | 30
    max_failed_login_attempts: 5
    lockout_duration_minutes: 15
    min_password_length: number
    updated_at: string
    updated_by_user_id: string | null
  }
  return {
    inactivityTimeoutMinutes: row.inactivity_timeout_minutes,
    maxFailedLoginAttempts: row.max_failed_login_attempts,
    lockoutDurationMinutes: row.lockout_duration_minutes,
    minPasswordLength: row.min_password_length,
    updatedAt: row.updated_at,
    updatedByUserId: row.updated_by_user_id
  }
}

export interface RecoveryCodeRecord {
  id: string
  ownerUserId: string
  codeHash: string
  createdAt: string
  usedAt: string | null
  supersededAt: string | null
}

export function listActiveRecoveryCodes(
  db: Database.Database,
  ownerUserId: string
): RecoveryCodeRecord[] {
  const rows = db
    .prepare(
      `SELECT id, owner_user_id, code_hash, created_at, used_at, superseded_at
       FROM owner_recovery_codes
       WHERE owner_user_id = ? AND used_at IS NULL AND superseded_at IS NULL`
    )
    .all(ownerUserId) as Array<{
    id: string
    owner_user_id: string
    code_hash: string
    created_at: string
    used_at: string | null
    superseded_at: string | null
  }>
  return rows.map((r) => ({
    id: r.id,
    ownerUserId: r.owner_user_id,
    codeHash: r.code_hash,
    createdAt: r.created_at,
    usedAt: r.used_at,
    supersededAt: r.superseded_at
  }))
}

/**
 * Atomically marks all existing unused recovery codes superseded, inserts the new hashed code,
 * and appends the `auth.recovery.regenerated` audit record in ONE SQLite transaction.
 */
export function rotateRecoveryCodeAtomic(
  db: Database.Database,
  owner: { id: string; username: string; role: AuthRole },
  newCodeHash: string,
  beforeCommit?: () => void
): { supersededCount: number; rotatedAt: string } {
  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    const upd = db
      .prepare(
        `UPDATE owner_recovery_codes
         SET superseded_at = ?
         WHERE owner_user_id = ? AND used_at IS NULL AND superseded_at IS NULL`
      )
      .run(now, owner.id)

    db.prepare(
      `INSERT INTO owner_recovery_codes (
         id, owner_user_id, code_hash, created_at, used_at, superseded_at
       ) VALUES (?, ?, ?, ?, NULL, NULL)`
    ).run(randomUUID(), owner.id, newCodeHash, now)

    beforeCommit?.()

    appendAuditEvent(db, {
      actorUserId: owner.id,
      actorUsername: owner.username,
      actorRole: owner.role,
      eventType: 'auth.recovery.regenerated',
      targetType: 'owner_recovery_codes',
      targetId: owner.id,
      outcome: 'success',
      details: { supersededCount: upd.changes }
    })

    return {
      supersededCount: upd.changes,
      rotatedAt: now
    }
  })

  return tx.immediate()
}
