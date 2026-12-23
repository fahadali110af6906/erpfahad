import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  createProductionOrder,
  getProductionReport,
  linkMaterialIssueToOrder,
  receiveFinishedGoods,
  recordProductionCost
} from '../src/main/database/productionRepository'
import { createFactory } from '../src/main/database/purchaseRepository'
import {
  createMaterialSupplier,
  createRawMaterial,
  issueMaterialToFactory,
  listMaterialCategories,
  receiveMaterialPurchase,
  reconcileMaterialIssue
} from '../src/main/database/rawMaterialRepository'
import { listLocations } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-p14', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p14', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 14 — Production & Factory Material Accounting', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p14-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p14', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p14', SALESMAN.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('tracks BOM, material issue/return/wastage, partial strict-packet finished goods inward, costs & RBAC', () => {
    const { db, dir } = setup()
    const whId = listLocations(db).find((l) => l.code === 'WAREHOUSE')!.id

    const factory = createFactory(db, {
      code: 'FAC-P14',
      name: 'Production Unit B',
      contactPerson: 'Ustad Tariq',
      phone: '03004445556',
      city: 'Lahore',
      address: '',
      notes: ''
    })
    const design = createDesign(
      db,
      {
        articleCode: 'ART-P14',
        name: 'Bridal Block Heel',
        description: '',
        status: 'active',
        perPairPrice: 2200,
        colors: [{ colorName: 'Gold', hexCode: '#D4AF37' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const soleCat = listMaterialCategories(db).find((c) => c.code === 'SOLE')!
    const sole = createRawMaterial(db, {
      code: 'SOLE-GOLD-14',
      categoryId: soleCat.id,
      name: 'Gold Block Sole',
      baseUnit: 'pair',
      specification: '36-41',
      variant: 'Gold',
      reorderThreshold: 10
    })
    const sup = createMaterialSupplier(db, {
      code: 'SUP-P14',
      name: 'Prime Soles',
      phone: '',
      city: 'Lahore',
      address: ''
    })
    receiveMaterialPurchase(db, {
      supplierId: sup.id,
      locationId: whId,
      purchaseDate: '2026-04-01',
      referenceNo: 'GRN-P14',
      notes: '',
      lines: [{ materialId: sole.id, quantity: 100, unitCostPkr: 100 }]
    })

    // Create Work Order: 10 × 6-pair packets = 60 pairs, BOM = 1 sole pair per finished pair, Labor = PKR 150/pair
    const order = createProductionOrder(db, {
      factoryId: factory.id,
      designId: design.id,
      colorId: design.colors[0].id,
      packingType: '6-pair',
      plannedPackets: 10,
      laborRatePerPairPkr: 150,
      orderDate: '2026-04-02',
      notes: 'Eid batch',
      bomLines: [{ materialId: sole.id, qtyPerPair: 1 }]
    })
    expect(order.plannedPairs).toBe(60)
    expect(order.boms[0].plannedQtyMilli).toBe(60000)

    // Issue 65 sole pairs to factory & link to work order
    const issue = issueMaterialToFactory(db, {
      materialId: sole.id,
      locationId: whId,
      factoryId: factory.id,
      workOrderRef: order.orderNo,
      issueDate: '2026-04-02',
      quantity: 65,
      referenceNo: 'ISS-P14-1',
      notes: ''
    })
    linkMaterialIssueToOrder(db, { orderId: order.id, issueId: issue.id })

    // Duplicate link blocked
    expect(() => linkMaterialIssueToOrder(db, { orderId: order.id, issueId: issue.id })).toThrow()

    // Reconcile: 60 consumed, 2 wastage, 3 returned unused
    reconcileMaterialIssue(db, {
      issueId: issue.id,
      action: 'consumption',
      actionDate: '2026-04-04',
      quantity: 60,
      referenceNo: 'CON-P14',
      notes: ''
    })
    reconcileMaterialIssue(db, {
      issueId: issue.id,
      action: 'wastage',
      actionDate: '2026-04-04',
      quantity: 2,
      referenceNo: 'WST-P14',
      notes: 'Minor molding defect'
    })
    reconcileMaterialIssue(db, {
      issueId: issue.id,
      action: 'return_from_factory',
      actionDate: '2026-04-04',
      quantity: 3,
      referenceNo: 'RET-P14',
      notes: 'Returned unused'
    })

    // Partial finished goods receipt: 4 × 6-pair = 24 pairs
    const partial = receiveFinishedGoods(db, {
      orderId: order.id,
      locationId: whId,
      receiptDate: '2026-04-05',
      packetCount: 4,
      referenceNo: 'BATCH-A',
      notes: ''
    })
    expect(partial.status).toBe('partially_received')
    expect(partial.receivedPackets).toBe(4)
    expect(partial.receivedPairs).toBe(24)

    // Verify exact 36-41 size distribution (4 pairs per size for 4 × 6-pair packets)
    const sizeRows = db
      .prepare(
        `SELECT size, delta_pairs FROM stock_transaction_lines WHERE transaction_id = ? ORDER BY size ASC`
      )
      .all(partial.receipts[0].stockTxId) as Array<{ size: number; delta_pairs: number }>
    expect(sizeRows).toEqual([
      { size: 36, delta_pairs: 4 },
      { size: 37, delta_pairs: 4 },
      { size: 38, delta_pairs: 4 },
      { size: 39, delta_pairs: 4 },
      { size: 40, delta_pairs: 4 },
      { size: 41, delta_pairs: 4 }
    ])

    // Duplicate inward ref blocked
    expect(() =>
      receiveFinishedGoods(db, {
        orderId: order.id,
        locationId: whId,
        receiptDate: '2026-04-05',
        packetCount: 1,
        referenceNo: 'BATCH-A',
        notes: ''
      })
    ).toThrow()

    // Over-receipt blocked (remaining 6)
    expect(() =>
      receiveFinishedGoods(db, {
        orderId: order.id,
        locationId: whId,
        receiptDate: '2026-04-06',
        packetCount: 7,
        referenceNo: 'OVER',
        notes: ''
      })
    ).toThrow(/exceeds remaining/i)

    // Final receipt: 6 packets -> completed!
    const done = receiveFinishedGoods(db, {
      orderId: order.id,
      locationId: whId,
      receiptDate: '2026-04-06',
      packetCount: 6,
      referenceNo: 'BATCH-B',
      notes: ''
    })
    expect(done.status).toBe('completed')
    expect(done.receivedPairs).toBe(60)
    // Material cost = (60 + 2) * PKR 100 = PKR 6,200 (620,000 paisa)
    expect(done.totalMaterialCostPaisa).toBe(620000)
    // Labor cost = 60 * PKR 150 = PKR 9,000 (900,000 paisa)
    expect(done.totalLaborCostPaisa).toBe(900000)
    // BOM variance = (60 + 2) - 60 = +2 pairs (2000 milli)
    expect(done.boms[0].varianceMilli).toBe(2000)

    // Record separately traceable approved other cost
    const withExtra = recordProductionCost(db, {
      orderId: order.id,
      costType: 'other_cost',
      amountPkr: 500,
      effectiveDate: '2026-04-06',
      referenceNo: 'BOX-500',
      notes: 'Special gold boxes'
    })
    expect(withExtra.totalOtherCostPaisa).toBe(50000)
    expect(withExtra.totalProductionCostPaisa).toBe(620000 + 900000 + 50000)

    // Report
    const rep = getProductionReport(db)
    expect(rep.length).toBe(1)
    expect(rep[0].receivedPairs).toBe(60)

    // RBAC: Salesman blocked
    setSessionUserForTesting(SALESMAN, { permissions: ['production.view'] })
    expect(() =>
      createProductionOrder(db, {
        factoryId: factory.id,
        designId: design.id,
        colorId: design.colors[0].id,
        packingType: '6-pair',
        plannedPackets: 1,
        laborRatePerPairPkr: 0,
        orderDate: '2026-04-07',
        notes: '',
        bomLines: []
      })
    ).toThrow(/Owner/i)

    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
