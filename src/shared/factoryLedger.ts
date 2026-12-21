import { z } from 'zod'

// ============================================================================
// Integer Paisa Helpers (1 PKR = 100 paisa — zero floating-point drift)
// ============================================================================

export function realPkrToPaisaStrict(value: unknown, contextLabel = 'amount'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid monetary value in ${contextLabel}: expected a finite number.`)
  }
  if (value <= 0) {
    throw new Error(`Invalid monetary value in ${contextLabel}: must be greater than zero.`)
  }
  const scaled = value * 100
  const rounded = Math.round(scaled)
  // Reject meaningful precision beyond 2 decimal places while tolerating IEEE-754 noise.
  if (Math.abs(scaled - rounded) > 1e-6) {
    throw new Error(
      `Invalid monetary precision in ${contextLabel}: ${value} has more than 2 decimal places.`
    )
  }
  if (!Number.isSafeInteger(rounded) || rounded <= 0) {
    throw new Error(`Monetary value out of safe integer range in ${contextLabel}: ${value}.`)
  }
  return rounded
}

export function pkrInputToPaisaAllowZero(value: unknown, contextLabel = 'amount'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid monetary value in ${contextLabel}: expected a finite number.`)
  }
  if (value < 0) {
    throw new Error(`Invalid monetary value in ${contextLabel}: cannot be negative.`)
  }
  if (value === 0) return 0
  return realPkrToPaisaStrict(value, contextLabel)
}

export function paisaToPkrNumber(paisa: number): number {
  return paisa / 100
}

export function formatPaisaAsPkr(paisa: number): string {
  const sign = paisa < 0 ? '-' : ''
  const abs = Math.abs(Math.trunc(paisa))
  const rupees = Math.floor(abs / 100)
  const rem = abs % 100
  return `${sign}PKR ${rupees.toLocaleString('en-PK')}.${String(rem).padStart(2, '0')}`
}

// ============================================================================
// Enums & Zod 4 Schemas (strict validation)
// ============================================================================

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')

const PaisaPositiveSchema = z
  .number()
  .int('Amount must be whole paisa integer')
  .positive('Amount must be greater than zero')
  .max(Number.MAX_SAFE_INTEGER)

const PaisaNonNegativeSchema = z
  .number()
  .int('Amount must be whole paisa integer')
  .min(0, 'Amount cannot be negative')
  .max(Number.MAX_SAFE_INTEGER)

export const LedgerEntryTypeSchema = z.enum([
  'opening_payable',
  'opening_advance',
  'inward_payable',
  'payment_payable',
  'advance_payment',
  'advance_adjustment',
  'deduction',
  'reversal',
  'future_raw_material_issue',
  'future_labor_production',
  'future_damaged_loss',
  'future_customer_claim',
  'future_repair_cost',
  'future_clearance_recovery'
])
export type LedgerEntryType = z.infer<typeof LedgerEntryTypeSchema>

export const LedgerBucketSchema = z.enum(['payable', 'advance'])
export type LedgerBucket = z.infer<typeof LedgerBucketSchema>

export const LedgerDirectionSchema = z.enum(['debit', 'credit'])
export type LedgerDirection = z.infer<typeof LedgerDirectionSchema>

export const LedgerSourceTypeSchema = z.enum([
  'opening_balance',
  'inward_batch',
  'factory_payment',
  'advance_adjustment',
  'factory_deduction',
  'ledger_reversal'
])
export type LedgerSourceType = z.infer<typeof LedgerSourceTypeSchema>

export const FactoryPaymentKindSchema = z.enum(['payable_settlement', 'advance'])
export type FactoryPaymentKind = z.infer<typeof FactoryPaymentKindSchema>

export const FactoryPaymentMethodSchema = z.enum([
  'cash',
  'bank_transfer',
  'jazzcash',
  'easypaisa',
  'cheque'
])
export type FactoryPaymentMethod = z.infer<typeof FactoryPaymentMethodSchema>

export const FactoryPaymentStatusSchema = z.enum([
  'draft',
  'pending_clearance',
  'posted',
  'bounced',
  'cancelled',
  'reversed'
])
export type FactoryPaymentStatus = z.infer<typeof FactoryPaymentStatusSchema>

export const AllocationKindSchema = z.enum(['purchase', 'general_payable'])
export type AllocationKind = z.infer<typeof AllocationKindSchema>

export const ChequeStatusSchema = z.enum(['issued_pending', 'cleared', 'bounced', 'cancelled'])
export type ChequeStatus = z.infer<typeof ChequeStatusSchema>

export const DeductionStatusSchema = z.enum(['draft', 'posted', 'reversed', 'cancelled'])
export type DeductionStatus = z.infer<typeof DeductionStatusSchema>

export const OpeningBalanceInputSchema = z
  .object({
    factoryId: z.number().int().positive('Select a factory'),
    effectiveDate: IsoDateSchema,
    openingPayablePaisa: PaisaNonNegativeSchema,
    openingAdvancePaisa: PaisaNonNegativeSchema,
    notes: z.string().trim().max(400).optional().default(''),
    supersedesOpeningId: z.number().int().positive().nullable().optional().default(null)
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.openingPayablePaisa === 0 && d.openingAdvancePaisa === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['openingPayablePaisa'],
        message: 'At least one of Opening Payable or Opening Advance must be greater than zero.'
      })
    }
  })
export type OpeningBalanceInput = z.infer<typeof OpeningBalanceInputSchema>

export const ReverseOpeningBalanceInputSchema = z
  .object({
    openingBalanceId: z.number().int().positive(),
    reason: z.string().trim().min(3, 'Reversal reason is required').max(400)
  })
  .strict()
export type ReverseOpeningBalanceInput = z.infer<typeof ReverseOpeningBalanceInputSchema>

export const PaymentAllocationInputSchema = z
  .object({
    allocationKind: AllocationKindSchema,
    purchaseId: z.number().int().positive().nullable(),
    amountPaisa: PaisaPositiveSchema
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.allocationKind === 'purchase' && !d.purchaseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['purchaseId'],
        message: 'Purchase ID is required for purchase allocation.'
      })
    }
    if (d.allocationKind === 'general_payable' && d.purchaseId !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['purchaseId'],
        message: 'Purchase ID must be null for general payable allocation.'
      })
    }
  })
export type PaymentAllocationInput = z.infer<typeof PaymentAllocationInputSchema>

export const SavePaymentDraftInputSchema = z
  .object({
    paymentNo: z.string().trim().min(1, 'Payment number is required').max(50),
    idempotencyKey: z.string().trim().min(8, 'Idempotency key required').max(120),
    factoryId: z.number().int().positive('Select a factory'),
    paymentKind: FactoryPaymentKindSchema,
    method: FactoryPaymentMethodSchema,
    paymentDate: IsoDateSchema,
    amountPaisa: PaisaPositiveSchema,
    referenceNo: z.string().trim().max(120).optional().default(''),
    accountLabel: z.string().trim().max(120).optional().default(''),
    notes: z.string().trim().max(400).optional().default(''),
    splitGroupId: z.string().trim().max(80).nullable().optional().default(null),
    allocations: z.array(PaymentAllocationInputSchema).optional().default([])
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.paymentKind === 'advance' && d.allocations.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allocations'],
        message: 'Advance payments cannot have purchase allocations.'
      })
    }
    if (d.paymentKind === 'payable_settlement' && d.allocations.length > 0) {
      const sum = d.allocations.reduce((acc, a) => acc + a.amountPaisa, 0)
      if (sum > d.amountPaisa) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['allocations'],
          message: 'Allocation total cannot exceed payment amount.'
        })
      }
      const seenPurchases = new Set<number>()
      let generalCount = 0
      for (const a of d.allocations) {
        if (a.allocationKind === 'purchase' && a.purchaseId) {
          if (seenPurchases.has(a.purchaseId)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['allocations'],
              message: 'Duplicate purchase allocation line is not allowed.'
            })
          }
          seenPurchases.add(a.purchaseId)
        } else {
          generalCount++
          if (generalCount > 1) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['allocations'],
              message: 'At most one general payable allocation line is allowed.'
            })
          }
        }
      }
    }
  })
export type SavePaymentDraftInput = z.infer<typeof SavePaymentDraftInputSchema>

export const SplitPaymentDraftInputSchema = z
  .object({
    factoryId: z.number().int().positive(),
    method: FactoryPaymentMethodSchema,
    paymentDate: IsoDateSchema,
    payablePaymentNo: z.string().trim().min(1).max(50),
    advancePaymentNo: z.string().trim().min(1).max(50),
    payableAmountPaisa: PaisaPositiveSchema,
    advanceAmountPaisa: PaisaPositiveSchema,
    referenceNo: z.string().trim().max(120).optional().default(''),
    accountLabel: z.string().trim().max(120).optional().default(''),
    notes: z.string().trim().max(400).optional().default(''),
    payableAllocations: z.array(PaymentAllocationInputSchema).optional().default([]),
    idempotencyKeyBase: z.string().trim().min(8).max(100)
  })
  .strict()
export type SplitPaymentDraftInput = z.infer<typeof SplitPaymentDraftInputSchema>

export const IssueChequeInputSchema = z
  .object({
    paymentId: z.number().int().positive(),
    chequeNo: z.string().trim().min(1, 'Cheque number is required').max(60),
    bankName: z.string().trim().min(1, 'Bank name is required').max(100),
    branchName: z.string().trim().max(100).optional().default(''),
    issueDate: IsoDateSchema,
    dueDate: IsoDateSchema
  })
  .strict()
export type IssueChequeInput = z.infer<typeof IssueChequeInputSchema>

export const TransitionChequeInputSchema = z
  .object({
    chequeId: z.number().int().positive(),
    toStatus: z.enum(['cleared', 'bounced', 'cancelled']),
    eventDate: IsoDateSchema,
    reason: z.string().trim().max(400).optional().default('')
  })
  .strict()
  .superRefine((d, ctx) => {
    if ((d.toStatus === 'bounced' || d.toStatus === 'cancelled') && d.reason.length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'A clear reason is required when marking a cheque bounced or cancelled.'
      })
    }
  })
export type TransitionChequeInput = z.infer<typeof TransitionChequeInputSchema>

export const ReversePaymentInputSchema = z
  .object({
    paymentId: z.number().int().positive(),
    reason: z.string().trim().min(3, 'Reversal reason is required').max(400)
  })
  .strict()
export type ReversePaymentInput = z.infer<typeof ReversePaymentInputSchema>

export const AdvanceSourceConsumeInputSchema = z
  .object({
    sourceKind: z.enum(['advance_payment', 'opening_advance']),
    sourcePaymentId: z.number().int().positive().nullable().optional().default(null),
    sourceOpeningBalanceId: z.number().int().positive().nullable().optional().default(null),
    sourceLedgerEntryId: z.number().int().positive(),
    amountPaisa: PaisaPositiveSchema
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.sourceKind === 'advance_payment' && (!d.sourcePaymentId || d.sourceOpeningBalanceId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sourcePaymentId'],
        message: 'Provide sourcePaymentId only for advance_payment.'
      })
    }
    if (d.sourceKind === 'opening_advance' && (!d.sourceOpeningBalanceId || d.sourcePaymentId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sourceOpeningBalanceId'],
        message: 'Provide sourceOpeningBalanceId only for opening_advance.'
      })
    }
  })
export type AdvanceSourceConsumeInput = z.infer<typeof AdvanceSourceConsumeInputSchema>

export const PostAdvanceAdjustmentInputSchema = z
  .object({
    adjustmentNo: z.string().trim().min(1).max(50),
    idempotencyKey: z.string().trim().min(8).max(120),
    factoryId: z.number().int().positive(),
    adjustmentDate: IsoDateSchema,
    allocationKind: AllocationKindSchema,
    targetPurchaseId: z.number().int().positive().nullable(),
    amountPaisa: PaisaPositiveSchema,
    notes: z.string().trim().max(400).optional().default(''),
    sources: z.array(AdvanceSourceConsumeInputSchema).min(1, 'Select at least one advance source')
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.allocationKind === 'purchase' && !d.targetPurchaseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetPurchaseId'],
        message: 'Target purchase is required for purchase advance adjustment.'
      })
    }
    if (d.allocationKind === 'general_payable' && d.targetPurchaseId !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetPurchaseId'],
        message: 'Target purchase must be null for general payable adjustment.'
      })
    }
    const sum = d.sources.reduce((acc, s) => acc + s.amountPaisa, 0)
    if (sum !== d.amountPaisa) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sources'],
        message: 'Sum of selected advance sources must equal the adjustment amount exactly.'
      })
    }
  })
export type PostAdvanceAdjustmentInput = z.infer<typeof PostAdvanceAdjustmentInputSchema>

export const ReverseAdvanceAdjustmentInputSchema = z
  .object({
    adjustmentId: z.number().int().positive(),
    reason: z.string().trim().min(3, 'Reversal reason is required').max(400)
  })
  .strict()
export type ReverseAdvanceAdjustmentInput = z.infer<typeof ReverseAdvanceAdjustmentInputSchema>

export const SaveDeductionDraftInputSchema = z
  .object({
    deductionNo: z.string().trim().min(1).max(50),
    idempotencyKey: z.string().trim().min(8).max(120),
    factoryId: z.number().int().positive(),
    deductionDate: IsoDateSchema,
    allocationKind: AllocationKindSchema,
    targetPurchaseId: z.number().int().positive().nullable(),
    amountPaisa: PaisaPositiveSchema,
    reason: z.string().trim().min(3, 'Deduction reason is required').max(300),
    supportingRefType: z.string().trim().max(60).optional().default('manual'),
    supportingRefId: z.number().int().positive().nullable().optional().default(null),
    supportingRefNo: z.string().trim().max(100).optional().default(''),
    notes: z.string().trim().max(400).optional().default('')
  })
  .strict()
  .superRefine((d, ctx) => {
    if (d.allocationKind === 'purchase' && !d.targetPurchaseId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetPurchaseId'],
        message: 'Target purchase is required for purchase deduction.'
      })
    }
    if (d.allocationKind === 'general_payable' && d.targetPurchaseId !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetPurchaseId'],
        message: 'Target purchase must be null for general payable deduction.'
      })
    }
  })
export type SaveDeductionDraftInput = z.infer<typeof SaveDeductionDraftInputSchema>

export const ReverseDeductionInputSchema = z
  .object({
    deductionId: z.number().int().positive(),
    reason: z.string().trim().min(3, 'Reversal reason is required').max(400)
  })
  .strict()
export type ReverseDeductionInput = z.infer<typeof ReverseDeductionInputSchema>

export const ReverseInwardBatchInputSchema = z
  .object({
    inwardBatchId: z.number().int().positive(),
    reversalNo: z.string().trim().min(1, 'Reversal number required').max(60),
    idempotencyKey: z.string().trim().min(8).max(120),
    reason: z.string().trim().min(3, 'Reversal reason is required').max(400)
  })
  .strict()
export type ReverseInwardBatchInput = z.infer<typeof ReverseInwardBatchInputSchema>

export const FactoryStatementFilterSchema = z.object({
  factoryId: z.number().int().positive(),
  dateFrom: z.string().trim().optional().default(''),
  dateTo: z.string().trim().optional().default(''),
  entryType: z.enum([
    'all',
    'opening_payable',
    'opening_advance',
    'inward_payable',
    'payment_payable',
    'advance_payment',
    'advance_adjustment',
    'deduction',
    'reversal'
  ]).optional().default('all')
})
export type FactoryStatementFilter = z.infer<typeof FactoryStatementFilterSchema>

// ============================================================================
// Read DTOs
// ============================================================================

export interface FactoryBalanceSummary {
  factoryId: number
  factoryCode: string
  factoryName: string
  factoryPayablePaisa: number
  unadjustedAdvancePaisa: number
  netPositionPaisa: number
  generalUnallocatedPayablePoolPaisa: number
  pendingDraftPaymentsPaisa: number
  pendingChequesPayablePaisa: number
  pendingChequesAdvancePaisa: number
  purchaseOutstandingTotalPaisa: number
  backfilledInwardTotalPaisa: number
}

export interface PurchaseOutstandingRow {
  purchaseId: number
  purchaseNo: string
  factoryId: number
  purchaseDate: string
  status: string
  orderedPairs: number
  receivedPairs: number
  inwardPayableNetPaisa: number
  allocatedPaymentsNetPaisa: number
  advanceAdjustmentsNetPaisa: number
  deductionsNetPaisa: number
  outstandingPayablePaisa: number
}

export interface AdvanceSourceRow {
  sourceKind: 'advance_payment' | 'opening_advance'
  sourcePaymentId: number | null
  sourceOpeningBalanceId: number | null
  sourceLedgerEntryId: number
  sourceRef: string
  entryDate: string
  originalAmountPaisa: number
  consumedNetPaisa: number
  remainingAmountPaisa: number
  isReversed: boolean
}

export interface FactoryStatementRow {
  id: number
  entryNo: string
  entryDate: string
  entryType: LedgerEntryType
  bucket: LedgerBucket
  direction: LedgerDirection
  amountPaisa: number
  payableDebitPaisa: number
  payableCreditPaisa: number
  advanceDebitPaisa: number
  advanceCreditPaisa: number
  runningPayablePaisa: number
  runningAdvancePaisa: number
  sourceType: LedgerSourceType
  sourceId: number
  sourceRef: string
  purchaseId: number | null
  purchaseNo: string | null
  description: string
  reversalOfEntryId: number | null
  createdByName: string
  createdAt: string
}

export interface FactoryStatementResult {
  factory: {
    id: number
    code: string
    name: string
    phone: string
    contactPerson: string
  }
  dateFrom: string
  dateTo: string
  openingPayablePaisa: number
  openingAdvancePaisa: number
  openingNetPositionPaisa: number
  rows: FactoryStatementRow[]
  periodPayableCreditPaisa: number
  periodPayableDebitPaisa: number
  periodAdvanceDebitPaisa: number
  periodAdvanceCreditPaisa: number
  closingPayablePaisa: number
  closingAdvancePaisa: number
  closingNetPositionPaisa: number
  pendingChequesPayablePaisa: number
  pendingChequesAdvancePaisa: number
  purchaseOutstandings: PurchaseOutstandingRow[]
  advanceSources: AdvanceSourceRow[]
  generatedAt: string
}

export interface FactoryPaymentAllocationRecord {
  id: number
  paymentId: number
  factoryId: number
  allocationKind: AllocationKind
  purchaseId: number | null
  purchaseNo: string | null
  amountPaisa: number
  status: 'draft' | 'posted' | 'reversed'
  ledgerEntryId: number | null
  reversalOfAllocationId: number | null
  reversalLedgerEntryId: number | null
  createdByName: string
  createdAt: string
}

export interface FactoryPaymentRecord {
  id: number
  paymentNo: string
  factoryId: number
  factoryName: string
  paymentKind: FactoryPaymentKind
  method: FactoryPaymentMethod
  paymentDate: string
  amountPaisa: number
  referenceNo: string
  accountLabel: string
  notes: string
  splitGroupId: string | null
  status: FactoryPaymentStatus
  ledgerEntryId: number | null
  reversalLedgerEntryId: number | null
  enteredByName: string
  approvedByName: string | null
  approvedAt: string | null
  reversedByName: string | null
  reversedAt: string | null
  reversalReason: string | null
  createdAt: string
  allocations: FactoryPaymentAllocationRecord[]
  cheque: FactoryChequeRecord | null
}

export interface FactoryChequeEventRecord {
  id: number
  chequeId: number
  fromStatus: string | null
  toStatus: string
  eventDate: string
  reason: string
  actorName: string
  actorRole: string
  createdAt: string
}

export interface FactoryChequeRecord {
  id: number
  paymentId: number
  paymentNo: string
  factoryId: number
  factoryName: string
  paymentKind: FactoryPaymentKind
  chequeNo: string
  bankName: string
  branchName: string
  issueDate: string
  dueDate: string
  amountPaisa: number
  status: ChequeStatus
  clearedDate: string | null
  statusReason: string
  updatedByName: string
  updatedAt: string
  events: FactoryChequeEventRecord[]
}

export interface FactoryAdvanceAllocationRecord {
  id: number
  adjustmentId: number
  sourceKind: 'advance_payment' | 'opening_advance'
  sourcePaymentId: number | null
  sourceOpeningBalanceId: number | null
  sourceLedgerEntryId: number
  amountPaisa: number
  entryKind: 'consume' | 'reversal'
  reversalOfAllocId: number | null
  reversalLedgerEntryId: number | null
  createdAt: string
}

export interface FactoryAdvanceAdjustmentRecord {
  id: number
  adjustmentNo: string
  factoryId: number
  factoryName: string
  adjustmentDate: string
  allocationKind: AllocationKind
  targetPurchaseId: number | null
  targetPurchaseNo: string | null
  amountPaisa: number
  notes: string
  status: 'posted' | 'reversed'
  payableLedgerEntryId: number
  advanceLedgerEntryId: number
  reversalPayableEntryId: number | null
  reversalAdvanceEntryId: number | null
  createdByName: string
  reversedByName: string | null
  reversedAt: string | null
  reversalReason: string | null
  createdAt: string
  allocations: FactoryAdvanceAllocationRecord[]
}

export interface FactoryDeductionRecord {
  id: number
  deductionNo: string
  factoryId: number
  factoryName: string
  deductionDate: string
  allocationKind: AllocationKind
  targetPurchaseId: number | null
  targetPurchaseNo: string | null
  amountPaisa: number
  reason: string
  supportingRefType: string
  supportingRefId: number | null
  supportingRefNo: string
  notes: string
  status: DeductionStatus
  ledgerEntryId: number | null
  reversalLedgerEntryId: number | null
  enteredByName: string
  approvedByName: string | null
  approvedAt: string | null
  reversedByName: string | null
  reversedAt: string | null
  reversalReason: string | null
  createdAt: string
}

export interface FactoryOpeningBalanceRecord {
  id: number
  factoryId: number
  factoryName: string
  effectiveDate: string
  openingPayablePaisa: number
  openingAdvancePaisa: number
  notes: string
  status: 'active' | 'reversed'
  supersedesOpeningId: number | null
  payableLedgerEntryId: number | null
  advanceLedgerEntryId: number | null
  authorizedByName: string
  reversedByName: string | null
  reversedAt: string | null
  reversalReason: string | null
  createdAt: string
}

export interface InwardBatchLedgerLinkRecord {
  id: number
  inwardBatchId: number
  batchNo: string
  purchaseId: number
  purchaseNo: string
  factoryId: number
  factoryName: string
  locationName: string
  receivingDate: string
  totalReceivedPairs: number
  computedAmountPaisa: number
  origin: 'live_inward' | 'migration_v5_backfill'
  ledgerEntryId: number
  reversalNo: string | null
  reversedAt: string | null
  reversalReason: string | null
}

export interface LedgerReconciliationIssue {
  severity: 'error' | 'warning'
  code: string
  message: string
  factoryId?: number
  purchaseId?: number
  paymentId?: number
  chequeId?: number
  adjustmentId?: number
  deductionId?: number
  openingBalanceId?: number
  inwardBatchId?: number
  ledgerEntryId?: number
}

export interface FactoryLedgerReconciliationResult {
  ok: boolean
  checkedFactories: number
  issues: LedgerReconciliationIssue[]
}
