import { z } from 'zod'

export const SHOE_SIZES = [36, 37, 38, 39, 40, 41] as const
export type ShoeSize = (typeof SHOE_SIZES)[number]

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MB
export const ALLOWED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp'
] as const

export const PackingTypeSchema = z.enum(['6-pair', '12-pair'])
export type PackingType = z.infer<typeof PackingTypeSchema>

export const DesignStatusSchema = z.enum(['active', 'archived'])
export type DesignStatus = z.infer<typeof DesignStatusSchema>

export const PackingSizeEntrySchema = z.object({
  size: z.union([
    z.literal(36),
    z.literal(37),
    z.literal(38),
    z.literal(39),
    z.literal(40),
    z.literal(41)
  ]),
  pairsCount: z.number().int().min(0).max(24)
})
export type PackingSizeEntry = z.infer<typeof PackingSizeEntrySchema>

export const ProductColorInputSchema = z.object({
  id: z.number().int().positive().optional(),
  colorName: z.string().trim().min(1, 'Color name is required').max(40, 'Color name is too long'),
  hexCode: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Color hex must be in #RRGGBB format')
})
export type ProductColorInput = z.infer<typeof ProductColorInputSchema>

export const PackingConfigInputSchema = z.object({
  packingType: PackingTypeSchema,
  isEnabled: z.boolean(),
  sizes: z.array(PackingSizeEntrySchema).length(6, 'All 6 standard sizes (36–41) are required')
})
export type PackingConfigInput = z.infer<typeof PackingConfigInputSchema>

export function expectedPairsPerSize(packingType: PackingType): number {
  return packingType === '6-pair' ? 1 : 2
}

export function expectedTotalPairs(packingType: PackingType): number {
  return packingType === '6-pair' ? 6 : 12
}

export function createDefaultPackingConfig(
  packingType: PackingType,
  isEnabled = true
): PackingConfigInput {
  const perSize = expectedPairsPerSize(packingType)
  return {
    packingType,
    isEnabled,
    sizes: SHOE_SIZES.map((size) => ({ size, pairsCount: perSize }))
  }
}

export function validatePackingConfig(config: PackingConfigInput): string | null {
  if (!config.isEnabled) return null
  const expectedPerSize = expectedPairsPerSize(config.packingType)
  const expectedTotal = expectedTotalPairs(config.packingType)
  const seen = new Set<number>()
  let total = 0

  for (const entry of config.sizes) {
    if (seen.has(entry.size)) {
      return `Duplicate size ${entry.size} in ${config.packingType} packing configuration.`
    }
    seen.add(entry.size)
    if (entry.pairsCount !== expectedPerSize) {
      return `Invalid ${config.packingType} packing: size ${entry.size} must have exactly ${expectedPerSize} pair(s), got ${entry.pairsCount}.`
    }
    total += entry.pairsCount
  }

  for (const size of SHOE_SIZES) {
    if (!seen.has(size)) {
      return `Missing required size ${size} in ${config.packingType} packing configuration.`
    }
  }

  if (total !== expectedTotal) {
    return `Invalid ${config.packingType} packing total: expected ${expectedTotal} pairs, got ${total}.`
  }

  return null
}

export function calculatePacketPrice(perPairPrice: number, packingType: PackingType): number {
  const multiplier = packingType === '6-pair' ? 6 : 12
  return Math.round(perPairPrice * multiplier * 100) / 100
}

export const ImagePayloadSchema = z.object({
  originalName: z.string().trim().min(1).max(255),
  storedFilename: z.string().trim().min(1).max(255),
  mimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES),
  byteSize: z.number().int().positive().max(MAX_IMAGE_BYTES)
})
export type ImagePayload = z.infer<typeof ImagePayloadSchema>

export const SaveDesignInputSchema = z
  .object({
    articleCode: z
      .string()
      .trim()
      .min(1, 'Article code is required')
      .max(40, 'Article code must be 40 characters or fewer')
      .regex(/^[A-Za-z0-9][A-Za-z0-9\-_/]*$/, 'Article code may contain letters, numbers, -, _, /'),
    name: z.string().trim().min(1, 'Design name is required').max(120, 'Design name is too long'),
    description: z.string().trim().max(500, 'Description is too long').optional().default(''),
    status: DesignStatusSchema.default('active'),
    perPairPrice: z
      .number()
      .finite('Price must be a valid number')
      .positive('Per-pair selling price must be greater than 0')
      .max(10_000_000, 'Price exceeds maximum allowed limit'),
    colors: z
      .array(ProductColorInputSchema)
      .min(1, 'At least one color is required')
      .max(20, 'Maximum 20 colors per design'),
    packings: z
      .array(PackingConfigInputSchema)
      .min(1, 'Packing configuration is required')
      .max(2),
    primaryImage: ImagePayloadSchema.nullable().optional(),
    removeImage: z.boolean().optional().default(false)
  })
  .superRefine((data, ctx) => {
    // Check unique color names within the design
    const colorSet = new Set<string>()
    data.colors.forEach((c, idx) => {
      const key = c.colorName.toLowerCase()
      if (colorSet.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['colors', idx, 'colorName'],
          message: `Duplicate color "${c.colorName}" on this design.`
        })
      }
      colorSet.add(key)
    })

    // Must enable at least one packing type
    const enabledPackings = data.packings.filter((p) => p.isEnabled)
    if (enabledPackings.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['packings'],
        message: 'Enable at least one packing type (6-pair or 12-pair).'
      })
    }

    // Check duplicate packing types and strict size breakdown
    const typeSet = new Set<string>()
    data.packings.forEach((p, idx) => {
      if (typeSet.has(p.packingType)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['packings', idx, 'packingType'],
          message: `Duplicate packing type "${p.packingType}".`
        })
      }
      typeSet.add(p.packingType)
      const err = validatePackingConfig(p)
      if (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['packings', idx, 'sizes'],
          message: err
        })
      }
    })
  })

export type SaveDesignInput = z.infer<typeof SaveDesignInputSchema>

export const CatalogFilterSchema = z.object({
  search: z.string().trim().max(120).optional().default(''),
  color: z.string().trim().max(40).optional().default(''),
  packingType: z.enum(['all', '6-pair', '12-pair']).optional().default('all'),
  status: z.enum(['active', 'archived', 'all']).optional().default('active')
})
export type CatalogFilter = z.infer<typeof CatalogFilterSchema>

export interface ProductColorRecord {
  id: number
  designId: number
  colorName: string
  hexCode: string
  createdAt: string
}

export interface PackingConfigRecord {
  id: number
  designId: number
  packingType: PackingType
  totalPairs: number
  isEnabled: boolean
  sizes: PackingSizeEntry[]
  packetPrice: number
  createdAt: string
  updatedAt: string
}

export interface ProductImageRecord {
  id: number
  designId: number
  colorId: number | null
  originalName: string
  storedFilename: string
  mimeType: string
  byteSize: number
  isPrimary: boolean
  createdAt: string
  dataUrl: string | null
}

export interface ProductDesignRecord {
  id: number
  articleCode: string
  name: string
  description: string
  status: DesignStatus
  currency: string
  perPairPrice: number
  packet6Price: number
  packet12Price: number
  colors: ProductColorRecord[]
  packings: PackingConfigRecord[]
  primaryImage: ProductImageRecord | null
  createdAt: string
  updatedAt: string
}

export interface CatalogStats {
  activeCount: number
  archivedCount: number
  totalColors: number
  dbPath: string
}

export interface CatalogApiResult<T> {
  ok: boolean
  data?: T
  error?: string
  fieldErrors?: Record<string, string>
}
