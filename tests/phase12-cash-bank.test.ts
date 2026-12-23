import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  approveFinancialVoucher,
  createExpenseCategory,
  createFinancialAccount,
  createFinancialTransfer,
  createFinancialVoucher,
  getAccountStatement,
  linkExternalPaymentToAccount,
  listExpenseCategories,
  listFinancialAccounts,
  listUnifiedCheques,
  performBankReconciliation,
  performDailyCashClosing,
  postAccountOpeningBalance,
  reconcileCashBank,
  reverseFinancialTransfer,
  reverseFinancialVoucher
} from '../src/main/database/cashBankRepository'
import { createDesign } from '../src/main/database/catalogRepository'
import {
  approveCustomerReceipt,
  createCustomerReceiptDraft
} from '../src/main/database/customerReceiptRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import {
  approveSalesInvoice,
  saveSalesInvoiceDraft
} from '../src/main/database/salesInvoiceRepository'
import { listLocations, postOpeningStock } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'

const OWNER = { userId: 'owner-p12', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = {
  userId: 'sales-p12',
  userName: 'Salesman',
  userRole: 'salesman' as const,
  permissions: ['cash_bank.view', 'cash_bank.voucher.draft']
}

describe('Phase 12 — Cash & Bank Management', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p12-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p12', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p12', SALESMAN.userName, now, now, now)
    db.prepare(
      `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at) VALUES (?, ?, ?, ?, ?)`
    ).run('perm-p12-1', SALESMAN.userId, 'cash_bank.view', OWNER.userId, now)
    db.prepare(
      `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at) VALUES (?, ?, ?, ?, ?)`
    ).run('perm-p12-2', SALESMAN.userId, 'cash_bank.voucher.draft', OWNER.userId, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('supports cash/bank/wallet accounts, opening balances, vouchers, expenses, transfers, reversals & statements', () => {
    const { db } = setup()

    // Seeded CASH-MAIN exists
    const initial = listFinancialAccounts(db)
    const cashMain = initial.find((a) => a.code === 'CASH-MAIN')!
    expect(cashMain).toBeTruthy()
    expect(cashMain.balancePaisa).toBe(0)

    // Create Bank, JazzCash & Easypaisa accounts
    const hbl = createFinancialAccount(db, {
      accountType: 'bank',
      code: 'BANK-HBL',
      accountName: 'HBL Business Current',
      bankName: 'HBL',
      accountNumber: '1234-5678',
      iban: '',
      branch: 'Shah Alam',
      allowNegative: false,
      isDefault: true
    })
    const jc = createFinancialAccount(db, {
      accountType: 'jazzcash',
      code: 'JC-01',
      accountName: 'Shop JazzCash',
      bankName: 'JazzCash',
      accountNumber: '0300-1112223',
      iban: '',
      branch: '',
      allowNegative: false,
      isDefault: false
    })
    const ep = createFinancialAccount(db, {
      accountType: 'easypaisa',
      code: 'EP-01',
      accountName: 'Shop Easypaisa',
      bankName: 'Easypaisa',
      accountNumber: '0345-1112223',
      iban: '',
      branch: '',
      allowNegative: false,
      isDefault: false
    })
    expect(ep.accountType).toBe('easypaisa')

    // Opening balances (and block duplicate active opening balance)
    postAccountOpeningBalance(db, {
      accountId: cashMain.id,
      asOfDate: '2026-04-01',
      amountPkr: '50000',
      notes: 'Initial cash drawer'
    })
    expect(() =>
      postAccountOpeningBalance(db, {
        accountId: cashMain.id,
        asOfDate: '2026-04-01',
        amountPkr: '1000',
        notes: 'Duplicate'
      })
    ).toThrow(/already has an active opening balance/i)

    postAccountOpeningBalance(db, {
      accountId: hbl.id,
      asOfDate: '2026-04-01',
      amountPkr: '200000',
      notes: 'Initial HBL balance'
    })

    // Expense category & voucher
    const customCat = createExpenseCategory(db, { code: 'FUEL', name: 'Generator Fuel' })
    expect(listExpenseCategories(db).some((c) => c.id === customCat.id)).toBe(true)

    const exp = createFinancialVoucher(db, {
      voucherType: 'expense',
      voucherDate: '2026-04-02',
      accountId: cashMain.id,
      counterpartyName: 'PSO Station',
      expenseCategoryId: customCat.id,
      referenceNo: 'REF-FUEL-1',
      amountPkr: '5000.50',
      description: 'Fuel refill',
      autoPost: true
    })
    expect(exp.status).toBe('posted')
    expect(exp.amountPaisa).toBe(500050)

    // Duplicate posted reference rejected
    expect(() =>
      createFinancialVoucher(db, {
        voucherType: 'expense',
        voucherDate: '2026-04-02',
        accountId: cashMain.id,
        counterpartyName: 'PSO Station',
        expenseCategoryId: customCat.id,
        referenceNo: 'REF-FUEL-1',
        amountPkr: '100',
        description: 'Duplicate ref',
        autoPost: true
      })
    ).toThrow()

    // Transfer Cash -> JazzCash
    const trf = createFinancialTransfer(db, {
      transferDate: '2026-04-02',
      fromAccountId: cashMain.id,
      toAccountId: jc.id,
      amountPkr: '10000',
      referenceNo: 'TRF-JC-1',
      notes: 'Wallet topup'
    })
    expect(trf.status).toBe('posted')

    // Prohibit negative balance
    expect(() =>
      createFinancialTransfer(db, {
        transferDate: '2026-04-02',
        fromAccountId: jc.id,
        toAccountId: hbl.id,
        amountPkr: '99999',
        referenceNo: 'OVER',
        notes: ''
      })
    ).toThrow(/Insufficient balance/i)

    // Immutability triggers block UPDATE & DELETE on financial_ledger_entries
    expect(() =>
      db.prepare(`UPDATE financial_ledger_entries SET amount_paisa = 1`).run()
    ).toThrow(/immutable/i)
    expect(() => db.prepare(`DELETE FROM financial_ledger_entries`).run()).toThrow(/immutable/i)

    // Reverse expense voucher & transfer via traceable opposite entries
    const revExp = reverseFinancialVoucher(db, { id: exp.id, reason: 'Entered wrong bill' })
    expect(revExp.status).toBe('reversed')
    expect(revExp.reversalLedgerEntryId).toBeTruthy()

    const revTrf = reverseFinancialTransfer(db, { id: trf.id, reason: 'Cancelled topup' })
    expect(revTrf.status).toBe('reversed')

    // Cash main should be back to exactly 50,000.00 PKR after reversals
    const stmt = getAccountStatement(db, {
      accountId: cashMain.id,
      dateFrom: '2026-04-01'
    })
    expect(stmt.closingBalancePaisa).toBe(5000000)

    // Daily cash closing with variance (before today's reversals, 2026-04-02 had 50,000 - 5,000.50 - 10,000 = 34,999.50)
    const closing = performDailyCashClosing(db, {
      accountId: cashMain.id,
      closingDate: '2026-04-02',
      physicalCountedPkr: '34499.50',
      notes: 'Short PKR 500'
    })
    expect(closing.expectedClosingPaisa).toBe(3499950)
    expect(closing.variancePaisa).toBe(-50000)

    // Bank reconciliation with matched & unmatched items
    const hblStmt = getAccountStatement(db, { accountId: hbl.id })
    const rec = performBankReconciliation(db, {
      accountId: hbl.id,
      statementDate: '2026-04-02',
      statementRef: 'HBL-APR-01',
      statementClosingPkr: '200000',
      matchedEntryIds: [hblStmt.entries[0].id],
      notes: 'Exact match'
    })
    expect(rec.differencePaisa).toBe(0)
    expect(rec.matchedCount).toBe(1)
    expect(rec.unmatchedCount).toBe(0)

    // Integrity audit & SQLite checks
    const audit = reconcileCashBank(db)
    expect(audit.ok).toBe(true)
    expect(audit.totalCashPaisa).toBe(5000000)
    expect(audit.totalBankPaisa).toBe(20000000)
    expect(db.pragma('integrity_check')).toEqual([{ integrity_check: 'ok' }])
    expect(db.pragma('foreign_key_check')).toEqual([])
  })

  it('links customer receipt once, tracks unified cheque view, and enforces RBAC', () => {
    const { db, dir } = setup()
    const cashMain = listFinancialAccounts(db).find((a) => a.code === 'CASH-MAIN')!

    // Setup catalog, stock, customer, invoice, receipt
    const design = createDesign(
      db,
      {
        articleCode: 'ART-P12',
        name: 'Cash Bank Test Shoe',
        description: '',
        status: 'active',
        perPairPrice: 1000,
        colors: [{ colorName: 'Black', hexCode: '#000000' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    const shopId = listLocations(db).find((l) => l.code === 'SHOP')!.id
    postOpeningStock(db, {
      referenceNo: 'OPN-P12',
      transactionDate: '2026-04-01',
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: shopId,
      packingType: '6-pair',
      packetCount: 5,
      notes: ''
    })
    const cust = createCustomer(db, {
      name: 'Bilal Traders',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03009998887',
      city: 'Karachi',
      address: '',
      notes: ''
    })
    const inv = approveSalesInvoice(
      db,
      saveSalesInvoiceDraft(db, {
        customerId: cust.id,
        locationId: shopId,
        invoiceDate: '2026-04-02',
        invoiceDiscountPkr: 0,
        notes: '',
        lines: [
          {
            designId: design.id,
            colorId: design.colors[0].id,
            packingType: '6-pair',
            packetCount: 1,
            unitRatePkr: 1000,
            lineDiscountPkr: 0,
            notes: ''
          }
        ]
      }).id
    )
    const rcpt = approveCustomerReceipt(
      db,
      createCustomerReceiptDraft(db, {
        customerId: cust.id,
        receiptDate: '2026-04-03',
        paymentMethod: 'cash',
        referenceNo: 'CR-P12-1',
        amountPkr: 6000,
        notes: '',
        allocations: [{ invoiceId: inv.id, amountPkr: 6000 }]
      }).id
    )

    // Link receipt to CASH-MAIN once
    const linked = linkExternalPaymentToAccount(db, {
      linkType: 'customer_receipt',
      externalId: rcpt.id,
      accountId: cashMain.id
    })
    expect(linked.amountPaisa).toBe(600000)

    // Second link must be rejected (no double posting!)
    expect(() =>
      linkExternalPaymentToAccount(db, {
        linkType: 'customer_receipt',
        externalId: rcpt.id,
        accountId: cashMain.id
      })
    ).toThrow(/already been posted/i)

    // Create cheque receipt and verify unified cheque view
    createCustomerReceiptDraft(db, {
      customerId: cust.id,
      receiptDate: '2026-04-04',
      paymentMethod: 'cheque',
      referenceNo: 'CHQ-P12-99',
      amountPkr: 2500,
      notes: '',
      allocations: [],
      chequeNo: 'CHQ-P12-99',
      bankName: 'Meezan',
      chequeDate: '2026-04-10'
    })
    const chqList = listUnifiedCheques(db)
    expect(chqList.length).toBeGreaterThanOrEqual(1)
    expect(chqList[0].direction).toBe('received')

    // RBAC: Salesman can draft voucher, CANNOT post, approve, create account, or transfer
    setSessionUserForTesting(SALESMAN, {
      permissions: ['cash_bank.view', 'cash_bank.voucher.draft']
    })
    const draft = createFinancialVoucher(db, {
      voucherType: 'receipt_voucher',
      voucherDate: '2026-04-04',
      accountId: cashMain.id,
      counterpartyName: 'Walk-in',
      referenceNo: '',
      amountPkr: '500',
      description: 'Draft by salesman',
      autoPost: false
    })
    expect(draft.status).toBe('draft')

    expect(() => approveFinancialVoucher(db, draft.id)).toThrow(/Owner/i)
    expect(() =>
      createFinancialAccount(db, {
        accountType: 'bank',
        code: 'NOPE',
        accountName: 'Unauthorized',
        bankName: '',
        accountNumber: '',
        iban: '',
        branch: '',
        allowNegative: false,
        isDefault: false
      })
    ).toThrow(/Owner/i)
    expect(() =>
      createFinancialTransfer(db, {
        transferDate: '2026-04-04',
        fromAccountId: cashMain.id,
        toAccountId: cashMain.id,
        amountPkr: '100',
        referenceNo: '',
        notes: ''
      })
    ).toThrow(/Owner/i)
  })
})
