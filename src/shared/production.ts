import { z } from 'zod'

export const ProductionPackingTypeSchema = z.enum(['6-pair', '12-pair'])
export type ProductionPackingType = z.infer<typeof ProductionPackingTypeSchema>

export const ProductionOrderStatusSchema = z.enum([
  'draft',
  'in_production',
  'partially_received',
  'completed',
  'cancelled'
])
export type ProductionOrderStatus = z.infer<typeof ProductionOrderStatusSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

export function pairsPerPacketFor(packingType: ProductionPackingType): number {
  return packingType === '6-pair' ? 6 : 12
}

/**
 * Exact size 36-41 distribution required by the strict packing rule:
 * - 6-pair packet: exactly 1 pair of each size (36..41)
 * - 12-pair item: exactly 2 pairs of each size (36..41)
 */
export function buildStrictSizeDistribution(
  packingType: ProductionPackingType,
  packetCount: number
): Array<{ size: number; pairs: number }> {
  const perSize = packingType === '6-pair' ? 1 : 2
  return [36, 37, 38, 39, 40, 41].map((size) => ({ size, pairs: perSize * packetCount }))
}

export const CreateProductionOrderInputSchema = z.object({
  factoryId: z.number().int().positive(), // Unified factories.id
  designId: z.number().int().positive(),
  colorId: z.number().int().positive(),
  packingType: ProductionPackingTypeSchema,
  plannedPackets: z.number().int().positive(),
  laborRatePerPairPkr: z.number().finite().nonnegative().optional().default(0),
  orderDate: IsoDateSchema,
  expectedCompletionDate: IsoDateSchema.optional(),
  notes: z.string().trim().max(300).optional().default(''),
  bomLines: z
    .array(
      z.object({
        materialId: z.number().int().positive(),
        qtyPerPair: z.number().finite().positive()
      })
    )
    .optional()
    .default([])
})
export type CreateProductionOrderInput = z.infer<typeof CreateProductionOrderInputSchema>

export const LinkProductionIssueInputSchema = z.object({
  orderId: z.number().int().positive(),
  issueId: z.number().int().positive()
})
export type LinkProductionIssueInput = z.infer<typeof LinkProductionIssueInputSchema>

export const ReceiveFinishedGoodsInputSchema = z.object({
  orderId: z.number().int().positive(),
  locationId: z.number().int().positive(),
  receiptDate: IsoDateSchema,
  packetCount: z.number().int().positive(),
  referenceNo: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(300).optional().default('')
})
export type ReceiveFinishedGoodsInput = z.infer<typeof ReceiveFinishedGoodsInputSchema>

export const RecordProductionCostInputSchema = z.object({
  orderId: z.number().int().positive(),
  costType: z.enum(['labor', 'material_deduction', 'other_cost']),
  amountPkr: z.number().finite().positive(),
  effectiveDate: IsoDateSchema,
  referenceNo: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(300).optional().default('')
})
export type RecordProductionCostInput = z.infer<typeof RecordProductionCostInputSchema>

export interface ProductionBomLineRecord {
  id: number
  materialId: number
  materialCode: string
  materialName: string
  baseUnit: string
  qtyPerPairMilli: number
  plannedQtyMilli: number
  actualIssuedMilli: number
  actualConsumedMilli: number
  actualReturnedMilli: number
  actualWastageMilli: number
  varianceMilli: number
  unitCostPaisa: number
}

export interface ProductionFinishedReceiptRecord {
  id: number
  receiptNo: string
  orderId: number
  locationId: number
  locationName: string
  receiptDate: string
  packingType: ProductionPackingType
  packetCount: number
  totalPairs: number
  stockTxId: number
  laborCostPaisa: number
  materialCostPaisa: number
  totalCostPaisa: number
  unitCostPerPairPaisa: number
  referenceNo: string
  notes: string
  createdByName: string
  createdAt: string
}

export interface ProductionOrderRecord {
  id: number
  orderNo: string
  factoryId: number
  factoryName: string
  designId: number
  designCode: string
  designName: string
  colorId: number
  colorName: string
  packingType: ProductionPackingType
  plannedPackets: number
  plannedPairs: number
  receivedPackets: number
  receivedPairs: number
  remainingPackets: number
  laborRatePerPairPaisa: number
  totalMaterialCostPaisa: number
  totalLaborCostPaisa: number
  totalOtherCostPaisa: number
  totalProductionCostPaisa: number
  orderDate: string
  expectedCompletionDate: string | null
  status: ProductionOrderStatus
  notes: string
  boms: ProductionBomLineRecord[]
  receipts: ProductionFinishedReceiptRecord[]
}

export interface ProductionReportRow {
  factoryId: number
  factoryName: string
  designCode: string
  colorName: string
  orderCount: number
  plannedPairs: number
  receivedPairs: number
  totalMaterialCostPaisa: number
  totalLaborCostPaisa: number
  totalProductionCostPaisa: number
}
