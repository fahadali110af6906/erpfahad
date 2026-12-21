import type Database from 'better-sqlite3'
import { expectedPairsPerSize, type PackingType } from '../../shared/catalog'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'

export interface VerifiedInwardLine {
  batchLineId: number
  purchaseLineId: number
  designId: number
  colorId: number
  packingType: PackingType
  perPairRatePaisa: number
  receivedPairs: number
  lineAmountPaisa: number
  sizes: Array<{ size: number; receivedPairs: number }>
}

export interface VerifiedInwardBatchAmount {
  batchId: number
  batchNo: string
  purchaseId: number
  purchaseNo: string
  factoryId: number
  locationId: number
  receivingDate: string
  totalReceivedPairs: number
  totalAmountPaisa: number
  lines: VerifiedInwardLine[]
}

/**
 * Independently verifies an inward batch against its original immutable purchase lines,
 * design/color ownership, size 36-41 packing integrity, and strict integer paisa conversion.
 * Used identically by:
 *   1. Migration v5 historical backfill
 *   2. Live receiveInwardBatch() payable posting
 *   3. reverseInwardBatch() pre-reversal guard
 *   4. reconcileFactoryLedger() independent audit
 */
export function computeVerifiedInwardAmountPaisa(
  db: Database.Database,
  batchId: number
): VerifiedInwardBatchAmount {
  const batch = db
    .prepare(
      `SELECT id, batch_no, purchase_id, factory_id, location_id, receiving_date,
              total_received_pairs, status
       FROM inward_batches WHERE id = ?`
    )
    .get(batchId) as
    | {
        id: number
        batch_no: string
        purchase_id: number
        factory_id: number
        location_id: number
        receiving_date: string
        total_received_pairs: number
        status: string
      }
    | undefined

  if (!batch) {
    throw new Error(`Inward batch #${batchId} not found.`)
  }
  if (batch.status !== 'confirmed') {
    throw new Error(`Inward batch "${batch.batch_no}" is not confirmed (status: ${batch.status}).`)
  }

  const purchase = db
    .prepare('SELECT id, purchase_no, factory_id, status FROM purchases WHERE id = ?')
    .get(batch.purchase_id) as
    | { id: number; purchase_no: string; factory_id: number; status: string }
    | undefined

  if (!purchase) {
    throw new Error(
      `Inward batch "${batch.batch_no}" references missing purchase #${batch.purchase_id}.`
    )
  }
  if (purchase.factory_id !== batch.factory_id) {
    throw new Error(
      `Inward batch "${batch.batch_no}" factory #${batch.factory_id} does not match purchase "${purchase.purchase_no}" factory #${purchase.factory_id}.`
    )
  }
  if (purchase.status === 'draft') {
    throw new Error(
      `Inward batch "${batch.batch_no}" cannot be posted against draft purchase "${purchase.purchase_no}".`
    )
  }

  const rawLines = db
    .prepare(
      `SELECT bl.id AS batch_line_id, bl.purchase_line_id, bl.design_id, bl.color_id,
              bl.received_pairs AS batch_received_pairs,
              pl.purchase_id AS pl_purchase_id, pl.design_id AS pl_design_id,
              pl.color_id AS pl_color_id, pl.packing_type, pl.per_pair_rate
       FROM inward_batch_lines bl
       LEFT JOIN purchase_lines pl ON pl.id = bl.purchase_line_id
       WHERE bl.batch_id = ?
       ORDER BY bl.id ASC`
    )
    .all(batch.id) as Array<{
    batch_line_id: number
    purchase_line_id: number
    design_id: number
    color_id: number
    batch_received_pairs: number
    pl_purchase_id: number | null
    pl_design_id: number | null
    pl_color_id: number | null
    packing_type: PackingType | null
    per_pair_rate: number | null
  }>

  if (rawLines.length === 0) {
    throw new Error(`Inward batch "${batch.batch_no}" has no inward batch lines.`)
  }

  const seenPurchaseLines = new Set<number>()
  const sizeStmt = db.prepare(
    'SELECT size, received_pairs FROM inward_batch_size_quantities WHERE batch_line_id = ? ORDER BY size ASC'
  )

  let sumPairs = 0
  let totalAmountPaisa = 0
  const lines: VerifiedInwardLine[] = []

  for (const rl of rawLines) {
    if (seenPurchaseLines.has(rl.purchase_line_id)) {
      throw new Error(
        `Duplicate inward line detected in batch "${batch.batch_no}" for purchase_line_id #${rl.purchase_line_id}.`
      )
    }
    seenPurchaseLines.add(rl.purchase_line_id)

    if (rl.pl_purchase_id === null || !rl.packing_type) {
      throw new Error(
        `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} references missing purchase_line #${rl.purchase_line_id}.`
      )
    }
    if (rl.pl_purchase_id !== batch.purchase_id) {
      throw new Error(
        `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} references purchase_line #${rl.purchase_line_id} from a different purchase.`
      )
    }
    if (rl.design_id !== rl.pl_design_id || rl.color_id !== rl.pl_color_id) {
      throw new Error(
        `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} design/color mismatch with purchase_line #${rl.purchase_line_id}.`
      )
    }
    if (!Number.isInteger(rl.batch_received_pairs) || rl.batch_received_pairs <= 0) {
      throw new Error(
        `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} has invalid received_pairs: ${rl.batch_received_pairs}.`
      )
    }

    const packetSize = rl.packing_type === '6-pair' ? 6 : 12
    const perSizeFactor = expectedPairsPerSize(rl.packing_type)
    if (rl.batch_received_pairs % packetSize !== 0) {
      throw new Error(
        `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} violates strict ${rl.packing_type} packing (${rl.batch_received_pairs} pairs).`
      )
    }
    const packetCount = rl.batch_received_pairs / packetSize
    const expectedPerSize = packetCount * perSizeFactor

    const szRows = sizeStmt.all(rl.batch_line_id) as Array<{
      size: number
      received_pairs: number
    }>
    let szSum = 0
    for (const sz of szRows) {
      if (
        !Number.isInteger(sz.size) ||
        sz.size < 36 ||
        sz.size > 41 ||
        !Number.isInteger(sz.received_pairs) ||
        sz.received_pairs < 0
      ) {
        throw new Error(
          `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} has invalid size row (size=${sz.size}, qty=${sz.received_pairs}).`
        )
      }
      if (sz.received_pairs !== expectedPerSize) {
        throw new Error(
          `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} size ${sz.size} has ${sz.received_pairs} pairs, expected ${expectedPerSize} for ${packetCount} x ${rl.packing_type}.`
        )
      }
      szSum += sz.received_pairs
    }
    if (szRows.length !== 6 || szSum !== rl.batch_received_pairs) {
      throw new Error(
        `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} size breakdown total (${szSum}) does not match received_pairs (${rl.batch_received_pairs}).`
      )
    }

    const perPairRatePaisa = realPkrToPaisaStrict(
      rl.per_pair_rate,
      `inward batch "${batch.batch_no}" / purchase_line #${rl.purchase_line_id}`
    )
    const lineAmountPaisa = rl.batch_received_pairs * perPairRatePaisa
    if (!Number.isSafeInteger(lineAmountPaisa) || lineAmountPaisa <= 0) {
      throw new Error(
        `Inward batch "${batch.batch_no}" line #${rl.batch_line_id} payable amount overflows safe integer range.`
      )
    }

    sumPairs += rl.batch_received_pairs
    totalAmountPaisa += lineAmountPaisa
    if (!Number.isSafeInteger(totalAmountPaisa)) {
      throw new Error(`Inward batch "${batch.batch_no}" total payable overflows safe integer range.`)
    }

    lines.push({
      batchLineId: rl.batch_line_id,
      purchaseLineId: rl.purchase_line_id,
      designId: rl.design_id,
      colorId: rl.color_id,
      packingType: rl.packing_type,
      perPairRatePaisa,
      receivedPairs: rl.batch_received_pairs,
      lineAmountPaisa,
      sizes: szRows.map((s) => ({ size: s.size, receivedPairs: s.received_pairs }))
    })
  }

  if (sumPairs !== batch.total_received_pairs) {
    throw new Error(
      `Inward batch "${batch.batch_no}" line pair sum (${sumPairs}) does not match batch total_received_pairs (${batch.total_received_pairs}).`
    )
  }

  return {
    batchId: batch.id,
    batchNo: batch.batch_no,
    purchaseId: purchase.id,
    purchaseNo: purchase.purchase_no,
    factoryId: batch.factory_id,
    locationId: batch.location_id,
    receivingDate: batch.receiving_date,
    totalReceivedPairs: batch.total_received_pairs,
    totalAmountPaisa,
    lines
  }
}
