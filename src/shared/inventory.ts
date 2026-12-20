import { z } from 'zod'
import { expectedPairsPerSize, PackingTypeSchema, SHOE_SIZES, type PackingType } from './catalog'

export const MovementTypeSchema = z.enum([
  'opening_stock',
  'adjustment_increase',
  'adjustment_decrease',
  'transfer_shop_to_warehouse',
  'transfer_warehouse_to_shop',
  'factory_purchase_inward'
])
export type MovementType = z.infer<typeof MovementTypeSchema>

export const AdjustmentKindSchema = z.enum([
  'increase',
  'decrease',
  'damaged',
  'wastage',
  'physical_count_correction'
])
export type AdjustmentKind = z.infer<typeof AdjustmentKindSchema>

export const SizeQuantitiesSchema = z.object({
  36: z.number().int('Pairs must be whole integers').min(0).max(1_000_000),
  37: z.number().int('Pairs must be whole integers').min(0).max(1_000_000),
  38: z.number().int('Pairs must be whole integers').min(0).max(1_000_000),
  39: z.number().int('Pairs must be whole integers').min(0).max(1_000_000),
  40: z.number().int('Pairs must be whole integers').min(0).max(1_000_000),
  41: z.number().int('Pairs must be whole integers').min(0).max(1_000_000)
})
export type SizeQuantities = z.infer<typeof SizeQuantitiesSchema>

export function emptySizeQuantities(): SizeQuantities {
  return { 36: 0, 37: 0, 38: 0, 39: 0, 40: 0, 41: 0 }
}

export function sumSizeQuantities(sizes: SizeQuantities): number {
  return sizes[36] + sizes[37] + sizes[38] + sizes[39] + sizes[40] + sizes[41]
}

export function expandPacketsToSizes(packingType: PackingType, packetCount: number): SizeQuantities {
  const perSize = expectedPairsPerSize(packingType) * packetCount
  return {
    36: perSize,
    37: perSize,
    38: perSize,
    39: perSize,
    40: perSize,
    41: perSize
  }
}

export interface PackingEquivalents {
  totalPairs: number
  complete6PairEquiv: number
  complete12PairEquiv: number
  incompletePairsRemaining: number
  hasIncomplete: boolean
}

/**
 * Computes alternative packing possibilities from the SAME underlying physical pair stock.
 * Never add complete6PairEquiv and complete12PairEquiv together — they are alternative views.
 */
export function computePackingEquivalents(sizes: SizeQuantities): PackingEquivalents {
  const totalPairs = sumSizeQuantities(sizes)
  const minPerSize = Math.min(sizes[36], sizes[37], sizes[38], sizes[39], sizes[40], sizes[41])
  const complete6PairEquiv = minPerSize
  const complete12PairEquiv = Math.floor(minPerSize / 2)
  const incompletePairsRemaining = totalPairs - complete6PairEquiv * 6
  return {
    totalPairs,
    complete6PairEquiv,
    complete12PairEquiv,
    incompletePairsRemaining,
    hasIncomplete: incompletePairsRemaining > 0
  }
}

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')

export const OpeningStockInputSchema = z.object({
  referenceNo: z
    .string()
    .trim()
    .min(1, 'Opening stock reference is required')
    .max(50, 'Reference is too long'),
  transactionDate: IsoDateSchema,
  designId: z.number().int().positive('Select a design'),
  colorId: z.number().int().positive('Select a color'),
  locationId: z.number().int().positive('Select a storage location'),
  packingType: PackingTypeSchema,
  packetCount: z.number().int('Packet count must be an integer').positive('Packet count must be at least 1').max(100_000),
  notes: z.string().trim().max(400).optional().default('')
})
export type OpeningStockInput = z.infer<typeof OpeningStockInputSchema>

export const StockAdjustmentInputSchema = z
  .object({
    referenceNo: z
      .string()
      .trim()
      .min(1, 'Adjustment reference is required')
      .max(50, 'Reference is too long'),
    transactionDate: IsoDateSchema,
    designId: z.number().int().positive('Select a design'),
    colorId: z.number().int().positive('Select a color'),
    locationId: z.number().int().positive('Select a storage location'),
    adjustmentKind: AdjustmentKindSchema,
    direction: z.enum(['increase', 'decrease']),
    mode: z.enum(['sizes', 'packets']).default('sizes'),
    packingType: PackingTypeSchema.optional(),
    packetCount: z.number().int().min(1).max(100_000).optional(),
    sizes: SizeQuantitiesSchema,
    reason: z.string().trim().min(3, 'A clear adjustment reason is required (min 3 characters)').max(300),
    notes: z.string().trim().max(400).optional().default('')
  })
  .superRefine((data, ctx) => {
    const resolvedSizes =
      data.mode === 'packets' && data.packingType && data.packetCount
        ? expandPacketsToSizes(data.packingType, data.packetCount)
        : data.sizes
    if (sumSizeQuantities(resolvedSizes) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sizes'],
        message: 'Enter at least 1 pair to adjust.'
      })
    }
    if (
      (data.adjustmentKind === 'damaged' || data.adjustmentKind === 'wastage') &&
      data.direction !== 'decrease'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['direction'],
        message: 'Damaged and wastage adjustments must decrease stock.'
      })
    }
  })
export type StockAdjustmentInput = z.infer<typeof StockAdjustmentInputSchema>

export const StockTransferInputSchema = z
  .object({
    referenceNo: z
      .string()
      .trim()
      .min(1, 'Transfer reference is required')
      .max(50, 'Reference is too long'),
    transactionDate: IsoDateSchema,
    sourceLocationId: z.number().int().positive('Select source location'),
    destinationLocationId: z.number().int().positive('Select destination location'),
    designId: z.number().int().positive('Select a design'),
    colorId: z.number().int().positive('Select a color'),
    mode: z.enum(['sizes', 'packets']).default('packets'),
    packingType: PackingTypeSchema.optional(),
    packetCount: z.number().int().min(1).max(100_000).optional(),
    sizes: SizeQuantitiesSchema,
    notes: z.string().trim().max(400).optional().default('')
  })
  .superRefine((data, ctx) => {
    if (data.sourceLocationId === data.destinationLocationId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['destinationLocationId'],
        message: 'Source and destination locations must be different.'
      })
    }
    const resolvedSizes =
      data.mode === 'packets' && data.packingType && data.packetCount
        ? expandPacketsToSizes(data.packingType, data.packetCount)
        : data.sizes
    if (sumSizeQuantities(resolvedSizes) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sizes'],
        message: 'Enter at least 1 pair to transfer.'
      })
    }
  })
export type StockTransferInput = z.infer<typeof StockTransferInputSchema>

export const StockFilterSchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  color: z.string().trim().max(40).optional().default(''),
  size: z.union([z.literal(0), z.literal(36), z.literal(37), z.literal(38), z.literal(39), z.literal(40), z.literal(41)]).optional().default(0),
  packingType: z.enum(['all', '6-pair', '12-pair']).optional().default('all'),
  locationId: z.number().int().min(0).optional().default(0),
  movementType: z
    .enum([
      'all',
      'opening_stock',
      'adjustment_increase',
      'adjustment_decrease',
      'transfer_shop_to_warehouse',
      'transfer_warehouse_to_shop',
      'factory_purchase_inward'
    ])
    .optional()
    .default('all'),
  dateFrom: z.string().trim().optional().default(''),
  dateTo: z.string().trim().optional().default('')
})
export type StockFilter = z.infer<typeof StockFilterSchema>

export interface StockLocationRecord {
  id: number
  code: string
  name: string
  locationType: 'shop' | 'warehouse'
}

export interface StockMatrixRow extends PackingEquivalents {
  designId: number
  articleCode: string
  designName: string
  colorId: number
  colorName: string
  hexCode: string
  locationId: number
  locationCode: string
  locationName: string
  enabledPackings: PackingType[]
  sizes: SizeQuantities
}

export interface StockOverviewSummary {
  totalPairs: number
  shopPairs: number
  warehousePairs: number
  designsInStock: number
  colorsInStock: number
  complete6PairEquiv: number
  complete12PairEquiv: number
  incompletePairsRemaining: number
  lowStockRows: number
  zeroStockRows: number
}

export interface StockOverviewResult {
  summary: StockOverviewSummary
  rows: StockMatrixRow[]
}

export interface StockLedgerEntry {
  lineId: number
  transactionId: number
  referenceNo: string
  transactionDate: string
  createdAt: string
  movementType: MovementType
  designId: number
  articleCode: string
  designName: string
  colorId: number
  colorName: string
  hexCode: string
  locationId: number
  locationCode: string
  locationName: string
  sourceLocationName: string | null
  destinationLocationName: string | null
  size: number
  deltaPairs: number
  runningBalance: number
  packingTypeRef: PackingType | null
  packetCountRef: number | null
  reason: string
  notes: string
  userName: string
  userRole: string
}

export interface ReconciliationResult {
  isBalanced: boolean
  checkedRows: number
  discrepancies: Array<{
    designId: number
    colorId: number
    locationId: number
    size: number
    cachedPairs: number
    ledgerPairs: number
  }>
}

export { SHOE_SIZES }
