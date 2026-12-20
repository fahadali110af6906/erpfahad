import { z } from 'zod'

export const DamageStageSchema = z.enum(['in_stock', 'at_factory'])
export type DamageStage = z.infer<typeof DamageStageSchema>

export const DamageStatusSchema = z.enum(['posted', 'reversed'])
export type DamageStatus = z.infer<typeof DamageStatusSchema>

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')

/**
 * Special Owner-Authorized Damaged / Wasted Stock Exception workflow.
 * NOT a third packing type and NOT a normal purchase/inward/sale/transfer/adjustment operation.
 */
export const CreateDamagedExceptionInputSchema = z
  .object({
    recordNo: z.string().trim().min(1, 'Record number is required').max(50),
    idempotencyKey: z.string().trim().min(8, 'Idempotency key is required').max(100),
    exceptionDate: IsoDateSchema,
    stage: DamageStageSchema,
    designId: z.number().int().positive('Select a design'),
    colorId: z.number().int().positive('Select a color'),
    size: z.union([
      z.literal(36),
      z.literal(37),
      z.literal(38),
      z.literal(39),
      z.literal(40),
      z.literal(41)
    ]),
    quantityPairs: z
      .number()
      .int('Damaged quantity must be a whole integer')
      .positive('Quantity must be at least 1 pair')
      .max(10_000),
    locationId: z.number().int().positive().nullable().optional().default(null),
    factoryId: z.number().int().positive().nullable().optional().default(null),
    purchaseId: z.number().int().positive().nullable().optional().default(null),
    inwardBatchId: z.number().int().positive().nullable().optional().default(null),
    recoverableAmountRef: z.number().min(0).max(100_000_000).nullable().optional().default(null),
    reason: z.string().trim().min(3, 'A clear damage/wastage reason is required').max(300),
    notes: z.string().trim().max(400).optional().default('')
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.stage === 'in_stock' && !data.locationId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['locationId'],
        message: 'Select the stock location where damaged pairs exist.'
      })
    }
    if (data.stage === 'at_factory' && !data.factoryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['factoryId'],
        message: 'Select the factory responsible for pre-inward damage/wastage.'
      })
    }
  })
export type CreateDamagedExceptionInput = z.infer<typeof CreateDamagedExceptionInputSchema>

export const ReverseDamagedExceptionInputSchema = z.object({
  exceptionId: z.number().int().positive(),
  reason: z.string().trim().min(3, 'Reversal reason is required (min 3 characters)').max(300)
})
export type ReverseDamagedExceptionInput = z.infer<typeof ReverseDamagedExceptionInputSchema>

export interface DamagedExceptionRecord {
  id: number
  recordNo: string
  idempotencyKey: string
  exceptionDate: string
  stage: DamageStage
  designId: number
  articleCode: string
  designName: string
  colorId: number
  colorName: string
  hexCode: string
  size: number
  quantityPairs: number
  locationId: number | null
  locationName: string | null
  factoryId: number | null
  factoryName: string | null
  purchaseId: number | null
  purchaseNo: string | null
  inwardBatchId: number | null
  batchNo: string | null
  recoverableAmountRef: number | null
  stockTransactionId: number | null
  reason: string
  notes: string
  status: DamageStatus
  reversalReason: string | null
  reversedBy: string | null
  reversedAt: string | null
  authorizedBy: string
  authorizedRole: string
  createdAt: string
}
