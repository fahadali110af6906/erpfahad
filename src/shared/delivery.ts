import { z } from 'zod'

export const DeliveryStatusSchema = z.enum([
  'pending',
  'assigned',
  'dispatched',
  'delivered',
  'partially_delivered',
  'failed',
  'returned'
])
export type DeliveryStatus = z.infer<typeof DeliveryStatusSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

export const CreateDeliveryPersonInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(5).max(40),
  vehicleInfo: z.string().trim().max(100).optional().default('')
})
export type CreateDeliveryPersonInput = z.infer<typeof CreateDeliveryPersonInputSchema>

export const CreateDeliveryJobInputSchema = z.object({
  invoiceId: z.number().int().positive(),
  deliveryPersonId: z.number().int().positive().nullable().optional(),
  address: z.string().trim().min(3).max(240),
  contactPhone: z.string().trim().min(5).max(40),
  instructions: z.string().trim().max(300).optional().default(''),
  promisedDate: IsoDateSchema,
  deliveryChargePkr: z.number().finite().nonnegative().optional().default(0)
})
export type CreateDeliveryJobInput = z.infer<typeof CreateDeliveryJobInputSchema>

export const AssignDeliveryPersonInputSchema = z.object({
  jobId: z.number().int().positive(),
  deliveryPersonId: z.number().int().positive(),
  promisedDate: IsoDateSchema.optional(),
  notes: z.string().trim().max(240).optional().default('')
})
export type AssignDeliveryPersonInput = z.infer<typeof AssignDeliveryPersonInputSchema>

export const TransitionDeliveryStatusInputSchema = z.object({
  jobId: z.number().int().positive(),
  targetStatus: DeliveryStatusSchema,
  eventDate: IsoDateSchema,
  handoverRef: z.string().trim().max(100).optional().default(''),
  receiverName: z.string().trim().max(100).optional().default(''),
  evidenceNote: z.string().trim().max(240).optional().default(''),
  reason: z.string().trim().max(240).optional().default('')
})
export type TransitionDeliveryStatusInput = z.infer<typeof TransitionDeliveryStatusInputSchema>

export interface DeliveryPersonRecord {
  id: number
  code: string
  name: string
  phone: string
  vehicleInfo: string
  isActive: boolean
}

export interface DeliveryJobEventRecord {
  id: number
  fromStatus: DeliveryStatus | null
  toStatus: DeliveryStatus
  eventDate: string
  handoverRef: string
  notes: string
  createdByName: string
  createdAt: string
}

export interface DeliveryJobRecord {
  id: number
  jobNo: string
  invoiceId: number
  invoiceNo: string
  customerId: number
  customerName: string
  deliveryPersonId: number | null
  deliveryPersonName: string | null
  address: string
  contactPhone: string
  instructions: string
  promisedDate: string
  deliveryChargePaisa: number
  status: DeliveryStatus
  dispatchedAt: string | null
  deliveredAt: string | null
  receiverName: string | null
  evidenceNote: string | null
  failureReason: string | null
  createdAt: string
  events: DeliveryJobEventRecord[]
}

export interface DeliveryPersonReportRow {
  deliveryPersonId: number
  code: string
  name: string
  totalJobs: number
  activeJobs: number
  deliveredJobs: number
  failedJobs: number
  totalChargesPaisa: number
}
