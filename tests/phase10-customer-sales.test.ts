import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  commitHistoricalCustomerImport,
  stageHistoricalCustomerImport
} from '../src/main/database/customerImportRepository'
import {
  getCustomerStatement,
  reconcileCustomerLedger
} from '../src/main/database/customerLedgerRepository'
import {
  createCustomer,
  setCustomerStatus,
  updateCustomer
} from '../src/main/database/customerRepository'
import {
  approveSalesInvoice,
  rejectSalesInvoiceDraft,
  reverseSalesInvoice,
  reviseRejectedInvoiceDraft,
  saveSalesInvoiceDraft
} from '../src/main/database/salesInvoiceRepository'
import { listLocations, postOpeningStock } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { DEFAULT_SALESMAN_PERMISSIONS } from '../src/shared/auth'
import { createDefaultPackingConfig } from '../src/shared/catalog'
import { SalesInvoiceLineInputSchema } from '../src/shared/salesInvoices'

const OWNER = {
  userId: 'owner-1',
  userName: 'Owner Admin',
  userRole: 'owner' as const
}
const SALESMAN = {
  userId: 'sales-1',
  userName: 'Ali Salesman',
  userRole: 'salesman' as const,
  permissions: new Set<string>(DEFAULT_SALESMAN_PERMISSIONS)
}

describe('Phase 10 — Customer Master, Sales Invoices, Customer Ledger & Historical Import', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p10-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-test', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-test', SALESMAN.userName, now, now, now)
    const insPerm = db.prepare(
      `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at) VALUES (?, ?, ?, ?, ?)`
    )
    for (const k of DEFAULT_SALESMAN_PERMISSIONS) {
      insPerm.run(`p-${k}`, SALESMAN.userId, k, OWNER.userId, now)
    }

    const design = createDesign(
      db,
      {
        articleCode: 'ART-P10',
        name: 'Phase 10 Heel',
        description: 'Test',
        status: 'active',
        perPairPrice: 1200,
        colors: [{ colorName: 'Black', hexCode: '#111827' }],
        packings: [
          createDefaultPackingConfig('6-pair', true),
          createDefaultPackingConfig('12-pair', true)
        ],
        removeImage: false
      },
      dir
    )

    const locs = listLocations(db)
    const shopId = locs.find((l) => l.code === 'SHOP')!.id
    const whId = locs.find((l) => l.code === 'WAREHOUSE')!.id

    postOpeningStock(db, {
      referenceNo: 'OPN-P10-SHOP',
      transactionDate: '2026-01-01',
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: shopId,
      packingType: '12-pair',
      packetCount: 3, // 36 pairs (6 each size 36-41)
      notes: 'Shop stock'
    })

    return { db, design, shopId, whId }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('creates immutable CUS-0001 customers, enforces DB trigger, and preserves history on deactivation', () => {
    const { db } = setup()
    const c1 = createCustomer(db, {
      name: 'Al-Noor Shoes Lahore',
      customerType: 'wholesaler',
      contactPerson: 'Aslam',
      phone: '03001112223',
      city: 'Lahore',
      address: 'Shah Alam Market',
      notes: '',
      openingBalancePkr: 50000,
      openingBalanceDirection: 'debit',
      openingBalanceDate: '2026-01-01'
    })
    expect(c1.customerCode).toBe('CUS-0001')
    expect(c1.currentBalancePaisa).toBe(5_000_000)

    expect(() =>
      db.prepare(`UPDATE customers SET customer_code = 'CUS-9999' WHERE id = ?`).run(c1.id)
    ).toThrow(/immutable/i)

    const updated = updateCustomer(db, {
      id: c1.id,
      name: 'Al-Noor Wholesale',
      customerType: 'wholesaler',
      contactPerson: 'Aslam',
      phone: '03001112223',
      city: 'Lahore',
      address: 'Updated Plaza',
      notes: ''
    })
    expect(updated.customerCode).toBe('CUS-0001')
    expect(updated.name).toBe('Al-Noor Wholesale')

    const inactive = setCustomerStatus(db, c1.id, 'inactive')
    expect(inactive.status).toBe('inactive')
    expect(inactive.currentBalancePaisa).toBe(5_000_000)
    expect(reconcileCustomerLedger(db).ok).toBe(true)
  })

  it('enforces Model B historical boundaries, same-date opening priority, idempotency & variance block', () => {
    const { db } = setup()
    const c = createCustomer(db, {
      name: 'City Walk Karachi',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03215550000',
      city: 'Karachi',
      address: '',
      notes: ''
    })

    // Rejects entry_date >= cutoff_date
    const badBatch = stageHistoricalCustomerImport(db, {
      customerId: c.id,
      importMode: 'combined',
      openingBalanceEffectiveDate: '2026-03-01',
      historicalStartDate: '2026-03-01',
      cutoffDate: '2026-04-01',
      openingAmountPkr: 10000,
      openingDirection: 'credit',
      expectedClosingPkr: 20000,
      sourceFilename: 'bad.csv',
      rows: [
        { entryDate: '2026-04-01', externalRef: 'CUTOFF-BAD', entryType: 'historical_sale', direction: 'debit', amountPkr: 5000, description: '' }
      ]
    })
    expect(badBatch.errorCount).toBe(1)
    expect(badBatch.reconciliationPassed).toBe(false)
    expect(() => commitHistoricalCustomerImport(db, badBatch.batchId)).toThrow(/cannot commit/i)

    // Valid combined batch: -10,000 + 45,000 (same day 2026-03-01!) - 15,000 = 20,000 DR
    const good = stageHistoricalCustomerImport(db, {
      customerId: c.id,
      importMode: 'combined',
      openingBalanceEffectiveDate: '2026-03-01',
      historicalStartDate: '2026-03-01',
      cutoffDate: '2026-04-01',
      openingAmountPkr: 10000,
      openingDirection: 'credit',
      expectedClosingPkr: 20000,
      sourceFilename: 'good.csv',
      rows: [
        { entryDate: '2026-03-01', externalRef: 'LEG-1', entryType: 'historical_sale', direction: 'debit', amountPkr: 45000, description: 'Same day sale' },
        { entryDate: '2026-03-31', externalRef: 'LEG-2', entryType: 'historical_receipt', direction: 'credit', amountPkr: 15000, description: 'Last day receipt' }
      ]
    })
    expect(good.reconciliationPassed).toBe(true)
    const committed = commitHistoricalCustomerImport(db, good.batchId)
    expect(committed.postedCount).toBe(3)

    // Same-date ordering: opening (prio 0) MUST precede historical (prio 1)
    const stmt = getCustomerStatement(db, { customerId: c.id })
    expect(stmt.rows[0].originKind).toBe('opening')
    expect(stmt.rows[0].runningBalancePaisa).toBe(-1_000_000)
    expect(stmt.rows[1].originKind).toBe('historical')
    expect(stmt.rows[1].runningBalancePaisa).toBe(3_500_000)
    expect(stmt.closingBalancePaisa).toBe(2_000_000)

    // Idempotent re-import skips duplicates cleanly
    const reimport = stageHistoricalCustomerImport(db, {
      customerId: c.id,
      importMode: 'historical_detail',
      historicalStartDate: '2026-03-01',
      cutoffDate: '2026-04-01',
      expectedClosingPkr: 30000,
      sourceFilename: 'good-again.csv',
      rows: [
        { entryDate: '2026-03-01', externalRef: 'LEG-1', entryType: 'historical_sale', direction: 'debit', amountPkr: 45000, description: '' },
        { entryDate: '2026-03-31', externalRef: 'LEG-2', entryType: 'historical_receipt', direction: 'credit', amountPkr: 15000, description: '' }
      ]
    })
    expect(reimport.duplicateCount).toBe(2)
    expect(reimport.validCount).toBe(0)
    expect(commitHistoricalCustomerImport(db, reimport.batchId).postedCount).toBe(0)
    expect(reconcileCustomerLedger(db).ok).toBe(true)
  })

  it('validates strict 6/12 packing, Salesman SHOP-only RBAC, draft rejection retention, SINV numbering, atomic approval & pre-handover-only reversal', () => {
    const { db, design, shopId, whId } = setup()
    const cust = createCustomer(db, {
      name: 'Star Footwear Multan',
      customerType: 'retailer',
      contactPerson: '',
      phone: '03007778888',
      city: 'Multan',
      address: '',
      notes: ''
    })

    // Reject loose-pair / extra size keys
    expect(() =>
      SalesInvoiceLineInputSchema.parse({
        designId: design.id,
        colorId: design.colors[0].id,
        packingType: '6-pair',
        packetCount: 1,
        unitRatePkr: 1200,
        size36: 1
      })
    ).toThrow()

    // Salesman cannot use WAREHOUSE or create/approve/reverse
    setSessionUserForTesting(SALESMAN, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    expect(() =>
      saveSalesInvoiceDraft(db, {
        customerId: cust.id,
        locationId: whId,
        invoiceDate: '2026-04-01',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1200, lineDiscountPkr: 0, notes: '' }]
      })
    ).toThrow(/SHOP/i)

    // Salesman creates valid draft with discount on SHOP
    const draft1 = saveSalesInvoiceDraft(db, {
      customerId: cust.id,
      locationId: shopId,
      invoiceDate: '2026-04-01',
      invoiceDiscountPkr: 600,
      notes: '',
      lines: [
        { designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 2, unitRatePkr: 1150, lineDiscountPkr: 200, notes: '' }
      ]
    })
    expect(draft1.draftNo).toBe('DRF-000001')
    expect(draft1.invoiceNo).toBeNull()
    expect(draft1.netTotalPaisa).toBe(12 * 115000 - 20000 - 60000)
    expect(() => approveSalesInvoice(db, draft1.id)).toThrow(/owner/i)

    // Owner rejects draft1 -> retained forever, NO SINV consumed
    setSessionUserForTesting(OWNER)
    const rej = rejectSalesInvoiceDraft(db, { invoiceId: draft1.id, reason: 'Discount too high' })
    expect(rej.status).toBe('rejected')
    expect(rej.invoiceNo).toBeNull()
    expect(rej.rejectionReason).toBe('Discount too high')
    expect(() => approveSalesInvoice(db, rej.id)).toThrow(/cannot be approved/i)

    // Revise rejected draft -> new DRF-000002 referencing rejected id
    const draft2 = reviseRejectedInvoiceDraft(db, rej.id)
    expect(draft2.draftNo).toBe('DRF-000002')
    expect(draft2.revisedFromInvoiceId).toBe(rej.id)

    // Approve draft2 -> assigns SINV-000001 (rejected draft consumed NO SINV!)
    const approved = approveSalesInvoice(db, draft2.id)
    expect(approved.invoiceNo).toBe('SINV-000001')
    expect(approved.status).toBe('approved')

    // Ledger & stock updated atomically
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(approved.netTotalPaisa)
    const shop36 = db
      .prepare(`SELECT quantity_pairs FROM stock_balances WHERE design_id=? AND color_id=? AND location_id=? AND size=36`)
      .get(design.id, design.colors[0].id, shopId) as { quantity_pairs: number }
    expect(shop36.quantity_pairs).toBe(4) // 6 - 2

    // Post-handover reversal strictly BLOCKED
    expect(() =>
      reverseSalesInvoice(db, {
        invoiceId: approved.id,
        physicalGoodsVerified: true,
        notHandedOverConfirmed: false,
        reason: 'Already delivered'
      })
    ).toThrow(/pre-handover/i)

    // Valid pre-handover reversal restores stock & posts credit
    const reversed = reverseSalesInvoice(db, {
      invoiceId: approved.id,
      physicalGoodsVerified: true,
      notHandedOverConfirmed: true,
      reason: 'Cancelled before dispatch'
    })
    expect(reversed.status).toBe('reversed')
    expect(reversed.reversalMode).toBe('pre_handover')
    expect(reversed.stockRestored).toBe(true)

    const shop36Restored = db
      .prepare(`SELECT quantity_pairs FROM stock_balances WHERE design_id=? AND color_id=? AND location_id=? AND size=36`)
      .get(design.id, design.colors[0].id, shopId) as { quantity_pairs: number }
    expect(shop36Restored.quantity_pairs).toBe(6)
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(0)
    expect(reconcileCustomerLedger(db).ok).toBe(true)

    // Ledger immutability triggers
    expect(() => db.prepare(`DELETE FROM customer_ledger_entries`).run()).toThrow(/immutable/i)
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
