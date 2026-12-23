import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { createFactory } from '../src/main/database/purchaseRepository'
import {
  createMaterialCategory,
  createMaterialSupplier,
  createRawMaterial,
  getFactoryMaterialStatement,
  getMaterialValuationSummary,
  issueMaterialToFactory,
  listMaterialCategories,
  listRawMaterials,
  postMaterialAdjustment,
  receiveMaterialPurchase,
  reconcileMaterialIssue
} from '../src/main/database/rawMaterialRepository'
import { listLocations } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { convertMaterialQuantity } from '../src/shared/rawMaterials'

const OWNER = { userId: 'owner-p13', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p13', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 13 — Raw Material Management', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p13-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p13', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p13', SALESMAN.userName, now, now, now)
    return { db }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('manages categories, unit conversions, WAC valuation, unified factory issue/return/wastage & RBAC', () => {
    const { db } = setup()

    // Seeded categories (Sole, Upper, Tie, Baker, Other)
    const cats = listMaterialCategories(db)
    expect(cats.map((c) => c.code)).toEqual(expect.arrayContaining(['SOLE', 'UPPER', 'TIE', 'BAKER', 'OTHER']))
    const custom = createMaterialCategory(db, { code: 'BUCKLE', name: 'Buckles & Hardware' })
    expect(custom.code).toBe('BUCKLE')

    // Unit conversion accuracy
    expect(convertMaterialQuantity(2, 'dozen', 'pcs')).toBe(24)
    expect(convertMaterialQuantity(1.5, 'kg', 'gram')).toBe(1500)
    expect(convertMaterialQuantity(10, 'yard', 'meter')).toBe(9.144)

    // Create material (Sole) with reorder threshold 50 pairs
    const soleCat = cats.find((c) => c.code === 'SOLE')!
    const sole = createRawMaterial(db, {
      code: 'SOLE-TPR-01',
      categoryId: soleCat.id,
      name: 'TPR Wedge Sole Black',
      baseUnit: 'pair',
      specification: '36-41 assortment',
      variant: 'Matte Black',
      reorderThreshold: 50
    })

    // Create supplier & unified factory (factories.id)
    const supplier = createMaterialSupplier(db, {
      code: 'SUP-01',
      name: 'Al-Rehman Sole Mills',
      phone: '03001112223',
      city: 'Lahore',
      address: ''
    })
    const factory = createFactory(db, {
      code: 'FAC-P13',
      name: 'Karigar Unit A',
      contactPerson: 'Ustad Akram',
      phone: '03211234567',
      city: 'Lahore',
      address: '',
      notes: ''
    })
    const whId = listLocations(db).find((l) => l.code === 'WAREHOUSE')!.id

    // Receive 100 pairs @ PKR 100 -> WAC = 10000 paisa
    receiveMaterialPurchase(db, {
      supplierId: supplier.id,
      locationId: whId,
      purchaseDate: '2026-04-01',
      referenceNo: 'GRN-1001',
      notes: '',
      lines: [{ materialId: sole.id, quantity: 100, unitCostPkr: 100 }]
    })
    // Receive 100 pairs @ PKR 200 -> WAC = 15000 paisa (PKR 150.00)
    receiveMaterialPurchase(db, {
      supplierId: supplier.id,
      locationId: whId,
      purchaseDate: '2026-04-02',
      referenceNo: 'GRN-1002',
      notes: '',
      lines: [{ materialId: sole.id, quantity: 100, unitCostPkr: 200 }]
    })

    let refreshed = listRawMaterials(db).find((m) => m.id === sole.id)!
    expect(refreshed.totalStockMilli).toBe(200000)
    expect(refreshed.avgCostPaisa).toBe(15000)
    expect(refreshed.valuationPaisa).toBe(3000000) // PKR 30,000.00
    expect(refreshed.isLowStock).toBe(false)

    // Issue 160 pairs to unified factory -> warehouse drops to 40 (LOW STOCK!)
    const issue = issueMaterialToFactory(db, {
      materialId: sole.id,
      locationId: whId,
      factoryId: factory.id,
      workOrderRef: 'WO-001',
      issueDate: '2026-04-03',
      quantity: 160,
      referenceNo: 'ISS-001',
      notes: ''
    })
    expect(issue.outstandingQtyMilli).toBe(160000)

    // Duplicate issue reference blocked
    expect(() =>
      issueMaterialToFactory(db, {
        materialId: sole.id,
        locationId: whId,
        factoryId: factory.id,
        workOrderRef: 'WO-001',
        issueDate: '2026-04-03',
        quantity: 10,
        referenceNo: 'ISS-001',
        notes: ''
      })
    ).toThrow()

    // Negative stock prevented
    expect(() =>
      issueMaterialToFactory(db, {
        materialId: sole.id,
        locationId: whId,
        factoryId: factory.id,
        workOrderRef: 'WO-002',
        issueDate: '2026-04-03',
        quantity: 500,
        referenceNo: 'ISS-OVER',
        notes: ''
      })
    ).toThrow(/Insufficient stock/i)

    refreshed = listRawMaterials(db).find((m) => m.id === sole.id)!
    expect(refreshed.totalStockMilli).toBe(40000)
    expect(refreshed.isLowStock).toBe(true)

    // Return 20, consume 130, wastage 10 -> issue fully reconciled!
    reconcileMaterialIssue(db, {
      issueId: issue.id,
      action: 'return_from_factory',
      actionDate: '2026-04-04',
      quantity: 20,
      referenceNo: 'RET-1',
      notes: 'Unused soles'
    })
    reconcileMaterialIssue(db, {
      issueId: issue.id,
      action: 'consumption',
      actionDate: '2026-04-04',
      quantity: 130,
      referenceNo: 'CON-1',
      notes: 'Production completed'
    })
    const finalIssue = reconcileMaterialIssue(db, {
      issueId: issue.id,
      action: 'wastage',
      actionDate: '2026-04-04',
      quantity: 10,
      referenceNo: 'WST-1',
      notes: 'Defective soles'
    })
    expect(finalIssue.status).toBe('reconciled')
    expect(finalIssue.outstandingQtyMilli).toBe(0)

    // Over-reconciliation blocked
    expect(() =>
      reconcileMaterialIssue(db, {
        issueId: issue.id,
        action: 'consumption',
        actionDate: '2026-04-04',
        quantity: 1,
        referenceNo: 'CON-OVER',
        notes: ''
      })
    ).toThrow(/exceeds outstanding/i)

    // Warehouse now has 40 + 20 = 60 pairs. Physical count finds 58 -> adjust -2
    const adj = postMaterialAdjustment(db, {
      materialId: sole.id,
      locationId: whId,
      adjustmentDate: '2026-04-05',
      adjustmentType: 'physical_count',
      countedQuantity: 58,
      reason: 'Physical shelf count shortage'
    })
    expect(adj.totalStockMilli).toBe(58000)

    // Immutable ledger triggers
    expect(() => db.prepare(`UPDATE raw_material_ledger SET qty_delta_milli = 1`).run()).toThrow(/immutable/i)
    expect(() => db.prepare(`DELETE FROM raw_material_ledger`).run()).toThrow(/immutable/i)

    // Factory statement & valuation summary
    const stmt = getFactoryMaterialStatement(db, factory.id)
    expect(stmt.length).toBe(1)
    expect(stmt[0].outstandingMilli).toBe(0)

    const summary = getMaterialValuationSummary(db)
    expect(summary.costMethod).toBe('weighted_average')
    expect(summary.totalInventoryValuePaisa).toBe(58 * 15000)

    // RBAC: Salesman blocked from Owner-only material creation
    setSessionUserForTesting(SALESMAN, { permissions: ['raw_material.view'] })
    expect(() =>
      createRawMaterial(db, {
        code: 'NOPE',
        categoryId: soleCat.id,
        name: 'Blocked',
        baseUnit: 'pcs',
        specification: '',
        variant: '',
        reorderThreshold: 0
      })
    ).toThrow(/Owner/i)

    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
