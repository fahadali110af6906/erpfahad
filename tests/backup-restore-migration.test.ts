import { afterEach, describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  closeDatabase,
  createDatabaseBackup,
  initDatabase,
  restoreDatabaseFromBackup,
  runMigrations
} from '../src/main/database/db'
import {
  confirmPurchase,
  createFactory,
  createPurchaseDraft,
  getPurchaseById,
  listFactories,
  receiveInwardBatch
} from '../src/main/database/purchaseRepository'
import {
  listLocations,
  postOpeningStock,
  reconcileStockBalances
} from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-local', userName: 'Admin - AF Shoes (Owner)', userRole: 'owner' as const }

const TABLES_TO_COMPARE = [
  'product_designs',
  'product_colors',
  'packing_configurations',
  'packing_size_configurations',
  'product_pricing',
  'stock_locations',
  'stock_balances',
  'stock_transactions',
  'stock_transaction_lines',
  'factories',
  'purchases',
  'purchase_lines',
  'purchase_line_size_quantities',
  'inward_batches',
  'inward_batch_lines',
  'inward_batch_size_quantities'
]

function snapshotCounts(db: Database.Database): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of TABLES_TO_COMPARE) {
    out[t] = (db.prepare(`SELECT COUNT(*) as c FROM ${t}`).get() as { c: number }).c
  }
  return out
}

describe('Phase 07 — Hardened Backup Restore Drill & Real Migration Runner Safety', () => {
  const dirs: string[] = []

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  function seedPopulatedDb(tempDir: string) {
    setSessionUserForTesting(OWNER)
    const db = initDatabase(tempDir)
    const dbPath = join(tempDir, 'af-shoes-erp.db')

    const d = createDesign(
      db,
      {
        articleCode: 'AF-BAK-01',
        name: 'Backup Drill Heel',
        description: 'End-to-end restore verification',
        status: 'active',
        perPairPrice: 1300,
        colors: [
          { colorName: 'Red', hexCode: '#DC2626' },
          { colorName: 'Black', hexCode: '#1F2937' }
        ],
        packings: [
          createDefaultPackingConfig('6-pair', true),
          createDefaultPackingConfig('12-pair', true)
        ],
        removeImage: false
      },
      tempDir
    )

    const whId = listLocations(db).find((l) => l.code === 'WAREHOUSE')!.id
    postOpeningStock(db, {
      referenceNo: 'OPN-BAK-1',
      transactionDate: '2026-12-20',
      designId: d.id,
      colorId: d.colors[0].id,
      locationId: whId,
      packingType: '12-pair',
      packetCount: 3,
      notes: 'Backup drill opening'
    })

    const fac = createFactory(db, {
      code: 'FAC-BAK',
      name: 'Backup Factory Works',
      contactPerson: 'Bilal',
      phone: '03005554443',
      address: 'Lahore',
      notes: '',
      status: 'active'
    })

    const pur = createPurchaseDraft(db, {
      purchaseNo: 'PUR-BAK-01',
      factoryId: fac.id,
      purchaseDate: '2026-12-20',
      expectedDeliveryDate: '',
      reference: 'MEMO-BAK',
      notes: '',
      lines: [
        { designId: d.id, colorId: d.colors[1].id, packingType: '6-pair', packetCount: 4, perPairRate: 800 }
      ]
    })
    confirmPurchase(db, pur.id)
    receiveInwardBatch(db, {
      batchNo: 'INW-BAK-01',
      idempotencyKey: 'k-inw-bak-01',
      purchaseId: pur.id,
      receivingDate: '2026-12-20',
      locationId: whId,
      notes: 'Drill batch',
      lines: [{ purchaseLineId: pur.lines[0].id, packetCount: 2 }]
    })

    return { db, dbPath, pur }
  }

  it('creates real backup, simulates corrupted DB + stale WAL/SHM, restores cleanly, keeps safety backup & reconciles 100%', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-backup-drill-'))
    dirs.push(tempDir)
    const { db, dbPath, pur } = seedPopulatedDb(tempDir)

    const beforeCounts = snapshotCounts(db)
    const backupPath = createDatabaseBackup(db, dbPath, 'drill')
    expect(backupPath).toBeTruthy()

    closeDatabase()
    writeFileSync(dbPath, 'CORRUPTED_DATABASE_BYTES_SIMULATION')
    writeFileSync(`${dbPath}-wal`, 'STALE_WAL_BYTES')
    writeFileSync(`${dbPath}-shm`, 'STALE_SHM_BYTES')

    const result = restoreDatabaseFromBackup(backupPath!, tempDir)
    expect(result.integrity).toBe('ok')
    expect(result.fkIssues).toHaveLength(0)
    expect(result.safetyBackupPath).toBeTruthy()
    expect(existsSync(result.safetyBackupPath!)).toBe(true)

    const restoredDb = initDatabase(tempDir)
    expect(snapshotCounts(restoredDb)).toEqual(beforeCounts)

    const recon = reconcileStockBalances(restoredDb)
    expect(recon.isBalanced).toBe(true)
    expect(recon.discrepancies).toHaveLength(0)

    const restoredPurchase = getPurchaseById(restoredDb, pur.id)
    expect(restoredPurchase?.purchaseNo).toBe('PUR-BAK-01')
    expect(restoredPurchase?.totalReceivedPairs).toBe(12)
    expect(restoredPurchase?.totalPendingPairs).toBe(12)
    expect(restoredPurchase?.status).toBe('partially_received')
  })

  it('rejects corrupted backup AND preserves existing populated target database untouched', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-bad-bak-'))
    dirs.push(tempDir)
    const { db } = seedPopulatedDb(tempDir)
    const beforeCounts = snapshotCounts(db)

    const badBak = join(tempDir, 'corrupt.bak')
    writeFileSync(badBak, 'NOT_A_VALID_SQLITE_FILE')
    expect(() => restoreDatabaseFromBackup(badBak, tempDir)).toThrow()

    // Original populated target DB remains untouched and balanced
    expect(snapshotCounts(db)).toEqual(beforeCounts)
    expect(reconcileStockBalances(db).isBalanced).toBe(true)
  })

  it('preserves existing target database on simulated staging-copy failure', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-stage-fail-'))
    dirs.push(tempDir)
    const { db, dbPath } = seedPopulatedDb(tempDir)
    const backupPath = createDatabaseBackup(db, dbPath, 'stage')!

    expect(() =>
      restoreDatabaseFromBackup(backupPath, tempDir, {
        afterStageCopy: () => {
          throw new Error('SIMULATED_STAGE_FAILURE')
        }
      })
    ).toThrow('SIMULATED_STAGE_FAILURE')

    expect(listFactories(db)).toHaveLength(1)
    expect(reconcileStockBalances(db).isBalanced).toBe(true)
  })

  it('preserves existing target database on simulated replacement failure', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-replace-fail-'))
    dirs.push(tempDir)
    const { db, dbPath } = seedPopulatedDb(tempDir)
    const backupPath = createDatabaseBackup(db, dbPath, 'replace')!

    expect(() =>
      restoreDatabaseFromBackup(backupPath, tempDir, {
        beforeReplace: () => {
          throw new Error('SIMULATED_REPLACE_FAILURE')
        }
      })
    ).toThrow('SIMULATED_REPLACE_FAILURE')

    const reopened = initDatabase(tempDir)
    expect(listFactories(reopened)).toHaveLength(1)
    expect(reconcileStockBalances(reopened).isBalanced).toBe(true)
  })

  it('rolls back to previous target database on simulated reopen failure and keeps safety backup', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-reopen-fail-'))
    dirs.push(tempDir)
    const { db, dbPath } = seedPopulatedDb(tempDir)
    const backupPath = createDatabaseBackup(db, dbPath, 'reopen')!

    // Mutate target slightly after backup so we can prove rollback restored the *pre-restore* target
    createFactory(db, {
      code: 'FAC-NEW',
      name: 'Post Backup Factory',
      contactPerson: '',
      phone: '03007778889',
      address: '',
      notes: '',
      status: 'active'
    })

    expect(() =>
      restoreDatabaseFromBackup(backupPath, tempDir, {
        afterReplaceBeforeReopen: () => {
          throw new Error('SIMULATED_REOPEN_FAILURE')
        }
      })
    ).toThrow('SIMULATED_REOPEN_FAILURE')

    const recovered = initDatabase(tempDir)
    const factoryCodes = listFactories(recovered).map((f) => f.code)
    expect(factoryCodes).toContain('FAC-BAK')
    expect(factoryCodes).toContain('FAC-NEW')
    expect(reconcileStockBalances(recovered).isBalanced).toBe(true)
  })

  it('executes the real runMigrations() runner, rolls back injected failure, and restores foreign_keys=ON', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-real-mig-fail-'))
    dirs.push(tempDir)
    const db = initDatabase(tempDir)
    const dbPath = join(tempDir, 'af-shoes-erp.db')

    createFactory(db, {
      code: 'FAC-MIG-SAFE',
      name: 'Migration Safe Factory',
      contactPerson: '',
      phone: '03001119999',
      address: '',
      notes: '',
      status: 'active'
    })

    const failingMigrations = [
      {
        version: 99,
        name: 'simulated_failing_migration',
        sql: `
          CREATE TABLE temp_should_rollback (id INTEGER PRIMARY KEY);
          INSERT INTO temp_should_rollback VALUES (1);
          THIS IS INTENTIONALLY INVALID SQL TO FORCE ROLLBACK;
        `
      }
    ]

    expect(() => runMigrations(db, dbPath, failingMigrations)).toThrow()

    // Partial table rolled back, migration version NOT recorded
    const tempExists = db
      .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='temp_should_rollback'")
      .get() as { c: number }
    const v99Exists = db
      .prepare('SELECT COUNT(*) as c FROM schema_migrations WHERE version = 99')
      .get() as { c: number }
    expect(tempExists.c).toBe(0)
    expect(v99Exists.c).toBe(0)

    // Existing data, foreign_keys state, integrity_check, and foreign_key_check all intact
    expect(listFactories(db).some((f) => f.code === 'FAC-MIG-SAFE')).toBe(true)
    const fkOn = (db.pragma('foreign_keys') as Array<{ foreign_keys: number }>)[0].foreign_keys
    expect(fkOn).toBe(1)
    expect((db.pragma('integrity_check') as Array<{ integrity_check: string }>)[0].integrity_check).toBe('ok')
    expect(db.pragma('foreign_key_check') as unknown[]).toHaveLength(0)
  })

  it('exercises the actual v4 foreign_keys OFF/ON rebuild branch, rolls back partial failure, and restores foreign_keys=1', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-v4-fk-rollback-'))
    dirs.push(tempDir)
    const rawDbPath = join(tempDir, 'af-shoes-erp.db')
    const rawDb = new Database(rawDbPath)

    try {
      rawDb.pragma('journal_mode = WAL')
      rawDb.pragma('foreign_keys = ON')
      const fkBefore = (rawDb.pragma('foreign_keys') as Array<{ foreign_keys: number }>)[0].foreign_keys
      expect(fkBefore).toBe(1)

      // Minimal v1-v3 baseline tables so version 4 enters the real rebuildsStockTx (version === 4) branch
      rawDb.exec(`
        CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
        INSERT INTO schema_migrations VALUES
          (1, 'create_product_catalog_schema', '2026-12-19'),
          (2, 'create_stock_inventory_schema', '2026-12-20'),
          (3, 'create_factory_purchase_schema', '2026-12-20');
        CREATE TABLE stock_locations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          location_type TEXT NOT NULL CHECK (location_type IN ('shop', 'warehouse')),
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
        INSERT INTO stock_locations (code, name, location_type, is_active, created_at)
          VALUES ('EXISTING', 'Existing Location', 'warehouse', 1, '2026-12-20');
      `)

      const failingV4 = [
        {
          version: 4,
          name: 'simulated_failing_v4_rebuild',
          sql: `
            CREATE TABLE temp_v4_partial (id INTEGER PRIMARY KEY, note TEXT NOT NULL);
            INSERT INTO temp_v4_partial (id, note) VALUES (1, 'must roll back');
            INSERT INTO stock_locations (code, name, location_type, is_active, created_at)
              VALUES ('SHOULD_ROLLBACK', 'Temp', 'shop', 1, '2026-12-20');
            THIS IS INTENTIONALLY INVALID SQL INSIDE V4 REBUILD;
          `
        }
      ]

      expect(() => runMigrations(rawDb, rawDbPath, failingV4)).toThrow()

      // Partial table and insert rolled back; version 4 NOT recorded
      const partialTable = rawDb
        .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='temp_v4_partial'")
        .get() as { c: number }
      const rolledBackRow = rawDb
        .prepare("SELECT COUNT(*) as c FROM stock_locations WHERE code='SHOULD_ROLLBACK'")
        .get() as { c: number }
      const v4Recorded = rawDb
        .prepare('SELECT COUNT(*) as c FROM schema_migrations WHERE version = 4')
        .get() as { c: number }
      const existingRow = rawDb
        .prepare("SELECT COUNT(*) as c FROM stock_locations WHERE code='EXISTING'")
        .get() as { c: number }

      expect(partialTable.c).toBe(0)
      expect(rolledBackRow.c).toBe(0)
      expect(v4Recorded.c).toBe(0)
      expect(existingRow.c).toBe(1)

      // foreign_keys MUST be restored to 1, integrity_check == ok, foreign_key_check == []
      const fkAfter = (rawDb.pragma('foreign_keys') as Array<{ foreign_keys: number }>)[0].foreign_keys
      expect(fkAfter).toBe(1)
      expect((rawDb.pragma('integrity_check') as Array<{ integrity_check: string }>)[0].integrity_check).toBe('ok')
      expect(rawDb.pragma('foreign_key_check') as unknown[]).toHaveLength(0)
    } finally {
      rawDb.close()
    }
  })
})
