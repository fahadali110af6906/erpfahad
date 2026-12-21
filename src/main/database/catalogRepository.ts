import type Database from 'better-sqlite3'
import {
  calculatePacketPrice,
  CatalogFilterSchema,
  expectedTotalPairs,
  SaveDesignInputSchema,
  type CatalogFilter,
  type CatalogStats,
  type DesignStatus,
  type PackingConfigRecord,
  type PackingSizeEntry,
  type PackingType,
  type ProductColorRecord,
  type ProductDesignRecord,
  type ProductImageRecord,
  type SaveDesignInput
} from '../../shared/catalog'
import { deleteStoredImageIfExists, readStoredImageDataUrl } from '../services/imageStorage'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { getDatabasePath } from './db'

interface RawDesignRow {
  id: number
  article_code: string
  name: string
  description: string
  status: DesignStatus
  created_at: string
  updated_at: string
  currency: string
  per_pair_price: number
}

interface RawColorRow {
  id: number
  design_id: number
  color_name: string
  hex_code: string
  created_at: string
}

interface RawPackingRow {
  id: number
  design_id: number
  packing_type: PackingType
  total_pairs: number
  is_enabled: number
  created_at: string
  updated_at: string
}

interface RawPackingSizeRow {
  packing_config_id: number
  size: 36 | 37 | 38 | 39 | 40 | 41
  pairs_count: number
}

interface RawImageRow {
  id: number
  design_id: number
  color_id: number | null
  original_name: string
  stored_filename: string
  mime_type: string
  byte_size: number
  is_primary: number
  created_at: string
}

function hydrateDesign(
  db: Database.Database,
  row: RawDesignRow,
  dataDir: string
): ProductDesignRecord {
  const colorRows = db
    .prepare(
      'SELECT id, design_id, color_name, hex_code, created_at FROM product_colors WHERE design_id = ? ORDER BY id ASC'
    )
    .all(row.id) as RawColorRow[]

  const colors: ProductColorRecord[] = colorRows.map((c) => ({
    id: c.id,
    designId: c.design_id,
    colorName: c.color_name,
    hexCode: c.hex_code,
    createdAt: c.created_at
  }))

  const packingRows = db
    .prepare(
      'SELECT id, design_id, packing_type, total_pairs, is_enabled, created_at, updated_at FROM packing_configurations WHERE design_id = ? ORDER BY packing_type ASC'
    )
    .all(row.id) as RawPackingRow[]

  const sizeStmt = db.prepare(
    'SELECT packing_config_id, size, pairs_count FROM packing_size_configurations WHERE packing_config_id = ? ORDER BY size ASC'
  )

  const packings: PackingConfigRecord[] = packingRows.map((p) => {
    const sizeRows = sizeStmt.all(p.id) as RawPackingSizeRow[]
    const sizes: PackingSizeEntry[] = sizeRows.map((s) => ({
      size: s.size,
      pairsCount: s.pairs_count
    }))
    return {
      id: p.id,
      designId: p.design_id,
      packingType: p.packing_type,
      totalPairs: p.total_pairs,
      isEnabled: p.is_enabled === 1,
      sizes,
      packetPrice: calculatePacketPrice(row.per_pair_price, p.packing_type),
      createdAt: p.created_at,
      updatedAt: p.updated_at
    }
  })

  const imgRow = db
    .prepare(
      `SELECT id, design_id, color_id, original_name, stored_filename, mime_type, byte_size, is_primary, created_at
       FROM product_image_metadata
       WHERE design_id = ? AND is_primary = 1
       ORDER BY id DESC LIMIT 1`
    )
    .get(row.id) as RawImageRow | undefined

  const primaryImage: ProductImageRecord | null = imgRow
    ? {
        id: imgRow.id,
        designId: imgRow.design_id,
        colorId: imgRow.color_id,
        originalName: imgRow.original_name,
        storedFilename: imgRow.stored_filename,
        mimeType: imgRow.mime_type,
        byteSize: imgRow.byte_size,
        isPrimary: imgRow.is_primary === 1,
        createdAt: imgRow.created_at,
        dataUrl: readStoredImageDataUrl(imgRow.stored_filename, imgRow.mime_type, dataDir)
      }
    : null

  return {
    id: row.id,
    articleCode: row.article_code,
    name: row.name,
    description: row.description,
    status: row.status,
    currency: row.currency,
    perPairPrice: row.per_pair_price,
    packet6Price: calculatePacketPrice(row.per_pair_price, '6-pair'),
    packet12Price: calculatePacketPrice(row.per_pair_price, '12-pair'),
    colors,
    packings,
    primaryImage,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listDesigns(
  db: Database.Database,
  rawFilter: Partial<CatalogFilter> | undefined,
  dataDir: string
): ProductDesignRecord[] {
  const filter = CatalogFilterSchema.parse(rawFilter ?? {})
  const conditions: string[] = []
  const params: Array<string | number> = []

  if (filter.status !== 'all') {
    conditions.push('d.status = ?')
    params.push(filter.status)
  }

  if (filter.search) {
    conditions.push('(d.article_code LIKE ? COLLATE NOCASE OR d.name LIKE ? COLLATE NOCASE)')
    const like = `%${filter.search}%`
    params.push(like, like)
  }

  if (filter.color) {
    conditions.push(
      'EXISTS (SELECT 1 FROM product_colors c WHERE c.design_id = d.id AND c.color_name = ? COLLATE NOCASE)'
    )
    params.push(filter.color)
  }

  if (filter.packingType !== 'all') {
    conditions.push(
      'EXISTS (SELECT 1 FROM packing_configurations p WHERE p.design_id = d.id AND p.packing_type = ? AND p.is_enabled = 1)'
    )
    params.push(filter.packingType)
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const sql = `
    SELECT
      d.id, d.article_code, d.name, d.description, d.status, d.created_at, d.updated_at,
      pr.currency, pr.per_pair_price
    FROM product_designs d
    INNER JOIN product_pricing pr ON pr.design_id = d.id
    ${whereClause}
    ORDER BY d.updated_at DESC, d.id DESC
  `

  const rows = db.prepare(sql).all(...params) as RawDesignRow[]
  return rows.map((row) => hydrateDesign(db, row, dataDir))
}

export function getDesignById(
  db: Database.Database,
  id: number,
  dataDir: string
): ProductDesignRecord | null {
  const row = db
    .prepare(
      `SELECT
        d.id, d.article_code, d.name, d.description, d.status, d.created_at, d.updated_at,
        pr.currency, pr.per_pair_price
       FROM product_designs d
       INNER JOIN product_pricing pr ON pr.design_id = d.id
       WHERE d.id = ?`
    )
    .get(id) as RawDesignRow | undefined

  if (!row) return null
  return hydrateDesign(db, row, dataDir)
}

export function listDistinctColors(db: Database.Database): string[] {
  const rows = db
    .prepare('SELECT DISTINCT color_name FROM product_colors ORDER BY color_name COLLATE NOCASE ASC')
    .all() as Array<{ color_name: string }>
  return rows.map((r) => r.color_name)
}

export function getCatalogStats(db: Database.Database): CatalogStats {
  const active = db
    .prepare("SELECT COUNT(*) as cnt FROM product_designs WHERE status = 'active'")
    .get() as { cnt: number }
  const archived = db
    .prepare("SELECT COUNT(*) as cnt FROM product_designs WHERE status = 'archived'")
    .get() as { cnt: number }
  const colors = db
    .prepare('SELECT COUNT(DISTINCT color_name COLLATE NOCASE) as cnt FROM product_colors')
    .get() as { cnt: number }

  return {
    activeCount: active.cnt,
    archivedCount: archived.cnt,
    totalColors: colors.cnt,
    dbPath: getDatabasePath()
  }
}

export function createDesign(
  db: Database.Database,
  rawInput: SaveDesignInput,
  dataDir: string
): ProductDesignRecord {
  requirePermission('catalog.create', 'Create Product Design')
  const input = SaveDesignInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const duplicate = db
    .prepare('SELECT id FROM product_designs WHERE article_code = ? COLLATE NOCASE')
    .get(input.articleCode) as { id: number } | undefined

  if (duplicate) {
    throw new Error(`Article code "${input.articleCode}" already exists. Each design must have a unique code.`)
  }

  const tx = db.transaction(() => {
    const insertDesign = db
      .prepare(
        `INSERT INTO product_designs (article_code, name, description, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(input.articleCode, input.name, input.description, input.status, now, now)

    const designId = Number(insertDesign.lastInsertRowid)

    db.prepare(
      `INSERT INTO product_pricing (design_id, currency, per_pair_price, updated_at)
       VALUES (?, 'PKR', ?, ?)`
    ).run(designId, input.perPairPrice, now)

    const insertColor = db.prepare(
      `INSERT INTO product_colors (design_id, color_name, hex_code, created_at)
       VALUES (?, ?, ?, ?)`
    )
    for (const color of input.colors) {
      insertColor.run(designId, color.colorName, color.hexCode, now)
    }

    const insertPacking = db.prepare(
      `INSERT INTO packing_configurations (design_id, packing_type, total_pairs, is_enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    const insertPackingSize = db.prepare(
      `INSERT INTO packing_size_configurations (packing_config_id, size, pairs_count)
       VALUES (?, ?, ?)`
    )
    for (const packing of input.packings) {
      const totalPairs = expectedTotalPairs(packing.packingType)
      const pRes = insertPacking.run(
        designId,
        packing.packingType,
        totalPairs,
        packing.isEnabled ? 1 : 0,
        now,
        now
      )
      const packingConfigId = Number(pRes.lastInsertRowid)
      for (const s of packing.sizes) {
        insertPackingSize.run(packingConfigId, s.size, s.pairsCount)
      }
    }

    if (input.primaryImage) {
      db.prepare(
        `INSERT INTO product_image_metadata
          (design_id, color_id, original_name, stored_filename, mime_type, byte_size, is_primary, created_at)
         VALUES (?, NULL, ?, ?, ?, ?, 1, ?)`
      ).run(
        designId,
        input.primaryImage.originalName,
        input.primaryImage.storedFilename,
        input.primaryImage.mimeType,
        input.primaryImage.byteSize,
        now
      )
    }

    return designId
  })

  const newId = tx()
  const created = getDesignById(db, newId, dataDir)
  if (!created) throw new Error('Failed to load newly created design.')
  return created
}

export function updateDesign(
  db: Database.Database,
  id: number,
  rawInput: SaveDesignInput,
  dataDir: string
): ProductDesignRecord {
  requirePermission('catalog.edit', 'Update Product Design')
  const input = SaveDesignInputSchema.parse(rawInput)
  const existing = db
    .prepare('SELECT id, article_code FROM product_designs WHERE id = ?')
    .get(id) as { id: number; article_code: string } | undefined

  if (!existing) {
    throw new Error('Design not found.')
  }

  const duplicate = db
    .prepare('SELECT id FROM product_designs WHERE article_code = ? COLLATE NOCASE AND id != ?')
    .get(input.articleCode, id) as { id: number } | undefined

  if (duplicate) {
    throw new Error(`Article code "${input.articleCode}" is already used by another design.`)
  }

  const now = new Date().toISOString()
  let oldImageToDelete: string | null = null

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE product_designs
       SET article_code = ?, name = ?, description = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).run(input.articleCode, input.name, input.description, input.status, now, id)

    db.prepare(
      `UPDATE product_pricing
       SET per_pair_price = ?, updated_at = ?
       WHERE design_id = ?`
    ).run(input.perPairPrice, now, id)

    // Replace colors cleanly inside transaction (preserving individual color identities)
    db.prepare('DELETE FROM product_colors WHERE design_id = ?').run(id)
    const insertColor = db.prepare(
      `INSERT INTO product_colors (design_id, color_name, hex_code, created_at)
       VALUES (?, ?, ?, ?)`
    )
    for (const color of input.colors) {
      insertColor.run(id, color.colorName, color.hexCode, now)
    }

    // Replace packing configurations cleanly inside transaction
    db.prepare('DELETE FROM packing_configurations WHERE design_id = ?').run(id)
    const insertPacking = db.prepare(
      `INSERT INTO packing_configurations (design_id, packing_type, total_pairs, is_enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    const insertPackingSize = db.prepare(
      `INSERT INTO packing_size_configurations (packing_config_id, size, pairs_count)
       VALUES (?, ?, ?)`
    )
    for (const packing of input.packings) {
      const totalPairs = expectedTotalPairs(packing.packingType)
      const pRes = insertPacking.run(
        id,
        packing.packingType,
        totalPairs,
        packing.isEnabled ? 1 : 0,
        now,
        now
      )
      const packingConfigId = Number(pRes.lastInsertRowid)
      for (const s of packing.sizes) {
        insertPackingSize.run(packingConfigId, s.size, s.pairsCount)
      }
    }

    const currentImg = db
      .prepare(
        'SELECT id, stored_filename FROM product_image_metadata WHERE design_id = ? AND is_primary = 1 LIMIT 1'
      )
      .get(id) as { id: number; stored_filename: string } | undefined

    if (input.removeImage && currentImg) {
      db.prepare('DELETE FROM product_image_metadata WHERE id = ?').run(currentImg.id)
      oldImageToDelete = currentImg.stored_filename
    } else if (
      input.primaryImage &&
      (!currentImg || currentImg.stored_filename !== input.primaryImage.storedFilename)
    ) {
      if (currentImg) {
        db.prepare('DELETE FROM product_image_metadata WHERE id = ?').run(currentImg.id)
        oldImageToDelete = currentImg.stored_filename
      }
      db.prepare(
        `INSERT INTO product_image_metadata
          (design_id, color_id, original_name, stored_filename, mime_type, byte_size, is_primary, created_at)
         VALUES (?, NULL, ?, ?, ?, ?, 1, ?)`
      ).run(
        id,
        input.primaryImage.originalName,
        input.primaryImage.storedFilename,
        input.primaryImage.mimeType,
        input.primaryImage.byteSize,
        now
      )
    }
  })

  tx()

  if (oldImageToDelete) {
    deleteStoredImageIfExists(oldImageToDelete, dataDir)
  }

  const updated = getDesignById(db, id, dataDir)
  if (!updated) throw new Error('Failed to load updated design.')
  return updated
}

export function setDesignStatus(
  db: Database.Database,
  id: number,
  status: DesignStatus,
  dataDir: string
): ProductDesignRecord {
  requireOwnerRole('Change Product Design Status')
  const now = new Date().toISOString()
  const info = db
    .prepare('UPDATE product_designs SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, now, id)

  if (info.changes === 0) {
    throw new Error('Design not found.')
  }

  const updated = getDesignById(db, id, dataDir)
  if (!updated) throw new Error('Failed to load updated design.')
  return updated
}
