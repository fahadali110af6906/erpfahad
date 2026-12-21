import { describe, expect, it, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { runMigrations } from '../src/main/database/db'
import { appendAuditEvent, queryAuditEvents } from '../src/main/database/auditRepository'
import { listAuditEvents } from '../src/main/services/auditService'
import {
  attachSessionDatabase,
  AuthorizationError,
  clearSessionForTesting,
  lockSession,
  logoutSession,
  markSessionUnlocked,
  requireOwner,
  startAuthenticatedSession
} from '../src/main/services/authSession'
import {
  bootstrapFirstOwner,
  changeOwnPassword,
  consumeOwnerRecoveryCode,
  createSalesmanAccount,
  resetSalesmanPassword,
  rotateOwnerRecoveryCode,
  setSalesmanActiveStatus,
  setSalesmanPermissions,
  updateInactivityTimeout,
  updateUserDisplayName,
  verifyLoginCredentials
} from '../src/main/services/authService'

const tempDirs: string[] = []

function makeDb(): Database.Database {
  const dir = mkdtempSync(join(tmpdir(), 'af-erp-94-'))
  tempDirs.push(dir)
  const dbPath = join(dir, 'test.db')
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db, dbPath)
  return db
}

afterEach(() => {
  attachSessionDatabase(null)
  clearSessionForTesting()
  while (tempDirs.length > 0) {
    try {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    } catch {
      // ignore temp cleanup retries
    }
  }
})

describe('Phase 09.4 — End-to-End Audit Trail & Full Auth Integration', () => {
  it('generates secret-free audit events across the entire Owner & Salesman lifecycle', () => {
    const db = makeDb()
    attachSessionDatabase(() => db)
    try {
      // 1. Setup
      const { owner, recoveryCode: rc1 } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      // 2. Owner login -> lock -> unlock
      const loggedInOwner = verifyLoginCredentials(db, {
        username: 'owner',
        password: 'StrongOwnerPassword!2026'
      })
      startAuthenticatedSession(db, loggedInOwner)
      lockSession(db, 'manual_lock')
      markSessionUnlocked(db)

      // 3. Create / rename / permissions / reset / deactivate / reactivate Salesman
      const salesman = createSalesmanAccount(db, owner.id, {
        displayName: 'Bilal',
        username: 'bilal.sales',
        temporaryPassword: 'TempPassword!2026',
        confirmPassword: 'TempPassword!2026'
      })
      updateUserDisplayName(db, owner.id, { userId: salesman.id, displayName: 'Bilal Ahmed' })
      setSalesmanPermissions(db, owner.id, {
        userId: salesman.id,
        permissions: ['dashboard.view', 'catalog.view', 'stock.view', 'catalog.create']
      })
      resetSalesmanPassword(db, owner.id, {
        userId: salesman.id,
        temporaryPassword: 'ResetTempPassword!2026',
        confirmPassword: 'ResetTempPassword!2026'
      })
      setSalesmanActiveStatus(db, owner.id, { userId: salesman.id, isActive: false })
      setSalesmanActiveStatus(db, owner.id, { userId: salesman.id, isActive: true })

      // 4. Security settings update + recovery code rotate + recovery code use
      updateInactivityTimeout(db, owner.id, { inactivityTimeoutMinutes: 15 })
      const { recoveryCode: rc2 } = rotateOwnerRecoveryCode(db, {
        ownerUserId: owner.id,
        currentPassword: 'StrongOwnerPassword!2026'
      })
      consumeOwnerRecoveryCode(db, {
        recoveryCode: rc2,
        newPassword: 'RecoveredOwnerPassword!2027',
        confirmPassword: 'RecoveredOwnerPassword!2027'
      })

      // 5. Salesman forced password change + logout
      const sLogged = verifyLoginCredentials(db, {
        username: 'bilal.sales',
        password: 'ResetTempPassword!2026'
      })
      startAuthenticatedSession(db, sLogged)
      changeOwnPassword(db, salesman.id, {
        currentPassword: 'ResetTempPassword!2026',
        newPassword: 'BilalFinalPassword!2027',
        confirmPassword: 'BilalFinalPassword!2027'
      })

      // 6. Unauthorized Salesman attempting Owner-only audit access
      expect(() => requireOwner('View Audit Trail')).toThrow(AuthorizationError)
      logoutSession(db)

      // 7. Owner inspects complete audit trail
      const all = queryAuditEvents(db, { page: 1, pageSize: 50 })
      const eventTypes = new Set(all.rows.map((r) => r.eventType))
      for (const expected of [
        'auth.setup.completed',
        'auth.login.success',
        'auth.session.lock',
        'auth.session.unlock',
        'user.created',
        'user.updated',
        'permission.updated',
        'password.reset',
        'user.deactivated',
        'user.reactivated',
        'security.settings.updated',
        'auth.recovery.regenerated',
        'auth.recovery.used',
        'password.changed',
        'authz.denied',
        'auth.logout'
      ]) {
        expect(eventTypes.has(expected), `Missing audit event: ${expected}`).toBe(true)
      }

      // Zero secrets anywhere in audit trail JSON
      const serialized = JSON.stringify(all.rows)
      for (const secret of [
        'StrongOwnerPassword!2026',
        'TempPassword!2026',
        'ResetTempPassword!2026',
        'RecoveredOwnerPassword!2027',
        'BilalFinalPassword!2027',
        rc1,
        rc2,
        'scrypt$'
      ]) {
        expect(serialized).not.toContain(secret)
      }
    } finally {
      db.close()
    }
  })

  it('supports default 50-row pagination, filters, and rejects malformed filter/pagination inputs', () => {
    const db = makeDb()
    try {
      for (let i = 1; i <= 55; i++) {
        appendAuditEvent(db, {
          actorUsername: i % 2 === 0 ? 'owner' : 'bilal.sales',
          actorRole: i % 2 === 0 ? 'owner' : 'salesman',
          eventType: i <= 10 ? 'auth.login.failure' : 'auth.login.success',
          targetId: `target-${i}`,
          outcome: i <= 10 ? 'failure' : 'success',
          details: { seq: i }
        })
      }

      // Default page size 50 -> page 1 has 50, page 2 has 5
      const p1 = queryAuditEvents(db, {})
      expect(p1.pageSize).toBe(50)
      expect(p1.total).toBe(55)
      expect(p1.rows).toHaveLength(50)

      const p2 = queryAuditEvents(db, { page: 2 })
      expect(p2.rows).toHaveLength(5)

      // Outcome + search filters
      const failures = queryAuditEvents(db, { outcome: 'failure' })
      expect(failures.total).toBe(10)

      const searched = queryAuditEvents(db, { search: 'target-55' })
      expect(searched.total).toBe(1)

      // Malformed pagination/date inputs rejected safely by Zod
      expect(() => queryAuditEvents(db, { page: 0 })).toThrow()
      expect(() => queryAuditEvents(db, { pageSize: 999 })).toThrow()
      expect(() => queryAuditEvents(db, { dateFrom: 'not-a-date' })).toThrow()
    } finally {
      db.close()
    }
  })

  it('enforces Owner-only authorization at the listAuditEvents service boundary', () => {
    const db = makeDb()
    attachSessionDatabase(() => db)
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })
      const salesman = createSalesmanAccount(db, owner.id, {
        displayName: 'Bilal Sales',
        username: 'bilal.sales',
        temporaryPassword: 'TempPassword!2026',
        confirmPassword: 'TempPassword!2026'
      })
      changeOwnPassword(db, salesman.id, {
        currentPassword: 'TempPassword!2026',
        newPassword: 'BilalNewPassword!2026',
        confirmPassword: 'BilalNewPassword!2026'
      })

      // 1. Unauthenticated rejected
      clearSessionForTesting()
      try {
        listAuditEvents(db, { page: 1, pageSize: 50 })
        expect.fail('Unauthenticated user must not read audit events')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthorizationError)
        expect((err as AuthorizationError).code).toBe('UNAUTHENTICATED')
      }

      // 2. Salesman rejected
      startAuthenticatedSession(db, { ...salesman, mustChangePassword: false })
      try {
        listAuditEvents(db, { page: 1, pageSize: 50 })
        expect.fail('Salesman must not read audit events')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthorizationError)
        expect((err as AuthorizationError).code).toBe('FORBIDDEN')
      }

      // 3. Locked Owner session rejected
      startAuthenticatedSession(db, owner)
      lockSession(db, 'manual_lock')
      try {
        listAuditEvents(db, { page: 1, pageSize: 50 })
        expect.fail('Locked session must not read audit events')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthorizationError)
        expect((err as AuthorizationError).code).toBe('SESSION_LOCKED')
      }

      // 4. Unlocked Owner succeeds
      markSessionUnlocked(db)
      const res = listAuditEvents(db, { page: 1, pageSize: 50 })
      expect(res.total).toBeGreaterThanOrEqual(3)

      // 5. Malformed inputs rejected safely even for Owner
      expect(() => listAuditEvents(db, { page: 0 })).toThrow()
      expect(() => listAuditEvents(db, { pageSize: 999 })).toThrow()
      expect(() => listAuditEvents(db, { dateFrom: 'invalid' })).toThrow()
    } finally {
      db.close()
    }
  })
})
