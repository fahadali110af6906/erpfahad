import type Database from 'better-sqlite3'
import type { PackingType, ShoeSize } from '../../shared/catalog'
import {
  computePackingEquivalents,
  emptySizeQuantities,
  expandPacketsToSizes,
  OpeningStockInputSchema,
  SHOE_SIZES,
  StockAdjustmentInputSchema,
  StockFilterSchema,
  StockTransferInputSchema,
  sumSizeQuantities,
  type MovementType,
  type OpeningStockInput,
  type ReconciliationResult,
  type SizeQuantities,
  type StockAdjustmentInput,
  type StockFilter,
  type StockLedgerEntry,
  type StockLocationRecord,
  type StockMatrixRow,
  type StockOverviewResult,
  type StockTransferInput
} from '../../shared/inventory'
import { requireOwnerRole } from '../services/authSession'

export function listLocations(db: Database.Database): StockLocationRecord[] {
  const rows = db
    .prepare(
      'SELECT id, code, name, location_type FROM stock_locations WHERE is_active = 1 ORDER BY id ASC'
    )
    .all() as Array<{
    id: number
    code: string
    name: string
    location_type: 'shop' | 'warehouse'
  }>
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    locationType: r.location_type
  }))
}

function getBalanceForSize(
  db: Database.Database,
  designId: number,
  colorId: number,
  locationId: number,
  size: ShoeSize
): number {
  const row = db
    .prepare(
      `SELECT quantity_pairs FROM stock_balances
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )
    .get(designId, colorId, locationId, size) as { quantity_pairs: number } | undefined
  return row?.quantity_pairs ?? 0
}

function applyBalanceDelta(
  db: Database.Database,
  designId: number,
  colorId: number,
  locationId: number,
  size: ShoeSize,
  deltaPairs: number,
  now: string
): void {
  const current = getBalanceForSize(db, designId, colorId, locationId, size)
  const next = current + deltaPairs
  if (next < 0) {
    throw new Error(
      `Insufficient stock for size ${size}: available ${current} pair(s), attempted change ${deltaPairs}. Negative stock is not allowed.`
    )
  }

  db.prepare(
    `INSERT INTO stock_balances (design_id, color_id, location_id, size, quantity_pairs, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(design_id, color_id, location_id, size)
     DO UPDATE SET quantity_pairs = excluded.quantity_pairs, updated_at = excluded.updated_at`
  ).run(designId, colorId, locationId, size, next, now)
}

function verifyDesignColorAndPacking(
  db: Database.Database,
  designId: number,
  colorId: number,
  packingType?: PackingType
): void {
  const design = db
    .prepare('SELECT id, article_code FROM product_designs WHERE id = ?')
    .get(designId) as { id: number; article_code: string } | undefined
  if (!design) throw new Error('Selected design does not exist.')

  const color = db
    .prepare('SELECT id FROM product_colors WHERE id = ? AND design_id = ?')
    .get(colorId, designId) as { id: number } | undefined
  if (!color) throw new Error('Selected color does not belong to the chosen design.')

  if (packingType) {
    const pack = db
      .prepare(
        'SELECT is_enabled FROM packing_configurations WHERE design_id = ? AND packing_type = ?'
      )
      .get(designId, packingType) as { is_enabled: number } | undefined
    if (!pack || pack.is_enabled !== 1) {
      throw new Error(
        `Packing type "${packingType}" is not enabled for design "${design.article_code}".`
      )
    }
  }
}

export function postOpeningStock(
  db: Database.Database,
  rawInput: OpeningStockInput
): { transactionId: number; referenceNo: string; totalPairs: number } {
  const user = requireOwnerRole('Opening Stock Entry')
  const input = OpeningStockInputSchema.parse(rawInput)

  const dup = db
    .prepare('SELECT id FROM stock_transactions WHERE reference_no = ? COLLATE NOCASE')
    .get(input.referenceNo) as { id: number } | undefined
  if (dup) {
    throw new Error(
      `Duplicate opening stock reference "${input.referenceNo}". Opening entries cannot be posted twice.`
    )
  }

  verifyDesignColorAndPacking(db, input.designId, input.colorId, input.packingType)
  const loc = db
    .prepare('SELECT id FROM stock_locations WHERE id = ? AND is_active = 1')
    .get(input.locationId) as { id: number } | undefined
  if (!loc) throw new Error('Selected storage location does not exist.')

  const sizes = expandPacketsToSizes(input.packingType, input.packetCount)
  const totalPairs = sumSizeQuantities(sizes)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const header = db
      .prepare(
        `INSERT INTO stock_transactions
          (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
           reason, notes, user_id, user_name, user_role, created_at)
         VALUES (?, 'opening_stock', ?, NULL, ?, 'Opening Stock', ?, ?, ?, ?, ?)`
      )
      .run(
        input.referenceNo,
        input.transactionDate,
        input.locationId,
        input.notes,
        user.userId,
        user.userName,
        user.userRole,
        now
      )

    const txId = Number(header.lastInsertRowid)
    const insertLine = db.prepare(
      `INSERT INTO stock_transaction_lines
        (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    for (const size of SHOE_SIZES) {
      const qty = sizes[size]
      if (qty === 0) continue
      applyBalanceDelta(db, input.designId, input.colorId, input.locationId, size, qty, now)
      insertLine.run(
        txId,
        input.designId,
        input.colorId,
        input.locationId,
        size,
        qty,
        input.packingType,
        input.packetCount,
        now
      )
    }

    return { transactionId: txId, referenceNo: input.referenceNo, totalPairs }
  })

  return tx()
}

export function postStockAdjustment(
  db: Database.Database,
  rawInput: StockAdjustmentInput
): { transactionId: number; referenceNo: string; totalPairsChanged: number } {
  const user = requireOwnerRole('Stock Adjustment')
  const input = StockAdjustmentInputSchema.parse(rawInput)

  const dup = db
    .prepare('SELECT id FROM stock_transactions WHERE reference_no = ? COLLATE NOCASE')
    .get(input.referenceNo) as { id: number } | undefined
  if (dup) {
    throw new Error(`Reference number "${input.referenceNo}" already exists.`)
  }

  verifyDesignColorAndPacking(
    db,
    input.designId,
    input.colorId,
    input.mode === 'packets' ? input.packingType : undefined
  )
  const loc = db
    .prepare('SELECT id FROM stock_locations WHERE id = ? AND is_active = 1')
    .get(input.locationId) as { id: number } | undefined
  if (!loc) throw new Error('Selected storage location does not exist.')

  const sizes =
    input.mode === 'packets' && input.packingType && input.packetCount
      ? expandPacketsToSizes(input.packingType, input.packetCount)
      : input.sizes

  const sign = input.direction === 'increase' ? 1 : -1
  const movementType: MovementType =
    input.direction === 'increase' ? 'adjustment_increase' : 'adjustment_decrease'
  const totalPairsChanged = sumSizeQuantities(sizes)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const header = db
      .prepare(
        `INSERT INTO stock_transactions
          (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
           reason, notes, user_id, user_name, user_role, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.referenceNo,
        movementType,
        input.transactionDate,
        input.direction === 'decrease' ? input.locationId : null,
        input.direction === 'increase' ? input.locationId : null,
        `${input.adjustmentKind}: ${input.reason}`,
        input.notes,
        user.userId,
        user.userName,
        user.userRole,
        now
      )

    const txId = Number(header.lastInsertRowid)
    const insertLine = db.prepare(
      `INSERT INTO stock_transaction_lines
        (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    for (const size of SHOE_SIZES) {
      const qty = sizes[size]
      if (qty === 0) continue
      const delta = qty * sign
      applyBalanceDelta(db, input.designId, input.colorId, input.locationId, size, delta, now)
      insertLine.run(
        txId,
        input.designId,
        input.colorId,
        input.locationId,
        size,
        delta,
        input.mode === 'packets' ? (input.packingType ?? null) : null,
        input.mode === 'packets' ? (input.packetCount ?? null) : null,
        now
      )
    }

    return { transactionId: txId, referenceNo: input.referenceNo, totalPairsChanged }
  })

  return tx()
}

export function postStockTransfer(
  db: Database.Database,
  rawInput: StockTransferInput
): { transactionId: number; referenceNo: string; totalPairsMoved: number } {
  const user = requireOwnerRole('Shop/Warehouse Transfer')
  const input = StockTransferInputSchema.parse(rawInput)

  const dup = db
    .prepare('SELECT id FROM stock_transactions WHERE reference_no = ? COLLATE NOCASE')
    .get(input.referenceNo) as { id: number } | undefined
  if (dup) {
    throw new Error(`Transfer reference "${input.referenceNo}" already exists.`)
  }

  verifyDesignColorAndPacking(
    db,
    input.designId,
    input.colorId,
    input.mode === 'packets' ? input.packingType : undefined
  )

  const srcLoc = db
    .prepare('SELECT id, location_type FROM stock_locations WHERE id = ? AND is_active = 1')
    .get(input.sourceLocationId) as { id: number; location_type: 'shop' | 'warehouse' } | undefined
  const dstLoc = db
    .prepare('SELECT id, location_type FROM stock_locations WHERE id = ? AND is_active = 1')
    .get(input.destinationLocationId) as { id: number; location_type: 'shop' | 'warehouse' } | undefined

  if (!srcLoc || !dstLoc) throw new Error('Invalid source or destination location.')

  const sizes =
    input.mode === 'packets' && input.packingType && input.packetCount
      ? expandPacketsToSizes(input.packingType, input.packetCount)
      : input.sizes

  const totalPairsMoved = sumSizeQuantities(sizes)
  const movementType: MovementType =
    srcLoc.location_type === 'shop' ? 'transfer_shop_to_warehouse' : 'transfer_warehouse_to_shop'
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const header = db
      .prepare(
        `INSERT INTO stock_transactions
          (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
           reason, notes, user_id, user_name, user_role, created_at)
         VALUES (?, ?, ?, ?, ?, 'Internal Location Transfer', ?, ?, ?, ?, ?)`
      )
      .run(
        input.referenceNo,
        movementType,
        input.transactionDate,
        input.sourceLocationId,
        input.destinationLocationId,
        input.notes,
        user.userId,
        user.userName,
        user.userRole,
        now
      )

    const txId = Number(header.lastInsertRowid)
    const insertLine = db.prepare(
      `INSERT INTO stock_transaction_lines
        (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    // Atomic dual-sided transfer: if source lacks stock for ANY size, entire transaction rolls back!
    for (const size of SHOE_SIZES) {
      const qty = sizes[size]
      if (qty === 0) continue
      applyBalanceDelta(db, input.designId, input.colorId, input.sourceLocationId, size, -qty, now)
      insertLine.run(
        txId,
        input.designId,
        input.colorId,
        input.sourceLocationId,
        size,
        -qty,
        input.mode === 'packets' ? (input.packingType ?? null) : null,
        input.mode === 'packets' ? (input.packetCount ?? null) : null,
        now
      )

      applyBalanceDelta(
        db,
        input.designId,
        input.colorId,
        input.destinationLocationId,
        size,
        qty,
        now
      )
      insertLine.run(
        txId,
        input.designId,
        input.colorId,
        input.destinationLocationId,
        size,
        qty,
        input.mode === 'packets' ? (input.packingType ?? null) : null,
        input.mode === 'packets' ? (input.packetCount ?? null) : null,
        now
      )
    }

    db.prepare(
      `INSERT INTO stock_transfers
        (transaction_id, reference_no, source_location_id, destination_location_id,
         design_id, color_id, total_pairs_moved, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      txId,
      input.referenceNo,
      input.sourceLocationId,
      input.destinationLocationId,
      input.designId,
      input.colorId,
      totalPairsMoved,
      now
    )

    return { transactionId: txId, referenceNo: input.referenceNo, totalPairsMoved }
  })

  return tx()
}

export function getStockMatrix(
  db: Database.Database,
  rawFilter?: Partial<StockFilter>
): StockMatrixRow[] {
  const filter = StockFilterSchema.parse(rawFilter ?? {})

  const locations = listLocations(db).filter(
    (loc) => filter.locationId === 0 || loc.id === filter.locationId
  )

  const baseConditions: string[] = ["d.status = 'active'"]
  const params: Array<string | number> = []

  if (filter.search) {
    baseConditions.push('(d.article_code LIKE ? COLLATE NOCASE OR d.name LIKE ? COLLATE NOCASE)')
    const like = `%${filter.search}%`
    params.push(like, like)
  }
  if (filter.color) {
    baseConditions.push('c.color_name = ? COLLATE NOCASE')
    params.push(filter.color)
  }
  if (filter.packingType !== 'all') {
    baseConditions.push(
      'EXISTS (SELECT 1 FROM packing_configurations pc WHERE pc.design_id = d.id AND pc.packing_type = ? AND pc.is_enabled = 1)'
    )
    params.push(filter.packingType)
  }

  const designColors = db
    .prepare(
      `SELECT d.id as design_id, d.article_code, d.name as design_name,
              c.id as color_id, c.color_name, c.hex_code
       FROM product_designs d
       INNER JOIN product_colors c ON c.design_id = d.id
       WHERE ${baseConditions.join(' AND ')}
       ORDER BY d.article_code ASC, c.color_name ASC`
    )
    .all(...params) as Array<{
    design_id: number
    article_code: string
    design_name: string
    color_id: number
    color_name: string
    hex_code: string
  }>

  const packingRows = db
    .prepare('SELECT design_id, packing_type FROM packing_configurations WHERE is_enabled = 1')
    .all() as Array<{ design_id: number; packing_type: PackingType }>

  const packingMap = new Map<number, PackingType[]>()
  for (const p of packingRows) {
    const arr = packingMap.get(p.design_id) ?? []
    arr.push(p.packing_type)
    packingMap.set(p.design_id, arr)
  }

  const balanceRows = db
    .prepare('SELECT design_id, color_id, location_id, size, quantity_pairs FROM stock_balances')
    .all() as Array<{
    design_id: number
    color_id: number
    location_id: number
    size: ShoeSize
    quantity_pairs: number
  }>

  const balMap = new Map<string, number>()
  for (const b of balanceRows) {
    balMap.set(`${b.design_id}:${b.color_id}:${b.location_id}:${b.size}`, b.quantity_pairs)
  }

  const result: StockMatrixRow[] = []

  for (const dc of designColors) {
    for (const loc of locations) {
      const sizes: SizeQuantities = emptySizeQuantities()
      for (const size of SHOE_SIZES) {
        sizes[size] = balMap.get(`${dc.design_id}:${dc.color_id}:${loc.id}:${size}`) ?? 0
      }

      if (filter.size !== 0 && sizes[filter.size] === 0) {
        continue
      }

      const eq = computePackingEquivalents(sizes)
      result.push({
        designId: dc.design_id,
        articleCode: dc.article_code,
        designName: dc.design_name,
        colorId: dc.color_id,
        colorName: dc.color_name,
        hexCode: dc.hex_code,
        locationId: loc.id,
        locationCode: loc.code,
        locationName: loc.name,
        enabledPackings: packingMap.get(dc.design_id) ?? [],
        sizes,
        ...eq
      })
    }
  }

  return result
}

export function getStockOverview(
  db: Database.Database,
  rawFilter?: Partial<StockFilter>
): StockOverviewResult {
  const rows = getStockMatrix(db, rawFilter)

  let totalPairs = 0
  let shopPairs = 0
  let warehousePairs = 0
  let complete6PairEquiv = 0
  let complete12PairEquiv = 0
  let incompletePairsRemaining = 0
  let lowStockRows = 0
  let zeroStockRows = 0
  const designsWithStock = new Set<number>()
  const colorsWithStock = new Set<number>()

  for (const r of rows) {
    totalPairs += r.totalPairs
    if (r.locationCode === 'SHOP') shopPairs += r.totalPairs
    if (r.locationCode === 'WAREHOUSE') warehousePairs += r.totalPairs
    complete6PairEquiv += r.complete6PairEquiv
    complete12PairEquiv += r.complete12PairEquiv
    incompletePairsRemaining += r.incompletePairsRemaining
    if (r.totalPairs > 0) {
      designsWithStock.add(r.designId)
      colorsWithStock.add(r.colorId)
      if (r.complete6PairEquiv <= 2) lowStockRows++
    } else {
      zeroStockRows++
    }
  }

  return {
    summary: {
      totalPairs,
      shopPairs,
      warehousePairs,
      designsInStock: designsWithStock.size,
      colorsInStock: colorsWithStock.size,
      complete6PairEquiv,
      complete12PairEquiv,
      incompletePairsRemaining,
      lowStockRows,
      zeroStockRows
    },
    rows
  }
}

export function listStockLedger(
  db: Database.Database,
  rawFilter?: Partial<StockFilter>
): StockLedgerEntry[] {
  const filter = StockFilterSchema.parse(rawFilter ?? {})

  // Compute running balance chronologically per (design, color, location, size)
  const allRows = db
    .prepare(
      `SELECT
         l.id as line_id,
         t.id as transaction_id,
         t.reference_no,
         t.transaction_date,
         t.created_at,
         t.movement_type,
         l.design_id,
         d.article_code,
         d.name as design_name,
         l.color_id,
         c.color_name,
         c.hex_code,
         l.location_id,
         loc.code as location_code,
         loc.name as location_name,
         src.name as source_location_name,
         dst.name as destination_location_name,
         l.size,
         l.delta_pairs,
         l.packing_type_ref,
         l.packet_count_ref,
         t.reason,
         t.notes,
         t.user_name,
         t.user_role
       FROM stock_transaction_lines l
       INNER JOIN stock_transactions t ON t.id = l.transaction_id
       INNER JOIN product_designs d ON d.id = l.design_id
       INNER JOIN product_colors c ON c.id = l.color_id
       INNER JOIN stock_locations loc ON loc.id = l.location_id
       LEFT JOIN stock_locations src ON src.id = t.source_location_id
       LEFT JOIN stock_locations dst ON dst.id = t.destination_location_id
       ORDER BY l.id ASC`
    )
    .all() as Array<{
    line_id: number
    transaction_id: number
    reference_no: string
    transaction_date: string
    created_at: string
    movement_type: MovementType
    design_id: number
    article_code: string
    design_name: string
    color_id: number
    color_name: string
    hex_code: string
    location_id: number
    location_code: string
    location_name: string
    source_location_name: string | null
    destination_location_name: string | null
    size: number
    delta_pairs: number
    packing_type_ref: PackingType | null
    packet_count_ref: number | null
    reason: string
    notes: string
    user_name: string
    user_role: string
  }>

  const runningMap = new Map<string, number>()
  const entries: StockLedgerEntry[] = []

  for (const r of allRows) {
    const key = `${r.design_id}:${r.color_id}:${r.location_id}:${r.size}`
    const nextBal = (runningMap.get(key) ?? 0) + r.delta_pairs
    runningMap.set(key, nextBal)

    if (filter.movementType !== 'all' && r.movement_type !== filter.movementType) continue
    if (filter.locationId !== 0 && r.location_id !== filter.locationId) continue
    if (filter.size !== 0 && r.size !== filter.size) continue
    if (filter.color && r.color_name.toLowerCase() !== filter.color.toLowerCase()) continue
    if (filter.dateFrom && r.transaction_date < filter.dateFrom) continue
    if (filter.dateTo && r.transaction_date > filter.dateTo) continue
    if (filter.search) {
      const q = filter.search.toLowerCase()
      const hit =
        r.reference_no.toLowerCase().includes(q) ||
        r.article_code.toLowerCase().includes(q) ||
        r.design_name.toLowerCase().includes(q) ||
        r.color_name.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q)
      if (!hit) continue
    }

    entries.push({
      lineId: r.line_id,
      transactionId: r.transaction_id,
      referenceNo: r.reference_no,
      transactionDate: r.transaction_date,
      createdAt: r.created_at,
      movementType: r.movement_type,
      designId: r.design_id,
      articleCode: r.article_code,
      designName: r.design_name,
      colorId: r.color_id,
      colorName: r.color_name,
      hexCode: r.hex_code,
      locationId: r.location_id,
      locationCode: r.location_code,
      locationName: r.location_name,
      sourceLocationName: r.source_location_name,
      destinationLocationName: r.destination_location_name,
      size: r.size,
      deltaPairs: r.delta_pairs,
      runningBalance: nextBal,
      packingTypeRef: r.packing_type_ref,
      packetCountRef: r.packet_count_ref,
      reason: r.reason,
      notes: r.notes,
      userName: r.user_name,
      userRole: r.user_role
    })
  }

  return entries.reverse()
}

export function reconcileStockBalances(db: Database.Database): ReconciliationResult {
  const cached = db
    .prepare('SELECT design_id, color_id, location_id, size, quantity_pairs FROM stock_balances')
    .all() as Array<{
    design_id: number
    color_id: number
    location_id: number
    size: number
    quantity_pairs: number
  }>

  const ledger = db
    .prepare(
      `SELECT design_id, color_id, location_id, size, SUM(delta_pairs) as total_delta
       FROM stock_transaction_lines
       GROUP BY design_id, color_id, location_id, size`
    )
    .all() as Array<{
    design_id: number
    color_id: number
    location_id: number
    size: number
    total_delta: number
  }>

  const cachedMap = new Map<string, number>()
  const ledgerMap = new Map<string, number>()
  const allKeys = new Set<string>()

  for (const c of cached) {
    const k = `${c.design_id}:${c.color_id}:${c.location_id}:${c.size}`
    cachedMap.set(k, c.quantity_pairs)
    allKeys.add(k)
  }
  for (const l of ledger) {
    const k = `${l.design_id}:${l.color_id}:${l.location_id}:${l.size}`
    ledgerMap.set(k, l.total_delta)
    allKeys.add(k)
  }

  const discrepancies: ReconciliationResult['discrepancies'] = []
  for (const k of allKeys) {
    const cVal = cachedMap.get(k) ?? 0
    const lVal = ledgerMap.get(k) ?? 0
    if (cVal !== lVal) {
      const [designId, colorId, locationId, size] = k.split(':').map(Number)
      discrepancies.push({
        designId,
        colorId,
        locationId,
        size,
        cachedPairs: cVal,
        ledgerPairs: lVal
      })
    }
  }

  return {
    isBalanced: discrepancies.length === 0,
    checkedRows: allKeys.size,
    discrepancies
  }
}
