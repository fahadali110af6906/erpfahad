import { z } from 'zod'

export const RepairStatusSchema = z.enum([
  'created',
  'sent_to_factory',
  'received_by_factory',
  'in_progress',
  'repaired',
  'qc_passed',
  'returned_to_customer',
  'failed',
  'resolved_via_claim'
])
export type RepairStatus = z.infer<typeof RepairStatusSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

export const CreateRepairCaseInputSchema = z.object({
  claimItemId: z.number().int().positive().nullable().optional(),
  customerId: z.number().int().positive(),
  invoiceId: z.number().int().positive().nullable().optional(),
  designId: z.number().int().positive(),
  colorId: z.number().int().positive(),
  size: z.number().int().min(36).max(41),
  factoryId: z.number().int().positive(), // Responsible factory always pays repair cost
  defectDescription: z.string().trim().min(2).max(300),
  repairInstructions: z.string().trim().max(300).optional().default(''),
  evidenceNote: z.string().trim().max(300).optional().default(''),
  dueDate: IsoDateSchema.optional()
})
export type CreateRepairCaseInput = z.infer<typeof CreateRepairCaseInputSchema>

export const TransitionRepairStatusInputSchema = z.object({
  repairId: z.number().int().positive(),
  targetStatus: z.enum([
    'sent_to_factory',
    'received_by_factory',
    'in_progress',
    'repaired',
    'qc_passed',
    'returned_to_customer',
    'failed',
    'resolved_via_claim'
  ]),
  eventDate: IsoDateSchema,
  handoverRef: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(300).optional().default('')
})
export type TransitionRepairStatusInput = z.infer<typeof TransitionRepairStatusInputSchema>

export const ApproveRepairCostInputSchema = z.object({
  repairId: z.number().int().positive(),
  costPkr: z.number().finite().positive(),
  effectiveDate: IsoDateSchema,
  notes: z.string().trim().max(300).optional().default('')
})
export type ApproveRepairCostInput = z.infer<typeof ApproveRepairCostInputSchema>

export interface RepairEventRecord {
  id: number
  fromStatus: RepairStatus | null
  toStatus: RepairStatus
  eventDate: string
  handoverRef: string
  notes: string
  createdByName: string
  createdAt: string
}

export interface RepairCaseRecord {
  id: number
  repairNo: string
  claimItemId: number | null
  customerId: number
  customerName: string
  invoiceId: number | null
  designId: number
  designCode: string
  designName: string
  colorId: number
  colorName: string
  size: number
  factoryId: number
  factoryName: string
  defectDescription: string
  repairInstructions: string
  evidenceNote: string
  status: RepairStatus
  dueDate: string | null
  repairCostPaisa: number
  costApproved: boolean
  factoryDeductionId: number | null
  factoryLedgerEntryId: number | null
  customerReturnedDate: string | null
  customerAckNote: string | null
  isOverdue: boolean
  createdAt: string
  events: RepairEventRecord[]
}

export interface RepairFactoryReportRow {
  factoryId: number
  factoryName: string
  totalCases: number
  pendingCases: number
  overdueCases: number
  completedCases: number
  failedCases: number
  totalApprovedCostPaisa: number
}
