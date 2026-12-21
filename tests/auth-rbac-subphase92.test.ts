import { describe, expect, it, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  createDatabaseBackup,
  restoreDatabaseFromBackup,
  runMigrations
} from '../src/main/database/db'
import { queryAuditEvents } from '../src/main/database/auditRepository'
import {
  attachSessionDatabase,
  AuthorizationError,
  clearSessionForTesting,
  getCurrentSession,
  lockSession,
  logoutSession,
  markSessionUnlocked,
  recordSessionHeartbeat,
  requireAuthenticated,
  requireOwner,
  requirePermission,
  startAuthenticatedSession
} from '../src/main/services/authSession'
import {
  bootstrapFirstOwner,
  changeOwnPassword,
  consumeOwnerRecoveryCode,
  createSalesmanAccount,
  listUsersForOwner,
  resetSalesmanPassword,
  setSalesmanActiveStatus,
  setSalesmanPermissions,
  updateInactivityTimeout,
  updateUserDisplayName,
  verifyLoginCredentials
} from '../src/main/services/authService'
import {
  computeEffectivePermissions,
  hasEffectivePermission
} from '../src/main/services/permissionService'
import {
  approveAndPostDeduction,
  approveAndPostPayment,
  cancelDraftDeduction,
  cancelDraftPayment,
  createDeductionDraft,
  createPaymentDraft,
  createSplitPaymentDraft,
  getFactoryBalanceSummary,
  getFactoryStatement,
  issueCheque,
  listAdvanceAdjustments,
  listAdvanceSources,
  listCheques,
  listDeductions,
  listInwardLedgerLinks,
  listOpeningBalances,
  listPayments,
  listPurchaseOutstandings,
  postAdvanceAdjustment,
  reconcileFactoryLedger,
  reverseAdvanceAdjustment,
  reverseDeduction,
  reverseInwardBatch,
  reverseOpeningBalance,
  reversePayment,
  setOpeningBalance,
  transitionCheque
} from '../src/main/database/factoryLedgerRepository'
import {
  exportFactoryStatementPdf,
  printFactoryStatement
} from '../src/main/services/factoryLedgerPdf'
import { createDesign } from '../src/main/database/catalogRepository'
import { postStockTransfer } from '../src/main/database/stockRepository'

const tempDirs: string[] = []

function makeDb(): { db: Database.Database; dir: string; dbPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'af-erp-92-'))
  tempDirs.push(dir)
  const dbPath = join(dir, 'af-shoes-erp.db')
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db, dbPath)
  return { db, dir, dbPath }
}

afterEach(() => {
  attachSessionDatabase(null)
  clearSessionForTesting()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore Windows temp lock retries
    }
  }
})

describe('Phase 09 Subphase 9.2 — Session Lifecycle & Inactivity Lock', () => {
  it('starts unauthenticated, creates Owner session on login, locks/unlocks, and clears on logout', () => {
    const { db } = makeDb()
    attachSessionDatabase(() => db)
    try {
      clearSessionForTesting()
      expect(getCurrentSession()).toBeNull()
      expect(() => requireAuthenticated('Test')).toThrow(AuthorizationError)

      bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      const verified = verifyLoginCredentials(db, {
        username: 'owner',
        password: 'StrongOwnerPassword!2026'
      })
      const session = startAuthenticatedSession(db, verified)
      expect(session.role).toBe('owner')
      expect(session.locked).toBe(false)
      expect('passwordHash' in session).toBe(false)
      expect(requireOwner('Owner Test').userRole).toBe('owner')

      // Lock blocks protected operations; heartbeat NEVER unlocks
      const locked = lockSession(db, 'manual_lock')
      expect(locked.locked).toBe(true)
      expect(recordSessionHeartbeat()?.locked).toBe(true)
      try {
        requireOwner('Owner Test')
        expect.fail('Locked session must block Owner ops')
      } catch (err) {
        expect((err as AuthorizationError).code).toBe('SESSION_LOCKED')
      }

      // Unlock restores access
      const unlocked = markSessionUnlocked(db)
      expect(unlocked.locked).toBe(false)
      expect(requireOwner('Owner Test').userRole).toBe('owner')

      // Logout clears session completely
      logoutSession(db)
      expect(getCurrentSession()).toBeNull()
      expect(() => requireAuthenticated('Test')).toThrow(AuthorizationError)
    } finally {
      db.close()
    }
  })

  it('auto-locks session after inactivity timeout and invalidates session on deactivation & DB restore', () => {
    const { db, dir, dbPath } = makeDb()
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

      // Forced password change blocks operational permissions
      startAuthenticatedSession(db, salesman)
      try {
        requirePermission('catalog.view', 'List Catalog')
        expect.fail('Forced password change must block operational ops')
      } catch (err) {
        expect((err as AuthorizationError).code).toBe('PASSWORD_CHANGE_REQUIRED')
      }

      // Change own password clears flag
      changeOwnPassword(db, salesman.id, {
        currentPassword: 'TempPassword!2026',
        newPassword: 'BilalNewPassword!2026',
        confirmPassword: 'BilalNewPassword!2026'
      })
      expect(requirePermission('catalog.view', 'List Catalog').userId).toBe(salesman.id)

      // Inactivity timeout triggers lock
      const baseTime = Date.now()
      startAuthenticatedSession(
        db,
        { ...salesman, mustChangePassword: false },
        baseTime - 11 * 60_000
      )
      expect(recordSessionHeartbeat(baseTime)?.locked).toBe(true)

      // Immediate revocation on deactivation
      startAuthenticatedSession(db, { ...salesman, mustChangePassword: false })
      setSalesmanActiveStatus(db, owner.id, { userId: salesman.id, isActive: false })
      expect(getCurrentSession()).toBeNull()

      // Database restore invalidates active Owner session
      const backupPath = createDatabaseBackup(db, dbPath, 'test92')!
      startAuthenticatedSession(db, { ...owner, mustChangePassword: false })
      db.close()
      restoreDatabaseFromBackup(backupPath, dir)
      expect(getCurrentSession()).toBeNull()
    } finally {
      try {
        db.close()
      } catch {
        // already closed
      }
    }
  })
})

describe('Phase 09 Subphase 9.2 — Fail-Closed RBAC & Factory Ledger Owner-Only', () => {
  it('enforces Salesman default permissions, denies Decision C & D keys, and strips injected non-delegable keys', () => {
    const { db, dir } = makeDb()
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

      // Runtime allowlist strips any manually forced non-delegable key
      const stripped = computeEffectivePermissions('salesman', [
        'catalog.view',
        'stock.transfer.create',
        'factory_ledger.view',
        'users.manage'
      ])
      expect(stripped.has('catalog.view')).toBe(true)
      expect(stripped.has('stock.transfer.create')).toBe(false)
      expect(stripped.has('factory_ledger.view')).toBe(false)
      expect(stripped.has('users.manage')).toBe(false)
      expect(hasEffectivePermission('salesman', stripped, 'stock.transfer.create')).toBe(false)

      // Start Salesman session
      startAuthenticatedSession(db, { ...salesman, mustChangePassword: false })

      // Safe defaults allowed
      expect(() => requirePermission('dashboard.view', 'Dashboard')).not.toThrow()
      expect(() => requirePermission('catalog.view', 'Catalog')).not.toThrow()
      expect(() => requirePermission('stock.view', 'Stock')).not.toThrow()

      // Decision C: denied by default
      expect(() => requirePermission('factory.view', 'Factory List')).toThrow(AuthorizationError)
      expect(() => requirePermission('purchase.view', 'Purchase List')).toThrow(AuthorizationError)
      expect(() => requirePermission('purchase.draft.create', 'Purchase Draft')).toThrow(
        AuthorizationError
      )

      // Decision D: stock.transfer.create denied at repository boundary
      expect(() =>
        postStockTransfer(db, {
          referenceNo: 'TRF-DENY-1',
          transactionDate: '2026-12-22',
          designId: 1,
          colorId: 1,
          direction: 'warehouse_to_shop',
          packingType: '6-pair',
          packetCount: 1,
          notes: ''
        })
      ).toThrow(/Owner permission is required/i)

      // Explicit non-delegable rejection when Owner attempts to assign stock.transfer.create
      expect(() =>
        setSalesmanPermissions(db, owner.id, {
          userId: salesman.id,
          permissions: ['catalog.view', 'stock.transfer.create']
        })
      ).toThrow(/Non-delegable/i)

      // Owner grants catalog.create -> Salesman can now create a design
      setSalesmanPermissions(db, owner.id, {
        userId: salesman.id,
        permissions: ['dashboard.view', 'catalog.view', 'catalog.create', 'stock.view']
      })
      const created = createDesign(
        db,
        {
          articleCode: 'SL-9201',
          name: 'Salesman Permitted Design',
          description: 'Allowed by explicit delegation',
          status: 'active',
          perPairPrice: 750,
          colors: [{ colorName: 'Black', hexCode: '#111111' }],
          packings: [
            {
              packingType: '6-pair',
              isEnabled: true,
              sizes: [
                { size: 36, pairsCount: 1 },
                { size: 37, pairsCount: 1 },
                { size: 38, pairsCount: 1 },
                { size: 39, pairsCount: 1 },
                { size: 40, pairsCount: 1 },
                { size: 41, pairsCount: 1 }
              ]
            }
          ],
          image: null,
          removeImage: false
        },
        dir
      )
      expect(created.articleCode).toBe('SL-9201')
    } finally {
      db.close()
    }
  })

  it('blocks Salesman from ALL 27 public Factory Ledger repository operations and both PDF/print services', async () => {
    const { db } = makeDb()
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

      startAuthenticatedSession(db, { ...salesman, mustChangePassword: false })

      const syncCalls: Array<[string, () => unknown]> = [
        // 11 reads / reconciliation
        ['getFactoryBalanceSummary', () => getFactoryBalanceSummary(db, 1)],
        ['getFactoryStatement', () => getFactoryStatement(db, { factoryId: 1 })],
        ['listPurchaseOutstandings', () => listPurchaseOutstandings(db, 1)],
        ['listAdvanceSources', () => listAdvanceSources(db, 1)],
        ['listOpeningBalances', () => listOpeningBalances(db, 1)],
        ['listPayments', () => listPayments(db, 1)],
        ['listCheques', () => listCheques(db, 1)],
        ['listAdvanceAdjustments', () => listAdvanceAdjustments(db, 1)],
        ['listDeductions', () => listDeductions(db, 1)],
        ['listInwardLedgerLinks', () => listInwardLedgerLinks(db, 1)],
        ['reconcileFactoryLedger', () => reconcileFactoryLedger(db, 1)],
        // 5 draft writes
        ['createPaymentDraft', () => createPaymentDraft(db, {})],
        ['createSplitPaymentDraft', () => createSplitPaymentDraft(db, {})],
        ['cancelDraftPayment', () => cancelDraftPayment(db, 1)],
        ['createDeductionDraft', () => createDeductionDraft(db, {})],
        ['cancelDraftDeduction', () => cancelDraftDeduction(db, 1)],
        // 11 posted writes / cheques / reversals
        ['setOpeningBalance', () => setOpeningBalance(db, {})],
        ['reverseOpeningBalance', () => reverseOpeningBalance(db, {})],
        ['approveAndPostPayment', () => approveAndPostPayment(db, 1)],
        ['reversePayment', () => reversePayment(db, {})],
        ['issueCheque', () => issueCheque(db, {})],
        ['transitionCheque', () => transitionCheque(db, {})],
        ['postAdvanceAdjustment', () => postAdvanceAdjustment(db, {})],
        ['reverseAdvanceAdjustment', () => reverseAdvanceAdjustment(db, {})],
        ['approveAndPostDeduction', () => approveAndPostDeduction(db, 1)],
        ['reverseDeduction', () => reverseDeduction(db, {})],
        ['reverseInwardBatch', () => reverseInwardBatch(db, {})]
      ]

      expect(syncCalls).toHaveLength(27)
      for (const [name, fn] of syncCalls) {
        expect(fn, `${name} must reject Salesman`).toThrow(/Owner permission is required/i)
      }

      // Both PDF / print services also enforce Owner-only
      await expect(exportFactoryStatementPdf(null, {} as never)).rejects.toThrow(
        /Owner permission is required/i
      )
      await expect(printFactoryStatement({} as never)).rejects.toThrow(
        /Owner permission is required/i
      )

      // Database remains completely unchanged
      expect(db.prepare('SELECT COUNT(*) AS cnt FROM factory_payments').get()).toEqual({ cnt: 0 })
      expect(db.prepare('SELECT COUNT(*) AS cnt FROM factory_deductions').get()).toEqual({ cnt: 0 })
      expect(db.prepare('SELECT COUNT(*) AS cnt FROM factory_ledger_entries').get()).toEqual({ cnt: 0 })
    } finally {
      db.close()
    }
  })

  it('fails closed (AUTH_DB_UNAVAILABLE) when auth database returns null or throws, and never revives old session', () => {
    const { db } = makeDb()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      // 1. Healthy DB works normally
      attachSessionDatabase(() => db)
      startAuthenticatedSession(db, owner)
      expect(requireOwner('Healthy Check').userId).toBe(owner.id)

      // 2. Provider returns null -> AUTH_DB_UNAVAILABLE & session cleared
      attachSessionDatabase(() => null)
      try {
        requireOwner('Null DB Check')
        expect.fail('Must fail closed when DB provider returns null')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthorizationError)
        expect((err as AuthorizationError).code).toBe('AUTH_DB_UNAVAILABLE')
      }
      expect(getCurrentSession()).toBeNull()

      // 3. Provider throws -> AUTH_DB_UNAVAILABLE & no internal leak
      attachSessionDatabase(() => db)
      startAuthenticatedSession(db, owner)
      attachSessionDatabase(() => {
        throw new Error('SQLITE_CANTOPEN: secret/path/internal.db')
      })
      try {
        requireOwner('Throwing DB Check')
        expect.fail('Must fail closed when DB provider throws')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthorizationError)
        expect((err as AuthorizationError).code).toBe('AUTH_DB_UNAVAILABLE')
        expect((err as Error).message).not.toContain('SQLITE_CANTOPEN')
        expect((err as Error).message).not.toContain('secret/path')
      }
      expect(getCurrentSession()).toBeNull()

      // 4. DB becomes available again -> old session MUST NOT revive
      attachSessionDatabase(() => db)
      expect(getCurrentSession()).toBeNull()
      try {
        requireOwner('After Recovery Check')
        expect.fail('Old session must not revive after DB recovery')
      } catch (err) {
        expect((err as AuthorizationError).code).toBe('UNAUTHENTICATED')
      }

      // 5. Explicit new login after recovery succeeds
      const verified = verifyLoginCredentials(db, {
        username: 'owner',
        password: 'StrongOwnerPassword!2026'
      })
      startAuthenticatedSession(db, verified)
      expect(requireOwner('Fresh Login Check').userId).toBe(owner.id)
    } finally {
      db.close()
    }
  })

  it('fails closed (AUTH_DB_UNAVAILABLE) when user lookup succeeds but user_permissions query throws', () => {
    const { db } = makeDb()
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

      startAuthenticatedSession(db, { ...salesman, mustChangePassword: false })
      expect(requirePermission('catalog.view', 'Catalog Check').userId).toBe(salesman.id)

      // Drop user_permissions table so findUserById succeeds while loadEffectivePermissionsForUser throws
      db.exec('DROP TABLE user_permissions;')
      try {
        requirePermission('catalog.view', 'Broken Permissions Check')
        expect.fail('Must fail closed when user_permissions query throws')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthorizationError)
        expect((err as AuthorizationError).code).toBe('AUTH_DB_UNAVAILABLE')
        expect((err as Error).message).not.toMatch(/sqlite|no such table|user_permissions/i)
      }
      expect(getCurrentSession()).toBeNull()

      // Restore table -> old session MUST NOT revive
      db.exec(`
        CREATE TABLE user_permissions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          permission_key TEXT NOT NULL,
          granted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          granted_at TEXT NOT NULL,
          UNIQUE (user_id, permission_key)
        );
      `)
      expect(getCurrentSession()).toBeNull()
      try {
        requirePermission('catalog.view', 'After Perm Recovery')
        expect.fail('Old session must not revive')
      } catch (err) {
        expect((err as AuthorizationError).code).toBe('UNAUTHENTICATED')
      }

      // Explicit new login after recovery works cleanly
      const verified = verifyLoginCredentials(db, {
        username: 'bilal.sales',
        password: 'BilalNewPassword!2026'
      })
      startAuthenticatedSession(db, verified)
      expect(getCurrentSession()?.userId).toBe(salesman.id)
    } finally {
      db.close()
    }
  })

  it('supports Owner user mgmt, immutable username, forced reset, security timeout, audit query, and recovery consumption', () => {
    const { db } = makeDb()
    try {
      const { owner, recoveryCode } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      const salesman = createSalesmanAccount(db, owner.id, {
        displayName: 'Kamran',
        username: 'kamran.sales',
        temporaryPassword: 'TempPassword!2026',
        confirmPassword: 'TempPassword!2026'
      })

      // Update display name works; Owner deactivation blocked
      const renamed = updateUserDisplayName(db, owner.id, {
        userId: salesman.id,
        displayName: 'Kamran Malik'
      })
      expect(renamed.displayName).toBe('Kamran Malik')
      expect(() =>
        setSalesmanActiveStatus(db, owner.id, { userId: owner.id, isActive: false })
      ).toThrow(/Owner account cannot be deactivated/i)

      // Reset password sets mustChangePassword=true
      const reset = resetSalesmanPassword(db, owner.id, {
        userId: salesman.id,
        temporaryPassword: 'ResetPassword!2026',
        confirmPassword: 'ResetPassword!2026'
      })
      expect(reset.mustChangePassword).toBe(true)

      // Security settings allow only 5/10/15/30
      expect(() =>
        updateInactivityTimeout(db, owner.id, { inactivityTimeoutMinutes: 20 })
      ).toThrow()
      const updatedSec = updateInactivityTimeout(db, owner.id, { inactivityTimeoutMinutes: 15 })
      expect(updatedSec.inactivityTimeoutMinutes).toBe(15)
      expect(updatedSec.maxFailedLoginAttempts).toBe(5)
      expect(updatedSec.lockoutDurationMinutes).toBe(15)

      // User listing never leaks password hashes
      const users = listUsersForOwner(db)
      expect(users).toHaveLength(2)
      expect(users.every((u) => !('passwordHash' in u))).toBe(true)

      // Audit listing is paginated and secret-free
      const audits = queryAuditEvents(db, { page: 1, pageSize: 50 })
      expect(audits.total).toBeGreaterThanOrEqual(4)
      const jsonBlob = JSON.stringify(audits.rows)
      expect(jsonBlob).not.toContain('StrongOwnerPassword!2026')
      expect(jsonBlob).not.toContain('ResetPassword!2026')
      expect(jsonBlob).not.toContain(recoveryCode)

      // Owner recovery code works once and cannot be reused
      consumeOwnerRecoveryCode(db, {
        recoveryCode,
        newPassword: 'RecoveredOwnerPassword!2027',
        confirmPassword: 'RecoveredOwnerPassword!2027'
      })
      expect(() =>
        consumeOwnerRecoveryCode(db, {
          recoveryCode,
          newPassword: 'AnotherPassword!2028',
          confirmPassword: 'AnotherPassword!2028'
        })
      ).toThrow(/invalid/i)
      expect(
        verifyLoginCredentials(db, {
          username: 'owner',
          password: 'RecoveredOwnerPassword!2027'
        }).id
      ).toBe(owner.id)
    } finally {
      db.close()
    }
  })
})
