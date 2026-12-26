import { z } from 'zod'
import { PackingTypeSchema, type PackingType } from './catalog'
import { IsoDateSchema } from './customers'

export const SalesInvoiceStatusSchema = z.enum([
  'draft',
  'rejected',
  'cancelled_draft',
  'approved',
  'reversed'
])
export type SalesInvoiceStatus = z.infer<typeof SalesInvoiceStatusSchema>

// STRICT PACKING MODEL: Complete 6-pair packets or 12-pair items ONLY (.strict() rejects loose/size keys)
export const SalesInvoiceLineInputSchema = z
  .object({
    designId: z.number().int().positive('Select a design'),
    colorId: z.number().int().positive('Select a color'),
    packingType: PackingTypeSchema,
    packetCount: z
      .number()
      .int('Packet count must be a whole integer')
      .positive('Packet count must be at least 1')
      .max(100_000),
    unitRatePkr: z.number().finite().positive('Per-pair rate must be greater than zero'),
    lineDiscountPkr: z.number().finite().min(0).optional().default(0),
    notes: z.string().trim().max(300).optional().default('')
  })
  .strict()
export type SalesInvoiceLineInput = z.infer<typeof SalesInvoiceLineInputSchema>

export const SaveSalesDraftInputSchema = z.object({
  id: z.number().int().positive().optional(),
  revisedFromInvoiceId: z.number().int().positive().optional(),
  customerId: z.number().int().positive('Select a customer'),
  locationId: z.number().int().positive('Select a stock location'),
  invoiceDate: IsoDateSchema,
  invoiceDiscountPkr: z.number().finite().min(0).optional().default(0),
  notes: z.string().trim().max(500).optional().default(''),
  lines: z.array(SalesInvoiceLineInputSchema).min(1, 'At least one invoice line is required')
})
export type SaveSalesDraftInput = z.infer<typeof SaveSalesDraftInputSchema>

export const RejectDraftInputSchema = z.object({
  invoiceId: z.number().int().positive(),
  reason: z.string().trim().min(5, 'Rejection reason must be at least 5 characters').max(400)
})
export type RejectDraftInput = z.infer<typeof RejectDraftInputSchema>

export const CancelDraftInputSchema = z.object({
  invoiceId: z.number().int().positive(),
  reason: z.string().trim().min(5, 'Cancellation reason must be at least 5 characters').max(400)
})
export type CancelDraftInput = z.infer<typeof CancelDraftInputSchema>

export const ReverseInvoiceInputSchema = z.object({
  invoiceId: z.number().int().positive(),
  physicalGoodsVerified: z.boolean(),
  notHandedOverConfirmed: z.boolean(),
  reason: z.string().trim().min(5, 'Reversal reason must be at least 5 characters').max(400)
})
export type ReverseInvoiceInput = z.infer<typeof ReverseInvoiceInputSchema>

export const SalesInvoiceFilterSchema = z.object({
  status: z
    .enum(['all', 'draft', 'rejected', 'cancelled_draft', 'approved', 'reversed'])
    .optional()
    .default('all'),
  customerId: z.number().int().positive().optional(),
  search: z.string().trim().max(120).optional().default('')
})
export type SalesInvoiceFilter = z.infer<typeof SalesInvoiceFilterSchema>

export interface SalesInvoiceLineRecord {
  id: number
  lineNo: number
  designId: number
  articleCode: string
  designName: string
  colorId: number
  colorName: string
  packingType: PackingType
  packetCount: number
  totalPairs: number
  catalogRatePaisa: number
  unitRatePaisa: number
  lineGrossPaisa: number
  lineDiscountPaisa: number
  lineNetPaisa: number
  notes: string
  sizes: Array<{ size: number; pairsQty: number }>
}

export interface SalesInvoiceRecord {
  id: number
  draftNo: string
  invoiceNo: string | null
  revisedFromInvoiceId: number | null
  customerId: number
  customerCode: string
  customerName: string
  locationId: number
  locationCode: string
  locationName: string
  invoiceDate: string
  status: SalesInvoiceStatus
  subtotalGrossPaisa: number
  lineDiscountTotalPaisa: number
  invoiceDiscountPaisa: number
  netTotalPaisa: number
  totalPackets6: number
  totalPackets12: number
  totalPairs: number
  hasRateOverride: boolean
  notes: string
  createdById: string
  createdByName: string
  createdByRole: string
  createdAt: string
  updatedAt: string
  rejectedByName: string | null
  rejectedAt: string | null
  rejectionReason: string | null
  approvedByName: string | null
  approvedAt: string | null
  stockTransactionId: number | null
  ledgerEntryId: number | null
  reversedByName: string | null
  reversedAt: string | null
  reversalReason: string | null
  reversalMode: 'pre_handover' | null
  stockRestored: boolean
  lines: SalesInvoiceLineRecord[]
}
