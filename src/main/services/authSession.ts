import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import type { AuthRole, PermissionKey } from '../../shared/auth'
import { appendAuditEvent } from '../database/auditRepository'
import { findUserById, getSecuritySettings } from '../database/authRepository'
import {
  computeEffectivePermissions,
  hasEffectivePermission,
  loadEffectivePermissionsForUser
} from './permissionService'

export type UserRole = AuthRole

export interface SessionUser {
  userId: string
  userName: string
  userRole: UserRole
}

export interface PublicSessionDto {
  userId: string
  username: string
  displayName: string
  role: AuthRole
  permissions: PermissionKey[]
  locked: boolean
  mustChangePassword: boolean
}

export type SessionErrorCode =
  | 'UNAUTHENTICATED'
  | 'SESSION_LOCKED'
  | 'PASSWORD_CHANGE_REQUIRED'
  | 'ACCOUNT_INACTIVE'
  | 'AUTH_DB_UNAVAILABLE'
  | 'FORBIDDEN'

export class AuthorizationError extends Error {
  readonly code: SessionErrorCode

  constructor(code: SessionErrorCode, message: string) {
    super(message)
    this.name = 'AuthorizationError'
    this.code = code
  }
}

interface ActiveSession {
  sessionId: string
  userId: string
  username: string
  displayName: string
  role: AuthRole
  permissions: Set<PermissionKey>
  locked: boolean
  mustChangePassword: boolean
  inactivityTimeoutMinutes: number
  createdAtMs: number
  lastActivityAtMs: number
  isTestInjected: boolean
}

// Single in-memory active session — NEVER persisted to disk.
// Application startup ALWAYS begins unauthenticated.
let activeSession: ActiveSession | null = null
let inactivityTimer: ReturnType<typeof setInterval> | null = null
let dbProvider: (() => Database.Database | null) | null = null
let onLockCallback: ((reason: string) => void) | null = null

const IDLE_CHECK_INTERVAL_MS = 15_000

/**
 * Registers the live SQLite getter so every protected request verifies that
 * the active user still exists and remains active in SQLite.
 */
export function attachSessionDatabase(
  getter: (() => Database.Database | null) | null,
  onLocked?: (reason: string) => void
): void {
  dbProvider = getter
  onLockCallback = onLocked ?? null
}

function getLiveDb(): Database.Database | null {
  if (!dbProvider) return null
  try {
    return dbProvider()
  } catch {
    return null
  }
}

export function cleanupSessionTimers(): void {
  if (inactivityTimer) {
    clearInterval(inactivityTimer)
    inactivityTimer = null
  }
}

function startIdleTimer(): void {
  cleanupSessionTimers()
  if (!activeSession || activeSession.locked || activeSession.isTestInjected) return
  inactivityTimer = setInterval(() => {
    checkInactivityTimeout(Date.now())
  }, IDLE_CHECK_INTERVAL_MS)
  if (typeof inactivityTimer.unref === 'function') {
    inactivityTimer.unref()
  }
}

function checkInactivityTimeout(nowMs: number): boolean {
  if (!activeSession || activeSession.locked) return false
  const timeoutMs = activeSession.inactivityTimeoutMinutes * 60_000
  if (nowMs - activeSession.lastActivityAtMs >= timeoutMs) {
    activeSession.locked = true
    cleanupSessionTimers()
    const db = getLiveDb()
    if (db) {
      try {
        appendAuditEvent(db, {
          actorUserId: activeSession.userId,
          actorUsername: activeSession.username,
          actorRole: activeSession.role,
          eventType: 'auth.session.lock',
          targetType: 'session',
          targetId: activeSession.userId,
          outcome: 'success',
          details: { reason: 'inactivity_timeout' }
        })
      } catch {
        // do not crash idle timer
      }
    }
    onLockCallback?.('inactivity_timeout')
    return true
  }
  return false
}

export function toPublicSessionDto(session: ActiveSession): PublicSessionDto {
  return {
    userId: session.userId,
    username: session.username,
    displayName: session.displayName,
    role: session.role,
    permissions: Array.from(session.permissions),
    locked: session.locked,
    mustChangePassword: session.mustChangePassword
  }
}

export function getCurrentSession(): PublicSessionDto | null {
  if (!activeSession) return null
  if (!activeSession.isTestInjected) {
    checkInactivityTimeout(Date.now())
  }
  return activeSession ? toPublicSessionDto(activeSession) : null
}

export function getCurrentSessionUser(): SessionUser {
  if (!activeSession) {
    throw new AuthorizationError('UNAUTHENTICATED', 'Authentication required.')
  }
  return {
    userId: activeSession.userId,
    userName: activeSession.displayName,
    userRole: activeSession.role
  }
}

/**
 * Creates a fresh in-memory session immediately after main-process credential verification.
 */
export function startAuthenticatedSession(
  db: Database.Database,
  user: {
    id: string
    username: string
    displayName: string
    role: AuthRole
    mustChangePassword: boolean
  },
  nowMs: number = Date.now()
): PublicSessionDto {
  cleanupSessionTimers()
  const settings = getSecuritySettings(db)
  const permissions = loadEffectivePermissionsForUser(db, user.id, user.role)

  activeSession = {
    sessionId: randomUUID(),
    userId: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    permissions,
    locked: false,
    mustChangePassword: user.mustChangePassword,
    inactivityTimeoutMinutes: settings.inactivityTimeoutMinutes,
    createdAtMs: nowMs,
    lastActivityAtMs: nowMs,
    isTestInjected: false
  }

  startIdleTimer()
  return toPublicSessionDto(activeSession)
}

/**
 * Immediately clears the active session and all inactivity timers.
 */
export function invalidateSession(reason?: string, db?: Database.Database | null): void {
  const prev = activeSession
  activeSession = null
  cleanupSessionTimers()
  if (prev && db && !prev.isTestInjected) {
    try {
      appendAuditEvent(db, {
        actorUserId: prev.userId,
        actorUsername: prev.username,
        actorRole: prev.role,
        eventType: 'auth.logout',
        targetType: 'session',
        targetId: prev.userId,
        outcome: 'success',
        details: { reason: reason ?? 'logout' }
      })
    } catch {
      // session MUST still be cleared even if DB is already closed
    }
  }
}

export function logoutSession(db?: Database.Database | null): void {
  invalidateSession('explicit_logout', db ?? getLiveDb())
}

export function lockSession(db?: Database.Database | null, reason = 'manual_lock'): PublicSessionDto {
  if (!activeSession) {
    throw new AuthorizationError('UNAUTHENTICATED', 'Authentication required.')
  }
  activeSession.locked = true
  cleanupSessionTimers()
  const liveDb = db ?? getLiveDb()
  if (liveDb && !activeSession.isTestInjected) {
    appendAuditEvent(liveDb, {
      actorUserId: activeSession.userId,
      actorUsername: activeSession.username,
      actorRole: activeSession.role,
      eventType: 'auth.session.lock',
      targetType: 'session',
      targetId: activeSession.userId,
      outcome: 'success',
      details: { reason }
    })
  }
  return toPublicSessionDto(activeSession)
}

/**
 * Called after the current session user successfully verifies their password.
 * Never allows switching or choosing a different user.
 */
export function markSessionUnlocked(
  db?: Database.Database | null,
  nowMs: number = Date.now()
): PublicSessionDto {
  if (!activeSession) {
    throw new AuthorizationError('UNAUTHENTICATED', 'Authentication required.')
  }
  activeSession.locked = false
  activeSession.lastActivityAtMs = nowMs
  const liveDb = db ?? getLiveDb()
  if (liveDb && !activeSession.isTestInjected) {
    appendAuditEvent(liveDb, {
      actorUserId: activeSession.userId,
      actorUsername: activeSession.username,
      actorRole: activeSession.role,
      eventType: 'auth.session.unlock',
      targetType: 'session',
      targetId: activeSession.userId,
      outcome: 'success',
      details: { method: 'password' }
    })
  }
  startIdleTimer()
  return toPublicSessionDto(activeSession)
}

/**
 * Updates activity timestamp ONLY if an active unlocked session exists.
 * Never unlocks or extends a locked session.
 */
export function recordSessionHeartbeat(nowMs: number = Date.now()): PublicSessionDto | null {
  if (!activeSession) return null
  if (activeSession.locked) return toPublicSessionDto(activeSession)
  if (checkInactivityTimeout(nowMs)) {
    return toPublicSessionDto(activeSession)
  }
  activeSession.lastActivityAtMs = nowMs
  return toPublicSessionDto(activeSession)
}

export function setActiveSessionMustChangePassword(userId: string, flag: boolean): void {
  if (activeSession && activeSession.userId === userId) {
    activeSession.mustChangePassword = flag
  }
}

export function updateActiveSessionTimeout(minutes: number): void {
  if (activeSession) {
    activeSession.inactivityTimeoutMinutes = minutes
  }
}

export function refreshActiveSessionPermissions(
  userId: string,
  role: AuthRole,
  grantedKeys: readonly string[]
): void {
  if (activeSession && activeSession.userId === userId) {
    activeSession.permissions = computeEffectivePermissions(role, grantedKeys)
  }
}

export function revokeSessionIfUserMatches(userId: string): void {
  if (activeSession && activeSession.userId === userId) {
    activeSession = null
    cleanupSessionTimers()
  }
}

function logDeniedEvent(session: ActiveSession, actionLabel: string, reason: string): void {
  const db = getLiveDb()
  if (!db || session.isTestInjected) return
  try {
    appendAuditEvent(db, {
      actorUserId: session.userId,
      actorUsername: session.username,
      actorRole: session.role,
      eventType: 'authz.denied',
      targetType: 'action',
      targetId: actionLabel,
      outcome: 'failure',
      details: { reason }
    })
  } catch {
    // never mask the authorization error
  }
}

function verifyActiveInDatabase(session: ActiveSession): void {
  if (session.isTestInjected) return
  const db = getLiveDb()
  if (!db) {
    // FAIL-CLOSED: Never treat a missing/closed/throwing auth database as a valid session.
    activeSession = null
    cleanupSessionTimers()
    throw new AuthorizationError(
      'AUTH_DB_UNAVAILABLE',
      'Authentication database is currently unavailable. Please sign in again.'
    )
  }

  let record: ReturnType<typeof findUserById>
  let refreshedPermissions: Set<PermissionKey> | null = null
  try {
    record = findUserById(db, session.userId)
    if (record && record.isActive) {
      refreshedPermissions = loadEffectivePermissionsForUser(db, record.id, record.role)
    }
  } catch {
    activeSession = null
    cleanupSessionTimers()
    throw new AuthorizationError(
      'AUTH_DB_UNAVAILABLE',
      'Authentication database is currently unavailable. Please sign in again.'
    )
  }

  if (!record || !record.isActive || !refreshedPermissions) {
    activeSession = null
    cleanupSessionTimers()
    throw new AuthorizationError(
      'ACCOUNT_INACTIVE',
      'Session invalidated: account is inactive or no longer exists.'
    )
  }

  // Only mutate active session after ALL authoritative DB lookups succeed
  session.role = record.role
  session.mustChangePassword = record.mustChangePassword
  session.permissions = refreshedPermissions
}

export function requireAuthenticated(
  actionLabel: string,
  options?: { allowLocked?: boolean; allowMustChangePassword?: boolean }
): SessionUser {
  if (!activeSession) {
    throw new AuthorizationError(
      'UNAUTHENTICATED',
      `Authentication required for ${actionLabel}.`
    )
  }

  verifyActiveInDatabase(activeSession)
  checkInactivityTimeout(Date.now())

  if (activeSession.locked && !options?.allowLocked) {
    throw new AuthorizationError(
      'SESSION_LOCKED',
      `Session is locked. Unlock required for ${actionLabel}.`
    )
  }

  if (activeSession.mustChangePassword && !options?.allowMustChangePassword) {
    throw new AuthorizationError(
      'PASSWORD_CHANGE_REQUIRED',
      `Password change required before performing ${actionLabel}.`
    )
  }

  return {
    userId: activeSession.userId,
    userName: activeSession.displayName,
    userRole: activeSession.role
  }
}

export function requireOwner(actionLabel: string): SessionUser {
  const user = requireAuthenticated(actionLabel)
  if (activeSession!.role !== 'owner') {
    logDeniedEvent(activeSession!, actionLabel, 'owner_role_required')
    throw new AuthorizationError(
      'FORBIDDEN',
      `Authorization denied: Owner permission is required for ${actionLabel}.`
    )
  }
  return user
}

/**
 * Backward-compatible alias for repository defense-in-depth calls.
 */
export function requireOwnerRole(actionLabel: string): SessionUser {
  return requireOwner(actionLabel)
}

export function requirePermission(
  permissionKey: PermissionKey,
  actionLabel: string
): SessionUser {
  const user = requireAuthenticated(actionLabel)
  if (!hasEffectivePermission(activeSession!.role, activeSession!.permissions, permissionKey)) {
    logDeniedEvent(activeSession!, actionLabel, `missing_permission:${permissionKey}`)
    throw new AuthorizationError(
      'FORBIDDEN',
      `Authorization denied: Permission "${permissionKey}" is required for ${actionLabel}.`
    )
  }
  return user
}

export function requireAnyPermission(
  permissionKeys: readonly PermissionKey[],
  actionLabel: string
): SessionUser {
  const user = requireAuthenticated(actionLabel)
  const allowed = permissionKeys.some((key) =>
    hasEffectivePermission(activeSession!.role, activeSession!.permissions, key)
  )
  if (!allowed) {
    logDeniedEvent(
      activeSession!,
      actionLabel,
      `missing_any_permission:${permissionKeys.join(',')}`
    )
    throw new AuthorizationError(
      'FORBIDDEN',
      `Authorization denied: Insufficient permissions for ${actionLabel}.`
    )
  }
  return user
}

/**
 * TEST-ONLY helper isolated for automated Vitest suites.
 * Never reachable from renderer IPC or preload bridges.
 */
export function setSessionUserForTesting(
  user: SessionUser,
  options?: {
    permissions?: readonly string[]
    locked?: boolean
    mustChangePassword?: boolean
  }
): void {
  if (process.env.NODE_ENV !== 'test' && process.env.VITEST !== 'true') {
    throw new Error('setSessionUserForTesting is strictly restricted to automated tests.')
  }
  cleanupSessionTimers()
  const nowMs = Date.now()
  activeSession = {
    sessionId: `test-${randomUUID()}`,
    userId: user.userId,
    username: user.userId,
    displayName: user.userName,
    role: user.userRole,
    permissions: computeEffectivePermissions(user.userRole, options?.permissions ?? []),
    locked: options?.locked ?? false,
    mustChangePassword: options?.mustChangePassword ?? false,
    inactivityTimeoutMinutes: 10,
    createdAtMs: nowMs,
    lastActivityAtMs: nowMs,
    isTestInjected: true
  }
}

export function clearSessionForTesting(): void {
  if (process.env.NODE_ENV !== 'test' && process.env.VITEST !== 'true') {
    throw new Error('clearSessionForTesting is strictly restricted to automated tests.')
  }
  activeSession = null
  cleanupSessionTimers()
}
