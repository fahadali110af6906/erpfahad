import { z } from 'zod'
import { IsoDateSchema } from './customers'

export const CustomerPaymentMethodSchema = z.enum([
  'cash',
  'bank_transfer',
  'jazzcash',
  'easypaisa',
  'cheque'
])
export type CustomerPaymentMethod = z.infer<typeof CustomerPaymentMethodSchema>

export const CustomerReceiptStatusSchema = z.enum([
  'draft',
  'pending_clearance',
  'posted',
  'bounced',
  'cancelled',
  'reversed'
])
export type CustomerReceiptStatus = z.infer<typeof CustomerReceiptStatusSchema>

export const CustomerChequeStatusSchema = z.enum([
  'issued_pending',
  'cleared',
  'bounced',
  'cancelled'
])
export type CustomerChequeStatus = z.infer<typeof CustomerChequeStatusSchema>

export const ReceiptAllocationInputSchema = z.object({
  invoiceId: z.number().int().positive(),
  amountPkr: z.number().finite().positive('Allocation amount must be greater than zero')
})

export const CreateReceiptDraftInputSchema = z.object({
  customerId: z.number().int().positive('Select a customer'),
  receiptDate: IsoDateSchema,
  paymentMethod: CustomerPaymentMethodSchema,
  amountPkr: z.number().finite().positive('Receipt amount must be greater than zero'),
  referenceNo: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(400).optional().default(''),
  allocations: z.array(ReceiptAllocationInputSchema).optional().default([]),
  chequeNo: z.string().trim().max(60).optional(),
  bankName: z.string().trim().max(100).optional(),
  chequeDate: IsoDateSchema.optional()
})
export type CreateReceiptDraftInput = z.infer<typeof CreateReceiptDraftInputSchema>

export const ReverseReceiptInputSchema = z.object({
  receiptId: z.number().int().positive(),
  reason: z.string().trim().min(5, 'Reversal reason must be at least 5 characters').max(400)
})
export type ReverseReceiptInput = z.infer<typeof ReverseReceiptInputSchema>

export const TransitionChequeInputSchema = z.object({
  chequeId: z.number().int().positive(),
  targetStatus: z.enum(['cleared', 'bounced', 'cancelled']),
  eventDate: IsoDateSchema,
  notes: z.string().trim().max(300).optional().default('')
})
export type TransitionChequeInput = z.infer<typeof TransitionChequeInputSchema>

export const AllocateAdvanceInputSchema = z.object({
  customerId: z.number().int().positive(),
  sourceReceiptId: z.number().int().positive(),
  invoiceId: z.number().int().positive(),
  amountPkr: z.number().finite().positive(),
  allocationDate: IsoDateSchema,
  notes: z.string().trim().max(300).optional().default('')
})
export type AllocateAdvanceInput = z.infer<typeof AllocateAdvanceInputSchema>

export interface CustomerReceiptAllocationRecord {
  id: number
  invoiceId: number
  invoiceNo: string | null
  allocatedPaisa: number
  status: 'posted' | 'reversed'
}

export interface CustomerChequeEventRecord {
  id: number
  fromStatus: string | null
  toStatus: CustomerChequeStatus
  eventDate: string
  notes: string
  createdByName: string
  createdAt: string
}

export interface CustomerChequeRecord {
  id: number
  receiptId: number
  receiptNo: string
  customerId: number
  customerName: string
  chequeNo: string
  bankName: string
  chequeDate: string
  amountPaisa: number
  status: CustomerChequeStatus
  events: CustomerChequeEventRecord[]
}

export interface CustomerReceiptRecord {
  id: number
  receiptNo: string
  customerId: number
  customerCode: string
  customerName: string
  receiptDate: string
  paymentMethod: CustomerPaymentMethod
  referenceNo: string
  amountPaisa: number
  allocatedPaisa: number
  unallocatedAdvancePaisa: number
  remainingAdvancePaisa: number
  status: CustomerReceiptStatus
  notes: string
  ledgerEntryId: number | null
  reversalLedgerEntryId: number | null
  reversalReason: string | null
  createdByName: string
  approvedByName: string | null
  approvedAt: string | null
  allocations: CustomerReceiptAllocationRecord[]
  cheque: CustomerChequeRecord | null
}

export interface InvoiceOutstandingRow {
  invoiceId: number
  invoiceNo: string
  invoiceDate: string
  netTotalPaisa: number
  paidPaisa: number
  outstandingPaisa: number
}
