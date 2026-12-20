import type Database from 'better-sqlite3'
import type { ShoeSize } from '../../shared/catalog'
import {
  CreateDamagedExceptionInputSchema,
  ReverseDamagedExceptionInputSchema,
  type CreateDamagedExceptionInput,
  type DamagedExceptionRecord,
  type ReverseDamagedExceptionInput
} from '../../shared/damaged'
import { requireOwnerRole } from '../services/authSession'

function hydrateRow(r: Record<string, unknown>): DamagedExceptionRecord {
  return {
    id: r.id as number,
    recordNo: r.record_no as string,
    idempotencyKey: r.idempotency_key as string,
    exceptionDate: r.exception_date as string,
    stage: r.stage as 'in_stock' | 'at_factory',
    designId: r.design_id as number,
    articleCode: r.article_code as string,
    designName: r.design_name as string,
    colorId: r.color_id as number,
    colorName: r.color_name as string,
    hexCode: r.hex_code as string,
    size: r.size as number,
    quantityPairs: r.quantity_pairs as number,
    locationId: (r.location_id as number | null) ?? null,
    locationName: (r.location_name as string | null) ?? null,
    factoryId: (r.factory_id as number | null) ?? null,
    factoryName: (r.factory_name as string | null) ?? null,
    purchaseId: (r.purchase_id as number | null) ?? null,
    purchaseNo: (r.purchase_no as string | null) ?? null,
    inwardBatchId: (r.inward_batch_id as number | null) ?? null,
    batchNo: (r.batch_no as string | null) ?? null,
    recoverableAmountRef: (r.recoverable_amount_ref as number | null) ?? null,
    stockTransactionId: (r.stock_transaction_id as number | null) ?? null,
    reason: r.reason as string,
    notes: (r.notes as string) ?? '',
    status: r.status as 'posted' | 'reversed',
    reversalReason: (r.reversal_reason as string | null) ?? null,
    reversedBy: (r.reversed_by as string | null) ?? null,
    reversedAt: (r.reversed_at as string | null) ?? null,
    authorizedBy: r.authorized_by as string,
    authorizedRole: r.authorized_role as string,
    createdAt: r.created_at as string
  }
}

const BASE_SELECT = `
  SELECT e.*,
         d.article_code, d.name as design_name,
         c.color_name, c.hex_code,
         loc.name as location_name,
         f.name as factory_name,
         p.purchase_no,
         b.batch_no
  FROM damaged_stock_exceptions e
  INNER JOIN product_designs d ON d.id = e.design_id
  INNER JOIN product_colors c ON c.id = e.color_id
  LEFT JOIN stock_locations loc ON loc.id = e.location_id
  LEFT JOIN factories f ON f.id = e.factory_id
  LEFT JOIN purchases p ON p.id = e.purchase_id
  LEFT JOIN inward_batches b ON b.id = e.inward_batch_id
`

export function listDamagedExceptions(db: Database.Database): DamagedExceptionRecord[] {
  const rows = db.prepare(`${BASE_SELECT} ORDER BY e.id DESC`).all() as Array<Record<string, unknown>>
  return rows.map(hydrateRow)
}

export function getDamagedExceptionById(
  db: Database.Database,
  id: number
): DamagedExceptionRecord | null {
  const row = db.prepare(`${BASE_SELECT} WHERE e.id = ?`).get(id) as
    | Record<string, unknown>
    | undefined
  return row ? hydrateRow(row) : null
}

/**
 * Owner-authorized Damaged / Wasted Stock Exception.
 * Situation A ('in_stock'): reduces exact size from stock_balances & writes 'damaged_stock_loss' ledger row.
 * Situation B ('at_factory'): NEVER touches sellable stock_balances or creates inward transaction.
 */
export function createDamagedException(
  db: Database.Database,
  rawInput: CreateDamagedExceptionInput
): DamagedExceptionRecord {
  const user = requireOwnerRole('Damaged / Wasted Stock Exception')
  const input = CreateDamagedExceptionInputSchema.parse(rawInput)

  const dup = db
    .prepare(
      'SELECT id FROM damaged_stock_exceptions WHERE record_no = ? COLLATE NOCASE OR idempotency_key = ?'
    )
    .get(input.recordNo, input.idempotencyKey) as { id: number } | undefined
  if (dup) {
    throw new Error(
      `Duplicate damaged stock exception blocked: "${input.recordNo}" or idempotency key already exists.`
    )
  }

  const design = db
    .prepare('SELECT id FROM product_designs WHERE id = ?')
    .get(input.designId) as { id: number } | undefined
  if (!design) throw new Error('Selected design does not exist.')

  const color = db
    .prepare('SELECT id FROM product_colors WHERE id = ? AND design_id = ?')
    .get(input.colorId, input.designId) as { id: number } | undefined
  if (!color) throw new Error('Selected color does not belong to the chosen design.')

  if (input.factoryId) {
    const fac = db.prepare('SELECT id FROM factories WHERE id = ?').get(input.factoryId)
    if (!fac) throw new Error('Selected factory does not exist.')
  }

  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    let stockTxId: number | null = null

    if (input.stage === 'in_stock') {
      const locationId = input.locationId!
      const loc = db
        .prepare('SELECT id FROM stock_locations WHERE id = ? AND is_active = 1')
        .get(locationId)
      if (!loc) throw new Error('Selected stock location does not exist.')

      const bal = db
        .prepare(
          `SELECT quantity_pairs FROM stock_balances
           WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
        )
        .get(input.designId, input.colorId, locationId, input.size as ShoeSize) as
        | { quantity_pairs: number }
        | undefined
      const currentPairs = bal?.quantity_pairs ?? 0
      if (currentPairs < input.quantityPairs) {
        throw new Error(
          `Insufficient stock for size ${input.size}: available ${currentPairs} pair(s), damaged ${input.quantityPairs}. Negative stock is not allowed.`
        )
      }

      const stockTxRes = db
        .prepare(
          `INSERT INTO stock_transactions
            (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
             reason, notes, user_id, user_name, user_role, created_at)
           VALUES (?, 'damaged_stock_loss', ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.recordNo,
          input.exceptionDate,
          locationId,
          `Damaged/Wasted: ${input.reason}`,
          input.notes,
          user.userId,
          user.userName,
          user.userRole,
          now
        )
      stockTxId = Number(stockTxRes.lastInsertRowid)

      db.prepare(
        `INSERT INTO stock_transaction_lines
          (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
      ).run(
        stockTxId,
        input.designId,
        input.colorId,
        locationId,
        input.size,
        -input.quantityPairs,
        now
      )

      db.prepare(
        `UPDATE stock_balances SET quantity_pairs = quantity_pairs - ?, updated_at = ?
         WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
      ).run(input.quantityPairs, now, input.designId, input.colorId, locationId, input.size)
    }

    const res = db
      .prepare(
        `INSERT INTO damaged_stock_exceptions
          (record_no, idempotency_key, exception_date, stage, design_id, color_id, size, quantity_pairs,
           location_id, factory_id, purchase_id, inward_batch_id, recoverable_amount_ref,
           stock_transaction_id, reason, notes, status, authorized_by, authorized_role, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?)`
      )
      .run(
        input.recordNo,
        input.idempotencyKey,
        input.exceptionDate,
        input.stage,
        input.designId,
        input.colorId,
        input.size,
        input.quantityPairs,
        input.stage === 'in_stock' ? input.locationId : null,
        input.factoryId ?? null,
        input.purchaseId ?? null,
        input.inwardBatchId ?? null,
        input.recoverableAmountRef ?? null,
        stockTxId,
        input.reason,
        input.notes,
        user.userName,
        user.userRole,
        now
      )

    return Number(res.lastInsertRowid)
  })

  return getDamagedExceptionById(db, tx())!
}

/**
 * Controlled owner-authorized reversal (never deletes or silently edits posted records).
 */
export function reverseDamagedException(
  db: Database.Database,
  rawInput: ReverseDamagedExceptionInput
): DamagedExceptionRecord {
  const user = requireOwnerRole('Reverse Damaged / Wasted Stock Exception')
  const input = ReverseDamagedExceptionInputSchema.parse(rawInput)
  const existing = getDamagedExceptionById(db, input.exceptionId)
  if (!existing) throw new Error('Damaged stock exception record not found.')
  if (existing.status === 'reversed') {
    throw new Error('This record has already been reversed.')
  }

  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    if (existing.stage === 'in_stock' && existing.locationId) {
      const revRef = `REV-${existing.recordNo}`
      const stockTxRes = db
        .prepare(
          `INSERT INTO stock_transactions
            (reference_no, movement_type, transaction_date, source_location_id, destination_location_id,
             reason, notes, user_id, user_name, user_role, created_at)
           VALUES (?, 'damaged_stock_reversal', ?, NULL, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          revRef,
          now.slice(0, 10),
          existing.locationId,
          `Reversal of ${existing.recordNo}: ${input.reason}`,
          existing.notes,
          user.userId,
          user.userName,
          user.userRole,
          now
        )
      const revTxId = Number(stockTxRes.lastInsertRowid)

      db.prepare(
        `INSERT INTO stock_transaction_lines
          (transaction_id, design_id, color_id, location_id, size, delta_pairs, packing_type_ref, packet_count_ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
      ).run(
        revTxId,
        existing.designId,
        existing.colorId,
        existing.locationId,
        existing.size,
        existing.quantityPairs,
        now
      )

      db.prepare(
        `INSERT INTO stock_balances (design_id, color_id, location_id, size, quantity_pairs, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(design_id, color_id, location_id, size)
         DO UPDATE SET quantity_pairs = quantity_pairs + excluded.quantity_pairs, updated_at = excluded.updated_at`
      ).run(
        existing.designId,
        existing.colorId,
        existing.locationId,
        existing.size,
        existing.quantityPairs,
        now
      )
    }

    db.prepare(
      `UPDATE damaged_stock_exceptions
       SET status = 'reversed', reversal_reason = ?, reversed_by = ?, reversed_at = ?
       WHERE id = ?`
    ).run(input.reason, user.userName, now, existing.id)
  })

  tx()
  return getDamagedExceptionById(db, existing.id)!
}
