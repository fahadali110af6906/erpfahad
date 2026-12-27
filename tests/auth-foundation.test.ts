import { describe, expect, it, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  getAllMigrations,
  runMigrations
} from '../src/main/database/db'
import {
  appendAuditEvent,
  queryAuditEvents,
  redactAuditDetails
} from '../src/main/database/auditRepository'
import {
  findUserById,
  findUserByUsername,
  getSecuritySettings,
  hasOwnerAccount,
  insertSalesmanUser,
  listActiveRecoveryCodes,
  updateUserActiveStatus
} from '../src/main/database/authRepository'
import {
  bootstrapFirstOwner,
  getBootstrapStatus,
  rotateOwnerRecoveryCode,
  verifyLoginCredentials,
  verifyOwnerRecoveryCode
} from '../src/main/services/authService'
import {
  generateRecoveryCode,
  hashPassword,
  verifyPassword
} from '../src/main/services/passwordHasher'
import { AUTH_POLICY, AuthServiceError } from '../src/shared/auth'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'af-erp-auth91-'))
  tempDirs.push(dir)
  return dir
}

function makeFreshV6Db(): Database.Database {
  const dir = makeTempDir()
  const dbPath = join(dir, 'test-v6.db')
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db, dbPath)
  return db
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore Windows temp lock cleanup retries
    }
  }
})

describe('Phase 09 Subphase 9.1 — Password Hashing & Recovery Codes', () => {
  it('hashes with unique random salts, verifies valid/invalid passwords, and handles malformed hashes safely', () => {
    const h1 = hashPassword('OwnerSecure!2026')
    const h2 = hashPassword('OwnerSecure!2026')

    expect(h1).toMatch(/^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/i)
    expect(h1).not.toBe(h2)
    expect(h1).not.toContain('OwnerSecure!2026')

    expect(verifyPassword('OwnerSecure!2026', h1)).toBe(true)
    expect(verifyPassword('OwnerSecure!2027', h1)).toBe(false)
    expect(verifyPassword('', h1)).toBe(false)
    expect(verifyPassword('OwnerSecure!2026', 'not-a-valid-hash')).toBe(false)
    expect(verifyPassword('OwnerSecure!2026', 'scrypt$999$8$1$00$00')).toBe(false)
    expect(verifyPassword('OwnerSecure!2026', 'bcrypt$10$abc$def')).toBe(false)
  })

  it('generates distinct high-entropy recovery codes', () => {
    const c1 = generateRecoveryCode()
    const c2 = generateRecoveryCode()
    expect(c1).toMatch(/^AFSH-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{6}$/)
    expect(c1).not.toBe(c2)
  })
})

describe('Phase 09 Subphase 9.1 — Migration v6, Constraints & Rollback', () => {
  it('applies fresh v6 migration with all 5 tables, integrity_check=ok, and 0 FK issues', () => {
    const db = makeFreshV6Db()
    try {
      const versions = (
        db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{
          version: number
        }>
      ).map((r) => r.version)
      expect(versions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])

      const tables = (
        db
          .prepare(
            `SELECT name FROM sqlite_master WHERE type='table' AND name IN (
               'users','user_permissions','owner_recovery_codes','security_settings','auth_audit_logs'
             ) ORDER BY name`
          )
          .all() as Array<{ name: string }>
      ).map((r) => r.name)
      expect(tables).toEqual([
        'auth_audit_logs',
        'owner_recovery_codes',
        'security_settings',
        'user_permissions',
        'users'
      ])

      const settings = getSecuritySettings(db)
      expect(settings.inactivityTimeoutMinutes).toBe(10)
      expect(settings.maxFailedLoginAttempts).toBe(5)
      expect(settings.lockoutDurationMinutes).toBe(15)

      // Decision E: fixed lockout policy cannot be weakened in DB
      expect(() =>
        db.prepare('UPDATE security_settings SET max_failed_login_attempts = 10 WHERE id = 1').run()
      ).toThrow()
      expect(() =>
        db.prepare('UPDATE security_settings SET lockout_duration_minutes = 5 WHERE id = 1').run()
      ).toThrow()

      expect(db.pragma('integrity_check', { simple: true })).toBe('ok')
      expect(db.pragma('foreign_key_check')).toEqual([])
    } finally {
      db.close()
    }
  })

  it('upgrades an existing v5 database cleanly while preserving historical owner-local rows', () => {
    const dir = makeTempDir()
    const dbPath = join(dir, 'upgrade.db')
    const db = new Database(dbPath)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')

    try {
      const v1To5 = getAllMigrations().filter((m) => m.version <= 5)
      runMigrations(db, dbPath, v1To5)

      // Insert a historical owner-local stock transaction before upgrading to v6
      const now = new Date().toISOString()
      const loc = db.prepare(`SELECT id FROM stock_locations WHERE code='SHOP'`).get() as {
        id: number
      }
      db.prepare(
        `INSERT INTO stock_transactions (
           reference_no, movement_type, transaction_date, destination_location_id, notes,
           user_id, user_name, user_role, created_at
         ) VALUES ('TX-HIST-1', 'opening_stock', '2026-01-01', ?, 'hist', 'owner-local', 'Owner', 'owner', ?)`
      ).run(loc.id, now)

      // Run full migrations (applies v6 only)
      runMigrations(db, dbPath)

      const versions = (
        db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{
          version: number
        }>
      ).map((r) => r.version)
      expect(versions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])

      // Historical owner-local record preserved untouched
      const hist = db
        .prepare(`SELECT user_id FROM stock_transactions WHERE reference_no='TX-HIST-1'`)
        .get() as { user_id: string }
      expect(hist.user_id).toBe('owner-local')
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok')
      expect(db.pragma('foreign_key_check')).toEqual([])
    } finally {
      db.close()
    }
  })

  it('rolls back migration v6 atomically if a failure occurs mid-migration', () => {
    const dir = makeTempDir()
    const dbPath = join(dir, 'rollback-v6.db')
    const db = new Database(dbPath)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')

    try {
      const v1To5 = getAllMigrations().filter((m) => m.version <= 5)
      runMigrations(db, dbPath, v1To5)

      const failingV6 = [
        ...v1To5,
        {
          version: 6,
          name: 'failing_v6',
          sql: `
            CREATE TABLE users (id TEXT PRIMARY KEY);
            INVALID SQL STATEMENT TO FORCE ROLLBACK;
          `
        }
      ]

      expect(() => runMigrations(db, dbPath, failingV6)).toThrow()

      const hasV6 = db
        .prepare('SELECT version FROM schema_migrations WHERE version = 6')
        .get()
      expect(hasV6).toBeUndefined()

      const hasUsers = db
        .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='users'`)
        .get()
      expect(hasUsers).toBeUndefined()
      expect(db.pragma('integrity_check', { simple: true })).toBe('ok')
    } finally {
      db.close()
    }
  })
})

describe('Phase 09 Subphase 9.1 — Owner Bootstrap, Triggers & Auth Service', () => {
  it('allows exactly one Owner bootstrap, enforces immutable username, and rejects non-delegable keys (Decision D)', () => {
    const db = makeFreshV6Db()
    try {
      expect(getBootstrapStatus(db).needsOwnerSetup).toBe(true)
      expect(hasOwnerAccount(db)).toBe(false)

      // Weak password rejected with zero partial records
      expect(() =>
        bootstrapFirstOwner(db, {
          displayName: 'Fahad Ali',
          username: 'owner',
          password: 'short',
          confirmPassword: 'short'
        })
      ).toThrow(AuthServiceError)
      expect(hasOwnerAccount(db)).toBe(false)

      // First Owner succeeds
      const res = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'Owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })
      expect(res.owner.role).toBe('owner')
      expect(res.owner.username).toBe('owner')
      expect('passwordHash' in res.owner).toBe(false)
      expect(res.recoveryCode).toMatch(/^AFSH-/)
      expect(getBootstrapStatus(db).needsOwnerSetup).toBe(false)

      // Second bootstrap rejected with OWNER_ALREADY_EXISTS
      try {
        bootstrapFirstOwner(db, {
          displayName: 'Second Owner',
          username: 'owner2',
          password: 'AnotherStrongPassword!2026',
          confirmPassword: 'AnotherStrongPassword!2026'
        })
        expect.fail('Second Owner bootstrap must fail')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthServiceError)
        expect((err as AuthServiceError).code).toBe('OWNER_ALREADY_EXISTS')
      }

      // Direct DB insert of second Owner blocked by partial unique index
      expect(() =>
        db
          .prepare(
            `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, created_at, updated_at)
             VALUES ('dup-owner', 'owner2', 'Dup', 'owner', 'x', '2026-01-01', '2026-01-01', '2026-01-01')`
          )
          .run()
      ).toThrow()

      // Decision A: Username is immutable
      expect(() =>
        db.prepare(`UPDATE users SET username = 'renamed' WHERE id = ?`).run(res.owner.id)
      ).toThrow(/immutable/i)

      // Owner cannot be deleted or deactivated
      expect(() => db.prepare(`DELETE FROM users WHERE id = ?`).run(res.owner.id)).toThrow()
      expect(() =>
        db.prepare(`UPDATE users SET is_active = 0 WHERE id = ?`).run(res.owner.id)
      ).toThrow()

      // Decision D: stock.transfer.create and Owner-only keys cannot be inserted into user_permissions
      const salesman = insertSalesmanUser(db, {
        displayName: 'Bilal',
        username: 'bilal.sales',
        passwordHash: hashPassword('BilalPass!2026'),
        createdByUserId: res.owner.id
      })
      expect(() =>
        db
          .prepare(
            `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at)
             VALUES ('p-bad-1', ?, 'stock.transfer.create', ?, '2026-01-01')`
          )
          .run(salesman.id, res.owner.id)
      ).toThrow(/Non-delegable/i)

      expect(() =>
        db
          .prepare(
            `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at)
             VALUES ('p-bad-2', ?, 'factory_ledger.view', ?, '2026-01-01')`
          )
          .run(salesman.id, res.owner.id)
      ).toThrow(/Non-delegable/i)

      // Valid delegable key succeeds
      db.prepare(
        `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at)
         VALUES ('p-ok-1', ?, 'catalog.view', ?, '2026-01-01')`
      ).run(salesman.id, res.owner.id)
    } finally {
      db.close()
    }
  })

  it('enforces generic disabled/invalid login errors (Decision B) and fixed 5->15m lockout (Decision E)', () => {
    const db = makeFreshV6Db()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      const salesman = insertSalesmanUser(db, {
        displayName: 'Usman',
        username: 'usman.sales',
        passwordHash: hashPassword('UsmanPass!2026'),
        createdByUserId: owner.id
      })
      updateUserActiveStatus(db, salesman.id, false)

      // Unknown username vs disabled account return IDENTICAL generic message
      let unknownMsg = ''
      let disabledMsg = ''
      try {
        verifyLoginCredentials(db, { username: 'nobody', password: 'WrongPassword!1' })
      } catch (e) {
        unknownMsg = (e as Error).message
      }
      try {
        verifyLoginCredentials(db, { username: 'usman.sales', password: 'UsmanPass!2026' })
      } catch (e) {
        disabledMsg = (e as Error).message
      }
      expect(disabledMsg).toBe(unknownMsg)
      expect(disabledMsg.toLowerCase()).not.toContain('deactivat')
      expect(disabledMsg.toLowerCase()).not.toContain('disabled')

      // 5 consecutive failed attempts lock Owner for 15 minutes
      const t0 = Date.parse('2026-12-21T12:00:00.000Z')
      for (let i = 1; i <= AUTH_POLICY.MAX_FAILED_LOGIN_ATTEMPTS - 1; i++) {
        expect(() =>
          verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!99' }, t0 + i * 1000)
        ).toThrow(/Invalid username or password/i)
      }
      try {
        verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!99' }, t0 + 5000)
        expect.fail('5th failed attempt must lock account')
      } catch (e) {
        expect((e as AuthServiceError).code).toBe('ACCOUNT_LOCKED')
      }

      // Even correct password is blocked during active lockout
      try {
        verifyLoginCredentials(
          db,
          { username: 'owner', password: 'StrongOwnerPassword!2026' },
          t0 + 60_000
        )
        expect.fail('Must remain locked during 15-minute window')
      } catch (e) {
        expect((e as AuthServiceError).code).toBe('ACCOUNT_LOCKED')
      }

      // After 15 minutes elapse, valid login succeeds and resets failed attempts
      const okUser = verifyLoginCredentials(
        db,
        { username: 'owner', password: 'StrongOwnerPassword!2026' },
        t0 + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000 + 10_000
      )
      expect(okUser.id).toBe(owner.id)
      const persisted = findUserById(db, owner.id)!
      expect(persisted.failedLoginAttempts).toBe(0)
      expect(persisted.lockedUntilUtc).toBeNull()
      expect(findUserByUsername(db, 'OWNER')?.id).toBe(owner.id)
    } finally {
      db.close()
    }
  })

  it('persists recovery codes as hashes only, rotates atomically with re-auth, and rolls back on fault (Decision F)', () => {
    const db = makeFreshV6Db()
    try {
      const { owner, recoveryCode: initialCode } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      // Plaintext code is NEVER stored in SQLite
      const stored = listActiveRecoveryCodes(db, owner.id)
      expect(stored).toHaveLength(1)
      expect(stored[0].codeHash).not.toContain(initialCode)
      expect(stored[0].codeHash).toMatch(/^scrypt\$/)
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: initialCode })).toBe(true)

      // Wrong Owner password rejects rotation and preserves initial code
      expect(() =>
        rotateOwnerRecoveryCode(db, { ownerUserId: owner.id, currentPassword: 'WrongPassword!' })
      ).toThrow(AuthServiceError)
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: initialCode })).toBe(true)

      // Fault mid-rotation rolls back atomically; old code stays valid
      expect(() =>
        rotateOwnerRecoveryCode(
          db,
          { ownerUserId: owner.id, currentPassword: 'StrongOwnerPassword!2026' },
          {
            beforeCommit: () => {
              throw new Error('SIMULATED_ROTATION_FAULT')
            }
          }
        )
      ).toThrow('SIMULATED_ROTATION_FAULT')
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: initialCode })).toBe(true)
      expect(listActiveRecoveryCodes(db, owner.id)).toHaveLength(1)

      // Successful rotation immediately invalidates old code
      const rotated = rotateOwnerRecoveryCode(db, {
        ownerUserId: owner.id,
        currentPassword: 'StrongOwnerPassword!2026'
      })
      expect(rotated.supersededCount).toBe(1)
      expect(rotated.recoveryCode).not.toBe(initialCode)
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: initialCode })).toBe(false)
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: rotated.recoveryCode })).toBe(
        true
      )
    } finally {
      db.close()
    }
  })

  it('recursively redacts secrets in audit logs and blocks UPDATE/DELETE (Decision G)', () => {
    const db = makeFreshV6Db()
    try {
      const redacted = redactAuditDetails({
        note: 'safe',
        password: 'SuperSecretPassword!',
        nested: {
          passwordHash: 'scrypt$32768$8$1$abc$def',
          recoveryCode: 'AFSH-11111-22222-33333-44444-555555',
          sessionToken: 'tok-xyz',
          salt: 'deadbeef',
          okField: 42
        },
        rawValue: 'AFSH-AAAAA-BBBBB-CCCCC-DDDDD-EEEEEE'
      })
      expect(redacted).toEqual({
        note: 'safe',
        password: '[REDACTED]',
        nested: {
          passwordHash: '[REDACTED]',
          recoveryCode: '[REDACTED]',
          sessionToken: '[REDACTED]',
          salt: '[REDACTED]',
          okField: 42
        },
        rawValue: '[REDACTED]'
      })

      const id = appendAuditEvent(db, {
        eventType: 'auth.setup.completed',
        outcome: 'success',
        details: {
          password: 'PlaintextMustNotPersist!',
          recoveryCode: 'AFSH-99999-88888-77777-66666-555555',
          reason: 'initial_setup'
        }
      })

      const raw = db.prepare('SELECT details_json FROM auth_audit_logs WHERE id = ?').get(id) as {
        details_json: string
      }
      expect(raw.details_json).not.toContain('PlaintextMustNotPersist')
      expect(raw.details_json).not.toContain('AFSH-99999')
      expect(raw.details_json).toContain('[REDACTED]')

      const page = queryAuditEvents(db, { eventType: 'auth.setup.completed', page: 1, pageSize: 10 })
      expect(page.total).toBe(1)
      expect(page.rows[0].details?.reason).toBe('initial_setup')

      // Immutable triggers block UPDATE and DELETE
      expect(() =>
        db.prepare(`UPDATE auth_audit_logs SET event_type = 'tampered' WHERE id = ?`).run(id)
      ).toThrow(/immutable/i)
      expect(() => db.prepare(`DELETE FROM auth_audit_logs WHERE id = ?`).run(id)).toThrow(
        /immutable/i
      )
    } finally {
      db.close()
    }
  })

  it('Issue A: rolls back Owner and recovery code atomically when bootstrap audit insertion fails', () => {
    const db = makeFreshV6Db()
    try {
      db.exec(`
        CREATE TRIGGER trg_fail_setup_audit
        BEFORE INSERT ON auth_audit_logs
        WHEN NEW.event_type = 'auth.setup.completed'
        BEGIN
          SELECT RAISE(ABORT, 'SIMULATED_AUDIT_FAILURE');
        END;
      `)

      expect(() =>
        bootstrapFirstOwner(db, {
          displayName: 'Fahad Ali',
          username: 'owner',
          password: 'StrongOwnerPassword!2026',
          confirmPassword: 'StrongOwnerPassword!2026'
        })
      ).toThrow(/SIMULATED_AUDIT_FAILURE/)

      expect(db.prepare('SELECT COUNT(*) AS cnt FROM users').get()).toEqual({ cnt: 0 })
      expect(db.prepare('SELECT COUNT(*) AS cnt FROM owner_recovery_codes').get()).toEqual({ cnt: 0 })
      expect(
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.setup.completed'`)
          .get()
      ).toEqual({ cnt: 0 })

      // After fault clears, valid bootstrap succeeds cleanly
      db.exec('DROP TRIGGER trg_fail_setup_audit;')
      const res = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })
      expect(res.owner.username).toBe('owner')
      expect(
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.setup.completed'`)
          .get()
      ).toEqual({ cnt: 1 })
    } finally {
      db.close()
    }
  })

  it('Issue B: rolls back recovery code rotation atomically when audit insertion fails', () => {
    const db = makeFreshV6Db()
    try {
      const { owner, recoveryCode: initialCode } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      db.exec(`
        CREATE TRIGGER trg_fail_rotate_audit
        BEFORE INSERT ON auth_audit_logs
        WHEN NEW.event_type = 'auth.recovery.regenerated'
        BEGIN
          SELECT RAISE(ABORT, 'SIMULATED_ROTATE_AUDIT_FAILURE');
        END;
      `)

      expect(() =>
        rotateOwnerRecoveryCode(db, {
          ownerUserId: owner.id,
          currentPassword: 'StrongOwnerPassword!2026'
        })
      ).toThrow(/SIMULATED_ROTATE_AUDIT_FAILURE/)

      // Old code remains valid; no new code; no success audit row
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: initialCode })).toBe(true)
      expect(db.prepare('SELECT COUNT(*) AS cnt FROM owner_recovery_codes').get()).toEqual({ cnt: 1 })
      expect(
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.recovery.regenerated'`
          )
          .get()
      ).toEqual({ cnt: 0 })

      // After fault clears, rotation succeeds normally
      db.exec('DROP TRIGGER trg_fail_rotate_audit;')
      const rotated = rotateOwnerRecoveryCode(db, {
        ownerUserId: owner.id,
        currentPassword: 'StrongOwnerPassword!2026'
      })
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: initialCode })).toBe(false)
      expect(verifyOwnerRecoveryCode(db, owner.id, { recoveryCode: rotated.recoveryCode })).toBe(true)
      expect(
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.recovery.regenerated'`
          )
          .get()
      ).toEqual({ cnt: 1 })
    } finally {
      db.close()
    }
  })

  it('Issue C: resets failed-attempt cycle after 15-minute lockout expires', () => {
    const db = makeFreshV6Db()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      const t0 = Date.parse('2026-12-21T12:00:00.000Z')
      // 5 failures trigger lockout
      for (let i = 1; i <= 5; i++) {
        try {
          verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!1' }, t0 + i * 1000)
        } catch (err) {
          if (i === 5) expect((err as AuthServiceError).code).toBe('ACCOUNT_LOCKED')
        }
      }

      // Active lockout blocks even valid password
      try {
        verifyLoginCredentials(
          db,
          { username: 'owner', password: 'StrongOwnerPassword!2026' },
          t0 + 60_000
        )
        expect.fail('Active lockout must block login')
      } catch (err) {
        expect((err as AuthServiceError).code).toBe('ACCOUNT_LOCKED')
      }

      // After 15 minutes expire, wrong password counts as attempt 1 of a fresh cycle
      const afterExpiry = t0 + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000 + 10_000
      try {
        verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!2' }, afterExpiry)
        expect.fail('Should reject wrong password')
      } catch (err) {
        expect((err as AuthServiceError).code).toBe('INVALID_CREDENTIALS')
      }
      expect(findUserById(db, owner.id)?.failedLoginAttempts).toBe(1)
      expect(findUserById(db, owner.id)?.lockedUntilUtc).toBeNull()

      // 3 further wrong attempts (2, 3, 4) do not lock prematurely
      for (let i = 2; i <= 4; i++) {
        try {
          verifyLoginCredentials(
            db,
            { username: 'owner', password: 'WrongPassword!2' },
            afterExpiry + i * 1000
          )
          expect.fail('Should reject wrong password')
        } catch (err) {
          expect((err as AuthServiceError).code).toBe('INVALID_CREDENTIALS')
        }
      }
      expect(findUserById(db, owner.id)?.failedLoginAttempts).toBe(4)

      // 5th new-cycle failure triggers a new 15-minute lockout
      try {
        verifyLoginCredentials(
          db,
          { username: 'owner', password: 'WrongPassword!2' },
          afterExpiry + 5000
        )
        expect.fail('5th new-cycle failure must lock')
      } catch (err) {
        expect((err as AuthServiceError).code).toBe('ACCOUNT_LOCKED')
      }

      // Successful login after 2nd expiry resets counter
      const afterSecondExpiry =
        afterExpiry + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000 + 15_000
      verifyLoginCredentials(
        db,
        { username: 'owner', password: 'StrongOwnerPassword!2026' },
        afterSecondExpiry
      )
      expect(findUserById(db, owner.id)?.failedLoginAttempts).toBe(0)
      expect(findUserById(db, owner.id)?.lockedUntilUtc).toBeNull()
    } finally {
      db.close()
    }
  })

  it('rejects oversized, wrong-length salt/key, and excessive-parameter stored hashes', () => {
    const validSalt32 = 'a'.repeat(32)
    const validKey128 = 'b'.repeat(128)
    // Oversized string
    expect(verifyPassword('SomePassword!123', 'scrypt$32768$8$1$' + 'a'.repeat(300) + '$' + validKey128)).toBe(false)
    // Wrong salt length (not 32 hex chars)
    expect(verifyPassword('SomePassword!123', 'scrypt$32768$8$1$' + 'a'.repeat(34) + '$' + validKey128)).toBe(false)
    expect(verifyPassword('SomePassword!123', 'scrypt$32768$8$1$' + 'a'.repeat(30) + '$' + validKey128)).toBe(false)
    // Wrong derived-key length (not 128 hex chars)
    expect(verifyPassword('SomePassword!123', 'scrypt$32768$8$1$' + validSalt32 + '$' + 'b'.repeat(64))).toBe(false)
    expect(verifyPassword('SomePassword!123', 'scrypt$32768$8$1$' + validSalt32 + '$' + 'b'.repeat(130))).toBe(false)
    // Unsupported excessive r / p parameters
    expect(verifyPassword('SomePassword!123', 'scrypt$65536$16$4$' + validSalt32 + '$' + validKey128)).toBe(false)
    expect(verifyPassword('SomePassword!123', 'scrypt$131072$8$1$' + validSalt32 + '$' + validKey128)).toBe(false)
    // Compatible older N=16384 format still verifies
    const { scryptSync } = require('crypto') as typeof import('crypto')
    const legacySalt = Buffer.from(validSalt32, 'hex')
    const legacyDerived = scryptSync('LegacyPass!2025', legacySalt, 64, {
      N: 16384,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024
    })
    const legacyHash = `scrypt$16384$8$1$${validSalt32}$${legacyDerived.toString('hex')}`
    expect(verifyPassword('LegacyPass!2025', legacyHash)).toBe(true)
    expect(verifyPassword('WrongLegacy!2025', legacyHash)).toBe(false)
  })

  it('Login fault-injection Test 1: failed login rolls back attempt count when audit INSERT fails', () => {
    const db = makeFreshV6Db()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      db.exec(`
        CREATE TRIGGER trg_fail_login_failure_audit
        BEFORE INSERT ON auth_audit_logs
        WHEN NEW.event_type = 'auth.login.failure'
        BEGIN
          SELECT RAISE(ABORT, 'SIMULATED_LOGIN_FAILURE_AUDIT_ERROR');
        END;
      `)

      const before = findUserById(db, owner.id)!
      expect(before.failedLoginAttempts).toBe(0)
      expect(before.lockedUntilUtc).toBeNull()

      expect(() =>
        verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!1' })
      ).toThrow(/SIMULATED_LOGIN_FAILURE_AUDIT_ERROR/)

      const after = findUserById(db, owner.id)!
      expect(after.failedLoginAttempts).toBe(0)
      expect(after.lockedUntilUtc).toBeNull()
      expect(
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.login.failure'`)
          .get()
      ).toEqual({ cnt: 0 })
    } finally {
      db.close()
    }
  })

  it('Login fault-injection Test 2: successful login rolls back last_login_at and counter when audit INSERT fails', () => {
    const db = makeFreshV6Db()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      // Seed 2 failed attempts first
      const t0 = Date.parse('2026-12-21T12:00:00.000Z')
      for (let i = 1; i <= 2; i++) {
        try {
          verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!1' }, t0 + i * 1000)
        } catch {
          // expected
        }
      }
      const before = findUserById(db, owner.id)!
      expect(before.failedLoginAttempts).toBe(2)
      expect(before.lastLoginAt).toBeNull()

      db.exec(`
        CREATE TRIGGER trg_fail_login_success_audit
        BEFORE INSERT ON auth_audit_logs
        WHEN NEW.event_type = 'auth.login.success'
        BEGIN
          SELECT RAISE(ABORT, 'SIMULATED_LOGIN_SUCCESS_AUDIT_ERROR');
        END;
      `)

      expect(() =>
        verifyLoginCredentials(
          db,
          { username: 'owner', password: 'StrongOwnerPassword!2026' },
          t0 + 5000
        )
      ).toThrow(/SIMULATED_LOGIN_SUCCESS_AUDIT_ERROR/)

      const after = findUserById(db, owner.id)!
      expect(after.failedLoginAttempts).toBe(2)
      expect(after.lastLoginAt).toBeNull()
      expect(
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.login.success'`)
          .get()
      ).toEqual({ cnt: 0 })
    } finally {
      db.close()
    }
  })

  it('Login fault-injection Test 3: expired lockout preserves old count & timestamp if new attempt audit fails', () => {
    const db = makeFreshV6Db()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      const t0 = Date.parse('2026-12-21T12:00:00.000Z')
      for (let i = 1; i <= 5; i++) {
        try {
          verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!1' }, t0 + i * 1000)
        } catch {
          // expected
        }
      }
      const before = findUserById(db, owner.id)!
      expect(before.failedLoginAttempts).toBe(5)
      expect(before.lockedUntilUtc).not.toBeNull()

      db.exec(`
        CREATE TRIGGER trg_fail_expired_audit
        BEFORE INSERT ON auth_audit_logs
        WHEN NEW.event_type = 'auth.login.failure'
        BEGIN
          SELECT RAISE(ABORT, 'SIMULATED_EXPIRED_LOCK_AUDIT_ERROR');
        END;
      `)

      const afterExpiry = t0 + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000 + 20_000
      expect(() =>
        verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!2' }, afterExpiry)
      ).toThrow(/SIMULATED_EXPIRED_LOCK_AUDIT_ERROR/)

      // Previous DB state completely intact (old count 5 + old locked_until_utc)
      const after = findUserById(db, owner.id)!
      expect(after.failedLoginAttempts).toBe(5)
      expect(after.lockedUntilUtc).toBe(before.lockedUntilUtc)
    } finally {
      db.close()
    }
  })

  it('Login fault-injection Test 4: 5th failed attempt rolls back counter and new lockout when auth.login.locked audit fails', () => {
    const db = makeFreshV6Db()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      const t0 = Date.parse('2026-12-21T12:00:00.000Z')
      for (let i = 1; i <= 4; i++) {
        try {
          verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!1' }, t0 + i * 1000)
        } catch {
          // expected
        }
      }
      const before = findUserById(db, owner.id)!
      expect(before.failedLoginAttempts).toBe(4)
      expect(before.lockedUntilUtc).toBeNull()

      db.exec(`
        CREATE TRIGGER trg_fail_lock_audit
        BEFORE INSERT ON auth_audit_logs
        WHEN NEW.event_type = 'auth.login.locked'
        BEGIN
          SELECT RAISE(ABORT, 'SIMULATED_LOCK_AUDIT_ERROR');
        END;
      `)

      expect(() =>
        verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!1' }, t0 + 5000)
      ).toThrow(/SIMULATED_LOCK_AUDIT_ERROR/)

      const after = findUserById(db, owner.id)!
      expect(after.failedLoginAttempts).toBe(4)
      expect(after.lockedUntilUtc).toBeNull()
      expect(
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.login.locked'`)
          .get()
      ).toEqual({ cnt: 0 })

      // Once trigger removed, 5th failure commits counter=5, locked_until_utc, AND auth.login.locked together
      db.exec('DROP TRIGGER trg_fail_lock_audit;')
      try {
        verifyLoginCredentials(db, { username: 'owner', password: 'WrongPassword!1' }, t0 + 6000)
        expect.fail('5th failure must lock')
      } catch (err) {
        expect((err as AuthServiceError).code).toBe('ACCOUNT_LOCKED')
      }
      const locked = findUserById(db, owner.id)!
      expect(locked.failedLoginAttempts).toBe(5)
      expect(locked.lockedUntilUtc).not.toBeNull()
      expect(
        db
          .prepare(`SELECT COUNT(*) AS cnt FROM auth_audit_logs WHERE event_type='auth.login.locked'`)
          .get()
      ).toEqual({ cnt: 1 })
    } finally {
      db.close()
    }
  })

  it('Decision B: disabled account with active OR expired lockout always returns generic INVALID_CREDENTIALS without state mutation', () => {
    const db = makeFreshV6Db()
    try {
      const { owner } = bootstrapFirstOwner(db, {
        displayName: 'Fahad Ali',
        username: 'owner',
        password: 'StrongOwnerPassword!2026',
        confirmPassword: 'StrongOwnerPassword!2026'
      })

      const salesman = insertSalesmanUser(db, {
        displayName: 'Disabled Salesman',
        username: 'disabled.locked',
        passwordHash: hashPassword('SalesPass!2026'),
        createdByUserId: owner.id
      })

      // Trigger active 15-minute lockout on salesman, then deactivate account
      const t0 = Date.parse('2026-12-21T12:00:00.000Z')
      for (let i = 1; i <= 5; i++) {
        try {
          verifyLoginCredentials(
            db,
            { username: 'disabled.locked', password: 'WrongPassword!1' },
            t0 + i * 1000
          )
        } catch {
          // expected
        }
      }
      updateUserActiveStatus(db, salesman.id, false)

      const before = findUserById(db, salesman.id)!
      expect(before.isActive).toBe(false)
      expect(before.failedLoginAttempts).toBe(5)
      expect(before.lockedUntilUtc).not.toBeNull()
      expect(before.lastLoginAt).toBeNull()

      // A. Disabled + ACTIVE lockout -> INVALID_CREDENTIALS (NOT ACCOUNT_LOCKED)
      try {
        verifyLoginCredentials(
          db,
          { username: 'disabled.locked', password: 'SalesPass!2026' },
          t0 + 60_000
        )
        expect.fail('Disabled account must return generic INVALID_CREDENTIALS')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthServiceError)
        expect((err as AuthServiceError).code).toBe('INVALID_CREDENTIALS')
        expect((err as AuthServiceError).message).toBe('Invalid username or password. Please try again.')
      }

      // B. Disabled + EXPIRED lockout -> same generic INVALID_CREDENTIALS
      const afterExpiry = t0 + AUTH_POLICY.LOCKOUT_DURATION_MINUTES * 60_000 + 30_000
      try {
        verifyLoginCredentials(
          db,
          { username: 'disabled.locked', password: 'SalesPass!2026' },
          afterExpiry
        )
        expect.fail('Disabled account must return generic INVALID_CREDENTIALS')
      } catch (err) {
        expect(err).toBeInstanceOf(AuthServiceError)
        expect((err as AuthServiceError).code).toBe('INVALID_CREDENTIALS')
        expect((err as AuthServiceError).message).toBe('Invalid username or password. Please try again.')
      }

      // C. State untouched across both attempts
      const after = findUserById(db, salesman.id)!
      expect(after.failedLoginAttempts).toBe(before.failedLoginAttempts)
      expect(after.lockedUntilUtc).toBe(before.lockedUntilUtc)
      expect(after.lastLoginAt).toBeNull()

      // D. Audit log records two auth.login.failure events with reason=account_disabled
      const auditRows = db
        .prepare(
          `SELECT event_type, outcome, details_json FROM auth_audit_logs
           WHERE target_id = ? AND json_extract(details_json, '$.reason') = 'account_disabled'`
        )
        .all(salesman.id) as Array<{ event_type: string; outcome: string; details_json: string }>
      expect(auditRows).toHaveLength(2)
      expect(auditRows.every((r) => r.event_type === 'auth.login.failure' && r.outcome === 'failure')).toBe(true)
    } finally {
      db.close()
    }
  })
})
