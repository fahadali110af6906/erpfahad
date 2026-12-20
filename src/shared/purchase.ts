import { z } from 'zod'
import { PackingTypeSchema, type PackingType } from './catalog'
import { SHOE_SIZES, SizeQuantitiesSchema, type SizeQuantities } from './inventory'

export const FactoryStatusSchema = z.enum(['active', 'inactive'])
export type FactoryStatus = z.infer<typeof FactoryStatusSchema>

export const PurchaseStatusSchema = z.enum([
  'draft',
  'confirmed',
  'partially_received',
  'fully_received'
])
export type PurchaseStatus = z.infer<typeof PurchaseStatusSchema>

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')

export const SaveFactoryInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Factory code is required')
    .max(30, 'Factory code is too long'),
  name: z
    .string()
    .trim()
    .min(1, 'Factory name is required')
    .max(120, 'Factory name is too long'),
  contactPerson: z.string().trim().max(100).optional().default(''),
  phone: z.string().trim().min(5, 'Phone number is required (min 5 chars)').max(30),
  address: z.string().trim().max(250).optional().default(''),
  notes: z.string().trim().max(400).optional().default(''),
  status: FactoryStatusSchema.default('active')
})
export type SaveFactoryInput = z.infer<typeof SaveFactoryInputSchema>

export const PurchaseLineInputSchema = z.object({
  designId: z.number().int().positive('Select a product/design'),
  colorId: z.number().int().positive('Select a color'),
  packingType: PackingTypeSchema,
  packetCount: z
    .number()
    .int('Packet count must be an integer')
    .positive('Packet count must be at least 1')
    .max(100_000),
  perPairRate: z
    .number()
    .finite('Rate must be a valid number')
    .positive('Per-pair purchase rate must be greater than 0')
    .max(10_000_000)
})
export type PurchaseLineInput = z.infer<typeof PurchaseLineInputSchema>

export const SavePurchaseInputSchema = z.object({
  purchaseNo: z
    .string()
    .trim()
    .min(1, 'Purchase number is required')
    .max(50, 'Purchase number is too long'),
  factoryId: z.number().int().positive('Select an active factory'),
  purchaseDate: IsoDateSchema,
  expectedDeliveryDate: z.string().trim().optional().default(''),
  reference: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(400).optional().default(''),
  lines: z.array(PurchaseLineInputSchema).min(1, 'Add at least one purchase line')
})
export type SavePurchaseInput = z.infer<typeof SavePurchaseInputSchema>

export const InwardBatchLineInputSchema = z.object({
  purchaseLineId: z.number().int().positive(),
  sizes: SizeQuantitiesSchema
})
export type InwardBatchLineInput = z.infer<typeof InwardBatchLineInputSchema>

export const ReceiveInwardInputSchema = z
  .object({
    batchNo: z.string().trim().min(1, 'Inward batch number is required').max(50),
    idempotencyKey: z.string().trim().min(8, 'Idempotency key required').max(100),
    purchaseId: z.number().int().positive('Select a purchase'),
    receivingDate: IsoDateSchema,
    locationId: z.number().int().positive('Select receiving location'),
    notes: z.string().trim().max(400).optional().default(''),
    lines: z.array(InwardBatchLineInputSchema).min(1, 'Include at least one receiving line')
  })
  .superRefine((data, ctx) => {
    let total = 0
    for (const line of data.lines) {
      for (const s of SHOE_SIZES) {
        total += line.sizes[s]
      }
    }
    if (total <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['lines'],
        message: 'Enter at least 1 received pair to post an inward batch.'
      })
    }
  })
export type ReceiveInwardInput = z.infer<typeof ReceiveInwardInputSchema>

export const PurchaseFilterSchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  factoryId: z.number().int().min(0).optional().default(0),
  status: z
    .enum(['all', 'draft', 'confirmed', 'partially_received', 'fully_received'])
    .optional()
    .default('all'),
  dateFrom: z.string().trim().optional().default(''),
  dateTo: z.string().trim().optional().default('')
})
export type PurchaseFilter = z.infer<typeof PurchaseFilterSchema>

export interface FactoryRecord {
  id: number
  code: string
  name: string
  contactPerson: string
  phone: string
  address: string
  notes: string
  status: FactoryStatus
  createdAt: string
  updatedAt: string
}

export interface PurchaseLineRecord {
  id: number
  purchaseId: number
  designId: number
  articleCode: string
  designName: string
  colorId: number
  colorName: string
  hexCode: string
  packingType: PackingType
  packetCount: number
  perPairRate: number
  orderedPairs: number
  receivedPairs: number
  pendingPairs: number
  lineAmount: number
  orderedSizes: SizeQuantities
  receivedSizes: SizeQuantities
  pendingSizes: SizeQuantities
}

export interface InwardBatchLineRecord {
  id: number
  purchaseLineId: number
  designId: number
  articleCode: string
  designName: string
  colorId: number
  colorName: string
  hexCode: string
  receivedPairs: number
  sizes: SizeQuantities
}

export interface InwardBatchRecord {
  id: number
  batchNo: string
  idempotencyKey: string
  purchaseId: number
  purchaseNo: string
  factoryId: number
  factoryName: string
  receivingDate: string
  locationId: number
  locationName: string
  stockTransactionId: number
  totalReceivedPairs: number
  notes: string
  receivedBy: string
  status: 'confirmed'
  createdAt: string
  lines: InwardBatchLineRecord[]
}

export interface PurchaseRecord {
  id: number
  purchaseNo: string
  factoryId: number
  factoryCode: string
  factoryName: string
  purchaseDate: string
  expectedDeliveryDate: string
  reference: string
  notes: string
  status: PurchaseStatus
  totalOrderedPairs: number
  totalReceivedPairs: number
  totalPendingPairs: number
  totalAmount: number
  createdBy: string
  confirmedBy: string | null
  confirmedAt: string | null
  createdAt: string
  updatedAt: string
  lines: PurchaseLineRecord[]
  inwardBatches: InwardBatchRecord[]
}
