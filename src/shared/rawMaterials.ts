import { z } from 'zod'

export const MaterialUnitSchema = z.enum([
  'pcs',
  'pair',
  'dozen',
  'meter',
  'yard',
  'kg',
  'gram',
  'sheet',
  'roll',
  'liter'
])
export type MaterialUnit = z.infer<typeof MaterialUnitSchema>

export const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')

/**
 * Exact scaled integer quantity (1 unit = 1000 milli-units).
 * Avoids floating-point drift across decimal meters/kg/sheets.
 */
export function qtyToMilli(qty: number): number {
  if (!Number.isFinite(qty)) throw new Error('Invalid quantity.')
  const rounded = Math.round(qty * 1000)
  if (Math.abs(qty * 1000 - rounded) > 1e-6) {
    throw new Error('Quantity supports at most 3 decimal places.')
  }
  return rounded
}

export function milliToQty(milli: number): number {
  return milli / 1000
}

/**
 * Deterministic unit conversions within compatible dimensions.
 */
export function convertMaterialQuantity(
  qty: number,
  fromUnit: MaterialUnit,
  toUnit: MaterialUnit
): number {
  if (fromUnit === toUnit) return qty
  if (fromUnit === 'dozen' && toUnit === 'pcs') return qty * 12
  if (fromUnit === 'pcs' && toUnit === 'dozen') return qty / 12
  if (fromUnit === 'pair' && toUnit === 'pcs') return qty * 2
  if (fromUnit === 'pcs' && toUnit === 'pair') return qty / 2
  if (fromUnit === 'kg' && toUnit === 'gram') return qty * 1000
  if (fromUnit === 'gram' && toUnit === 'kg') return qty / 1000
  if (fromUnit === 'yard' && toUnit === 'meter') return Number((qty * 0.9144).toFixed(3))
  if (fromUnit === 'meter' && toUnit === 'yard') return Number((qty / 0.9144).toFixed(3))
  throw new Error(`Cannot convert material unit from ${fromUnit} to ${toUnit}.`)
}

export const CreateMaterialCategoryInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(80)
})
export type CreateMaterialCategoryInput = z.infer<typeof CreateMaterialCategoryInputSchema>

export const CreateMaterialInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/)
    .transform((v) => v.toUpperCase()),
  categoryId: z.number().int().positive(),
  name: z.string().trim().min(2).max(120),
  baseUnit: MaterialUnitSchema,
  specification: z.string().trim().max(200).optional().default(''),
  variant: z.string().trim().max(80).optional().default(''),
  reorderThreshold: z.number().finite().nonnegative().optional().default(0)
})
export type CreateMaterialInput = z.infer<typeof CreateMaterialInputSchema>

export const CreateMaterialSupplierInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().default(''),
  city: z.string().trim().max(80).optional().default(''),
  address: z.string().trim().max(240).optional().default('')
})
export type CreateMaterialSupplierInput = z.infer<typeof CreateMaterialSupplierInputSchema>

export const ReceiveMaterialPurchaseInputSchema = z.object({
  supplierId: z.number().int().positive(),
  locationId: z.number().int().positive(),
  purchaseDate: IsoDateSchema,
  referenceNo: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(300).optional().default(''),
  lines: z
    .array(
      z.object({
        materialId: z.number().int().positive(),
        quantity: z.number().finite().positive(),
        inputUnit: MaterialUnitSchema.optional(),
        unitCostPkr: z.number().finite().nonnegative()
      })
    )
    .min(1)
})
export type ReceiveMaterialPurchaseInput = z.infer<typeof ReceiveMaterialPurchaseInputSchema>

export const IssueMaterialToFactoryInputSchema = z.object({
  materialId: z.number().int().positive(),
  locationId: z.number().int().positive(),
  factoryId: z.number().int().positive(), // Unified factories.id entity
  designId: z.number().int().positive().nullable().optional(),
  workOrderRef: z.string().trim().max(80).optional().default(''),
  issueDate: IsoDateSchema,
  quantity: z.number().finite().positive(),
  referenceNo: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(300).optional().default('')
})
export type IssueMaterialToFactoryInput = z.infer<typeof IssueMaterialToFactoryInputSchema>

export const ReturnOrConsumeMaterialInputSchema = z.object({
  issueId: z.number().int().positive(),
  action: z.enum(['return_from_factory', 'consumption', 'wastage']),
  actionDate: IsoDateSchema,
  quantity: z.number().finite().positive(),
  referenceNo: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(300).optional().default('')
})
export type ReturnOrConsumeMaterialInput = z.infer<typeof ReturnOrConsumeMaterialInputSchema>

export const MaterialAdjustmentInputSchema = z.object({
  materialId: z.number().int().positive(),
  locationId: z.number().int().positive(),
  adjustmentDate: IsoDateSchema,
  adjustmentType: z.enum(['physical_count', 'wastage', 'damaged']),
  countedQuantity: z.number().finite().nonnegative(),
  reason: z.string().trim().min(3).max(300)
})
export type MaterialAdjustmentInput = z.infer<typeof MaterialAdjustmentInputSchema>

export interface MaterialCategoryRecord {
  id: number
  code: string
  name: string
  isActive: boolean
}

export interface RawMaterialRecord {
  id: number
  code: string
  categoryId: number
  categoryName: string
  name: string
  baseUnit: MaterialUnit
  specification: string
  variant: string
  reorderThresholdMilli: number
  avgCostPaisa: number
  totalStockMilli: number
  valuationPaisa: number
  isLowStock: boolean
  isActive: boolean
}

export interface MaterialSupplierRecord {
  id: number
  code: string
  name: string
  phone: string
  city: string
  address: string
  isActive: boolean
}

export interface MaterialFactoryIssueRecord {
  id: number
  issueNo: string
  materialId: number
  materialCode: string
  materialName: string
  baseUnit: MaterialUnit
  locationId: number
  locationName: string
  factoryId: number
  factoryName: string
  designId: number | null
  designCode: string | null
  workOrderRef: string
  issueDate: string
  issuedQtyMilli: number
  returnedQtyMilli: number
  consumedQtyMilli: number
  wastageQtyMilli: number
  outstandingQtyMilli: number
  unitCostPaisa: number
  issuedValuePaisa: number
  status: 'open' | 'reconciled'
  notes: string
}

export interface MaterialLedgerRow {
  id: number
  materialId: number
  materialCode: string
  materialName: string
  baseUnit: MaterialUnit
  locationName: string
  factoryName: string | null
  designCode: string | null
  movementDate: string
  movementType: string
  qtyDeltaMilli: number
  unitCostPaisa: number
  totalCostPaisa: number
  referenceNo: string
  notes: string
  createdByName: string
  createdAt: string
}

export interface FactoryMaterialStatementRow {
  factoryId: number
  factoryName: string
  materialId: number
  materialCode: string
  materialName: string
  baseUnit: MaterialUnit
  issuedMilli: number
  returnedMilli: number
  consumedMilli: number
  wastageMilli: number
  outstandingMilli: number
  outstandingValuePaisa: number
}

export interface MaterialValuationSummary {
  costMethod: 'weighted_average'
  totalMaterials: number
  lowStockCount: number
  totalInventoryValuePaisa: number
  totalOutstandingAtFactoriesPaisa: number
}
