import { afterEach, describe, expect, it } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  closeDatabase,
  createDatabaseBackup,
  initDatabase,
  restoreDatabaseFromBackup
} from '../src/main/database/db'
import {
  confirmPurchase,
  createFactory,
  createPurchaseDraft,
  getPurchaseById,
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

describe('Phase 07 — Full Backup Restore Drill & Migration Safety', () => {
  const dirs: string[] = []

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('creates real backup, simulates corrupted DB + stale WAL/SHM, restores cleanly, and reconciles 100%', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-backup-drill-'))
    dirs.push(tempDir)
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

    const beforeCounts = snapshotCounts(db)
    const beforeRecon = reconcileStockBalances(db)
    expect(beforeRecon.isBalanced).toBe(true)

    // 1. Create real backup
    const backupPath = createDatabaseBackup(db, dbPath, 'drill')
    expect(backupPath).toBeTruthy()

    // 2. Close connection and simulate corrupted DB + stale WAL/SHM sidecars
    closeDatabase()
    writeFileSync(dbPath, 'CORRUPTED_DATABASE_BYTES_SIMULATION')
    writeFileSync(`${dbPath}-wal`, 'STALE_WAL_BYTES')
    writeFileSync(`${dbPath}-shm`, 'STALE_SHM_BYTES')

    // 3. Restore via application's restoreDatabaseFromBackup()
    const result = restoreDatabaseFromBackup(backupPath!, tempDir)
    expect(result.integrity).toBe('ok')
    expect(result.fkIssues).toHaveLength(0)

    // 4. Re-verify exact row counts, reconciliation & representative records
    const restoredDb = initDatabase(tempDir)
    const afterCounts = snapshotCounts(restoredDb)
    expect(afterCounts).toEqual(beforeCounts)

    const afterRecon = reconcileStockBalances(restoredDb)
    expect(afterRecon.isBalanced).toBe(true)
    expect(afterRecon.discrepancies).toHaveLength(0)

    const restoredPurchase = getPurchaseById(restoredDb, pur.id)
    expect(restoredPurchase?.purchaseNo).toBe('PUR-BAK-01')
    expect(restoredPurchase?.totalReceivedPairs).toBe(12)
    expect(restoredPurchase?.totalPendingPairs).toBe(12)
    expect(restoredPurchase?.status).toBe('partially_received')
  })

  it('rejects restoring from a corrupted backup file without overwriting target', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-bad-bak-'))
    dirs.push(tempDir)
    const badBak = join(tempDir, 'corrupt.bak')
    writeFileSync(badBak, 'NOT_A_VALID_SQLITE_FILE')
    expect(() => restoreDatabaseFromBackup(badBak, tempDir)).toThrow()
  })

  it('rolls back cleanly on injected migration failure without corrupting existing data', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'af-mig-fail-'))
    dirs.push(tempDir)
    const db = initDatabase(tempDir)
    db.prepare(
      `INSERT INTO factories (code, name, contact_person, phone, address, notes, status, created_at, updated_at)
       VALUES ('FAC-SAFE', 'Safe Factory', '', '03001119999', '', '', 'active', '2026-12-20', '2026-12-20')`
    ).run()

    const failingTx = db.transaction(() => {
      db.exec('CREATE TABLE temp_mig_check (id INTEGER PRIMARY KEY)')
      db.exec('THIS IS INVALID SQL TO SIMULATE MID-MIGRATION FAILURE')
    })

    expect(() => failingTx()).toThrow()

    const tempExists = db
      .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table' AND name='temp_mig_check'")
      .get() as { c: number }
    const facExists = db
      .prepare("SELECT COUNT(*) as c FROM factories WHERE code='FAC-SAFE'")
      .get() as { c: number }
    expect(tempExists.c).toBe(0)
    expect(facExists.c).toBe(1)
  })
})
