import { z } from 'zod'

export const ClaimStatusSchema = z.enum(['draft', 'approved', 'rejected', 'returned_to_factory'])
export type ClaimStatus = z.infer<typeof ClaimStatusSchema>

export const ClaimRoutingDecisionSchema = z.enum([
  'pending',
  'return_to_factory',
  'repair',
  'rejected'
])
export type ClaimRoutingDecision = z.infer<typeof ClaimRoutingDecisionSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

export const ClaimItemInputSchema = z.object({
  invoiceId: z.number().int().positive().nullable().optional(),
  designId: z.number().int().positive(),
  colorId: z.number().int().positive(),
  size: z.number().int().min(36).max(41),
  factoryId: z.number().int().positive().nullable().optional(), // auto-resolved from invoice/design if omitted; Owner confirms if legacy
  defectReason: z.string().trim().min(2).max(200),
  claimAmountPkr: z.number().finite().positive().optional(), // defaults to design's normal wholesale per-pair price
  routingDecision: ClaimRoutingDecisionSchema.optional().default('return_to_factory')
})

export const CreateCustomerClaimInputSchema = z.object({
  customerId: z.number().int().positive(),
  claimDate: IsoDateSchema,
  referenceNo: z.string().trim().min(1).max(80),
  evidenceNote: z.string().trim().max(400).optional().default(''),
  items: z.array(ClaimItemInputSchema).min(1)
})
export type CreateCustomerClaimInput = z.infer<typeof CreateCustomerClaimInputSchema>

export const ConfirmClaimItemFactoryInputSchema = z.object({
  itemId: z.number().int().positive(),
  factoryId: z.number().int().positive()
})
export type ConfirmClaimItemFactoryInput = z.infer<typeof ConfirmClaimItemFactoryInputSchema>

export const RejectCustomerClaimInputSchema = z.object({
  claimId: z.number().int().positive(),
  reason: z.string().trim().min(3).max(300)
})
export type RejectCustomerClaimInput = z.infer<typeof RejectCustomerClaimInputSchema>

export const SetClaimItemRoutingInputSchema = z.object({
  itemId: z.number().int().positive(),
  routingDecision: z.enum(['return_to_factory', 'repair'])
})
export type SetClaimItemRoutingInput = z.infer<typeof SetClaimItemRoutingInputSchema>

export const DispatchFactoryReturnInputSchema = z.object({
  claimId: z.number().int().positive(),
  factoryId: z.number().int().positive(),
  dispatchDate: IsoDateSchema,
  challanRef: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(300).optional().default('')
})
export type DispatchFactoryReturnInput = z.infer<typeof DispatchFactoryReturnInputSchema>

export const AcknowledgeFactoryReturnInputSchema = z.object({
  returnId: z.number().int().positive(),
  acknowledgedDate: IsoDateSchema,
  acknowledgedByNote: z.string().trim().min(2).max(200)
})
export type AcknowledgeFactoryReturnInput = z.infer<typeof AcknowledgeFactoryReturnInputSchema>

export interface CustomerClaimItemRecord {
  id: number
  claimId: number
  invoiceId: number | null
  invoiceNo: string | null
  designId: number
  designCode: string
  designName: string
  colorId: number
  colorName: string
  size: number
  factoryId: number | null
  factoryName: string | null
  factoryConfirmedByOwner: boolean
  defectReason: string
  claimAmountPaisa: number
  routingDecision: ClaimRoutingDecision
  factoryLedgerEntryId: number | null
  returnId: number | null
}

export interface CustomerClaimFactoryReturnRecord {
  id: number
  returnNo: string
  claimId: number
  factoryId: number
  factoryName: string
  dispatchDate: string
  challanRef: string
  pairCount: number
  status: 'dispatched' | 'acknowledged'
  acknowledgedDate: string | null
  acknowledgedByNote: string | null
  notes: string
}

export interface CustomerClaimRecord {
  id: number
  claimNo: string
  customerId: number
  customerName: string
  claimDate: string
  referenceNo: string
  evidenceNote: string
  totalPairs: number
  totalClaimPaisa: number
  status: ClaimStatus
  rejectionReason: string | null
  createdByName: string
  createdAt: string
  approvedByName: string | null
  approvedAt: string | null
  items: CustomerClaimItemRecord[]
  returns: CustomerClaimFactoryReturnRecord[]
}

export interface FactoryRecoveryReportRow {
  factoryId: number
  factoryName: string
  claimCount: number
  totalPairs: number
  totalDeductedPaisa: number
  returnedPairs: number
  repairRoutedPairs: number
}
