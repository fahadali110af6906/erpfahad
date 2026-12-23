import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  approveClearanceRecord,
  createClearanceDraft,
  getClearanceReportSummary,
  reverseClearanceRecord
} from '../src/main/database/clearanceRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { createFactory } from '../src/main/database/purchaseRepository'
import { listLocations, postOpeningStock } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'
import { computeFactoryRecoveryPaisa } from '../src/shared/clearance'

const OWNER = { userId: 'owner-p17', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p17', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 17 — Clearance Management', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p17-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p17', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p17', SALESMAN.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('enforces 6/12 packing, max(0, cost-sale) recovery floor, duplicate block, stock/ledger effects, reversal & RBAC', () => {
    const { db, dir } = setup()

    // Pure recovery formula check (zero floor!)
    expect(computeFactoryRecoveryPaisa(100000, 70000)).toBe(30000)
    expect(computeFactoryRecoveryPaisa(100000, 120000)).toBe(0)

    const factory = createFactory(db, {
      code: 'FAC-17',
      name: 'Clearance Factory',
      contactPerson: '',
      phone: '03005551112',
      city: 'Lahore',
      address: '',
      notes: ''
    })
    const design = createDesign(
      db,
      {
        articleCode: 'CLR-D1',
        name: 'Old Season Sandal',
        description: '',
        status: 'active',
        perPairPrice: 1200,
        colors: [{ colorName: 'Tan', hexCode: '#92400E' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const whId = listLocations(db).find((l) => l.code === 'WAREHOUSE')!.id
    postOpeningStock(db, {
      referenceNo: 'OPN-P17',
      transactionDate: '2026-04-01',
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: whId,
      packingType: '6-pair',
      packetCount: 5,
      notes: ''
    })

    // Case 1: Sale below cost (cost 1000, clearance 700) x 2 packets (12 pairs) -> recovery = 3600 PKR
    const draft1 = createClearanceDraft(db, {
      factoryId: factory.id,
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: whId,
      packingType: '6-pair',
      packetCount: 2,
      originalCostPerPairPkr: 1000,
      clearancePricePerPairPkr: 700,
      clearanceDate: '2026-04-05',
      referenceNo: 'CLR-INV-01',
      reason: 'End of season',
      notes: ''
    })
    expect(draft1.totalPairs).toBe(12)
    expect(draft1.factoryRecoveryPaisa).toBe(360000)

    // Duplicate reference blocked
    expect(() =>
      createClearanceDraft(db, {
        factoryId: factory.id,
        designId: design.id,
        colorId: design.colors[0].id,
        locationId: whId,
        packingType: '6-pair',
        packetCount: 1,
        originalCostPerPairPkr: 1000,
        clearancePricePerPairPkr: 700,
        clearanceDate: '2026-04-05',
        referenceNo: 'CLR-INV-01',
        reason: 'Dup',
        notes: ''
      })
    ).toThrow()

    const approved1 = approveClearanceRecord(db, draft1.id)
    expect(approved1.status).toBe('approved')
    expect(approved1.stockTxId).toBeTruthy()
    expect(approved1.factoryLedgerEntryId).toBeTruthy()

    // Duplicate approval blocked
    expect(() => approveClearanceRecord(db, draft1.id)).toThrow(/Only draft/i)

    // Case 2: Sale ABOVE cost (cost 1000, clearance 1100) -> recovery = 0 (NO factory deduction!)
    const draft2 = createClearanceDraft(db, {
      factoryId: factory.id,
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: whId,
      packingType: '6-pair',
      packetCount: 1,
      originalCostPerPairPkr: 1000,
      clearancePricePerPairPkr: 1100,
      clearanceDate: '2026-04-06',
      referenceNo: 'CLR-INV-02',
      reason: 'Premium clearance',
      notes: ''
    })
    const approved2 = approveClearanceRecord(db, draft2.id)
    expect(approved2.factoryRecoveryPaisa).toBe(0)
    expect(approved2.factoryLedgerEntryId).toBeNull()

    // Summary report
    const sum = getClearanceReportSummary(db)
    expect(sum.totalRecords).toBe(2)
    expect(sum.totalPairs).toBe(18)
    expect(sum.totalFactoryRecoveryPaisa).toBe(360000)

    // Reverse case 1 -> restores stock + credits factory ledger
    const reversed = reverseClearanceRecord(db, {
      clearanceId: approved1.id,
      reason: 'Cancelled clearance invoice'
    })
    expect(reversed.status).toBe('reversed')
    expect(reversed.reversalStockTxId).toBeTruthy()
    expect(reversed.reversalLedgerEntryId).toBeTruthy()

    // Stock balance should be 30 - 12 - 6 + 12 = 24 pairs
    const bal = db
      .prepare(`SELECT COALESCE(SUM(delta_pairs), 0) AS bal FROM stock_transaction_lines`)
      .get() as { bal: number }
    expect(bal.bal).toBe(24)

    // RBAC
    setSessionUserForTesting(SALESMAN, { permissions: ['clearance.view'] })
    expect(() => approveClearanceRecord(db, approved2.id)).toThrow(/Owner/i)

    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
