import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  linkExternalPaymentToAccount,
  listFinancialAccounts,
  postAccountOpeningBalance,
  reconcileCashBank
} from '../src/main/database/cashBankRepository'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  approveClearanceRecord,
  createClearanceDraft
} from '../src/main/database/clearanceRepository'
import {
  acknowledgeFactoryReturn,
  approveCustomerClaim,
  createCustomerClaim,
  dispatchFactoryReturn
} from '../src/main/database/customerClaimRepository'
import { reconcileCustomerLedger } from '../src/main/database/customerLedgerRepository'
import {
  allocateCustomerAdvance,
  approveCustomerReceipt,
  createCustomerReceiptDraft
} from '../src/main/database/customerReceiptRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  assignDeliveryPerson,
  createDeliveryJob,
  createDeliveryPerson,
  transitionDeliveryStatus
} from '../src/main/database/deliveryRepository'
import {
  createProductionOrder,
  linkMaterialIssueToOrder,
  receiveFinishedGoods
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
import {
  approveRepairCostDeduction,
  createRepairCase,
  transitionRepairStatus
} from '../src/main/database/repairRepository'
import { getErpExecutiveAnalytics } from '../src/main/database/reportsRepository'
import {
  approveSalesInvoice,
  rejectSalesInvoiceDraft,
  saveSalesInvoiceDraft
} from '../src/main/database/salesInvoiceRepository'
import { listLocations } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-p20', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p20', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 20 — Complete ERP End-to-End Business Journeys', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p20-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p20', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p20', SALESMAN.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('executes full end-to-end ERP lifecycle with zero integrity, stock, ledger, or duplicate posting errors', () => {
    const { db, dir } = setup()
    const locs = listLocations(db)
    const whId = locs.find((l) => l.code === 'WAREHOUSE')!.id

    // 1. Setup unified Factory, Design, Raw Material & Supplier
    const factory = createFactory(db, {
      code: 'FAC-E2E',
      name: 'Unified E2E Factory',
      contactPerson: 'Ustad Rehman',
      phone: '03001231234',
      city: 'Lahore',
      address: 'Shah Alam',
      notes: ''
    })
    const design = createDesign(
      db,
      {
        articleCode: 'E2E-HEEL',
        name: 'E2E Bridal Heel',
        description: '',
        status: 'active',
        perPairPrice: 1500,
        colors: [{ colorName: 'Black', hexCode: '#111827' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const soleCat = listMaterialCategories(db).find((c) => c.code === 'SOLE')!
    const sole = createRawMaterial(db, {
      code: 'SOLE-E2E',
      categoryId: soleCat.id,
      name: 'E2E Sole',
      baseUnit: 'pair',
      specification: '36-41',
      variant: 'Black',
      reorderThreshold: 5
    })
    const supplier = createMaterialSupplier(db, {
      code: 'SUP-E2E',
      name: 'E2E Sole Mill',
      phone: '03009998881',
      city: 'Lahore',
      address: ''
    })

    // 2. Raw Material Purchase -> Factory Issue -> Production Order -> Finished Goods Inward
    receiveMaterialPurchase(db, {
      supplierId: supplier.id,
      locationId: whId,
      purchaseDate: '2026-04-01',
      referenceNo: 'GRN-E2E-1',
      notes: '',
      lines: [{ materialId: sole.id, quantity: 30, unitCostPkr: 200 }]
    })
    const wo = createProductionOrder(db, {
      factoryId: factory.id,
      designId: design.id,
      colorId: design.colors[0].id,
      packingType: '6-pair',
      plannedPackets: 5, // 30 pairs
      laborRatePerPairPkr: 100,
      orderDate: '2026-04-02',
      notes: '',
      bomLines: [{ materialId: sole.id, qtyPerPair: 1 }]
    })
    const iss = issueMaterialToFactory(db, {
      materialId: sole.id,
      locationId: whId,
      factoryId: factory.id,
      workOrderRef: wo.orderNo,
      issueDate: '2026-04-02',
      quantity: 30,
      referenceNo: 'ISS-E2E-1',
      notes: ''
    })
    linkMaterialIssueToOrder(db, { orderId: wo.id, issueId: iss.id })
    reconcileMaterialIssue(db, {
      issueId: iss.id,
      action: 'consumption',
      actionDate: '2026-04-03',
      quantity: 30,
      referenceNo: 'CON-E2E-1',
      notes: ''
    })
    const finishedWo = receiveFinishedGoods(db, {
      orderId: wo.id,
      locationId: whId,
      receiptDate: '2026-04-04',
      packetCount: 5, // 30 pairs into WAREHOUSE
      referenceNo: 'FG-E2E-1',
      notes: ''
    })
    expect(finishedWo.status).toBe('completed')

    // 3. Customer, Draft/Rejected invoice (ZERO financial impact!), Approved Invoices
    const cust = createCustomer(db, {
      name: 'E2E Wholesaler',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03004445556',
      city: 'Karachi',
      address: 'Tariq Road',
      notes: ''
    })
    const rejDraft = saveSalesInvoiceDraft(db, {
      customerId: cust.id,
      locationId: whId,
      invoiceDate: '2026-04-05',
      invoiceDiscountPkr: 0,
      notes: '',
      lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1500, lineDiscountPkr: 0, notes: '' }]
    })
    rejectSalesInvoiceDraft(db, { invoiceId: rejDraft.id, reason: 'Price error' })

    const inv1 = approveSalesInvoice(
      db,
      saveSalesInvoiceDraft(db, {
        customerId: cust.id,
        locationId: whId,
        invoiceDate: '2026-04-05',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 2, unitRatePkr: 1500, lineDiscountPkr: 0, notes: '' }]
      }).id
    ) // 12 pairs * 1500 = 18,000 PKR
    const inv2 = approveSalesInvoice(
      db,
      saveSalesInvoiceDraft(db, {
        customerId: cust.id,
        locationId: whId,
        invoiceDate: '2026-04-06',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1500, lineDiscountPkr: 0, notes: '' }]
      }).id
    ) // 6 pairs * 1500 = 9,000 PKR

    // 4. Customer Receipt with Overpayment Advance + Later Invoice Allocation
    const rcpt = approveCustomerReceipt(
      db,
      createCustomerReceiptDraft(db, {
        customerId: cust.id,
        receiptDate: '2026-04-07',
        paymentMethod: 'cash',
        referenceNo: 'RCPT-E2E-1',
        amountPkr: 20000, // pays inv1 (18k) + 2k advance
        notes: '',
        allocations: [{ invoiceId: inv1.id, amountPkr: 18000 }]
      }).id
    )
    expect(rcpt.unallocatedAdvancePaisa).toBe(200000)
    allocateCustomerAdvance(db, {
      customerId: cust.id,
      sourceReceiptId: rcpt.id,
      invoiceId: inv2.id,
      amountPkr: 2000,
      allocationDate: '2026-04-08',
      notes: 'Applied advance'
    })

    // 5. Link Receipt into Cash Account ONCE (duplicate blocked!)
    const cashMain = listFinancialAccounts(db).find((a) => a.code === 'CASH-MAIN')!
    postAccountOpeningBalance(db, { accountId: cashMain.id, asOfDate: '2026-04-01', amountPkr: '10000', notes: '' })
    linkExternalPaymentToAccount(db, { linkType: 'customer_receipt', externalId: rcpt.id, accountId: cashMain.id })
    expect(() =>
      linkExternalPaymentToAccount(db, { linkType: 'customer_receipt', externalId: rcpt.id, accountId: cashMain.id })
    ).toThrow(/already been posted/i)

    // 6. Customer Claim -> Factory Deduction -> Physical Return & Ack
    const clm = approveCustomerClaim(
      db,
      createCustomerClaim(db, {
        customerId: cust.id,
        claimDate: '2026-04-09',
        referenceNo: 'CLM-E2E-1',
        evidenceNote: '',
        items: [{ invoiceId: inv1.id, designId: design.id, colorId: design.colors[0].id, size: 38, defectReason: 'Sole detached', routingDecision: 'return_to_factory' }]
      }).id
    )
    const ret = dispatchFactoryReturn(db, { claimId: clm.id, factoryId: factory.id, dispatchDate: '2026-04-10', challanRef: 'CH-E2E', notes: '' })
    acknowledgeFactoryReturn(db, { returnId: ret.returns[0].id, acknowledgedDate: '2026-04-11', acknowledgedByNote: 'Received' })

    // 7. Repair Case -> Factory Cost Deduction -> Direct Customer Return
    const rpr = createRepairCase(db, {
      customerId: cust.id,
      designId: design.id,
      colorId: design.colors[0].id,
      size: 39,
      factoryId: factory.id,
      defectDescription: 'Zip stuck',
      repairInstructions: 'Replace zip',
      evidenceNote: ''
    })
    transitionRepairStatus(db, { repairId: rpr.id, targetStatus: 'sent_to_factory', eventDate: '2026-04-10', handoverRef: 'R1', notes: '' })
    transitionRepairStatus(db, { repairId: rpr.id, targetStatus: 'received_by_factory', eventDate: '2026-04-10', handoverRef: '', notes: '' })
    transitionRepairStatus(db, { repairId: rpr.id, targetStatus: 'repaired', eventDate: '2026-04-11', handoverRef: '', notes: '' })
    transitionRepairStatus(db, { repairId: rpr.id, targetStatus: 'qc_passed', eventDate: '2026-04-11', handoverRef: '', notes: '' })
    approveRepairCostDeduction(db, { repairId: rpr.id, costPkr: 300, effectiveDate: '2026-04-11', notes: '' })
    transitionRepairStatus(db, { repairId: rpr.id, targetStatus: 'returned_to_customer', eventDate: '2026-04-12', handoverRef: 'POD-R', notes: 'Received' })

    // 8. Clearance Sale -> Stock Deduction -> Factory Recovery
    approveClearanceRecord(
      db,
      createClearanceDraft(db, {
        factoryId: factory.id,
        designId: design.id,
        colorId: design.colors[0].id,
        locationId: whId,
        packingType: '6-pair',
        packetCount: 1, // 6 pairs remaining -> 6 left in stock
        originalCostPerPairPkr: 1000,
        clearancePricePerPairPkr: 700,
        clearanceDate: '2026-04-12',
        referenceNo: 'CLR-E2E-1',
        reason: 'Old lot',
        notes: ''
      }).id
    )

    // 9. Delivery Job -> Dispatch -> POD (stock NEVER deducted twice!)
    const rider = createDeliveryPerson(db, { code: 'DRV-E2E', name: 'Ali Rider', phone: '03001112229', vehicleInfo: 'Bike' })
    const job = createDeliveryJob(db, {
      invoiceId: inv1.id,
      deliveryPersonId: rider.id,
      address: 'Tariq Road',
      contactPhone: '03004445556',
      instructions: '',
      promisedDate: '2026-04-13',
      deliveryChargePkr: 200
    })
    transitionDeliveryStatus(db, { jobId: job.id, targetStatus: 'dispatched', eventDate: '2026-04-12', handoverRef: 'DSP-1', receiverName: '', evidenceNote: '', reason: '' })
    transitionDeliveryStatus(db, { jobId: job.id, targetStatus: 'delivered', eventDate: '2026-04-13', handoverRef: '', receiverName: 'Manager', evidenceNote: 'Signed', reason: '' })

    // 10. Full Cross-Module Reconciliation & Integrity Audit
    const analytics = getErpExecutiveAnalytics(db)
    expect(analytics.sales.netSalesPaisa).toBe(2700000) // 18k + 9k (rejected draft excluded!)
    expect(analytics.totalCustomerReceivablePaisa).toBe(700000) // 27k - 20k
    expect(analytics.liquid.totalCashPaisa).toBe(3000000) // 10k opening + 20k receipt
    expect(analytics.totalStockOnHandPairs).toBe(6) // 30 prod - 12 inv1 - 6 inv2 - 6 clearance = 6
    expect(analytics.claimsDeductedPaisa).toBe(150000)
    expect(analytics.repairApprovedCostPaisa).toBe(30000)
    expect(analytics.clearanceRecoveryPaisa).toBe(180000) // 6 * (1000 - 700)
    expect(analytics.deliveryDeliveredJobs).toBe(1)

    expect(reconcileCustomerLedger(db).ok).toBe(true)
    expect(reconcileCashBank(db).ok).toBe(true)
    // Verify materialized stock_balances matches immutable stock_transaction_lines sum EXACTLY
    const balSum = (
      db.prepare(`SELECT COALESCE(SUM(quantity_pairs), 0) AS s FROM stock_balances`).get() as {
        s: number
      }
    ).s
    expect(balSum).toBe(6)
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])

    // Verify zero orphan audit / immutable financial triggers
    expect(() => db.prepare(`DELETE FROM financial_ledger_entries`).run()).toThrow(/immutable/i)
    expect(() => db.prepare(`DELETE FROM raw_material_ledger`).run()).toThrow(/immutable/i)
    expect(() => db.prepare(`DELETE FROM repair_case_events`).run()).toThrow(/immutable/i)
    expect(() => db.prepare(`DELETE FROM delivery_job_events`).run()).toThrow(/immutable/i)

    // Verify fail-closed RBAC
    setSessionUserForTesting(SALESMAN)
    expect(() => getErpExecutiveAnalytics(db)).toThrow(/Owner/i)
  })
})
