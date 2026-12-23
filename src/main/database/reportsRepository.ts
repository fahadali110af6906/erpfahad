import type Database from 'better-sqlite3'
import {
  ReportDateRangeSchema,
  type CustomerAgingRow,
  type ErpExecutiveAnalytics,
  type FactoryLedgerSummaryRow,
  type LiquidPositionReport,
  type ReportDateRange,
  type SalesSummaryReport
} from '../../shared/reports'
import { requireOwnerRole } from '../services/authSession'

function dateClause(col: string, range: ReportDateRange): { sql: string; params: string[] } {
  const parts: string[] = []
  const params: string[] = []
  if (range.dateFrom) {
    parts.push(`${col} >= ?`)
    params.push(range.dateFrom)
  }
  if (range.dateTo) {
    parts.push(`${col} <= ?`)
    params.push(range.dateTo)
  }
  return { sql: parts.length ? ` AND ${parts.join(' AND ')}` : '', params }
}

export function getErpExecutiveAnalytics(
  db: Database.Database,
  rawRange?: ReportDateRange
): ErpExecutiveAnalytics {
  requireOwnerRole('View ERP Business Analytics & Financial Reports')
  const range = ReportDateRangeSchema.parse(rawRange ?? {})

  // 1. Approved Sales Summary
  const sdc = dateClause('si.invoice_date', range)
  const salesTotals = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(si.total_pairs), 0) AS pairs,
              COALESCE(SUM(si.subtotal_gross_paisa), 0) AS gross,
              COALESCE(SUM(si.line_discount_total_paisa + si.invoice_discount_paisa), 0) AS disc,
              COALESCE(SUM(si.net_total_paisa), 0) AS net
       FROM sales_invoices si
       WHERE si.status = 'approved'${sdc.sql}`
    )
    .get(...sdc.params) as { cnt: number; pairs: number; gross: number; disc: number; net: number }

  const byDate = db
    .prepare(
      `SELECT si.invoice_date AS date, COUNT(*) AS invoice_count, COALESCE(SUM(si.net_total_paisa), 0) AS net
       FROM sales_invoices si
       WHERE si.status = 'approved'${sdc.sql}
       GROUP BY si.invoice_date ORDER BY si.invoice_date DESC LIMIT 90`
    )
    .all(...sdc.params) as Array<{ date: string; invoice_count: number; net: number }>

  const byCustomer = db
    .prepare(
      `SELECT c.id AS customer_id, c.name AS customer_name, COUNT(*) AS invoice_count,
              COALESCE(SUM(si.net_total_paisa), 0) AS net
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       WHERE si.status = 'approved'${sdc.sql}
       GROUP BY c.id ORDER BY net DESC LIMIT 50`
    )
    .all(...sdc.params) as Array<{ customer_id: number; customer_name: string; invoice_count: number; net: number }>

  const byDesign = db
    .prepare(
      `SELECT d.article_code AS design_code, d.name AS design_name,
              COALESCE(SUM(l.total_pairs), 0) AS pairs,
              COALESCE(SUM(l.line_net_paisa), 0) AS net
       FROM sales_invoice_lines l
       JOIN sales_invoices si ON si.id = l.invoice_id
       JOIN product_designs d ON d.id = l.design_id
       WHERE si.status = 'approved'${sdc.sql}
       GROUP BY d.id ORDER BY net DESC LIMIT 50`
    )
    .all(...sdc.params) as Array<{ design_code: string; design_name: string; pairs: number; net: number }>

  const sales: SalesSummaryReport = {
    invoiceCount: salesTotals.cnt,
    totalPairs: salesTotals.pairs,
    grossTotalPaisa: salesTotals.gross,
    discountTotalPaisa: salesTotals.disc,
    netSalesPaisa: salesTotals.net,
    byDate: byDate.map((r) => ({ date: r.date, invoiceCount: r.invoice_count, netSalesPaisa: r.net })),
    byCustomer: byCustomer.map((r) => ({
      customerId: r.customer_id,
      customerName: r.customer_name,
      invoiceCount: r.invoice_count,
      netSalesPaisa: r.net
    })),
    byDesign: byDesign.map((r) => ({
      designCode: r.design_code,
      designName: r.design_name,
      totalPairs: r.pairs,
      netSalesPaisa: r.net
    }))
  }

  // 2. Customer Aging & DR/CR Balances (directly from immutable customer_ledger_entries)
  const todayMs = Date.now()
  const custRows = db
    .prepare(
      `SELECT c.id, c.customer_code AS code, c.name,
              COALESCE(SUM(CASE WHEN e.direction = 'debit' THEN e.amount_paisa ELSE -e.amount_paisa END), 0) AS net_bal
       FROM customers c
       LEFT JOIN customer_ledger_entries e ON e.customer_id = c.id
       GROUP BY c.id
       ORDER BY net_bal DESC, c.name ASC`
    )
    .all() as Array<{ id: number; code: string; name: string; net_bal: number }>

  const customerAging: CustomerAgingRow[] = custRows.map((c) => {
    let b0 = 0
    let b31 = 0
    let b61 = 0
    let b90 = 0
    if (c.net_bal > 0) {
      const invs = db
        .prepare(
          `SELECT invoice_date, net_total_paisa FROM sales_invoices
           WHERE customer_id = ? AND status = 'approved' ORDER BY invoice_date DESC`
        )
        .all(c.id) as Array<{ invoice_date: string; net_total_paisa: number }>
      let remaining = c.net_bal
      for (const inv of invs) {
        if (remaining <= 0) break
        const alloc = Math.min(remaining, inv.net_total_paisa)
        const ageDays = Math.floor((todayMs - new Date(inv.invoice_date).getTime()) / 86400000)
        if (ageDays <= 30) b0 += alloc
        else if (ageDays <= 60) b31 += alloc
        else if (ageDays <= 90) b61 += alloc
        else b90 += alloc
        remaining -= alloc
      }
      if (remaining > 0) b90 += remaining
    }
    return {
      customerId: c.id,
      customerCode: c.code,
      customerName: c.name,
      netBalancePaisa: c.net_bal,
      balanceSide: c.net_bal > 0 ? 'DR' : c.net_bal < 0 ? 'CR' : 'ZERO',
      bucket0To30Paisa: b0,
      bucket31To60Paisa: b31,
      bucket61To90Paisa: b61,
      bucketOver90Paisa: b90
    }
  })

  const totalCustomerReceivablePaisa = customerAging
    .filter((r) => r.netBalancePaisa > 0)
    .reduce((s, r) => s + r.netBalancePaisa, 0)
  const totalCustomerCreditPaisa = customerAging
    .filter((r) => r.netBalancePaisa < 0)
    .reduce((s, r) => s + Math.abs(r.netBalancePaisa), 0)

  const rcptDc = dateClause('receipt_date', range)
  const totalCustomerReceiptsPostedPaisa = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM customer_receipts WHERE status = 'posted'${rcptDc.sql}`
      )
      .get(...rcptDc.params) as { s: number }
  ).s

  // 3. Factory Ledger Summary (directly from immutable factory_ledger_entries)
  const facs = db
    .prepare(`SELECT id, name FROM factories ORDER BY name ASC`)
    .all() as Array<{ id: number; name: string }>
  const factorySummary: FactoryLedgerSummaryRow[] = facs.map((f) => {
    const pay = (
      db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
           FROM factory_ledger_entries WHERE factory_id = ? AND bucket = 'payable'`
        )
        .get(f.id) as { bal: number }
    ).bal
    const adv = (
      db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_paisa ELSE -amount_paisa END), 0) AS bal
           FROM factory_ledger_entries WHERE factory_id = ? AND bucket = 'advance'`
        )
        .get(f.id) as { bal: number }
    ).bal
    const clm = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM factory_deductions
           WHERE factory_id = ? AND supporting_ref_type = 'customer_claim' AND status = 'posted'`
        )
        .get(f.id) as { s: number }
    ).s
    const rpr = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM factory_deductions
           WHERE factory_id = ? AND supporting_ref_type = 'repair_case' AND status = 'posted'`
        )
        .get(f.id) as { s: number }
    ).s
    const clr = (
      db
        .prepare(
          `SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM factory_deductions
           WHERE factory_id = ? AND supporting_ref_type = 'clearance_record' AND status = 'posted'`
        )
        .get(f.id) as { s: number }
    ).s
    return {
      factoryId: f.id,
      factoryName: f.name,
      payableBalancePaisa: pay,
      advanceBalancePaisa: adv,
      claimDeductionsPaisa: clm,
      repairCostsPaisa: rpr,
      clearanceRecoveriesPaisa: clr
    }
  })

  // 4. Stock & Raw Material Valuation
  const totalStockOnHandPairs = (
    db.prepare(`SELECT COALESCE(SUM(delta_pairs), 0) AS bal FROM stock_transaction_lines`).get() as {
      bal: number
    }
  ).bal

  const rawMats = db
    .prepare(
      `SELECT m.avg_cost_paisa, COALESCE(SUM(l.qty_delta_milli), 0) AS qty
       FROM raw_materials m
       LEFT JOIN raw_material_ledger l ON l.material_id = m.id
       GROUP BY m.id`
    )
    .all() as Array<{ avg_cost_paisa: number; qty: number }>
  const rawMaterialValuePaisa = rawMats.reduce(
    (s, r) => s + Math.round((Math.max(0, r.qty) * r.avg_cost_paisa) / 1000),
    0
  )

  const rawMaterialOutstandingAtFactoriesPaisa = (
    db
      .prepare(
        `SELECT COALESCE(SUM(ROUND(((issued_qty_milli - returned_qty_milli - consumed_qty_milli - wastage_qty_milli) * unit_cost_paisa) / 1000.0)), 0) AS v
         FROM raw_material_factory_issues`
      )
      .get() as { v: number }
  ).v

  // 5. Production, Claims, Repairs, Clearance, Delivery
  const prodRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(received_pairs * labor_rate_per_pair_paisa), 0) AS labor_cost
       FROM production_orders`
    )
    .get() as { cnt: number; labor_cost: number }
  const prodExtraRow = db
    .prepare(`SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM production_cost_entries WHERE status = 'approved'`)
    .get() as { s: number }
  const prodMatRow = db
    .prepare(
      `SELECT COALESCE(SUM(ROUND(((i.consumed_qty_milli + i.wastage_qty_milli) * i.unit_cost_paisa) / 1000.0)), 0) AS s
       FROM production_material_links l
       JOIN raw_material_factory_issues i ON i.id = l.issue_id`
    )
    .get() as { s: number }
  const productionTotalCostPaisa = prodRow.labor_cost + prodExtraRow.s + prodMatRow.s

  const claimsRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(SUM(total_claim_paisa), 0) AS s
       FROM customer_claims WHERE status IN ('approved', 'returned_to_factory')`
    )
    .get() as { cnt: number; s: number }

  const repairRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt,
              COALESCE(SUM(CASE WHEN cost_approved = 1 THEN repair_cost_paisa ELSE 0 END), 0) AS s
       FROM repair_cases`
    )
    .get() as { cnt: number; s: number }

  const clrRow = db
    .prepare(
      `SELECT COALESCE(SUM(total_pairs), 0) AS pairs,
              COALESCE(SUM(total_clearance_sale_paisa), 0) AS sale,
              COALESCE(SUM(factory_recovery_paisa), 0) AS rec
       FROM clearance_records WHERE status = 'approved'`
    )
    .get() as { pairs: number; sale: number; rec: number }

  const dlvRow = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS done
       FROM delivery_jobs`
    )
    .get() as { total: number; done: number | null }

  // 6. Cash, Bank, Wallets & Expenses
  const acctBalances = db
    .prepare(
      `SELECT a.account_type,
              COALESCE(SUM(CASE WHEN e.direction = 'in' THEN e.amount_paisa ELSE -e.amount_paisa END), 0) AS bal
       FROM financial_accounts a
       LEFT JOIN financial_ledger_entries e ON e.account_id = a.id
       GROUP BY a.id`
    )
    .all() as Array<{ account_type: string; bal: number }>
  let totalCash = 0
  let totalBank = 0
  let totalWallet = 0
  for (const a of acctBalances) {
    if (a.account_type === 'cash') totalCash += a.bal
    else if (a.account_type === 'bank') totalBank += a.bal
    else totalWallet += a.bal
  }

  const expDc = dateClause('voucher_date', range)
  const postedExpensesPaisa = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM financial_vouchers
         WHERE voucher_type = 'expense' AND status = 'posted'${expDc.sql}`
      )
      .get(...expDc.params) as { s: number }
  ).s

  const liquid: LiquidPositionReport = {
    totalCashPaisa: totalCash,
    totalBankPaisa: totalBank,
    totalWalletPaisa: totalWallet,
    grandTotalLiquidPaisa: totalCash + totalBank + totalWallet,
    postedExpensesPaisa
  }

  const documentedMarginPaisa = sales.netSalesPaisa - productionTotalCostPaisa - postedExpensesPaisa

  return {
    dateFrom: range.dateFrom ?? null,
    dateTo: range.dateTo ?? null,
    sales,
    customerAging,
    totalCustomerReceivablePaisa,
    totalCustomerCreditPaisa,
    totalCustomerReceiptsPostedPaisa,
    factorySummary,
    totalFactoryPayablePaisa: factorySummary.reduce((s, f) => s + f.payableBalancePaisa, 0),
    totalFactoryAdvancePaisa: factorySummary.reduce((s, f) => s + f.advanceBalancePaisa, 0),
    totalStockOnHandPairs,
    rawMaterialValuePaisa,
    rawMaterialOutstandingAtFactoriesPaisa,
    productionOrderCount: prodRow.cnt,
    productionTotalCostPaisa,
    claimsCount: claimsRow.cnt,
    claimsDeductedPaisa: claimsRow.s,
    repairCasesCount: repairRow.cnt,
    repairApprovedCostPaisa: repairRow.s,
    clearancePairs: clrRow.pairs,
    clearanceRealizedPaisa: clrRow.sale,
    clearanceRecoveryPaisa: clrRow.rec,
    deliveryTotalJobs: dlvRow.total,
    deliveryDeliveredJobs: dlvRow.done ?? 0,
    liquid,
    documentedMarginPaisa,
    marginDisclaimer:
      'Documented Operational Margin = Approved Sales Revenue − Recorded Production Costs − Posted Expenses. Excludes unrecorded overheads, taxes, and historical opening inventory cost.'
  }
}
