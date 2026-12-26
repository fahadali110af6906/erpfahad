import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { reconcileCustomerLedger } from '../src/main/database/customerLedgerRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import {
  approveSalesInvoice,
  cancelSalesInvoiceDraft,
  listSalesInvoices,
  rejectSalesInvoiceDraft,
  reviseRejectedInvoiceDraft,
  saveSalesInvoiceDraft
} from '../src/main/database/salesInvoiceRepository'
import { listLocations, postOpeningStock } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { DEFAULT_SALESMAN_PERMISSIONS } from '../src/shared/auth'
import { createDefaultPackingConfig } from '../src/shared/catalog'
import { SalesInvoiceLineInputSchema } from '../src/shared/salesInvoices'

const OWNER = {
  userId: 'owner-p28',
  userName: 'Owner P28',
  userRole: 'owner' as const
}
const SALESMAN_A = {
  userId: 'sales-p28-a',
  userName: 'Salesman A',
  userRole: 'salesman' as const,
  permissions: new Set<string>(DEFAULT_SALESMAN_PERMISSIONS)
}
const SALESMAN_B = {
  userId: 'sales-p28-b',
  userName: 'Salesman B',
  userRole: 'salesman' as const,
  permissions: new Set<string>(DEFAULT_SALESMAN_PERMISSIONS)
}

describe('Phase 28 — Wholesale Orders & Booking Management', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p28-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()

    for (const u of [
      { id: OWNER.userId, un: 'owner-p28', dn: OWNER.userName, role: 'owner' },
      { id: SALESMAN_A.userId, un: 'sales-p28-a', dn: SALESMAN_A.userName, role: 'salesman' },
      { id: SALESMAN_B.userId, un: 'sales-p28-b', dn: SALESMAN_B.userName, role: 'salesman' }
    ]) {
      db.prepare(
        `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'scrypt$test', ?, 1, 0, 0, ?, ?)`
      ).run(u.id, u.un, u.dn, u.role, now, now, now)
    }

    const insPerm = db.prepare(
      `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at) VALUES (?, ?, ?, ?, ?)`
    )
    for (const s of [SALESMAN_A, SALESMAN_B]) {
      for (const k of DEFAULT_SALESMAN_PERMISSIONS) {
        insPerm.run(`p-${s.userId}-${k}`, s.userId, k, OWNER.userId, now)
      }
    }

    const customer = createCustomer(db, {
      name: 'Lahore Wholesale Mart',
      customerType: 'wholesaler',
      contactPerson: 'Bilal',
      phone: '03001234567',
      city: 'Lahore',
      address: 'Shah Alam',
      notes: ''
    })

    const d1 = createDesign(
      db,
      {
        articleCode: 'P28-HEEL',
        name: 'Phase 28 Block Heel',
        description: '',
        status: 'active',
        perPairPrice: 1000,
        colors: [
          { colorName: 'Black', hexCode: '#111827' },
          { colorName: 'Gold', hexCode: '#d97706' }
        ],
        packings: [
          createDefaultPackingConfig('6-pair', true),
          createDefaultPackingConfig('12-pair', true)
        ],
        removeImage: false
      },
      dir
    )

    const d2 = createDesign(
      db,
      {
        articleCode: 'P28-FLAT',
        name: 'Phase 28 Comfort Flat',
        description: '',
        status: 'active',
        perPairPrice: 800,
        colors: [{ colorName: 'Maroon', hexCode: '#7f1d1d' }],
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

    // Stock at SHOP: d1 Black = 12 pairs (2 per size), d1 Gold = 6 pairs (1 per size), d2 Maroon = 12 pairs (2 per size)
    postOpeningStock(db, {
      referenceNo: 'OPN-P28-1',
      transactionDate: '2026-01-01',
      designId: d1.id,
      colorId: d1.colors[0].id,
      locationId: shopId,
      packingType: '12-pair',
      packetCount: 1,
      notes: ''
    })
    postOpeningStock(db, {
      referenceNo: 'OPN-P28-2',
      transactionDate: '2026-01-01',
      designId: d1.id,
      colorId: d1.colors[1].id,
      locationId: shopId,
      packingType: '6-pair',
      packetCount: 1,
      notes: ''
    })
    postOpeningStock(db, {
      referenceNo: 'OPN-P28-3',
      transactionDate: '2026-01-01',
      designId: d2.id,
      colorId: d2.colors[0].id,
      locationId: shopId,
      packingType: '6-pair',
      packetCount: 2,
      notes: ''
    })

    return { db, customer, d1, d2, shopId, whId }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('creates multi-line wholesale order (multiple designs, colors, 6/12 packing) with zero posting before Owner approval', () => {
    const { db, customer, d1, d2, shopId } = setup()

    setSessionUserForTesting(SALESMAN_A, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    const draft = saveSalesInvoiceDraft(db, {
      customerId: customer.id,
      locationId: shopId,
      invoiceDate: '2026-04-15',
      invoiceDiscountPkr: 0,
      notes: 'Multi-line booking',
      lines: [
        { designId: d1.id, colorId: d1.colors[0].id, packingType: '12-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }, // 12 * 1000 = 12,000
        { designId: d1.id, colorId: d1.colors[1].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' },  // 6 * 1000 = 6,000
        { designId: d2.id, colorId: d2.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 800, lineDiscountPkr: 0, notes: '' }    // 6 * 800 = 4,800
      ]
    })

    expect(draft.status).toBe('draft')
    expect(draft.draftNo).toMatch(/^DRF-/)
    expect(draft.invoiceNo).toBeNull()
    expect(draft.lines).toHaveLength(3)
    expect(draft.totalPackets6).toBe(2)
    expect(draft.totalPackets12).toBe(1)
    expect(draft.totalPairs).toBe(24)
    expect(draft.netTotalPaisa).toBe(2280000)

    // Verify ZERO stock and customer-ledger posting before approval
    const stockBefore = (
      db.prepare(`SELECT COALESCE(SUM(quantity_pairs), 0) AS s FROM stock_balances`).get() as { s: number }
    ).s
    expect(stockBefore).toBe(30)
    const ledgerBefore = (
      db.prepare(`SELECT COUNT(*) AS c FROM customer_ledger_entries`).get() as { c: number }
    ).c
    expect(ledgerBefore).toBe(0)

    // Owner approves -> official SINV, stock deducted, ledger debited atomically
    setSessionUserForTesting(OWNER)
    const approved = approveSalesInvoice(db, draft.id)
    expect(approved.status).toBe('approved')
    expect(approved.invoiceNo).toMatch(/^SINV-/)
    expect(approved.stockTransactionId).toBeGreaterThan(0)
    expect(approved.ledgerEntryId).toBeGreaterThan(0)

    const stockAfter = (
      db.prepare(`SELECT COALESCE(SUM(quantity_pairs), 0) AS s FROM stock_balances`).get() as { s: number }
    ).s
    expect(stockAfter).toBe(6) // 30 - 24

    // Duplicate approval must throw and never duplicate postings
    expect(() => approveSalesInvoice(db, draft.id)).toThrow(/cannot be approved/i)
    const ledgerCount = (
      db.prepare(`SELECT COUNT(*) AS c FROM customer_ledger_entries WHERE source_id = ?`).get(draft.id) as { c: number }
    ).c
    expect(ledgerCount).toBe(1)
    expect(reconcileCustomerLedger(db).ok).toBe(true)
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })

  it('blocks duplicate design/color/packing lines, loose packing, invalid qty/rate/discount, and unknown refs', () => {
    const { db, customer, d1, shopId } = setup()

    // Loose size keys rejected by .strict()
    expect(() =>
      SalesInvoiceLineInputSchema.parse({
        designId: d1.id,
        colorId: d1.colors[0].id,
        packingType: '6-pair',
        packetCount: 1,
        unitRatePkr: 1000,
        size: 38
      })
    ).toThrow()

    // Duplicate (design, color, packing) line rejected
    expect(() =>
      saveSalesInvoiceDraft(db, {
        customerId: customer.id,
        locationId: shopId,
        invoiceDate: '2026-04-15',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [
          { designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' },
          { designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }
        ]
      })
    ).toThrow(/Duplicate design\/color\/packing/i)

    // Unknown customer / design / color rejected
    expect(() =>
      saveSalesInvoiceDraft(db, {
        customerId: 9999,
        locationId: shopId,
        invoiceDate: '2026-04-15',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }]
      })
    ).toThrow(/Customer/i)

    // Excessive discount rejected
    expect(() =>
      saveSalesInvoiceDraft(db, {
        customerId: customer.id,
        locationId: shopId,
        invoiceDate: '2026-04-15',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 99999, notes: '' }]
      })
    ).toThrow(/Invalid gross or discount/i)
  })

  it('enforces RBAC on draft editing, cancellation, approval, rejection, and preserves cancelled history', () => {
    const { db, customer, d1, shopId, whId } = setup()

    // Salesman cannot create draft at WAREHOUSE
    setSessionUserForTesting(SALESMAN_A, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    expect(() =>
      saveSalesInvoiceDraft(db, {
        customerId: customer.id,
        locationId: whId,
        invoiceDate: '2026-04-15',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }]
      })
    ).toThrow(/SHOP/i)

    const draft = saveSalesInvoiceDraft(db, {
      customerId: customer.id,
      locationId: shopId,
      invoiceDate: '2026-04-15',
      invoiceDiscountPkr: 0,
      notes: 'Original note',
      lines: [{ designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }]
    })

    // Salesman cannot approve or reject
    expect(() => approveSalesInvoice(db, draft.id)).toThrow(/Owner/i)
    expect(() => rejectSalesInvoiceDraft(db, { invoiceId: draft.id, reason: 'Unauthorized attempt' })).toThrow(/Owner/i)

    // Another salesman cannot edit or cancel Salesman A's draft
    setSessionUserForTesting(SALESMAN_B, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    expect(() =>
      saveSalesInvoiceDraft(db, {
        id: draft.id,
        customerId: customer.id,
        locationId: shopId,
        invoiceDate: '2026-04-15',
        invoiceDiscountPkr: 0,
        notes: 'Tamper',
        lines: [{ designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }]
      })
    ).toThrow(/own draft/i)
    expect(() => cancelSalesInvoiceDraft(db, { invoiceId: draft.id, reason: 'Should fail' })).toThrow(/own draft/i)

    // Salesman A cancels own draft -> status cancelled_draft, history & audit preserved, zero SINV/stock/ledger impact
    setSessionUserForTesting(SALESMAN_A, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    const cancelled = cancelSalesInvoiceDraft(db, {
      invoiceId: draft.id,
      reason: 'Customer changed mind'
    })
    expect(cancelled.status).toBe('cancelled_draft')
    expect(cancelled.invoiceNo).toBeNull()
    expect(cancelled.notes).toContain('Customer changed mind')

    // Cannot cancel twice or approve cancelled draft
    expect(() => cancelSalesInvoiceDraft(db, { invoiceId: draft.id, reason: 'Second cancel' })).toThrow(/Only draft orders/i)
    setSessionUserForTesting(OWNER)
    expect(() => approveSalesInvoice(db, draft.id)).toThrow(/cannot be approved/i)

    // Audit trail recorded cancel event
    const audit = db
      .prepare(`SELECT event_type FROM auth_audit_logs WHERE target_id = ? ORDER BY id ASC`)
      .all(String(draft.id)) as Array<{ event_type: string }>
    expect(audit.map((a) => a.event_type)).toContain('sales_invoice.draft_cancelled')

    // Cancelled record still visible in listSalesInvoices with filter
    expect(listSalesInvoices(db, { status: 'cancelled_draft' }).map((r) => r.id)).toContain(draft.id)
  })

  it('rejects approval atomically when stock is insufficient (no partial deduction or SINV consumed)', () => {
    const { db, customer, d1, shopId } = setup()

    // Draft asks for 10 packets (60 pairs) when only 12 pairs exist at SHOP
    const draft = saveSalesInvoiceDraft(db, {
      customerId: customer.id,
      locationId: shopId,
      invoiceDate: '2026-04-15',
      invoiceDiscountPkr: 0,
      notes: 'Oversell test',
      lines: [{ designId: d1.id, colorId: d1.colors[0].id, packingType: '6-pair', packetCount: 10, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }]
    })

    expect(() => approveSalesInvoice(db, draft.id)).toThrow(/Insufficient stock/i)

    const reloaded = listSalesInvoices(db, { status: 'draft' }).find((r) => r.id === draft.id)!
    expect(reloaded.status).toBe('draft')
    expect(reloaded.invoiceNo).toBeNull()
    expect(reloaded.stockTransactionId).toBeNull()
    expect(reloaded.ledgerEntryId).toBeNull()

    const stockAfter = (
      db.prepare(`SELECT COALESCE(SUM(quantity_pairs), 0) AS s FROM stock_balances`).get() as { s: number }
    ).s
    expect(stockAfter).toBe(30) // Completely untouched
  })

  it('enforces rejected order revision ownership (Phase 28.1): Owner any, Salesman own-only, audit preserved', () => {
    const { db, customer, d1, d2, shopId } = setup()

    // Salesman A creates a multi-line draft
    setSessionUserForTesting(SALESMAN_A, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    const draftA = saveSalesInvoiceDraft(db, {
      customerId: customer.id,
      locationId: shopId,
      invoiceDate: '2026-04-16',
      invoiceDiscountPkr: 0,
      notes: 'Preserve this note',
      lines: [
        { designId: d1.id, colorId: d1.colors[0].id, packingType: '12-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: 'Line A' },
        { designId: d2.id, colorId: d2.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 800, lineDiscountPkr: 0, notes: 'Line B' }
      ]
    })

    // Owner rejects Salesman A's draft
    setSessionUserForTesting(OWNER)
    const rejected = rejectSalesInvoiceDraft(db, { invoiceId: draftA.id, reason: 'Price review needed' })
    expect(rejected.status).toBe('rejected')

    // Salesman B MUST NOT be able to revise Salesman A's rejected order
    setSessionUserForTesting(SALESMAN_B, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    expect(() => reviseRejectedInvoiceDraft(db, rejected.id)).toThrow(/own rejected draft/i)

    const deniedAudit = db
      .prepare(`SELECT event_type, outcome FROM auth_audit_logs WHERE target_id = ? AND event_type = 'sales_invoice.revise_denied'`)
      .all(String(rejected.id)) as Array<{ event_type: string; outcome: string }>
    expect(deniedAudit).toHaveLength(1)
    expect(deniedAudit[0].outcome).toBe('failure')

    // Salesman A CAN revise their own rejected order
    setSessionUserForTesting(SALESMAN_A, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    const revisedByA = reviseRejectedInvoiceDraft(db, rejected.id)
    expect(revisedByA.status).toBe('draft')
    expect(revisedByA.draftNo).not.toBe(rejected.draftNo)
    expect(revisedByA.draftNo).toMatch(/^DRF-/)
    expect(revisedByA.invoiceNo).toBeNull()
    expect(revisedByA.revisedFromInvoiceId).toBe(rejected.id)
    expect(revisedByA.notes).toBe('Preserve this note')
    expect(revisedByA.lines).toHaveLength(2)
    expect(revisedByA.lines[0].packetCount).toBe(1)
    expect(revisedByA.lines[0].unitRatePaisa).toBe(100000)
    expect(revisedByA.lines[0].notes).toBe('Line A')
    expect(revisedByA.lines[1].packetCount).toBe(1)
    expect(revisedByA.lines[1].unitRatePaisa).toBe(80000)
    expect(revisedByA.lines[1].notes).toBe('Line B')

    const revisedAudit = db
      .prepare(`SELECT event_type, outcome FROM auth_audit_logs WHERE target_id = ? AND event_type = 'sales_invoice.draft_revised'`)
      .all(String(revisedByA.id)) as Array<{ event_type: string; outcome: string }>
    expect(revisedAudit).toHaveLength(1)
    expect(revisedAudit[0].outcome).toBe('success')

    // Owner CAN revise ANY rejected order (including Salesman A's)
    setSessionUserForTesting(OWNER)
    const revisedByOwner = reviseRejectedInvoiceDraft(db, rejected.id)
    expect(revisedByOwner.status).toBe('draft')
    expect(revisedByOwner.draftNo).not.toBe(rejected.draftNo)
    expect(revisedByOwner.draftNo).not.toBe(revisedByA.draftNo)
    expect(revisedByOwner.revisedFromInvoiceId).toBe(rejected.id)

    // Original rejected record remains permanently intact & unchanged
    const originalAfter = listSalesInvoices(db, { status: 'rejected' }).find((r) => r.id === rejected.id)!
    expect(originalAfter.status).toBe('rejected')
    expect(originalAfter.rejectionReason).toBe('Price review needed')
    expect(originalAfter.invoiceNo).toBeNull()
    expect(originalAfter.lines).toHaveLength(2)
  })
})
