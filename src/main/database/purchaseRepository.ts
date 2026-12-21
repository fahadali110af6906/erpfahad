import type Database from 'better-sqlite3'
import type { PackingType, ShoeSize } from '../../shared/catalog'
import {
  emptySizeQuantities,
  expandPacketsToSizes,
  SHOE_SIZES,
  sumSizeQuantities,
  type SizeQuantities
} from '../../shared/inventory'
import {
  PurchaseFilterSchema,
  ReceiveInwardInputSchema,
  SaveFactoryInputSchema,
  SavePurchaseInputSchema,
  type FactoryRecord,
  type FactoryStatus,
  type InwardBatchLineRecord,
  type InwardBatchRecord,
  type PurchaseFilter,
  type PurchaseLineRecord,
  type PurchaseRecord,
  type PurchaseStatus,
  type ReceiveInwardInput,
  type SaveFactoryInput,
  type SavePurchaseInput
} from '../../shared/purchase'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { postInwardBatchPayable } from './factoryLedgerRepository'

// Ensure foreign_keys is temporarily OFF ONLY while Migration v3 rebuilds stock_transactions
// (Already handled safely inside db.ts via runMigrations? Let's verify in db.ts!)

export function listFactories(
  db: Database.Database,
  search = '',
  status: 'all' | FactoryStatus = 'all'
): FactoryRecord[] {
  const conds: string[] = []
  const params: string[] = []

  if (status !== 'all') {
    conds.push('status = ?')
    params.push(status)
  }
  if (search.trim()) {
    const like = `%${search.trim()}%`
    conds.push('(name LIKE ? COLLATE NOCASE OR phone LIKE ? OR code LIKE ? COLLATE NOCASE)')
    params.push(like, like, like)
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const rows = db
    .prepare(
      `SELECT id, code, name, contact_person, phone, address, notes, status, created_at, updated_at
       FROM factories ${where} ORDER BY name COLLATE NOCASE ASC`
    )
    .all(...params) as Array<{
    id: number
    code: string
    name: string
    contact_person: string
    phone: string
    address: string
    notes: string
    status: FactoryStatus
    created_at: string
    updated_at: string
  }>

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    contactPerson: r.contact_person,
    phone: r.phone,
    address: r.address,
    notes: r.notes,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }))
}

export function createFactory(db: Database.Database, rawInput: SaveFactoryInput): FactoryRecord {
  requireOwnerRole('Create Factory')
  const input = SaveFactoryInputSchema.parse(rawInput)
  const dup = db
    .prepare('SELECT id FROM factories WHERE code = ? COLLATE NOCASE OR (name = ? COLLATE NOCASE AND phone = ?)')
    .get(input.code, input.name, input.phone) as { id: number } | undefined
  if (dup) {
    throw new Error(`Factory "${input.name}" or code "${input.code}" already exists.`)
  }
  const now = new Date().toISOString()
  const res = db
    .prepare(
      `INSERT INTO factories (code, name, contact_person, phone, address, notes, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(input.code, input.name, input.contactPerson, input.phone, input.address, input.notes, input.status, now, now)

  return listFactories(db).find((f) => f.id === Number(res.lastInsertRowid))!
}

export function updateFactory(
  db: Database.Database,
  id: number,
  rawInput: SaveFactoryInput
): FactoryRecord {
  requireOwnerRole('Update Factory')
  const input = SaveFactoryInputSchema.parse(rawInput)
  const dup = db
    .prepare('SELECT id FROM factories WHERE code = ? COLLATE NOCASE AND id != ?')
    .get(input.code, id) as { id: number } | undefined
  if (dup) throw new Error(`Factory code "${input.code}" is already used by another factory.`)

  const now = new Date().toISOString()
  const info = db
    .prepare(
      `UPDATE factories
       SET code = ?, name = ?, contact_person = ?, phone = ?, address = ?, notes = ?, status = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(input.code, input.name, input.contactPerson, input.phone, input.address, input.notes, input.status, now, id)

  if (info.changes === 0) throw new Error('Factory not found.')
  return listFactories(db).find((f) => f.id === id)!
}

export function setFactoryStatus(
  db: Database.Database,
  id: number,
  status: FactoryStatus
): FactoryRecord {
  requireOwnerRole('Change Factory Status')
  const now = new Date().toISOString()
  const info = db
    .prepare('UPDATE factories SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, now, id)
  if (info.changes === 0) throw new Error('Factory not found.')
  return listFactories(db).find((f) => f.id === id)!
}

function hydrateInwardBatches(db: Database.Database, purchaseId: number): InwardBatchRecord[] {
  const batches = db
    .prepare(
      `SELECT b.id, b.batch_no, b.idempotency_key, b.purchase_id, p.purchase_no,
              b.factory_id, f.name as factory_name, b.receiving_date,
              b.location_id, loc.name as location_name, b.stock_transaction_id,
              b.total_received_pairs, b.notes, b.received_by, b.status, b.created_at
       FROM inward_batches b
       INNER JOIN purchases p ON p.id = b.purchase_id
       INNER JOIN factories f ON f.id = b.factory_id
       INNER JOIN stock_locations loc ON loc.id = b.location_id
       WHERE b.purchase_id = ?
       ORDER BY b.id DESC`
    )
    .all(purchaseId) as Array<{
    id: number
    batch_no: string
    idempotency_key: string
    purchase_id: number
    purchase_no: string
    factory_id: number
    factory_name: string
    receiving_date: string
    location_id: number
    location_name: string
    stock_transaction_id: number
    total_received_pairs: number
    notes: string
    received_by: string
    status: 'confirmed'
    created_at: string
  }>

  const lineStmt = db.prepare(
    `SELECT l.id, l.purchase_line_id, l.design_id, d.article_code, d.name as design_name,
            l.color_id, c.color_name, c.hex_code, l.received_pairs
     FROM inward_batch_lines l
     INNER JOIN product_designs d ON d.id = l.design_id
     INNER JOIN product_colors c ON c.id = l.color_id
     WHERE l.batch_id = ? ORDER BY l.id ASC`
  )
  const szStmt = db.prepare(
    'SELECT size, received_pairs FROM inward_batch_size_quantities WHERE batch_line_id = ? ORDER BY size ASC'
  )

  return batches.map((b) => {
    const rawLines = lineStmt.all(b.id) as Array<{
      id: number
      purchase_line_id: number
      design_id: number
      article_code: string
      design_name: string
      color_id: number
      color_name: string
      hex_code: string
      received_pairs: number
    }>
    const lines: InwardBatchLineRecord[] = rawLines.map((rl) => {
      const sz = emptySizeQuantities()
      const szRows = szStmt.all(rl.id) as Array<{ size: ShoeSize; received_pairs: number }>
      for (const s of szRows) sz[s.size] = s.received_pairs
      return {
        id: rl.id,
        purchaseLineId: rl.purchase_line_id,
        designId: rl.design_id,
        articleCode: rl.article_code,
        designName: rl.design_name,
        colorId: rl.color_id,
        colorName: rl.color_name,
        hexCode: rl.hex_code,
        receivedPairs: rl.received_pairs,
        sizes: sz
      }
    })
    return {
      id: b.id,
      batchNo: b.batch_no,
      idempotencyKey: b.idempotency_key,
      purchaseId: b.purchase_id,
      purchaseNo: b.purchase_no,
      factoryId: b.factory_id,
      factoryName: b.factory_name,
      receivingDate: b.receiving_date,
      locationId: b.location_id,
      locationName: b.location_name,
      stockTransactionId: b.stock_transaction_id,
      totalReceivedPairs: b.total_received_pairs,
      notes: b.notes,
      receivedBy: b.received_by,
      status: b.status,
      createdAt: b.created_at,
      lines
    }
  })
}

export function getPurchaseById(db: Database.Database, id: number): PurchaseRecord | null {
  const row = db
    .prepare(
      `SELECT p.*, f.code as factory_code, f.name as factory_name
       FROM purchases p
       INNER JOIN factories f ON f.id = p.factory_id
       WHERE p.id = ?`
    )
    .get(id) as
    | {
        id: number
        purchase_no: string
        factory_id: number
        factory_code: string
        factory_name: string
        purchase_date: string
        expected_delivery_date: string
        reference: string
        notes: string
        status: PurchaseStatus
        total_ordered_pairs: number
        total_received_pairs: number
        total_amount: number
        created_by: string
        confirmed_by: string | null
        confirmed_at: string | null
        created_at: string
        updated_at: string
      }
    | undefined

  if (!row) return null

  const lineRows = db
    .prepare(
      `SELECT l.id, l.purchase_id, l.design_id, d.article_code, d.name as design_name,
              l.color_id, c.color_name, c.hex_code, l.packing_type, l.packet_count,
              l.per_pair_rate, l.ordered_pairs, l.received_pairs, l.line_amount
       FROM purchase_lines l
       INNER JOIN product_designs d ON d.id = l.design_id
       INNER JOIN product_colors c ON c.id = l.color_id
       WHERE l.purchase_id = ? ORDER BY l.id ASC`
    )
    .all(row.id) as Array<{
    id: number
    purchase_id: number
    design_id: number
    article_code: string
    design_name: string
    color_id: number
    color_name: string
    hex_code: string
    packing_type: PackingType
    packet_count: number
    per_pair_rate: number
    ordered_pairs: number
    received_pairs: number
    line_amount: number
  }>

  const szStmt = db.prepare(
    'SELECT size, ordered_pairs, received_pairs FROM purchase_line_size_quantities WHERE purchase_line_id = ? ORDER BY size ASC'
  )

  const lines: PurchaseLineRecord[] = lineRows.map((lr) => {
    const orderedSizes = emptySizeQuantities()
    const receivedSizes = emptySizeQuantities()
    const pendingSizes = emptySizeQuantities()
    const szRows = szStmt.all(lr.id) as Array<{
      size: ShoeSize
      ordered_pairs: number
      received_pairs: number
    }>
    for (const s of szRows) {
      orderedSizes[s.size] = s.ordered_pairs
      receivedSizes[s.size] = s.received_pairs
      pendingSizes[s.size] = Math.max(0, s.ordered_pairs - s.received_pairs)
    }
    const packetSize = lr.packing_type === '6-pair' ? 6 : 12
    const receivedPackets = Math.floor(lr.received_pairs / packetSize)
    const pendingPackets = Math.max(0, lr.packet_count - receivedPackets)
    return {
      id: lr.id,
      purchaseId: lr.purchase_id,
      designId: lr.design_id,
      articleCode: lr.article_code,
      designName: lr.design_name,
      colorId: lr.color_id,
      colorName: lr.color_name,
      hexCode: lr.hex_code,
      packingType: lr.packing_type,
      packetCount: lr.packet_count,
      receivedPackets,
      pendingPackets,
      perPairRate: lr.per_pair_rate,
      orderedPairs: lr.ordered_pairs,
      receivedPairs: lr.received_pairs,
      pendingPairs: Math.max(0, lr.ordered_pairs - lr.received_pairs),
      lineAmount: lr.line_amount,
      orderedSizes,
      receivedSizes,
      pendingSizes
    }
  })

  return {
    id: row.id,
    purchaseNo: row.purchase_no,
    factoryId: row.factory_id,
    factoryCode: row.factory_code,
    factoryName: row.factory_name,
    purchaseDate: row.purchase_date,
    expectedDeliveryDate: row.expected_delivery_date,
    reference: row.reference,
    notes: row.notes,
    status: row.status,
    totalOrderedPairs: row.total_ordered_pairs,
    totalReceivedPairs: row.total_received_pairs,
    totalPendingPairs: Math.max(0, row.total_ordered_pairs - row.total_received_pairs),
    totalAmount: row.total_amount,
    createdBy: row.created_by,
    confirmedBy: row.confirmed_by,
    confirmedAt: row.confirmed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lines,
    inwardBatches: hydrateInwardBatches(db, row.id)
  }
}

export function listPurchases(
  db: Database.Database,
  rawFilter?: Partial<PurchaseFilter>
): PurchaseRecord[] {
  const filter = PurchaseFilterSchema.parse(rawFilter ?? {})
  const conds: string[] = []
  const params: Array<string | number> = []

  if (filter.status !== 'all') {
    conds.push('p.status = ?')
    params.push(filter.status)
  }
  if (filter.factoryId > 0) {
    conds.push('p.factory_id = ?')
    params.push(filter.factoryId)
  }
  if (filter.dateFrom) {
    conds.push('p.purchase_date >= ?')
    params.push(filter.dateFrom)
  }
  if (filter.dateTo) {
    conds.push('p.purchase_date <= ?')
    params.push(filter.dateTo)
  }
  if (filter.search) {
    const like = `%${filter.search}%`
    conds.push('(p.purchase_no LIKE ? COLLATE NOCASE OR f.name LIKE ? COLLATE NOCASE OR p.reference LIKE ? COLLATE NOCASE)')
    params.push(like, like, like)
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const ids = db
    .prepare(
      `SELECT p.id FROM purchases p
       INNER JOIN factories f ON f.id = p.factory_id
       ${where}
       ORDER BY p.id DESC`
    )
    .all(...params) as Array<{ id: number }>

  return ids.map((r) => getPurchaseById(db, r.id)!).filter(Boolean)
}

function validatePurchaseLinesAndFactory(
  db: Database.Database,
  input: SavePurchaseInput
): Array<{
  designId: number
  colorId: number
  packingType: PackingType
  packetCount: number
  perPairRate: number
  orderedPairs: number
  lineAmount: number
  sizes: SizeQuantities
}> {
  const factory = db
    .prepare('SELECT id, status FROM factories WHERE id = ?')
    .get(input.factoryId) as { id: number; status: FactoryStatus } | undefined
  if (!factory) throw new Error('Selected factory does not exist.')
  if (factory.status !== 'active') {
    throw new Error('Inactive factories cannot be selected for new purchases.')
  }

  return input.lines.map((line) => {
    const design = db
      .prepare('SELECT id, article_code, status FROM product_designs WHERE id = ?')
      .get(line.designId) as { id: number; article_code: string; status: string } | undefined
    if (!design || design.status !== 'active') {
      throw new Error('Only active product designs may be added to a purchase.')
    }

    const color = db
      .prepare('SELECT id FROM product_colors WHERE id = ? AND design_id = ?')
      .get(line.colorId, line.designId) as { id: number } | undefined
    if (!color) {
      throw new Error(`Selected color does not belong to design "${design.article_code}".`)
    }

    const pack = db
      .prepare('SELECT is_enabled FROM packing_configurations WHERE design_id = ? AND packing_type = ?')
      .get(line.designId, line.packingType) as { is_enabled: number } | undefined
    if (!pack || pack.is_enabled !== 1) {
      throw new Error(`Packing "${line.packingType}" is not enabled for design "${design.article_code}".`)
    }

    const sizes = expandPacketsToSizes(line.packingType, line.packetCount)
    const orderedPairs = sumSizeQuantities(sizes)
    const lineAmount = Math.round(orderedPairs * line.perPairRate * 100) / 100

    return {
      designId: line.designId,
      colorId: line.colorId,
      packingType: line.packingType,
      packetCount: line.packetCount,
      perPairRate: line.perPairRate,
      orderedPairs,
      lineAmount,
      sizes
    }
  })
}

export function createPurchaseDraft(
  db: Database.Database,
  rawInput: SavePurchaseInput
): PurchaseRecord {
  const user = requirePermission('purchase.draft.create', 'Create Purchase Draft')
  const input = SavePurchaseInputSchema.parse(rawInput)

  const dup = db
    .prepare('SELECT id FROM purchases WHERE purchase_no = ? COLLATE NOCASE')
    .get(input.purchaseNo) as { id: number } | undefined
  if (dup) throw new Error(`Purchase number "${input.purchaseNo}" already exists.`)

  const preparedLines = validatePurchaseLinesAndFactory(db, input)
  const totalOrderedPairs = preparedLines.reduce((s, l) => s + l.orderedPairs, 0)
  const totalAmount = Math.round(preparedLines.reduce((s, l) => s + l.lineAmount, 0) * 100) / 100
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const res = db
      .prepare(
        `INSERT INTO purchases
          (purchase_no, factory_id, purchase_date, expected_delivery_date, reference, notes,
           status, total_ordered_pairs, total_received_pairs, total_amount,
           created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, 0, ?, ?, ?, ?)`
      )
      .run(
        input.purchaseNo,
        input.factoryId,
        input.purchaseDate,
        input.expectedDeliveryDate,
        input.reference,
        input.notes,
        totalOrderedPairs,
        totalAmount,
        user.userName,
        now,
        now
      )
    const purchaseId = Number(res.lastInsertRowid)
    const insLine = db.prepare(
      `INSERT INTO purchase_lines
        (purchase_id, design_id, color_id, packing_type, packet_count, per_pair_rate, ordered_pairs, received_pairs, line_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    const insSz = db.prepare(
      `INSERT INTO purchase_line_size_quantities (purchase_line_id, size, ordered_pairs, received_pairs)
       VALUES (?, ?, ?, 0)`
    )
    for (const pl of preparedLines) {
      const lr = insLine.run(
        purchaseId,
        pl.designId,
        pl.colorId,
        pl.packingType,
        pl.packetCount,
        pl.perPairRate,
        pl.orderedPairs,
        pl.lineAmount
      )
      const lineId = Number(lr.lastInsertRowid)
      for (const size of SHOE_SIZES) {
        insSz.run(lineId, size, pl.sizes[size])
      }
    }
    return purchaseId
  })

  return getPurchaseById(db, tx())!
}

export function updatePurchaseDraft(
  db: Database.Database,
  purchaseId: number,
  rawInput: SavePurchaseInput
): PurchaseRecord {
  requirePermission('purchase.draft.edit', 'Edit Purchase Draft')
  const existing = db
    .prepare('SELECT id, status FROM purchases WHERE id = ?')
    .get(purchaseId) as { id: number; status: PurchaseStatus } | undefined
  if (!existing) throw new Error('Purchase not found.')
  if (existing.status !== 'draft') {
    throw new Error('Only draft purchases can be edited.')
  }

  const input = SavePurchaseInputSchema.parse(rawInput)
  const dup = db
    .prepare('SELECT id FROM purchases WHERE purchase_no = ? COLLATE NOCASE AND id != ?')
    .get(input.purchaseNo, purchaseId) as { id: number } | undefined
  if (dup) throw new Error(`Purchase number "${input.purchaseNo}" is already used.`)

  const preparedLines = validatePurchaseLinesAndFactory(db, input)
  const totalOrderedPairs = preparedLines.reduce((s, l) => s + l.orderedPairs, 0)
  const totalAmount = Math.round(preparedLines.reduce((s, l) => s + l.lineAmount, 0) * 100) / 100
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE purchases
       SET purchase_no = ?, factory_id = ?, purchase_date = ?, expected_delivery_date = ?,
           reference = ?, notes = ?, total_ordered_pairs = ?, total_amount = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.purchaseNo,
      input.factoryId,
      input.purchaseDate,
      input.expectedDeliveryDate,
      input.reference,
      input.notes,
      totalOrderedPairs,
      totalAmount,
      now,
      purchaseId
    )
    db.prepare('DELETE FROM purchase_lines WHERE purchase_id = ?').run(purchaseId)
    const insLine = db.prepare(
      `INSERT INTO purchase_lines
        (purchase_id, design_id, color_id, packing_type, packet_count, per_pair_rate, ordered_pairs, received_pairs, line_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    const insSz = db.prepare(
      `INSERT INTO purchase_line_size_quantities (purchase_line_id, size, ordered_pairs, received_pairs)
       VALUES (?, ?, ?, 0)`
    )
    for (const pl of preparedLines) {
      const lr = insLine.run(
        purchaseId,
        pl.designId,
        pl.colorId,
        pl.packingType,
        pl.packetCount,
        pl.perPairRate,
        pl.orderedPairs,
        pl.lineAmount
      )
      const lineId = Number(lr.lastInsertRowid)
      for (const size of SHOE_SIZES) {
        insSz.run(lineId, size, pl.sizes[size])
      }
    }
  })

  tx()
  return getPurchaseById(db, purchaseId)!
}

export function confirmPurchase(db: Database.Database, purchaseId: number): PurchaseRecord {
  const user = requireOwnerRole('Confirm Purchase')
  const existing = db
    .prepare('SELECT id, status FROM purchases WHERE id = ?')
    .get(purchaseId) as { id: number; status: PurchaseStatus } | undefined
  if (!existing) throw new Error('Purchase not found.')
  if (existing.status !== 'draft') {
    throw new Error('Only draft purchases can be confirmed.')
  }
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE purchases SET status = 'confirmed', confirmed_by = ?, confirmed_at = ?, updated_at = ? WHERE id = ?`
  ).run(user.userName, now, now, purchaseId)
  return getPurchaseById(db, purchaseId)!
}

/**
 * Atomic, idempotent Goods Inward receiving integrated directly with Phase 05 stock engine.
 * Rolls back EVERYTHING if any check fails (over-receipt, duplicate batch/key, invalid location, etc.).
 */
export function receiveInwardBatch(
  db: Database.Database,
  rawInput: ReceiveInwardInput
): InwardBatchRecord {
  const user = requireOwnerRole('Confirm Goods Inward')
  const input = ReceiveInwardInputSchema.parse(rawInput)

  // Idempotency guard against double-clicks / retries
  const existingKey = db
    .prepare('SELECT id FROM inward_batches WHERE idempotency_key = ? OR batch_no = ? COLLATE NOCASE')
    .get(input.idempotencyKey, input.batchNo) as { id: number } | undefined
  if (existingKey) {
    throw new Error(
      `Duplicate inward confirmation blocked: batch "${input.batchNo}" or idempotency key already processed.`
    )
  }

  const purchase = getPurchaseById(db, input.purchaseId)
  if (!purchase) throw new Error('Purchase not found.')
  if (purchase.status === 'draft') {
    throw new Error('Confirm the purchase before receiving goods.')
  }
  if (purchase.status === 'fully_received') {
    throw new Error('This purchase is already fully received.')
  }

  const loc = db
    .prepare('SELECT id, name FROM stock_locations WHERE id = ? AND is_active = 1')
    .get(input.locationId) as { id: number; name: string } | undefined
  if (!loc) throw new Error('Selected receiving location does not exist.')

  const lineMap = new Map<number, PurchaseLineRecord>()
  for (const pl of purchase.lines) lineMap.set(pl.id, pl)

  // STRICT PACKING MODEL: Validate complete packet counts ONLY (NO loose/size-wise receiving).
  let totalReceivedBatch = 0
  const validatedLines: Array<{
    purchaseLine: PurchaseLineRecord
    packetCount: number
    lineTotal: number
    sizes: SizeQuantities
  }> = []

  for (const rl of input.lines) {
    const pl = lineMap.get(rl.purchaseLineId)
    if (!pl) throw new Error('Receiving line does not belong to this purchase.')
    if (rl.packetCount === 0) continue

    if (rl.packetCount > pl.pendingPackets) {
      throw new Error(
        `Over-receipt blocked for ${pl.articleCode} (${pl.colorName}, ${pl.packingType}): pending ${pl.pendingPackets} packet(s), attempted ${rl.packetCount}.`
      )
    }

    const sizes = expandPacketsToSizes(pl.packingType, rl.packetCount)
    const lineTotal = sumSizeQuantities(sizes)

    for (const s of SHOE_SIZES) {
      if (sizes[s] > pl.pendingSizes[s]) {
        throw new Error(
          `Over-receipt blocked for ${pl.articleCode} (${pl.colorName}) size ${s}: pending ${pl.pendingSizes[s]}, attempted ${sizes[s]}.`
        )
      }
    }

    totalReceivedBatch += lineTotal
    validatedLines.push({ purchaseLine: pl, packetCount: rl.packetCount, lineTotal, sizes })
  }

  if (totalReceivedBatch <= 0 || validatedLines.length === 0) {
    throw new Error('Enter at least 1 received pair.')
  }

  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    // 1. Create Phase 05 stock_transactions header ('factory_purchase_inward')
    const stockTxRes = db
      .prepare(
        `INSERT INTO stock_transactions
          (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
           reason, notes, user_id, user_name, user_role, created_at)
         VALUES (?, 'factory_purchase_inward', ?, NULL, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.batchNo,
        input.receivingDate,
        input.locationId,
        `Inward from ${purchase.factoryName} (${purchase.purchaseNo})`,
        input.notes,
        user.userId,
        user.userName,
        user.userRole,
        now
      )
    const stockTxId = Number(stockTxRes.lastInsertRowid)

    // 2. Create inward_batches header
    const batchRes = db
      .prepare(
        `INSERT INTO inward_batches
          (batch_no, idempotency_key, purchase_id, factory_id, receiving_date, location_id,
           stock_transaction_id, total_received_pairs, notes, received_by, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`
      )
      .run(
        input.batchNo,
        input.idempotencyKey,
        purchase.id,
        purchase.factoryId,
        input.receivingDate,
        input.locationId,
        stockTxId,
        totalReceivedBatch,
        input.notes,
        user.userName,
        now
      )
    const batchId = Number(batchRes.lastInsertRowid)

    const insBatchLine = db.prepare(
      `INSERT INTO inward_batch_lines (batch_id, purchase_line_id, design_id, color_id, received_pairs)
       VALUES (?, ?, ?, ?, ?)`
    )
    const insBatchSz = db.prepare(
      `INSERT INTO inward_batch_size_quantities (batch_line_id, size, received_pairs)
       VALUES (?, ?, ?)`
    )
    const insStockLine = db.prepare(
      `INSERT INTO stock_transaction_lines
        (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    const upsertBal = db.prepare(
      `INSERT INTO stock_balances (design_id, color_id, location_id, size, quantity_pairs, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(design_id, color_id, location_id, size)
       DO UPDATE SET quantity_pairs = quantity_pairs + excluded.quantity_pairs, updated_at = excluded.updated_at`
    )
    const updPurchaseSz = db.prepare(
      `UPDATE purchase_line_size_quantities SET received_pairs = received_pairs + ?
       WHERE purchase_line_id = ? AND size = ?`
    )
    const updPurchaseLine = db.prepare(
      `UPDATE purchase_lines SET received_pairs = received_pairs + ? WHERE id = ?`
    )

    // 3. Apply every line atomically to inward batch, stock ledger, stock balance, and purchase
    for (const vl of validatedLines) {
      const blRes = insBatchLine.run(
        batchId,
        vl.purchaseLine.id,
        vl.purchaseLine.designId,
        vl.purchaseLine.colorId,
        vl.lineTotal
      )
      const batchLineId = Number(blRes.lastInsertRowid)

      for (const s of SHOE_SIZES) {
        const qty = vl.sizes[s]
        if (qty === 0) continue
        insBatchSz.run(batchLineId, s, qty)
        insStockLine.run(
          stockTxId,
          vl.purchaseLine.designId,
          vl.purchaseLine.colorId,
          input.locationId,
          s,
          qty,
          vl.purchaseLine.packingType,
          now
        )
        upsertBal.run(
          vl.purchaseLine.designId,
          vl.purchaseLine.colorId,
          input.locationId,
          s,
          qty,
          now
        )
        updPurchaseSz.run(qty, vl.purchaseLine.id, s)
      }
      updPurchaseLine.run(vl.lineTotal, vl.purchaseLine.id)
    }

    // 4. Update purchase received total & status
    const newTotalReceived = purchase.totalReceivedPairs + totalReceivedBatch
    const newStatus: PurchaseStatus =
      newTotalReceived >= purchase.totalOrderedPairs ? 'fully_received' : 'partially_received'

    db.prepare(
      `UPDATE purchases SET total_received_pairs = ?, status = ?, updated_at = ? WHERE id = ?`
    ).run(newTotalReceived, newStatus, now, purchase.id)

    // 5. Phase 08 — Atomically post factory payable ledger entry & inward link
    postInwardBatchPayable(db, batchId, user, 'live_inward')

    return batchId
  })

  const createdBatchId = tx.immediate()
  const updatedPurchase = getPurchaseById(db, purchase.id)!
  return updatedPurchase.inwardBatches.find((b) => b.id === createdBatchId)!
}

export function listAllInwardBatches(db: Database.Database): InwardBatchRecord[] {
  const purchaseIds = db
    .prepare('SELECT DISTINCT purchase_id FROM inward_batches ORDER BY id DESC')
    .all() as Array<{ purchase_id: number }>
  const out: InwardBatchRecord[] = []
  for (const r of purchaseIds) {
    out.push(...hydrateInwardBatches(db, r.purchase_id))
  }
  return out.sort((a, b) => b.id - a.id)
}
