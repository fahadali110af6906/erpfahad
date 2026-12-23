import { z } from 'zod'

export const CustomerTypeSchema = z.enum(['wholesaler', 'retailer', 'other'])
export type CustomerType = z.infer<typeof CustomerTypeSchema>

export const CustomerStatusSchema = z.enum(['active', 'inactive'])
export type CustomerStatus = z.infer<typeof CustomerStatusSchema>

export const CustomerOriginKindSchema = z.enum(['opening', 'historical', 'system'])
export type CustomerOriginKind = z.infer<typeof CustomerOriginKindSchema>

export const CustomerLedgerDirectionSchema = z.enum(['debit', 'credit'])
export type CustomerLedgerDirection = z.infer<typeof CustomerLedgerDirectionSchema>

export const CustomerLedgerEntryTypeSchema = z.enum([
  'opening_balance',
  'opening_balance_reversal',
  'sales_invoice',
  'sales_invoice_reversal',
  'historical_sale',
  'historical_receipt',
  'historical_adjustment',
  'historical_reversal',
  'customer_receipt',
  'customer_receipt_reversal',
  'customer_advance_applied'
])
export type CustomerLedgerEntryType = z.infer<typeof CustomerLedgerEntryTypeSchema>

export const CustomerImportModeSchema = z.enum([
  'opening_balance',
  'historical_detail',
  'combined'
])
export type CustomerImportMode = z.infer<typeof CustomerImportModeSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')

export const CreateCustomerInputSchema = z.object({
  name: z.string().trim().min(2, 'Customer name is required').max(120),
  customerType: CustomerTypeSchema,
  contactPerson: z.string().trim().max(100).optional().default(''),
  phone: z.string().trim().min(5, 'Phone number is required').max(40),
  city: z.string().trim().max(80).optional().default(''),
  address: z.string().trim().max(300).optional().default(''),
  notes: z.string().trim().max(400).optional().default(''),
  // Optional opening balance (Owner-only)
  openingBalancePkr: z.number().finite().min(0).optional(),
  openingBalanceDirection: CustomerLedgerDirectionSchema.optional(),
  openingBalanceDate: IsoDateSchema.optional()
})
export type CreateCustomerInput = z.infer<typeof CreateCustomerInputSchema>

export const UpdateCustomerInputSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(2).max(120),
  customerType: CustomerTypeSchema,
  contactPerson: z.string().trim().max(100).optional().default(''),
  phone: z.string().trim().min(5).max(40),
  city: z.string().trim().max(80).optional().default(''),
  address: z.string().trim().max(300).optional().default(''),
  notes: z.string().trim().max(400).optional().default('')
})
export type UpdateCustomerInput = z.infer<typeof UpdateCustomerInputSchema>

export const CustomerFilterSchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  customerType: z.enum(['all', 'wholesaler', 'retailer', 'other']).optional().default('all'),
  status: z.enum(['all', 'active', 'inactive']).optional().default('all')
})
export type CustomerFilter = z.infer<typeof CustomerFilterSchema>

export const CustomerLedgerFilterSchema = z.object({
  customerId: z.number().int().positive(),
  dateFrom: z.string().trim().optional().default(''),
  dateTo: z.string().trim().optional().default(''),
  originKind: z.enum(['all', 'opening', 'historical', 'system']).optional().default('all')
})
export type CustomerLedgerFilter = z.infer<typeof CustomerLedgerFilterSchema>

export const HistoricalImportRowInputSchema = z.object({
  entryDate: IsoDateSchema,
  externalRef: z.string().trim().min(1).max(100),
  entryType: z.enum(['historical_sale', 'historical_receipt', 'historical_adjustment']),
  description: z.string().trim().max(300).optional().default(''),
  direction: CustomerLedgerDirectionSchema,
  amountPkr: z.number().finite().positive('Amount must be greater than zero')
})
export type HistoricalImportRowInput = z.infer<typeof HistoricalImportRowInputSchema>

export const StageHistoricalImportInputSchema = z.object({
  customerId: z.number().int().positive(),
  importMode: CustomerImportModeSchema,
  openingBalanceEffectiveDate: IsoDateSchema.nullable().optional(),
  historicalStartDate: IsoDateSchema.nullable().optional(),
  cutoffDate: IsoDateSchema,
  openingAmountPkr: z.number().finite().min(0).optional().default(0),
  openingDirection: CustomerLedgerDirectionSchema.optional().default('debit'),
  expectedClosingPkr: z.number().finite(),
  sourceFilename: z.string().trim().min(1).max(200).optional().default('manual-import.csv'),
  rows: z.array(HistoricalImportRowInputSchema).optional().default([])
})
export type StageHistoricalImportInput = z.infer<typeof StageHistoricalImportInputSchema>

export function originPriority(kind: CustomerOriginKind): number {
  if (kind === 'opening') return 0
  if (kind === 'historical') return 1
  return 2
}

export interface CustomerRecord {
  id: number
  customerCode: string
  name: string
  customerType: CustomerType
  contactPerson: string
  phone: string
  city: string
  address: string
  notes: string
  status: CustomerStatus
  currentBalancePaisa: number
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface CustomerLedgerStatementRow {
  id: number
  entryNo: string
  entryDate: string
  originKind: CustomerOriginKind
  originPriority: number
  entryType: CustomerLedgerEntryType
  sourceRef: string
  description: string
  debitPaisa: number
  creditPaisa: number
  runningBalancePaisa: number
}

export interface CustomerStatementResult {
  customer: CustomerRecord
  dateFrom: string
  dateTo: string
  openingBalancePaisa: number
  periodDebitPaisa: number
  periodCreditPaisa: number
  closingBalancePaisa: number
  rows: CustomerLedgerStatementRow[]
  generatedAt: string
}

export interface CustomerReconciliationIssue {
  severity: 'error' | 'warning'
  code: string
  message: string
}

export interface CustomerReconciliationResult {
  ok: boolean
  checkedAt: string
  issues: CustomerReconciliationIssue[]
}

export interface StagedImportPreviewRow {
  rowNumber: number
  entryDate: string
  externalRef: string
  entryType: string
  description: string
  direction: CustomerLedgerDirection
  amountPaisa: number
  idempotencyKey: string
  validationStatus: 'valid' | 'duplicate' | 'error'
  validationMessage: string
}

export interface StageImportResult {
  batchId: number
  batchNo: string
  importMode: CustomerImportMode
  openingBalanceEffectiveDate: string | null
  historicalStartDate: string | null
  cutoffDate: string
  computedClosingPaisa: number
  expectedClosingPaisa: number
  variancePaisa: number
  validCount: number
  duplicateCount: number
  errorCount: number
  reconciliationPassed: boolean
  rows: StagedImportPreviewRow[]
}
