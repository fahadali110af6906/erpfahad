import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  createDesign,
  listDesigns,
  setDesignStatus,
  updateDesign
} from '../src/main/database/catalogRepository'
import {
  createDamagedException,
  listDamagedExceptions,
  reverseDamagedException
} from '../src/main/database/damagedRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  confirmPurchase,
  createFactory,
  createPurchaseDraft,
  listFactories,
  listPurchases,
  receiveInwardBatch,
  setFactoryStatus,
  updateFactory,
  updatePurchaseDraft
} from '../src/main/database/purchaseRepository'
import {
  listLocations,
  listStockLedger,
  postOpeningStock,
  postStockAdjustment,
  postStockTransfer,
  reconcileStockBalances
} from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-local', userName: 'Admin - AF Shoes (Owner)', userRole: 'owner' as const }
const STAFF = { userId: 'staff-01', userName: 'Salesman Demo', userRole: 'salesman' as const }

describe('Phase 07 — Main-Process Owner / Non-Owner Authorization', () => {
  let tempDir = ''
  let designId = 0
  let colorId = 0
  let shopId = 0
  let whId = 0
  let factoryId = 0
  let draftPurchaseId = 0
  let confirmedPurchaseId = 0
  let confirmedLineId = 0
  let postedDamageId = 0

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'af-auth-test-'))
    const db = initDatabase(tempDir)
    setSessionUserForTesting(OWNER)

    const d = createDesign(
      db,
      {
        articleCode: 'AF-AUTH',
        name: 'Auth Test Heel',
        description: '',
        status: 'active',
        perPairPrice: 1000,
        colors: [{ colorName: 'Black', hexCode: '#1F2937' }],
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

    const fac = createFactory(db, {
      code: 'FAC-A',
      name: 'Auth Factory',
      contactPerson: 'Ali',
      phone: '03001112223',
      address: '',
      notes: '',
      status: 'active'
    })
    factoryId = fac.id

    postOpeningStock(db, {
      referenceNo: 'OPN-AUTH',
      transactionDate: '2026-12-20',
      designId,
      colorId,
      locationId: whId,
      packingType: '12-pair',
      packetCount: 2,
      notes: ''
    })

    const draft = createPurchaseDraft(db, {
      purchaseNo: 'PUR-DRF',
      factoryId,
      purchaseDate: '2026-12-20',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId, colorId, packingType: '6-pair', packetCount: 2, perPairRate: 600 }]
    })
    draftPurchaseId = draft.id

    const pur = createPurchaseDraft(db, {
      purchaseNo: 'PUR-CNF',
      factoryId,
      purchaseDate: '2026-12-20',
      expectedDeliveryDate: '',
      reference: '',
      notes: '',
      lines: [{ designId, colorId, packingType: '6-pair', packetCount: 3, perPairRate: 600 }]
    })
    confirmedPurchaseId = pur.id
    confirmedLineId = pur.lines[0].id
    confirmPurchase(db, confirmedPurchaseId)

    const dmg = createDamagedException(db, {
      recordNo: 'DMG-AUTH-1',
      idempotencyKey: 'k-dmg-auth-1',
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
      recoverableAmountRef: null,
      reason: 'Seed damage record',
      notes: ''
    })
    postedDamageId = dmg.id
  })

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('allows owner for createDesign, updateDesign, setDesignStatus, updateFactory and updatePurchaseDraft', () => {
    const db = initDatabase(tempDir)
    setSessionUserForTesting(OWNER)

    const created = createDesign(
      db,
      {
        articleCode: 'AF-OWN-2',
        name: 'Owner Created Sandal',
        description: '',
        status: 'active',
        perPairPrice: 950,
        colors: [{ colorName: 'Red', hexCode: '#DC2626' }],
        packings: [
          createDefaultPackingConfig('6-pair', true),
          createDefaultPackingConfig('12-pair', true)
        ],
        removeImage: false
      },
      tempDir
    )
    expect(created.articleCode).toBe('AF-OWN-2')

    const updated = updateDesign(
      db,
      created.id,
      {
        articleCode: 'AF-OWN-2',
        name: 'Owner Updated Sandal',
        description: 'Updated description',
        status: 'active',
        perPairPrice: 1050,
        colors: [{ colorName: 'Red', hexCode: '#DC2626' }],
        packings: [
          createDefaultPackingConfig('6-pair', true),
          createDefaultPackingConfig('12-pair', true)
        ],
        removeImage: false
      },
      tempDir
    )
    expect(updated.name).toBe('Owner Updated Sandal')
    expect(updated.perPairPrice).toBe(1050)

    const archived = setDesignStatus(db, created.id, 'archived', tempDir)
    expect(archived.status).toBe('archived')

    const facUpdated = updateFactory(db, factoryId, {
      code: 'FAC-A',
      name: 'Auth Factory Updated',
      contactPerson: 'Ali Khan',
      phone: '03001112223',
      address: 'Lahore',
      notes: 'Updated by owner',
      status: 'active'
    })
    expect(facUpdated.name).toBe('Auth Factory Updated')

    const draftUpdated = updatePurchaseDraft(db, draftPurchaseId, {
      purchaseNo: 'PUR-DRF',
      factoryId,
      purchaseDate: '2026-12-20',
      expectedDeliveryDate: '',
      reference: 'UPD-1',
      notes: 'Updated by owner',
      lines: [{ designId, colorId, packingType: '6-pair', packetCount: 3, perPairRate: 650 }]
    })
    expect(draftUpdated.totalOrderedPairs).toBe(18)
    expect(draftUpdated.totalAmount).toBe(11700)
  })

  it('denies ALL protected operations (including Catalog) when session role is staff and leaves DB untouched', () => {
    const db = initDatabase(tempDir)
    const beforeDesigns = listDesigns(db, { status: 'all' }, tempDir).length
    const beforeFactories = listFactories(db).length
    const beforePurchases = listPurchases(db).length
    const beforeLedger = listStockLedger(db).length
    const beforeDamaged = listDamagedExceptions(db).length

    setSessionUserForTesting(STAFF)

    // Catalog mutations
    expect(() =>
      createDesign(
        db,
        {
          articleCode: 'AF-STAFF',
          name: 'Unauthorized Design',
          description: '',
          status: 'active',
          perPairPrice: 900,
          colors: [{ colorName: 'Black', hexCode: '#1F2937' }],
          packings: [
            createDefaultPackingConfig('6-pair', true),
            createDefaultPackingConfig('12-pair', true)
          ],
          removeImage: false
        },
        tempDir
      )
    ).toThrow(/Authorization denied/i)

    expect(() =>
      updateDesign(
        db,
        designId,
        {
          articleCode: 'AF-AUTH',
          name: 'Hijacked Name',
          description: '',
          status: 'active',
          perPairPrice: 1,
          colors: [{ colorName: 'Black', hexCode: '#1F2937' }],
          packings: [
            createDefaultPackingConfig('6-pair', true),
            createDefaultPackingConfig('12-pair', true)
          ],
          removeImage: false
        },
        tempDir
      )
    ).toThrow(/Authorization denied/i)

    expect(() => setDesignStatus(db, designId, 'archived', tempDir)).toThrow(/Authorization denied/i)

    // Factory operations
    expect(() =>
      createFactory(db, {
        code: 'FAC-NO',
        name: 'Blocked Factory',
        contactPerson: '',
        phone: '03009998887',
        address: '',
        notes: '',
        status: 'active'
      })
    ).toThrow(/Authorization denied/i)
    expect(() =>
      updateFactory(db, factoryId, {
        code: 'FAC-A',
        name: 'Hijack',
        contactPerson: '',
        phone: '03001112223',
        address: '',
        notes: '',
        status: 'active'
      })
    ).toThrow(/Authorization denied/i)
    expect(() => setFactoryStatus(db, factoryId, 'inactive')).toThrow(/Authorization denied/i)

    // Purchase operations
    expect(() =>
      createPurchaseDraft(db, {
        purchaseNo: 'PUR-NO',
        factoryId,
        purchaseDate: '2026-12-20',
        expectedDeliveryDate: '',
        reference: '',
        notes: '',
        lines: [{ designId, colorId, packingType: '6-pair', packetCount: 1, perPairRate: 600 }]
      })
    ).toThrow(/Authorization denied/i)
    expect(() =>
      updatePurchaseDraft(db, draftPurchaseId, {
        purchaseNo: 'PUR-DRF',
        factoryId,
        purchaseDate: '2026-12-20',
        expectedDeliveryDate: '',
        reference: '',
        notes: 'Unauthorized edit',
        lines: [{ designId, colorId, packingType: '6-pair', packetCount: 1, perPairRate: 600 }]
      })
    ).toThrow(/Authorization denied/i)
    expect(() => confirmPurchase(db, draftPurchaseId)).toThrow(/Authorization denied/i)

    // Goods inward
    expect(() =>
      receiveInwardBatch(db, {
        batchNo: 'INW-NO',
        idempotencyKey: 'k-inw-no-01',
        purchaseId: confirmedPurchaseId,
        receivingDate: '2026-12-20',
        locationId: whId,
        notes: '',
        lines: [{ purchaseLineId: confirmedLineId, packetCount: 1 }]
      })
    ).toThrow(/Authorization denied/i)

    // Opening stock, Adjustment, Transfer
    expect(() =>
      postOpeningStock(db, {
        referenceNo: 'OPN-NO',
        transactionDate: '2026-12-20',
        designId,
        colorId,
        locationId: whId,
        packingType: '6-pair',
        packetCount: 1,
        notes: ''
      })
    ).toThrow(/Authorization denied/i)
    expect(() =>
      postStockAdjustment(db, {
        referenceNo: 'ADJ-NO',
        transactionDate: '2026-12-20',
        designId,
        colorId,
        locationId: whId,
        adjustmentKind: 'increase',
        direction: 'increase',
        packingType: '6-pair',
        packetCount: 1,
        reason: 'Staff attempt',
        notes: ''
      })
    ).toThrow(/Authorization denied/i)
    expect(() =>
      postStockTransfer(db, {
        referenceNo: 'TRF-NO',
        transactionDate: '2026-12-20',
        sourceLocationId: whId,
        destinationLocationId: shopId,
        designId,
        colorId,
        packingType: '6-pair',
        packetCount: 1,
        notes: ''
      })
    ).toThrow(/Authorization denied/i)

    // Damaged/Wasted Stock Exception & Reversal
    expect(() =>
      createDamagedException(db, {
        recordNo: 'DMG-NO',
        idempotencyKey: 'k-dmg-no-01',
        exceptionDate: '2026-12-20',
        stage: 'in_stock',
        designId,
        colorId,
        size: 37,
        quantityPairs: 1,
        locationId: whId,
        factoryId,
        purchaseId: null,
        inwardBatchId: null,
        recoverableAmountRef: null,
        reason: 'Staff attempt',
        notes: ''
      })
    ).toThrow(/Authorization denied/i)
    expect(() =>
      reverseDamagedException(db, { exceptionId: postedDamageId, reason: 'Staff reversal' })
    ).toThrow(/Authorization denied/i)

    // Verify ZERO DB mutation occurred
    expect(listDesigns(db, { status: 'all' }, tempDir).length).toBe(beforeDesigns)
    expect(listFactories(db).length).toBe(beforeFactories)
    expect(listPurchases(db).length).toBe(beforePurchases)
    expect(listStockLedger(db).length).toBe(beforeLedger)
    expect(listDamagedExceptions(db).length).toBe(beforeDamaged)
    expect(reconcileStockBalances(db).isBalanced).toBe(true)
  })

  it('ignores spoofed renderer userRole/userId fields when session is staff', () => {
    const db = initDatabase(tempDir)
    setSessionUserForTesting(STAFF)

    expect(() =>
      createDesign(
        db,
        {
          articleCode: 'AF-SPOOF',
          name: 'Spoof Design',
          description: '',
          status: 'active',
          perPairPrice: 1000,
          colors: [{ colorName: 'Black', hexCode: '#1F2937' }],
          packings: [createDefaultPackingConfig('6-pair', true)],
          removeImage: false,
          userRole: 'owner',
          userId: 'owner-local'
        } as never,
        tempDir
      )
    ).toThrow(/Authorization denied/i)

    expect(() =>
      postStockAdjustment(db, {
        referenceNo: 'ADJ-SPOOF',
        transactionDate: '2026-12-20',
        designId,
        colorId,
        locationId: whId,
        adjustmentKind: 'increase',
        direction: 'increase',
        packingType: '6-pair',
        packetCount: 1,
        reason: 'Spoof attempt',
        notes: '',
        userRole: 'owner',
        userId: 'owner-local'
      } as never)
    ).toThrow(/Authorization denied/i)
  })
})
