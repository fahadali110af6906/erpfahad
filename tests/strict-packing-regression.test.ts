import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  createDamagedException,
  reverseDamagedException
} from '../src/main/database/damagedRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  confirmPurchase,
  createFactory,
  createPurchaseDraft,
  getPurchaseById,
  receiveInwardBatch,
  setFactoryStatus
} from '../src/main/database/purchaseRepository'
import {
  getStockOverview,
  listLocations,
  postOpeningStock,
  postStockAdjustment,
  postStockTransfer,
  reconcileStockBalances
} from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-local', userName: 'Admin - AF Shoes (Owner)', userRole: 'owner' as const }

describe('Phase 07 — Strict Packing Model & Factory Purchase Regression', () => {
  let tempDir = ''
  let designId = 0
  let colorId = 0
  let shopId = 0
  let whId = 0
  let factoryId = 0

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'af-strict-reg-'))
    const db = initDatabase(tempDir)
    setSessionUserForTesting(OWNER)

    const d = createDesign(
      db,
      {
        articleCode: 'AF-REG',
        name: 'Regression Shoe',
        description: '',
        status: 'active',
        perPairPrice: 1000,
        colors: [{ colorName: 'Navy', hexCode: '#1E3A8A' }],
        packings: [
          createDefaultPackingConfig('6-pair', true),
          createDefaultPackingConfig('12-pair', true)
        ],
        removeImage: false
      },
      tempDir
    )
    designId = d.id
    colorId = d.colors[0].id

    const locs = listLocations(db)
    shopId = locs.find((l) => l.code === 'SHOP')!.id
    whId = locs.find((l) => l.code === 'WAREHOUSE')!.id

    factoryId = createFactory(db, {
      code: 'FAC-REG',
      name: 'Regression Factory',
      contactPerson: '',
      phone: '03001231231',
      address: '',
      notes: '',
      status: 'active'
    }).id

    postOpeningStock(db, {
      referenceNo: 'OPN-REG',
      transactionDate: '2026-12-20',
      designId,
      colorId,
      locationId: whId,
      packingType: '12-pair',
      packetCount: 2,
      notes: ''
    })
  })

  afterEach(() => {
    closeDatabase()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('enforces complete 6-pair / 12-pair packets across Adjustment and Transfer and blocks loose/invalid inputs', () => {
    const db = initDatabase(tempDir)

    expect(() =>
      postStockAdjustment(db, {
        referenceNo: 'ADJ-BAD-SIZE',
        transactionDate: '2026-12-20',
        designId,
        colorId,
        locationId: whId,
        adjustmentKind: 'decrease',
        direction: 'decrease',
        mode: 'sizes',
        sizes: { 36: 1, 37: 0, 38: 0, 39: 0, 40: 0, 41: 0 },
        reason: 'Loose size should fail',
        notes: ''
      } as never)
    ).toThrow()

    expect(() =>
      postStockTransfer(db, {
        referenceNo: 'TRF-BAD-PACK',
        transactionDate: '2026-12-20',
        sourceLocationId: whId,
        destinationLocationId: shopId,
        designId,
        colorId,
        packingType: '2-pair',
        packetCount: 1,
        notes: ''
      } as never)
    ).toThrow()

    postStockAdjustment(db, {
      referenceNo: 'ADJ-6',
      transactionDate: '2026-12-20',
      designId,
      colorId,
      locationId: whId,
      adjustmentKind: 'increase',
      direction: 'increase',
      packingType: '6-pair',
      packetCount: 1,
      reason: 'One complete packet',
      notes: ''
    })

    postStockTransfer(db, {
      referenceNo: 'TRF-12',
      transactionDate: '2026-12-20',
      sourceLocationId: whId,
      destinationLocationId: shopId,
      designId,
      colorId,
      packingType: '12-pair',
      packetCount: 1,
      notes: ''
    })

    const ov = getStockOverview(db, {})
    expect(ov.summary.totalPairs).toBe(30)
    expect(ov.summary.warehousePairs).toBe(18)
    expect(ov.summary.shopPairs).toBe(12)
    expect(reconcileStockBalances(db).isBalanced).toBe(true)
  })

  it('rejects zero, negative, and non-integer packetCount across Adjustment, Transfer, and Goods Inward', () => {
    const db = initDatabase(tempDir)
    const invalidCounts = [0, -1, 1.5]

    for (const badCount of invalidCounts) {
      expect(() =>
        postStockAdjustment(db, {
          referenceNo: `ADJ-INV-${badCount}`,
          transactionDate: '2026-12-20',
          designId,
          colorId,
          locationId: whId,
          adjustmentKind: 'increase',
          direction: 'increase',
          packingType: '6-pair',
          packetCount: badCount,
          reason: 'Invalid packetCount test',
          notes: ''
        })
      ).toThrow()

      expect(() =>
        postStockTransfer(db, {
          referenceNo: `TRF-INV-${badCount}`,
          transactionDate: '2026-12-20',
          sourceLocationId: whId,
          destinationLocationId: shopId,
          designId,
          colorId,
          packingType: '6-pair',
          packetCount: badCount,
          notes: ''
        })
      ).toThrow()
    }

    const pur = createPurchaseDraft(db, {
      purchaseNo: 'PUR-INV-COUNT',
      factoryId,
      purchaseDate: '2026-12-20',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId, colorId, packingType: '12-pair', packetCount: 3, perPairRate: 900 }]
    })
    confirmPurchase(db, pur.id)

    for (const badCount of invalidCounts) {
      expect(() =>
        receiveInwardBatch(db, {
          batchNo: `INW-INV-${badCount}`,
          idempotencyKey: `k-inw-inv-${badCount}`,
          purchaseId: pur.id,
          receivingDate: '2026-12-20',
          locationId: whId,
          notes: '',
          lines: [{ purchaseLineId: pur.lines[0].id, packetCount: badCount }]
        })
      ).toThrow()
    }
    expect(reconcileStockBalances(db).isBalanced).toBe(true)
  })

  it('rejects duplicate purchase lines for same design+color+packingType', () => {
    const db = initDatabase(tempDir)
    expect(() =>
      createPurchaseDraft(db, {
        purchaseNo: 'PUR-DUPLINE',
        factoryId,
        purchaseDate: '2026-12-20',
        expectedDeliveryDate: '',
        reference: '',
        notes: '',
        lines: [
          { designId, colorId, packingType: '12-pair', packetCount: 2, perPairRate: 900 },
          { designId, colorId, packingType: '12-pair', packetCount: 3, perPairRate: 900 }
        ]
      })
    ).toThrow(/Duplicate purchase line/i)
  })

  it('enforces inactive factory block, draft isolation, partial complete-packet inward, idempotency, over-receipt block & reconciliation', () => {
    const db = initDatabase(tempDir)
    const beforePairs = getStockOverview(db, {}).summary.totalPairs

    const draft = createPurchaseDraft(db, {
      purchaseNo: 'PUR-REG-1',
      factoryId,
      purchaseDate: '2026-12-20',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId, colorId, packingType: '12-pair', packetCount: 5, perPairRate: 900 }]
    })
    expect(getStockOverview(db, {}).summary.totalPairs).toBe(beforePairs)

    setFactoryStatus(db, factoryId, 'inactive')
    expect(() =>
      createPurchaseDraft(db, {
        purchaseNo: 'PUR-INACT',
        factoryId,
        purchaseDate: '2026-12-20',
        expectedDeliveryDate: '',
        reference: '',
        notes: '',
        lines: [{ designId, colorId, packingType: '6-pair', packetCount: 1, perPairRate: 900 }]
      })
    ).toThrow(/Inactive factories/i)

    confirmPurchase(db, draft.id)
    const batch = receiveInwardBatch(db, {
      batchNo: 'INW-REG-1',
      idempotencyKey: 'k-inw-reg-1',
      purchaseId: draft.id,
      receivingDate: '2026-12-20',
      locationId: whId,
      notes: '',
      lines: [{ purchaseLineId: draft.lines[0].id, packetCount: 2 }]
    })
    expect(batch.totalReceivedPairs).toBe(24)

    const updated = getPurchaseById(db, draft.id)!
    expect(updated.lines[0].pendingPackets).toBe(3)
    expect(updated.status).toBe('partially_received')

    expect(() =>
      receiveInwardBatch(db, {
        batchNo: 'INW-REG-DUP',
        idempotencyKey: 'k-inw-reg-1',
        purchaseId: draft.id,
        receivingDate: '2026-12-20',
        locationId: whId,
        notes: '',
        lines: [{ purchaseLineId: draft.lines[0].id, packetCount: 1 }]
      })
    ).toThrow(/Duplicate inward/i)

    expect(() =>
      receiveInwardBatch(db, {
        batchNo: 'INW-REG-OVER',
        idempotencyKey: 'k-inw-reg-over',
        purchaseId: draft.id,
        receivingDate: '2026-12-20',
        locationId: whId,
        notes: '',
        lines: [{ purchaseLineId: draft.lines[0].id, packetCount: 4 }]
      })
    ).toThrow(/Over-receipt/i)

    expect(reconcileStockBalances(db).isBalanced).toBe(true)
  })

  it('handles Damaged/Wasted Stock Exception (in_stock vs at_factory) and auditable reversal', () => {
    const db = initDatabase(tempDir)
    const startPairs = getStockOverview(db, {}).summary.totalPairs

    const inStock = createDamagedException(db, {
      recordNo: 'DMG-REG-A',
      idempotencyKey: 'k-dmg-reg-a',
      exceptionDate: '2026-12-20',
      stage: 'in_stock',
      designId,
      colorId,
      size: 38,
      quantityPairs: 1,
      locationId: whId,
      factoryId,
      purchaseId: null,
      inwardBatchId: null,
      recoverableAmountRef: 900,
      reason: 'Broken heel inside warehouse',
      notes: ''
    })
    expect(getStockOverview(db, {}).summary.totalPairs).toBe(startPairs - 1)

    createDamagedException(db, {
      recordNo: 'DMG-REG-B',
      idempotencyKey: 'k-dmg-reg-b',
      exceptionDate: '2026-12-20',
      stage: 'at_factory',
      designId,
      colorId,
      size: 39,
      quantityPairs: 2,
      locationId: null,
      factoryId,
      purchaseId: null,
      inwardBatchId: null,
      recoverableAmountRef: 1800,
      reason: 'Factory defect before dispatch',
      notes: ''
    })
    expect(getStockOverview(db, {}).summary.totalPairs).toBe(startPairs - 1)

    reverseDamagedException(db, { exceptionId: inStock.id, reason: 'Corrected record' })
    expect(getStockOverview(db, {}).summary.totalPairs).toBe(startPairs)
    expect(reconcileStockBalances(db).isBalanced).toBe(true)
  })
})
