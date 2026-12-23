import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  createFinancialVoucher,
  listFinancialAccounts,
  postAccountOpeningBalance
} from '../src/main/database/cashBankRepository'
import { createDesign } from '../src/main/database/catalogRepository'
import { approveCustomerReceipt, createCustomerReceiptDraft } from '../src/main/database/customerReceiptRepository'
import { createCustomer } from '../src/main/database/customerRepository'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { getErpExecutiveAnalytics } from '../src/main/database/reportsRepository'
import { approveSalesInvoice, saveSalesInvoiceDraft } from '../src/main/database/salesInvoiceRepository'
import { listLocations, postOpeningStock } from '../src/main/database/stockRepository'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import { createDefaultPackingConfig } from '../src/shared/catalog'
import { buildUtf8Csv, toSafeCsvCell } from '../src/shared/reports'

const OWNER = { userId: 'owner-p19', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-p19', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 19 — Reports & Business Analytics', () => {
  const dirs: string[] = []

  function setup() {
    setSessionUserForTesting(OWNER)
    const dir = mkdtempSync(join(tmpdir(), 'af-p19-'))
    dirs.push(dir)
    const db = initDatabase(dir)
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'owner', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(OWNER.userId, 'owner-p19', OWNER.userName, now, now, now)
    db.prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_changed_at, is_active, must_change_password, failed_login_attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'salesman', 'scrypt$test', ?, 1, 0, 0, ?, ?)`
    ).run(SALESMAN.userId, 'sales-p19', SALESMAN.userName, now, now, now)
    return { db, dir }
  }

  afterEach(() => {
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('reconciles executive analytics against source ledgers, stock, cash/bank & enforces safe CSV + RBAC', () => {
    const { db, dir } = setup()

    // Safe CSV formula injection neutralization
    expect(toSafeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)")
    expect(buildUtf8Csv(['A'], [['=1+1']]).startsWith('\uFEFF')).toBe(true)

    const shopId = listLocations(db).find((l) => l.code === 'SHOP')!.id
    const cashMain = listFinancialAccounts(db).find((a) => a.code === 'CASH-MAIN')!
    postAccountOpeningBalance(db, {
      accountId: cashMain.id,
      asOfDate: '2026-04-01',
      amountPkr: '20000',
      notes: ''
    })
    createFinancialVoucher(db, {
      voucherType: 'expense',
      voucherDate: '2026-04-02',
      accountId: cashMain.id,
      counterpartyName: 'WAPDA',
      expenseCategoryId: 2,
      referenceNo: 'EL-01',
      amountPkr: '1500',
      description: 'Electricity',
      autoPost: true
    })

    const design = createDesign(
      db,
      {
        articleCode: 'RPT-D1',
        name: 'Analytics Pump',
        description: '',
        status: 'active',
        perPairPrice: 1000,
        colors: [{ colorName: 'Black', hexCode: '#000000' }],
        packings: [createDefaultPackingConfig('6-pair', true)],
        removeImage: false
      },
      dir
    )
    postOpeningStock(db, {
      referenceNo: 'OPN-P19',
      transactionDate: '2026-04-01',
      designId: design.id,
      colorId: design.colors[0].id,
      locationId: shopId,
      packingType: '6-pair',
      packetCount: 5,
      notes: ''
    })
    const cust = createCustomer(db, {
      name: 'Analytics Dealer',
      customerType: 'wholesaler',
      contactPerson: '',
      phone: '03001122334',
      city: 'Lahore',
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
    approveCustomerReceipt(
      db,
      createCustomerReceiptDraft(db, {
        customerId: cust.id,
        receiptDate: '2026-04-03',
        paymentMethod: 'cash',
        referenceNo: 'RCPT-P19',
        amountPkr: 2000,
        notes: '',
        allocations: [{ invoiceId: inv.id, amountPkr: 2000 }]
      }).id
    )

    const analytics = getErpExecutiveAnalytics(db, { dateFrom: '2026-04-01', dateTo: '2026-04-30' })
    expect(analytics.sales.netSalesPaisa).toBe(600000) // PKR 6,000
    expect(analytics.totalCustomerReceiptsPostedPaisa).toBe(200000) // PKR 2,000
    expect(analytics.totalCustomerReceivablePaisa).toBe(400000) // PKR 4,000 DR
    expect(analytics.liquid.totalCashPaisa).toBe(1850000) // 20,000 - 1,500
    expect(analytics.liquid.postedExpensesPaisa).toBe(150000)
    expect(analytics.totalStockOnHandPairs).toBe(24) // 30 - 6
    expect(analytics.documentedMarginPaisa).toBe(600000 - 150000)

    // Salesman blocked from Owner-only executive analytics
    setSessionUserForTesting(SALESMAN)
    expect(() => getErpExecutiveAnalytics(db)).toThrow(/Owner/i)
  })
})
