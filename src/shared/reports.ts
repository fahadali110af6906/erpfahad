import { z } from 'zod'

export const ReportDateRangeSchema = z.object({
  dateFrom: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  dateTo: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
})
export type ReportDateRange = z.infer<typeof ReportDateRangeSchema>

export interface SalesSummaryReport {
  invoiceCount: number
  totalPairs: number
  grossTotalPaisa: number
  discountTotalPaisa: number
  netSalesPaisa: number
  byDate: Array<{ date: string; invoiceCount: number; netSalesPaisa: number }>
  byCustomer: Array<{ customerId: number; customerName: string; invoiceCount: number; netSalesPaisa: number }>
  byDesign: Array<{ designCode: string; designName: string; totalPairs: number; netSalesPaisa: number }>
}

export interface CustomerAgingRow {
  customerId: number
  customerCode: string
  customerName: string
  netBalancePaisa: number // positive = DR (customer owes us), negative = CR (credit in customer account)
  balanceSide: 'DR' | 'CR' | 'ZERO'
  bucket0To30Paisa: number
  bucket31To60Paisa: number
  bucket61To90Paisa: number
  bucketOver90Paisa: number
}

export interface FactoryLedgerSummaryRow {
  factoryId: number
  factoryName: string
  payableBalancePaisa: number
  advanceBalancePaisa: number
  claimDeductionsPaisa: number
  repairCostsPaisa: number
  clearanceRecoveriesPaisa: number
}

export interface LiquidPositionReport {
  totalCashPaisa: number
  totalBankPaisa: number
  totalWalletPaisa: number
  grandTotalLiquidPaisa: number
  postedExpensesPaisa: number
}

export interface ErpExecutiveAnalytics {
  dateFrom: string | null
  dateTo: string | null
  sales: SalesSummaryReport
  customerAging: CustomerAgingRow[]
  totalCustomerReceivablePaisa: number
  totalCustomerCreditPaisa: number
  totalCustomerReceiptsPostedPaisa: number
  factorySummary: FactoryLedgerSummaryRow[]
  totalFactoryPayablePaisa: number
  totalFactoryAdvancePaisa: number
  totalStockOnHandPairs: number
  rawMaterialValuePaisa: number
  rawMaterialOutstandingAtFactoriesPaisa: number
  productionOrderCount: number
  productionTotalCostPaisa: number
  claimsCount: number
  claimsDeductedPaisa: number
  repairCasesCount: number
  repairApprovedCostPaisa: number
  clearancePairs: number
  clearanceRealizedPaisa: number
  clearanceRecoveryPaisa: number
  deliveryTotalJobs: number
  deliveryDeliveredJobs: number
  liquid: LiquidPositionReport
  documentedMarginPaisa: number
  marginDisclaimer: string
}

/**
 * Safe CSV cell serializer: neutralizes Excel formula injection (=, +, -, @, \t, \r)
 * and applies RFC-4180 quoting.
 */
export function toSafeCsvCell(value: string | number | null | undefined): string {
  let str = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  if (/[",\r\n]/.test(str)) {
    str = `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function buildUtf8Csv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [
    headers.map(toSafeCsvCell).join(','),
    ...rows.map((r) => r.map(toSafeCsvCell).join(','))
  ]
  return `\uFEFF${lines.join('\r\n')}`
}
