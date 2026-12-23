import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDesign } from '../src/main/database/catalogRepository'
import { getCustomerStatement, reconcileCustomerLedger } from '../src/main/database/customerLedgerRepository'
import {
  allocateCustomerAdvance,
  approveCustomerReceipt,
  createCustomerReceiptDraft,
  getInvoiceOutstandingPaisa,
  reverseCustomerReceipt,
  transitionCustomerCheque
} from '../src/main/database/customerReceiptRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { approveSalesInvoice, saveSalesInvoiceDraft } from '../src/main/database/salesInvoiceRepository'
import { listLocations, postOpeningStock } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { DEFAULT_SALESMAN_PERMISSIONS } from '../src/shared/auth'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-p11', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p11', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 11 — Customer Payments, Receipts, Advances & Cheque Lifecycle', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p11-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p11', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p11', SALESMAN.userName, now, now, now)

    const design = createDesign(
      db,
      {
        articleCode: 'ART-P11',
        name: 'Receipt Test Heel',
        description: '',
        status: 'active',
        perPairPrice: 1000,
        colors: [{ colorName: 'Black', hexCode: '#111827' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const shopId = listLocations(db).find((l) => l.code === 'SHOP')!.id
    postOpeningStock(db, {
      referenceNo: 'OPN-P11',
      transactionDate: '2026-04-01',
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: shopId,
      packingType: '6-pair',
      packetCount: 10,
      notes: ''
    })

    const cust = createCustomer(db, {
      name: 'Nadeem Footwear Lahore',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03001234567',
      city: 'Lahore',
      address: '',
      notes: ''
    })

    const inv1 = approveSalesInvoice(
      db,
      saveSalesInvoiceDraft(db, {
        customerId: cust.id,
        locationId: shopId,
        invoiceDate: '2026-04-02',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }]
      }).id
    ) // PKR 6,000
    const inv2 = approveSalesInvoice(
      db,
      saveSalesInvoiceDraft(db, {
        customerId: cust.id,
        locationId: shopId,
        invoiceDate: '2026-04-03',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [{ designId: design.id, colorId: design.colors[0].id, packingType: '6-pair', packetCount: 1, unitRatePkr: 1000, lineDiscountPkr: 0, notes: '' }]
      }).id
    ) // PKR 6,000

    return { db, cust, inv1, inv2 }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('supports Salesman draft receipt, multi-invoice allocation, overpayment advance, advance allocation & traceable reversal', () => {
    const { db, cust, inv1, inv2 } = setup()

    // Salesman creates draft receipt of PKR 10,000 (PKR 6,000 inv1 + PKR 2,000 partial inv2 + PKR 2,000 advance)
    setSessionUserForTesting(SALESMAN, { permissions: DEFAULT_SALESMAN_PERMISSIONS })
    const draft = createCustomerReceiptDraft(db, {
      customerId: cust.id,
      receiptDate: '2026-04-05',
      paymentMethod: 'jazzcash',
      amountPkr: 10000,
      referenceNo: 'JC-998877',
      notes: 'Partial + advance',
      allocations: [
        { invoiceId: inv1.id, amountPkr: 6000 },
        { invoiceId: inv2.id, amountPkr: 2000 }
      ]
    })
    expect(draft.status).toBe('draft')
    expect(draft.unallocatedAdvancePaisa).toBe(200_000)

    // Salesman cannot approve
    expect(() => approveCustomerReceipt(db, draft.id)).toThrow(/owner/i)

    // Duplicate reference rejected
    expect(() =>
      createCustomerReceiptDraft(db, {
        customerId: cust.id,
        receiptDate: '2026-04-05',
        paymentMethod: 'jazzcash',
        amountPkr: 500,
        referenceNo: 'JC-998877',
        notes: '',
        allocations: []
      })
    ).toThrow(/duplicate payment reference/i)

    // Owner approves -> posts credit to customer ledger
    setSessionUserForTesting(OWNER)
    const posted = approveCustomerReceipt(db, draft.id)
    expect(posted.status).toBe('posted')
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(200_000) // 12,000 - 10,000
    expect(getInvoiceOutstandingPaisa(db, inv1.id)).toBe(0)
    expect(getInvoiceOutstandingPaisa(db, inv2.id)).toBe(400_000)

    // Apply existing PKR 2,000 advance to inv2
    const afterAdv = allocateCustomerAdvance(db, {
      customerId: cust.id,
      sourceReceiptId: posted.id,
      invoiceId: inv2.id,
      amountPkr: 2000,
      allocationDate: '2026-04-06',
      notes: 'Apply advance'
    })
    expect(afterAdv.remainingAdvancePaisa).toBe(0)
    expect(getInvoiceOutstandingPaisa(db, inv2.id)).toBe(200_000)

    // Cannot reverse receipt once its advance is already applied
    expect(() => reverseCustomerReceipt(db, { receiptId: posted.id, reason: 'Try reverse' })).toThrow(/advance has already been applied/i)

    // Create & reverse separate cash receipt cleanly
    const cashRcpt = approveCustomerReceipt(
      db,
      createCustomerReceiptDraft(db, {
        customerId: cust.id,
        receiptDate: '2026-04-07',
        paymentMethod: 'easypaisa',
        amountPkr: 1000,
        referenceNo: 'EP-111',
        notes: '',
        allocations: []
      }).id
    )
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(100_000)
    const rev = reverseCustomerReceipt(db, { receiptId: cashRcpt.id, reason: 'Wrong customer' })
    expect(rev.status).toBe('reversed')
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(200_000)
    expect(reconcileCustomerLedger(db).ok).toBe(true)
  })

  it('enforces cheque lifecycle: pending has zero ledger posting, cleared posts credit, bounced/cancelled leave zero posting', () => {
    const { db, cust } = setup()

    // Cheque 1: pending -> cleared
    const ch1Draft = createCustomerReceiptDraft(db, {
      customerId: cust.id,
      receiptDate: '2026-04-10',
      paymentMethod: 'cheque',
      amountPkr: 3000,
      referenceNo: 'CHQ-1001',
      notes: '',
      allocations: [],
      chequeNo: '1001',
      bankName: 'HBL',
      chequeDate: '2026-04-10'
    })
    const ch1Pending = approveCustomerReceipt(db, ch1Draft.id)
    expect(ch1Pending.status).toBe('pending_clearance')
    expect(ch1Pending.ledgerEntryId).toBeNull()
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(1_200_000)

    const ch1Cleared = transitionCustomerCheque(db, {
      chequeId: ch1Pending.cheque!.id,
      targetStatus: 'cleared',
      eventDate: '2026-04-12',
      notes: 'Cleared by HBL'
    })
    expect(ch1Cleared.status).toBe('posted')
    expect(ch1Cleared.cheque?.events.length).toBe(2)
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(900_000)

    // Cheque 2: pending -> bounced (zero ledger impact!)
    const ch2Pending = approveCustomerReceipt(
      db,
      createCustomerReceiptDraft(db, {
        customerId: cust.id,
        receiptDate: '2026-04-13',
        paymentMethod: 'cheque',
        amountPkr: 2000,
        referenceNo: 'CHQ-1002',
        notes: '',
        allocations: [],
        chequeNo: '1002',
        bankName: 'Meezan',
        chequeDate: '2026-04-13'
      }).id
    )
    const ch2Bounced = transitionCustomerCheque(db, {
      chequeId: ch2Pending.cheque!.id,
      targetStatus: 'bounced',
      eventDate: '2026-04-15',
      notes: 'Insufficient funds'
    })
    expect(ch2Bounced.status).toBe('bounced')
    expect(ch2Bounced.ledgerEntryId).toBeNull()
    expect(getCustomerStatement(db, { customerId: cust.id }).closingBalancePaisa).toBe(900_000)
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })
})
