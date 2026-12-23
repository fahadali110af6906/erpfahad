import { z } from 'zod'

export const ClearancePackingTypeSchema = z.enum(['6-pair', '12-pair'])
export type ClearancePackingType = z.infer<typeof ClearancePackingTypeSchema>

export const ClearanceStatusSchema = z.enum(['draft', 'approved', 'reversed', 'cancelled'])
export type ClearanceStatus = z.infer<typeof ClearanceStatusSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

export function pairsPerClearancePacket(packingType: ClearancePackingType): number {
  return packingType === '6-pair' ? 6 : 12
}

/**
 * Approved Phase 17 Factory Recovery formula:
 * recovery = max(0, purchaseCostPaisa - clearanceSalePricePaisa)
 * Never returns a negative value.
 */
export function computeFactoryRecoveryPaisa(
  purchaseCostPaisa: number,
  clearanceSalePricePaisa: number
): number {
  return Math.max(0, purchaseCostPaisa - clearanceSalePricePaisa)
}

export const CreateClearanceDraftInputSchema = z.object({
  factoryId: z.number().int().positive(),
  designId: z.number().int().positive(),
  colorId: z.number().int().positive(),
  locationId: z.number().int().positive(),
  packingType: ClearancePackingTypeSchema,
  packetCount: z.number().int().positive(),
  originalCostPerPairPkr: z.number().finite().positive(),
  clearancePricePerPairPkr: z.number().finite().positive(),
  clearanceDate: IsoDateSchema,
  referenceNo: z.string().trim().min(1).max(80),
  reason: z.string().trim().min(2).max(240),
  notes: z.string().trim().max(300).optional().default('')
})
export type CreateClearanceDraftInput = z.infer<typeof CreateClearanceDraftInputSchema>

export const ReverseClearanceInputSchema = z.object({
  clearanceId: z.number().int().positive(),
  reason: z.string().trim().min(3).max(300)
})
export type ReverseClearanceInput = z.infer<typeof ReverseClearanceInputSchema>

export interface ClearanceRecord {
  id: number
  clearanceNo: string
  factoryId: number
  factoryName: string
  designId: number
  designCode: string
  designName: string
  colorId: number
  colorName: string
  locationId: number
  locationName: string
  packingType: ClearancePackingType
  packetCount: number
  totalPairs: number
  originalCostPerPairPaisa: number
  clearancePricePerPairPaisa: number
  totalPurchaseCostPaisa: number
  totalClearanceSalePaisa: number
  factoryRecoveryPaisa: number
  clearanceDate: string
  referenceNo: string
  reason: string
  notes: string
  status: ClearanceStatus
  stockTxId: number | null
  reversalStockTxId: number | null
  factoryDeductionId: number | null
  factoryLedgerEntryId: number | null
  reversalLedgerEntryId: number | null
  reversalReason: string | null
  createdByName: string
  approvedByName: string | null
  approvedAt: string | null
}

export interface ClearanceReportSummary {
  totalRecords: number
  totalPairs: number
  totalPurchaseCostPaisa: number
  totalRealizedSalePaisa: number
  totalFactoryRecoveryPaisa: number
}
