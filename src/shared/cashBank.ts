import { z } from 'zod'

export const FinancialAccountTypeSchema = z.enum(['cash', 'bank', 'jazzcash', 'easypaisa'])
export type FinancialAccountType = z.infer<typeof FinancialAccountTypeSchema>

export const FinancialVoucherTypeSchema = z.enum([
  'receipt_voucher',
  'payment_voucher',
  'bank_deposit',
  'bank_withdrawal',
  'expense'
])
export type FinancialVoucherType = z.infer<typeof FinancialVoucherTypeSchema>

export const FinancialEntryDirectionSchema = z.enum(['in', 'out'])
export type FinancialEntryDirection = z.infer<typeof FinancialEntryDirectionSchema>

export const FinancialEntryTypeSchema = z.enum([
  'opening_balance',
  'receipt_voucher',
  'payment_voucher',
  'bank_deposit',
  'bank_withdrawal',
  'transfer_in',
  'transfer_out',
  'expense',
  'customer_receipt_in',
  'factory_payment_out',
  'reversal'
])
export type FinancialEntryType = z.infer<typeof FinancialEntryTypeSchema>

export const FinancialVoucherStatusSchema = z.enum(['draft', 'posted', 'reversed', 'cancelled'])
export type FinancialVoucherStatus = z.infer<typeof FinancialVoucherStatusSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

export const CreateFinancialAccountInputSchema = z.object({
  accountType: FinancialAccountTypeSchema,
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/, 'Code may only contain letters, numbers, hyphens and underscores.')
    .transform((v) => v.toUpperCase()),
  accountName: z.string().trim().min(2).max(120),
  bankName: z.string().trim().max(120).optional().default(''),
  accountNumber: z.string().trim().max(80).optional().default(''),
  iban: z.string().trim().max(60).optional().default(''),
  branch: z.string().trim().max(120).optional().default(''),
  allowNegative: z.boolean().optional().default(false),
  isDefault: z.boolean().optional().default(false)
})
export type CreateFinancialAccountInput = z.infer<typeof CreateFinancialAccountInputSchema>

export const UpdateFinancialAccountInputSchema = z.object({
  id: z.number().int().positive(),
  accountName: z.string().trim().min(2).max(120),
  bankName: z.string().trim().max(120).optional().default(''),
  accountNumber: z.string().trim().max(80).optional().default(''),
  iban: z.string().trim().max(60).optional().default(''),
  branch: z.string().trim().max(120).optional().default(''),
  allowNegative: z.boolean(),
  isActive: z.boolean(),
  isDefault: z.boolean().optional().default(false)
})
export type UpdateFinancialAccountInput = z.infer<typeof UpdateFinancialAccountInputSchema>

export const PostAccountOpeningBalanceInputSchema = z.object({
  accountId: z.number().int().positive(),
  asOfDate: IsoDateSchema,
  amountPkr: z.union([z.string(), z.number()]),
  notes: z.string().trim().max(300).optional().default('')
})
export type PostAccountOpeningBalanceInput = z.infer<typeof PostAccountOpeningBalanceInputSchema>

export const CreateExpenseCategoryInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(100)
})
export type CreateExpenseCategoryInput = z.infer<typeof CreateExpenseCategoryInputSchema>

export const CreateVoucherInputSchema = z.object({
  voucherType: FinancialVoucherTypeSchema,
  voucherDate: IsoDateSchema,
  accountId: z.number().int().positive(),
  counterpartyName: z.string().trim().max(140).optional().default(''),
  expenseCategoryId: z.number().int().positive().nullable().optional(),
  referenceNo: z.string().trim().max(100).optional().default(''),
  amountPkr: z.union([z.string(), z.number()]),
  description: z.string().trim().max(400).optional().default(''),
  autoPost: z.boolean().optional().default(false)
})
export type CreateVoucherInput = z.infer<typeof CreateVoucherInputSchema>

export const CreateTransferInputSchema = z.object({
  transferDate: IsoDateSchema,
  fromAccountId: z.number().int().positive(),
  toAccountId: z.number().int().positive(),
  amountPkr: z.union([z.string(), z.number()]),
  referenceNo: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(400).optional().default('')
})
export type CreateTransferInput = z.infer<typeof CreateTransferInputSchema>

export const ReverseFinancialItemInputSchema = z.object({
  id: z.number().int().positive(),
  reason: z.string().trim().min(3, 'Reversal reason is required.').max(300)
})
export type ReverseFinancialItemInput = z.infer<typeof ReverseFinancialItemInputSchema>

export const LinkExternalPaymentInputSchema = z.object({
  linkType: z.enum(['customer_receipt', 'factory_payment']),
  externalId: z.number().int().positive(),
  accountId: z.number().int().positive(),
  linkedDate: IsoDateSchema.optional()
})
export type LinkExternalPaymentInput = z.infer<typeof LinkExternalPaymentInputSchema>

export const AccountStatementFilterSchema = z.object({
  accountId: z.number().int().positive(),
  dateFrom: IsoDateSchema.optional(),
  dateTo: IsoDateSchema.optional()
})
export type AccountStatementFilter = z.infer<typeof AccountStatementFilterSchema>

export const DailyCashClosingInputSchema = z.object({
  accountId: z.number().int().positive(),
  closingDate: IsoDateSchema,
  physicalCountedPkr: z.union([z.string(), z.number()]),
  notes: z.string().trim().max(400).optional().default('')
})
export type DailyCashClosingInput = z.infer<typeof DailyCashClosingInputSchema>

export const CreateBankReconciliationInputSchema = z.object({
  accountId: z.number().int().positive(),
  statementDate: IsoDateSchema,
  statementRef: z.string().trim().min(1).max(100),
  statementClosingPkr: z.union([z.string(), z.number()]),
  matchedEntryIds: z.array(z.number().int().positive()).default([]),
  notes: z.string().trim().max(400).optional().default('')
})
export type CreateBankReconciliationInput = z.infer<typeof CreateBankReconciliationInputSchema>

export interface FinancialAccountRecord {
  id: number
  code: string
  accountType: FinancialAccountType
  accountName: string
  bankName: string
  accountNumber: string
  iban: string
  branch: string
  allowNegative: boolean
  isActive: boolean
  isDefault: boolean
  balancePaisa: number
  createdAt: string
  updatedAt: string
}

export interface ExpenseCategoryRecord {
  id: number
  code: string
  name: string
  isActive: boolean
  createdAt: string
}

export interface FinancialLedgerEntryRecord {
  id: number
  accountId: number
  accountCode: string
  accountName: string
  entryDate: string
  direction: FinancialEntryDirection
  amountPaisa: number
  entryType: FinancialEntryType
  sourceType: string
  sourceId: number
  referenceNo: string
  description: string
  reversalOfEntryId: number | null
  runningBalancePaisa?: number
  isReconciled: boolean
  createdByName: string
  createdAt: string
}

export interface FinancialVoucherRecord {
  id: number
  voucherNo: string
  voucherType: FinancialVoucherType
  voucherDate: string
  accountId: number
  accountCode: string
  accountName: string
  counterpartyName: string
  expenseCategoryId: number | null
  expenseCategoryName: string | null
  referenceNo: string
  amountPaisa: number
  description: string
  status: FinancialVoucherStatus
  ledgerEntryId: number | null
  reversalLedgerEntryId: number | null
  reversalReason: string | null
  createdByName: string
  createdAt: string
  approvedByName: string | null
  approvedAt: string | null
}

export interface FinancialTransferRecord {
  id: number
  transferNo: string
  transferDate: string
  fromAccountId: number
  fromAccountCode: string
  fromAccountName: string
  toAccountId: number
  toAccountCode: string
  toAccountName: string
  amountPaisa: number
  referenceNo: string
  notes: string
  status: 'posted' | 'reversed'
  outLedgerEntryId: number
  inLedgerEntryId: number
  reversalReason: string | null
  createdByName: string
  createdAt: string
}

export interface AccountStatementResult {
  account: FinancialAccountRecord
  dateFrom: string | null
  dateTo: string | null
  openingBalancePaisa: number
  totalInPaisa: number
  totalOutPaisa: number
  closingBalancePaisa: number
  entries: FinancialLedgerEntryRecord[]
}

export interface DailyCashClosingRecord {
  id: number
  accountId: number
  accountCode: string
  accountName: string
  closingDate: string
  systemOpeningPaisa: number
  totalInPaisa: number
  totalOutPaisa: number
  expectedClosingPaisa: number
  physicalCountedPaisa: number
  variancePaisa: number
  notes: string
  closedByName: string
  closedAt: string
}

export interface BankReconciliationRecord {
  id: number
  accountId: number
  accountCode: string
  accountName: string
  statementDate: string
  statementRef: string
  statementClosingPaisa: number
  bookClosingPaisa: number
  differencePaisa: number
  matchedCount: number
  unmatchedCount: number
  status: 'completed'
  notes: string
  createdByName: string
  createdAt: string
}

export interface UnifiedChequeSummaryRow {
  direction: 'received' | 'issued'
  chequeId: number
  sourceId: number
  sourceNo: string
  partyName: string
  chequeNo: string
  bankName: string
  chequeDate: string
  amountPaisa: number
  status: string
  isLinkedToAccount: boolean
  linkedAccountName: string | null
}

export interface ExternalLinkCandidateRow {
  linkType: 'customer_receipt' | 'factory_payment'
  externalId: number
  referenceNo: string
  date: string
  partyName: string
  method: string
  amountPaisa: number
  isLinked: boolean
  linkedAccountName: string | null
  linkedStatus: string | null
}

export interface CashBankReconciliationReport {
  ok: boolean
  issues: string[]
  totalAccounts: number
  totalCashPaisa: number
  totalBankPaisa: number
  totalWalletPaisa: number
  grandTotalPaisa: number
}
