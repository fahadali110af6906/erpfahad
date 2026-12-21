import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  FactoryStatementFilterSchema,
  IssueChequeInputSchema,
  OpeningBalanceInputSchema,
  PostAdvanceAdjustmentInputSchema,
  ReverseAdvanceAdjustmentInputSchema,
  ReverseDeductionInputSchema,
  ReverseInwardBatchInputSchema,
  ReverseOpeningBalanceInputSchema,
  ReversePaymentInputSchema,
  SaveDeductionDraftInputSchema,
  SavePaymentDraftInputSchema,
  SplitPaymentDraftInputSchema,
  TransitionChequeInputSchema,
  type AdvanceSourceRow,
  type FactoryAdvanceAdjustmentRecord,
  type FactoryAdvanceAllocationRecord,
  type FactoryBalanceSummary,
  type FactoryChequeEventRecord,
  type FactoryChequeRecord,
  type FactoryDeductionRecord,
  type FactoryLedgerReconciliationResult,
  type FactoryOpeningBalanceRecord,
  type FactoryPaymentAllocationRecord,
  type FactoryPaymentRecord,
  type FactoryStatementFilter,
  type FactoryStatementResult,
  type FactoryStatementRow,
  type InwardBatchLedgerLinkRecord,
  type LedgerBucket,
  type LedgerDirection,
  type LedgerEntryType,
  type LedgerReconciliationIssue,
  type LedgerSourceType,
  type PurchaseOutstandingRow
} from '../../shared/factoryLedger'
import { requireOwnerRole, type SessionUser } from '../services/authSession'
import { computeVerifiedInwardAmountPaisa } from './inwardAmount'

const ALLOWED_SEQ_TABLES = new Set([
  'factory_opening_balances',
  'factory_advance_adjustments',
  'factory_ledger_entries'
])

function reserveNextId(db: Database.Database, tableName: string): number {
  if (!ALLOWED_SEQ_TABLES.has(tableName)) {
    throw new Error(`Unsupported sequence table: ${tableName}`)
  }
  const seqRow = db
    .prepare('SELECT seq FROM sqlite_sequence WHERE name = ?')
    .get(tableName) as { seq: number } | undefined
  const maxRow = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${tableName}`)
    .get() as { max_id: number }
  return Math.max(seqRow?.seq ?? 0, maxRow.max_id) + 1
}

function generateEntryNo(db: Database.Database, prefix: string): string {
  const next = reserveNextId(db, 'factory_ledger_entries')
  return `${prefix}-${String(next).padStart(6, '0')}`
}

function insertLedgerEntry(
  db: Database.Database,
  params: {
    entryNo: string
    idempotencyKey: string
    factoryId: number
    entryDate: string
    entryType: LedgerEntryType
    bucket: LedgerBucket
    direction: LedgerDirection
    amountPaisa: number
    description: string
    sourceType: LedgerSourceType
    sourceId: number
    sourceRef: string
    purchaseId: number | null
    reversalOfEntryId?: number | null
    user: SessionUser
    createdAt: string
  }
): number {
  const res = db
    .prepare(
      `INSERT INTO factory_ledger_entries (
         entry_no, idempotency_key, factory_id, entry_date, entry_type,
         bucket, direction, amount_paisa, description, source_type,
         source_id, source_ref, purchase_id, reversal_of_entry_id,
         created_by_id, created_by_name, created_by_role, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.entryNo,
      params.idempotencyKey,
      params.factoryId,
      params.entryDate,
      params.entryType,
      params.bucket,
      params.direction,
      params.amountPaisa,
      params.description,
      params.sourceType,
      params.sourceId,
      params.sourceRef,
      params.purchaseId,
      params.reversalOfEntryId ?? null,
      params.user.userId,
      params.user.userName,
      params.user.userRole,
      params.createdAt
    )
  return Number(res.lastInsertRowid)
}

function insertReversalLedgerEntry(
  db: Database.Database,
  origEntryId: number,
  description: string,
  entryDate: string,
  user: SessionUser,
  now: string
): number {
  const orig = db
    .prepare(
      `SELECT id, factory_id, bucket, direction, amount_paisa, purchase_id, source_ref
       FROM factory_ledger_entries WHERE id = ?`
    )
    .get(origEntryId) as
    | {
        id: number
        factory_id: number
        bucket: LedgerBucket
        direction: LedgerDirection
        amount_paisa: number
        purchase_id: number | null
        source_ref: string
      }
    | undefined
  if (!orig) throw new Error(`Original ledger entry #${origEntryId} not found.`)

  const oppositeDir: LedgerDirection = orig.direction === 'debit' ? 'credit' : 'debit'
  return insertLedgerEntry(db, {
    entryNo: generateEntryNo(db, 'FL-REV'),
    idempotencyKey: `rev:${orig.id}`,
    factoryId: orig.factory_id,
    entryDate,
    entryType: 'reversal',
    bucket: orig.bucket,
    direction: oppositeDir,
    amountPaisa: orig.amount_paisa,
    description,
    sourceType: 'ledger_reversal',
    sourceId: orig.id,
    sourceRef: orig.source_ref,
    purchaseId: orig.purchase_id,
    reversalOfEntryId: orig.id,
    user,
    createdAt: now
  })
}

// ============================================================================
// Core Balance Queries (all integer paisa)
// ============================================================================

export function computeFactoryPayablePaisa(db: Database.Database, factoryId: number): number {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN bucket = 'payable' AND direction = 'credit' THEN amount_paisa ELSE 0 END), 0) -
         COALESCE(SUM(CASE WHEN bucket = 'payable' AND direction = 'debit'  THEN amount_paisa ELSE 0 END), 0) AS bal
       FROM factory_ledger_entries
       WHERE factory_id = ?`
    )
    .get(factoryId) as { bal: number }
  return row.bal
}

export function computeUnadjustedAdvancePaisa(db: Database.Database, factoryId: number): number {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN bucket = 'advance' AND direction = 'debit'  THEN amount_paisa ELSE 0 END), 0) -
         COALESCE(SUM(CASE WHEN bucket = 'advance' AND direction = 'credit' THEN amount_paisa ELSE 0 END), 0) AS bal
       FROM factory_ledger_entries
       WHERE factory_id = ?`
    )
    .get(factoryId) as { bal: number }
  return row.bal
}

export function computeGeneralUnallocatedPayablePoolPaisa(
  db: Database.Database,
  factoryId: number
): number {
  const openingNet = (
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_paisa ELSE 0 END), 0) -
           COALESCE(SUM(CASE WHEN direction = 'debit'  THEN amount_paisa ELSE 0 END), 0) AS net
         FROM factory_ledger_entries
         WHERE factory_id = ? AND bucket = 'payable'
           AND (
             entry_type = 'opening_payable' OR
             (entry_type = 'reversal' AND reversal_of_entry_id IN (
               SELECT id FROM factory_ledger_entries WHERE factory_id = ? AND entry_type = 'opening_payable'
             ))
           )`
      )
      .get(factoryId, factoryId) as { net: number }
  ).net

  const genPaymentsNet = (
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'posted'   THEN amount_paisa ELSE 0 END), 0) -
           COALESCE(SUM(CASE WHEN status = 'reversed' THEN amount_paisa ELSE 0 END), 0) AS net
         FROM factory_payment_allocations
         WHERE factory_id = ? AND allocation_kind = 'general_payable' AND status IN ('posted', 'reversed')`
      )
      .get(factoryId) as { net: number }
  ).net

  const genAdvAdjNet = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS net
         FROM factory_advance_adjustments
         WHERE factory_id = ? AND allocation_kind = 'general_payable' AND status = 'posted'`
      )
      .get(factoryId) as { net: number }
  ).net

  const genDeductionsNet = (
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_paisa), 0) AS net
         FROM factory_deductions
         WHERE factory_id = ? AND allocation_kind = 'general_payable' AND status = 'posted'`
      )
      .get(factoryId) as { net: number }
  ).net

  return openingNet - genPaymentsNet - genAdvAdjNet - genDeductionsNet
}

export function listPurchaseOutstandings(
  db: Database.Database,
  factoryId: number
): PurchaseOutstandingRow[] {
  requireOwnerRole('View Factory Purchase Outstandings')
  const purchases = db
    .prepare(
      `SELECT id, purchase_no, factory_id, purchase_date, status,
              total_ordered_pairs, total_received_pairs
       FROM purchases
       WHERE factory_id = ? AND status != 'draft'
       ORDER BY id DESC`
    )
    .all(factoryId) as Array<{
    id: number
    purchase_no: string
    factory_id: number
    purchase_date: string
    status: string
    total_ordered_pairs: number
    total_received_pairs: number
  }>

  const inwardStmt = db.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN direction = 'credit' THEN amount_paisa ELSE 0 END), 0) -
       COALESCE(SUM(CASE WHEN direction = 'debit'  THEN amount_paisa ELSE 0 END), 0) AS net
     FROM factory_ledger_entries
     WHERE purchase_id = ? AND bucket = 'payable'
       AND (
         entry_type = 'inward_payable' OR
         (entry_type = 'reversal' AND reversal_of_entry_id IN (
           SELECT id FROM factory_ledger_entries WHERE purchase_id = ? AND entry_type = 'inward_payable'
         ))
       )`
  )
  const payStmt = db.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'posted'   THEN amount_paisa ELSE 0 END), 0) -
       COALESCE(SUM(CASE WHEN status = 'reversed' THEN amount_paisa ELSE 0 END), 0) AS net
     FROM factory_payment_allocations
     WHERE purchase_id = ? AND allocation_kind = 'purchase' AND status IN ('posted', 'reversed')`
  )
  const adjStmt = db.prepare(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS net
     FROM factory_advance_adjustments
     WHERE target_purchase_id = ? AND allocation_kind = 'purchase' AND status = 'posted'`
  )
  const dedStmt = db.prepare(
    `SELECT COALESCE(SUM(amount_paisa), 0) AS net
     FROM factory_deductions
     WHERE target_purchase_id = ? AND allocation_kind = 'purchase' AND status = 'posted'`
  )

  return purchases.map((p) => {
    const inwardPayableNetPaisa = (inwardStmt.get(p.id, p.id) as { net: number }).net
    const allocatedPaymentsNetPaisa = (payStmt.get(p.id) as { net: number }).net
    const advanceAdjustmentsNetPaisa = (adjStmt.get(p.id) as { net: number }).net
    const deductionsNetPaisa = (dedStmt.get(p.id) as { net: number }).net
    return {
      purchaseId: p.id,
      purchaseNo: p.purchase_no,
      factoryId: p.factory_id,
      purchaseDate: p.purchase_date,
      status: p.status,
      orderedPairs: p.total_ordered_pairs,
      receivedPairs: p.total_received_pairs,
      inwardPayableNetPaisa,
      allocatedPaymentsNetPaisa,
      advanceAdjustmentsNetPaisa,
      deductionsNetPaisa,
      outstandingPayablePaisa:
        inwardPayableNetPaisa -
        allocatedPaymentsNetPaisa -
        advanceAdjustmentsNetPaisa -
        deductionsNetPaisa
    }
  })
}

export function getPurchaseOutstandingPaisa(db: Database.Database, purchaseId: number): number {
  const row = db
    .prepare('SELECT factory_id FROM purchases WHERE id = ?')
    .get(purchaseId) as { factory_id: number } | undefined
  if (!row) throw new Error(`Purchase #${purchaseId} not found.`)
  const found = listPurchaseOutstandings(db, row.factory_id).find(
    (p) => p.purchaseId === purchaseId
  )
  if (!found) throw new Error('Draft purchases cannot have payable balances.')
  return found.outstandingPayablePaisa
}

export function listAdvanceSources(db: Database.Database, factoryId: number): AdvanceSourceRow[] {
  requireOwnerRole('View Factory Advance Sources')
  const rows = db
    .prepare(
      `SELECT e.id AS ledger_entry_id, e.entry_type, e.entry_date, e.source_ref, e.amount_paisa,
              fp.id AS payment_id, ob.id AS opening_balance_id,
              EXISTS (SELECT 1 FROM factory_ledger_entries r WHERE r.reversal_of_entry_id = e.id) AS is_reversed
       FROM factory_ledger_entries e
       LEFT JOIN factory_payments fp ON fp.ledger_entry_id = e.id AND e.entry_type = 'advance_payment'
       LEFT JOIN factory_opening_balances ob ON ob.advance_ledger_entry_id = e.id AND e.entry_type = 'opening_advance'
       WHERE e.factory_id = ? AND e.bucket = 'advance' AND e.direction = 'debit'
         AND e.entry_type IN ('advance_payment', 'opening_advance')
       ORDER BY e.entry_date ASC, e.id ASC`
    )
    .all(factoryId) as Array<{
    ledger_entry_id: number
    entry_type: 'advance_payment' | 'opening_advance'
    entry_date: string
    source_ref: string
    amount_paisa: number
    payment_id: number | null
    opening_balance_id: number | null
    is_reversed: number
  }>

  const consumedStmt = db.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN entry_kind = 'consume'  THEN amount_paisa ELSE 0 END), 0) -
       COALESCE(SUM(CASE WHEN entry_kind = 'reversal' THEN amount_paisa ELSE 0 END), 0) AS net
     FROM factory_advance_allocations
     WHERE source_ledger_entry_id = ?`
  )

  return rows.map((r) => {
    const consumedNetPaisa = (consumedStmt.get(r.ledger_entry_id) as { net: number }).net
    const isReversed = r.is_reversed === 1
    return {
      sourceKind: r.entry_type,
      sourcePaymentId: r.payment_id,
      sourceOpeningBalanceId: r.opening_balance_id,
      sourceLedgerEntryId: r.ledger_entry_id,
      sourceRef: r.source_ref,
      entryDate: r.entry_date,
      originalAmountPaisa: r.amount_paisa,
      consumedNetPaisa,
      remainingAmountPaisa: isReversed ? 0 : r.amount_paisa - consumedNetPaisa,
      isReversed
    }
  })
}

export function getFactoryBalanceSummary(
  db: Database.Database,
  factoryId: number
): FactoryBalanceSummary {
  requireOwnerRole('View Factory Balance Summary')
  const f = db
    .prepare('SELECT id, code, name FROM factories WHERE id = ?')
    .get(factoryId) as { id: number; code: string; name: string } | undefined
  if (!f) throw new Error(`Factory #${factoryId} not found.`)

  const factoryPayablePaisa = computeFactoryPayablePaisa(db, factoryId)
  const unadjustedAdvancePaisa = computeUnadjustedAdvancePaisa(db, factoryId)
  const generalUnallocatedPayablePoolPaisa = computeGeneralUnallocatedPayablePoolPaisa(
    db,
    factoryId
  )
  const purchaseOutstandings = listPurchaseOutstandings(db, factoryId)
  const purchaseOutstandingTotalPaisa = purchaseOutstandings.reduce(
    (s, r) => s + r.outstandingPayablePaisa,
    0
  )

  const pendingDraftPaymentsPaisa = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM factory_payments WHERE factory_id = ? AND status = 'draft'"
      )
      .get(factoryId) as { s: number }
  ).s

  const pendingChequesPayablePaisa = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM factory_cheques WHERE factory_id = ? AND status = 'issued_pending' AND payment_kind = 'payable_settlement'"
      )
      .get(factoryId) as { s: number }
  ).s

  const pendingChequesAdvancePaisa = (
    db
      .prepare(
        "SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM factory_cheques WHERE factory_id = ? AND status = 'issued_pending' AND payment_kind = 'advance'"
      )
      .get(factoryId) as { s: number }
  ).s

  const backfilledInwardTotalPaisa = (
    db
      .prepare(
        "SELECT COALESCE(SUM(computed_amount_paisa), 0) AS s FROM factory_inward_ledger_links WHERE factory_id = ? AND origin = 'migration_v5_backfill'"
      )
      .get(factoryId) as { s: number }
  ).s

  return {
    factoryId: f.id,
    factoryCode: f.code,
    factoryName: f.name,
    factoryPayablePaisa,
    unadjustedAdvancePaisa,
    netPositionPaisa: factoryPayablePaisa - unadjustedAdvancePaisa,
    generalUnallocatedPayablePoolPaisa,
    pendingDraftPaymentsPaisa,
    pendingChequesPayablePaisa,
    pendingChequesAdvancePaisa,
    purchaseOutstandingTotalPaisa,
    backfilledInwardTotalPaisa
  }
}

// ============================================================================
// Live Inward Batch Payable Hook (called inside receiveInwardBatch transaction)
// ============================================================================

export function postInwardBatchPayable(
  db: Database.Database,
  batchId: number,
  user: SessionUser,
  origin: 'live_inward' | 'migration_v5_backfill' = 'live_inward'
): number {
  const existing = db
    .prepare('SELECT ledger_entry_id FROM factory_inward_ledger_links WHERE inward_batch_id = ?')
    .get(batchId) as { ledger_entry_id: number } | undefined
  if (existing) {
    throw new Error(`Inward batch #${batchId} is already posted to the factory ledger.`)
  }

  const verified = computeVerifiedInwardAmountPaisa(db, batchId)
  const now = new Date().toISOString()
  const entryNo = generateEntryNo(db, 'FL-INW')
  const ledgerEntryId = insertLedgerEntry(db, {
    entryNo,
    idempotencyKey: `inward:${verified.batchId}`,
    factoryId: verified.factoryId,
    entryDate: verified.receivingDate,
    entryType: 'inward_payable',
    bucket: 'payable',
    direction: 'credit',
    amountPaisa: verified.totalAmountPaisa,
    description: `Goods inward ${verified.batchNo} (${verified.purchaseNo}, ${verified.totalReceivedPairs} pairs)`,
    sourceType: 'inward_batch',
    sourceId: verified.batchId,
    sourceRef: verified.batchNo,
    purchaseId: verified.purchaseId,
    user,
    createdAt: now
  })

  db.prepare(
    `INSERT INTO factory_inward_ledger_links (
       inward_batch_id, purchase_id, factory_id, ledger_entry_id,
       computed_amount_paisa, origin, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    verified.batchId,
    verified.purchaseId,
    verified.factoryId,
    ledgerEntryId,
    verified.totalAmountPaisa,
    origin,
    now
  )

  return ledgerEntryId
}

// ============================================================================
// Active Financial Dependency Query (Conservative Inward Reversal Guard)
// ============================================================================

export interface ActivePurchaseDependency {
  id: number
  docNo: string
  amountPaisa: number
  depType: 'active_payment_allocation' | 'active_advance_adjustment' | 'active_deduction'
}

export function getActivePurchaseDependencies(
  db: Database.Database,
  purchaseId: number
): ActivePurchaseDependency[] {
  const rows = db
    .prepare(
      `SELECT a.id, fp.payment_no AS doc_no, a.amount_paisa, 'active_payment_allocation' AS dep_type
       FROM factory_payment_allocations a
       INNER JOIN factory_payments fp ON fp.id = a.payment_id
       WHERE a.purchase_id = ?
         AND a.allocation_kind = 'purchase'
         AND a.status = 'posted'
         AND NOT EXISTS (
           SELECT 1 FROM factory_payment_allocations rev
           WHERE rev.status = 'reversed'
             AND rev.reversal_of_allocation_id = a.id
             AND rev.payment_id = a.payment_id
             AND rev.factory_id = a.factory_id
             AND rev.allocation_kind = a.allocation_kind
             AND rev.purchase_id = a.purchase_id
             AND rev.amount_paisa = a.amount_paisa
             AND rev.reversal_ledger_entry_id = fp.reversal_ledger_entry_id
             AND fp.status = 'reversed'
         )
       UNION ALL
       SELECT adj.id, adj.adjustment_no AS doc_no, adj.amount_paisa, 'active_advance_adjustment' AS dep_type
       FROM factory_advance_adjustments adj
       WHERE adj.target_purchase_id = ? AND adj.status = 'posted'
       UNION ALL
       SELECT d.id, d.deduction_no AS doc_no, d.amount_paisa, 'active_deduction' AS dep_type
       FROM factory_deductions d
       WHERE d.target_purchase_id = ? AND d.status = 'posted'`
    )
    .all(purchaseId, purchaseId, purchaseId) as Array<{
    id: number
    doc_no: string
    amount_paisa: number
    dep_type: ActivePurchaseDependency['depType']
  }>

  return rows.map((r) => ({
    id: r.id,
    docNo: r.doc_no,
    amountPaisa: r.amount_paisa,
    depType: r.dep_type
  }))
}

export function listInwardLedgerLinks(
  db: Database.Database,
  factoryId?: number
): InwardBatchLedgerLinkRecord[] {
  requireOwnerRole('View Factory Inward Ledger Links')
  const where = factoryId ? 'WHERE l.factory_id = ?' : ''
  const params = factoryId ? [factoryId] : []
  const rows = db
    .prepare(
      `SELECT l.id, l.inward_batch_id, b.batch_no, l.purchase_id, p.purchase_no,
              l.factory_id, f.name AS factory_name, loc.name AS location_name,
              b.receiving_date, b.total_received_pairs, l.computed_amount_paisa,
              l.origin, l.ledger_entry_id, r.reversal_no, r.created_at AS reversed_at,
              r.reason AS reversal_reason
       FROM factory_inward_ledger_links l
       INNER JOIN inward_batches b ON b.id = l.inward_batch_id
       INNER JOIN purchases p ON p.id = l.purchase_id
       INNER JOIN factories f ON f.id = l.factory_id
       INNER JOIN stock_locations loc ON loc.id = b.location_id
       LEFT JOIN factory_inward_batch_reversals r ON r.inward_batch_id = l.inward_batch_id
       ${where}
       ORDER BY l.id DESC`
    )
    .all(...params) as Array<{
    id: number
    inward_batch_id: number
    batch_no: string
    purchase_id: number
    purchase_no: string
    factory_id: number
    factory_name: string
    location_name: string
    receiving_date: string
    total_received_pairs: number
    computed_amount_paisa: number
    origin: 'live_inward' | 'migration_v5_backfill'
    ledger_entry_id: number
    reversal_no: string | null
    reversed_at: string | null
    reversal_reason: string | null
  }>

  return rows.map((r) => ({
    id: r.id,
    inwardBatchId: r.inward_batch_id,
    batchNo: r.batch_no,
    purchaseId: r.purchase_id,
    purchaseNo: r.purchase_no,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    locationName: r.location_name,
    receivingDate: r.receiving_date,
    totalReceivedPairs: r.total_received_pairs,
    computedAmountPaisa: r.computed_amount_paisa,
    origin: r.origin,
    ledgerEntryId: r.ledger_entry_id,
    reversalNo: r.reversal_no,
    reversedAt: r.reversed_at,
    reversalReason: r.reversal_reason
  }))
}

export function reverseInwardBatch(
  db: Database.Database,
  rawInput: unknown
): { reversalId: number; reversalNo: string; stockTxId: number; ledgerEntryId: number } {
  const user = requireOwnerRole('Reverse Inward Batch')
  const input = ReverseInwardBatchInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const link = db
      .prepare(
        `SELECT id, inward_batch_id, purchase_id, factory_id, ledger_entry_id, computed_amount_paisa
         FROM factory_inward_ledger_links WHERE inward_batch_id = ?`
      )
      .get(input.inwardBatchId) as
      | {
          id: number
          inward_batch_id: number
          purchase_id: number
          factory_id: number
          ledger_entry_id: number
          computed_amount_paisa: number
        }
      | undefined
    if (!link) throw new Error(`Inward batch #${input.inwardBatchId} has no ledger link.`)

    const alreadyReversed = db
      .prepare('SELECT reversal_no FROM factory_inward_batch_reversals WHERE inward_batch_id = ?')
      .get(input.inwardBatchId) as { reversal_no: string } | undefined
    if (alreadyReversed) {
      throw new Error(
        `Inward batch #${input.inwardBatchId} was already reversed (${alreadyReversed.reversal_no}).`
      )
    }

    // 1. Conservative financial dependency check on parent purchase
    const deps = getActivePurchaseDependencies(db, link.purchase_id)
    if (deps.length > 0) {
      const list = deps
        .map((d) => `${d.docNo} (${d.depType}: PKR ${(d.amountPaisa / 100).toFixed(2)})`)
        .join(', ')
      throw new Error(
        `Cannot reverse inward batch: purchase has active financial dependencies. Reverse these first: ${list}`
      )
    }

    // 2. Independent recomputation verification
    const verified = computeVerifiedInwardAmountPaisa(db, link.inward_batch_id)
    if (verified.totalAmountPaisa !== link.computed_amount_paisa) {
      throw new Error(
        `Integrity failure: inward batch "${verified.batchNo}" recomputed payable (${verified.totalAmountPaisa}) does not match ledger link (${link.computed_amount_paisa}).`
      )
    }

    // 3. Aggregate original quantities by (design_id, color_id, size) — supports dual-packing lines
    const aggMap = new Map<string, { designId: number; colorId: number; size: number; qty: number }>()
    for (const line of verified.lines) {
      for (const sz of line.sizes) {
        if (sz.receivedPairs <= 0) continue
        const key = `${line.designId}:${line.colorId}:${sz.size}`
        const cur = aggMap.get(key)
        if (cur) cur.qty += sz.receivedPairs
        else
          aggMap.set(key, {
            designId: line.designId,
            colorId: line.colorId,
            size: sz.size,
            qty: sz.receivedPairs
          })
      }
    }

    // 4. Verify sufficient stock at original batch location
    const balStmt = db.prepare(
      `SELECT quantity_pairs FROM stock_balances
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )
    for (const agg of aggMap.values()) {
      const balRow = balStmt.get(agg.designId, agg.colorId, verified.locationId, agg.size) as
        | { quantity_pairs: number }
        | undefined
      const avail = balRow?.quantity_pairs ?? 0
      if (avail < agg.qty) {
        throw new Error(
          `Insufficient stock to reverse batch "${verified.batchNo}": design #${agg.designId}, color #${agg.colorId}, size ${agg.size} has ${avail} pair(s) at location #${verified.locationId}, need ${agg.qty}.`
        )
      }
    }

    const now = new Date().toISOString()
    const today = now.slice(0, 10)

    // 5. Insert stock_transactions header ('factory_purchase_inward_reversal')
    const stRes = db
      .prepare(
        `INSERT INTO stock_transactions (
           reference_no, movement_type, transaction_date, source_location_id,
           destination_location_id, reason, notes, user_id, user_name, user_role, created_at
         ) VALUES (?, 'factory_purchase_inward_reversal', ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.reversalNo,
        today,
        verified.locationId,
        input.reason,
        `Reversal of inward batch ${verified.batchNo} (${verified.purchaseNo})`,
        user.userId,
        user.userName,
        user.userRole,
        now
      )
    const stockTxId = Number(stRes.lastInsertRowid)

    // 6. Insert exact aggregated negative stock lines & decrement stock_balances
    const insStockLine = db.prepare(
      `INSERT INTO stock_transaction_lines (
         transaction_id, design_id, color_id, location_id, size,
         delta_pairs, packing_type_ref, packet_count_ref, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
    )
    const decBal = db.prepare(
      `UPDATE stock_balances
       SET quantity_pairs = quantity_pairs - ?, updated_at = ?
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )
    for (const agg of aggMap.values()) {
      insStockLine.run(
        stockTxId,
        agg.designId,
        agg.colorId,
        verified.locationId,
        agg.size,
        -agg.qty,
        now
      )
      const info = decBal.run(agg.qty, now, agg.designId, agg.colorId, verified.locationId, agg.size)
      if (info.changes !== 1) {
        throw new Error(`Failed to decrement stock balance for design #${agg.designId} size ${agg.size}.`)
      }
    }

    // 7. Insert exact payable reversal ledger entry
    const revLedgerEntryId = insertReversalLedgerEntry(
      db,
      link.ledger_entry_id,
      `Inward batch reversal ${input.reversalNo} for ${verified.batchNo}: ${input.reason}`,
      today,
      user,
      now
    )

    // 8. Insert immutable inward batch reversal record (trigger verifies 1:1 composite stock lines!)
    const revRes = db
      .prepare(
        `INSERT INTO factory_inward_batch_reversals (
           reversal_no, idempotency_key, inward_batch_id, inward_link_id,
           purchase_id, factory_id, location_id, reversal_stock_tx_id,
           reversal_ledger_entry_id, reversed_pairs, reversed_amount_paisa,
           reason, authorized_by_id, authorized_by_name, authorized_by_role, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.reversalNo,
        input.idempotencyKey,
        verified.batchId,
        link.id,
        verified.purchaseId,
        verified.factoryId,
        verified.locationId,
        stockTxId,
        revLedgerEntryId,
        verified.totalReceivedPairs,
        verified.totalAmountPaisa,
        input.reason,
        user.userId,
        user.userName,
        user.userRole,
        now
      )
    const reversalId = Number(revRes.lastInsertRowid)

    // 9. Recompute purchase received quantities strictly from confirmed non-reversed batches
    recomputePurchaseReceivedQuantities(db, verified.purchaseId, now)

    return {
      reversalId,
      reversalNo: input.reversalNo,
      stockTxId,
      ledgerEntryId: revLedgerEntryId
    }
  })

  return tx.immediate()
}

export function recomputePurchaseReceivedQuantities(
  db: Database.Database,
  purchaseId: number,
  now = new Date().toISOString()
): void {
  db.prepare(
    `UPDATE purchase_line_size_quantities
     SET received_pairs = COALESCE((
       SELECT SUM(bsq.received_pairs)
       FROM inward_batch_lines bl
       INNER JOIN inward_batches b ON b.id = bl.batch_id
       INNER JOIN inward_batch_size_quantities bsq ON bsq.batch_line_id = bl.id
       WHERE bl.purchase_line_id = purchase_line_size_quantities.purchase_line_id
         AND bsq.size = purchase_line_size_quantities.size
         AND b.status = 'confirmed'
         AND NOT EXISTS (SELECT 1 FROM factory_inward_batch_reversals r WHERE r.inward_batch_id = b.id)
     ), 0)
     WHERE purchase_line_id IN (SELECT id FROM purchase_lines WHERE purchase_id = ?)`
  ).run(purchaseId)

  db.prepare(
    `UPDATE purchase_lines
     SET received_pairs = COALESCE((
       SELECT SUM(received_pairs) FROM purchase_line_size_quantities
       WHERE purchase_line_id = purchase_lines.id
     ), 0)
     WHERE purchase_id = ?`
  ).run(purchaseId)

  const szBounds = db
    .prepare(
      `SELECT sq.size, sq.ordered_pairs, sq.received_pairs, pl.id AS line_id
       FROM purchase_line_size_quantities sq
       INNER JOIN purchase_lines pl ON pl.id = sq.purchase_line_id
       WHERE pl.purchase_id = ?`
    )
    .all(purchaseId) as Array<{
    size: number
    ordered_pairs: number
    received_pairs: number
    line_id: number
  }>
  for (const r of szBounds) {
    if (r.received_pairs < 0 || r.received_pairs > r.ordered_pairs) {
      throw new Error(
        `Purchase recomputation out of bounds on line #${r.line_id} size ${r.size}: received=${r.received_pairs}, ordered=${r.ordered_pairs}.`
      )
    }
  }

  db.prepare(
    `UPDATE purchases
     SET total_received_pairs = COALESCE((SELECT SUM(received_pairs) FROM purchase_lines WHERE purchase_id = ?), 0),
         status = CASE
           WHEN COALESCE((SELECT SUM(received_pairs) FROM purchase_lines WHERE purchase_id = ?), 0) = 0 THEN 'confirmed'
           WHEN COALESCE((SELECT SUM(received_pairs) FROM purchase_lines WHERE purchase_id = ?), 0) < total_ordered_pairs THEN 'partially_received'
           ELSE 'fully_received'
         END,
         updated_at = ?
     WHERE id = ?`
  ).run(purchaseId, purchaseId, purchaseId, now, purchaseId)
}

// ============================================================================
// Opening Balances (Append-Only Correction Chain)
// ============================================================================

export function listOpeningBalances(
  db: Database.Database,
  factoryId?: number
): FactoryOpeningBalanceRecord[] {
  requireOwnerRole('View Factory Opening Balances')
  const where = factoryId ? 'WHERE ob.factory_id = ?' : ''
  const params = factoryId ? [factoryId] : []
  const rows = db
    .prepare(
      `SELECT ob.*, f.name AS factory_name
       FROM factory_opening_balances ob
       INNER JOIN factories f ON f.id = ob.factory_id
       ${where}
       ORDER BY ob.id DESC`
    )
    .all(...params) as Array<{
    id: number
    factory_id: number
    factory_name: string
    effective_date: string
    opening_payable_paisa: number
    opening_advance_paisa: number
    notes: string
    status: 'active' | 'reversed'
    supersedes_opening_id: number | null
    payable_ledger_entry_id: number | null
    advance_ledger_entry_id: number | null
    authorized_by_name: string
    reversed_by_name: string | null
    reversed_at: string | null
    reversal_reason: string | null
    created_at: string
  }>

  return rows.map((r) => ({
    id: r.id,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    effectiveDate: r.effective_date,
    openingPayablePaisa: r.opening_payable_paisa,
    openingAdvancePaisa: r.opening_advance_paisa,
    notes: r.notes,
    status: r.status,
    supersedesOpeningId: r.supersedes_opening_id,
    payableLedgerEntryId: r.payable_ledger_entry_id,
    advanceLedgerEntryId: r.advance_ledger_entry_id,
    authorizedByName: r.authorized_by_name,
    reversedByName: r.reversed_by_name,
    reversedAt: r.reversed_at,
    reversalReason: r.reversal_reason,
    createdAt: r.created_at
  }))
}

export function setOpeningBalance(
  db: Database.Database,
  rawInput: unknown
): FactoryOpeningBalanceRecord {
  const user = requireOwnerRole('Set Factory Opening Balance')
  const input = OpeningBalanceInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const earliest = db
      .prepare(
        "SELECT MIN(receiving_date) AS min_date FROM inward_batches WHERE factory_id = ? AND status = 'confirmed'"
      )
      .get(input.factoryId) as { min_date: string | null }
    if (earliest.min_date && input.effectiveDate >= earliest.min_date) {
      throw new Error(
        `Opening balance effective date (${input.effectiveDate}) must be strictly before earliest inward batch date (${earliest.min_date}) to prevent double counting.`
      )
    }

    const active = db
      .prepare("SELECT id FROM factory_opening_balances WHERE factory_id = ? AND status = 'active'")
      .get(input.factoryId) as { id: number } | undefined
    if (active) {
      throw new Error(
        'An active opening balance already exists for this factory. Reverse it before creating a corrected replacement.'
      )
    }

    const obId = reserveNextId(db, 'factory_opening_balances')
    const now = new Date().toISOString()
    let payableEntryId: number | null = null
    let advanceEntryId: number | null = null

    if (input.openingPayablePaisa > 0) {
      payableEntryId = insertLedgerEntry(db, {
        entryNo: generateEntryNo(db, 'FL-OBP'),
        idempotencyKey: `ob:pay:${obId}`,
        factoryId: input.factoryId,
        entryDate: input.effectiveDate,
        entryType: 'opening_payable',
        bucket: 'payable',
        direction: 'credit',
        amountPaisa: input.openingPayablePaisa,
        description: `Opening factory payable balance (OB-${obId})`,
        sourceType: 'opening_balance',
        sourceId: obId,
        sourceRef: `OB-${obId}`,
        purchaseId: null,
        user,
        createdAt: now
      })
    }

    if (input.openingAdvancePaisa > 0) {
      advanceEntryId = insertLedgerEntry(db, {
        entryNo: generateEntryNo(db, 'FL-OBA'),
        idempotencyKey: `ob:adv:${obId}`,
        factoryId: input.factoryId,
        entryDate: input.effectiveDate,
        entryType: 'opening_advance',
        bucket: 'advance',
        direction: 'debit',
        amountPaisa: input.openingAdvancePaisa,
        description: `Opening unadjusted advance balance (OB-${obId})`,
        sourceType: 'opening_balance',
        sourceId: obId,
        sourceRef: `OB-${obId}`,
        purchaseId: null,
        user,
        createdAt: now
      })
    }

    db.prepare(
      `INSERT INTO factory_opening_balances (
         id, factory_id, effective_date, opening_payable_paisa, opening_advance_paisa,
         notes, status, supersedes_opening_id, payable_ledger_entry_id,
         advance_ledger_entry_id, authorized_by_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
    ).run(
      obId,
      input.factoryId,
      input.effectiveDate,
      input.openingPayablePaisa,
      input.openingAdvancePaisa,
      input.notes,
      input.supersedesOpeningId,
      payableEntryId,
      advanceEntryId,
      user.userName,
      now
    )

    return obId
  })

  const createdId = tx.immediate()
  return listOpeningBalances(db, input.factoryId).find((o) => o.id === createdId)!
}

export function reverseOpeningBalance(
  db: Database.Database,
  rawInput: unknown
): FactoryOpeningBalanceRecord {
  const user = requireOwnerRole('Reverse Opening Balance')
  const input = ReverseOpeningBalanceInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const ob = db
      .prepare('SELECT * FROM factory_opening_balances WHERE id = ?')
      .get(input.openingBalanceId) as
      | {
          id: number
          factory_id: number
          opening_payable_paisa: number
          opening_advance_paisa: number
          status: 'active' | 'reversed'
          payable_ledger_entry_id: number | null
          advance_ledger_entry_id: number | null
        }
      | undefined
    if (!ob) throw new Error('Opening balance record not found.')
    if (ob.status !== 'active') throw new Error('Opening balance is already reversed.')

    if (ob.payable_ledger_entry_id && ob.opening_payable_paisa > 0) {
      const genPool = computeGeneralUnallocatedPayablePoolPaisa(db, ob.factory_id)
      if (genPool < ob.opening_payable_paisa) {
        throw new Error(
          `Cannot reverse opening payable (PKR ${(ob.opening_payable_paisa / 100).toFixed(2)}): General Unallocated Payable Pool only has PKR ${(genPool / 100).toFixed(2)}. Reverse dependent general payable payments/adjustments/deductions first.`
        )
      }
    }

    if (ob.advance_ledger_entry_id && ob.opening_advance_paisa > 0) {
      const consumed = (
        db
          .prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN entry_kind = 'consume'  THEN amount_paisa ELSE 0 END), 0) -
               COALESCE(SUM(CASE WHEN entry_kind = 'reversal' THEN amount_paisa ELSE 0 END), 0) AS net
             FROM factory_advance_allocations WHERE source_ledger_entry_id = ?`
          )
          .get(ob.advance_ledger_entry_id) as { net: number }
      ).net
      if (consumed > 0) {
        throw new Error(
          `Cannot reverse opening advance: PKR ${(consumed / 100).toFixed(2)} is still consumed by active advance adjustments. Reverse those adjustments first.`
        )
      }
    }

    const now = new Date().toISOString()
    const today = now.slice(0, 10)

    if (ob.payable_ledger_entry_id) {
      insertReversalLedgerEntry(
        db,
        ob.payable_ledger_entry_id,
        `Reversal of opening payable OB-${ob.id}: ${input.reason}`,
        today,
        user,
        now
      )
    }
    if (ob.advance_ledger_entry_id) {
      insertReversalLedgerEntry(
        db,
        ob.advance_ledger_entry_id,
        `Reversal of opening advance OB-${ob.id}: ${input.reason}`,
        today,
        user,
        now
      )
    }

    db.prepare(
      `UPDATE factory_opening_balances
       SET status = 'reversed', reversed_by_name = ?, reversed_at = ?, reversal_reason = ?
       WHERE id = ?`
    ).run(user.userName, now, input.reason, ob.id)

    return ob.factory_id
  })

  const factoryId = tx.immediate()
  return listOpeningBalances(db, factoryId).find((o) => o.id === input.openingBalanceId)!
}

// ============================================================================
// Payments, Allocations, Cheques & Reversals
// ============================================================================

function hydratePaymentAllocations(
  db: Database.Database,
  paymentId: number
): FactoryPaymentAllocationRecord[] {
  const rows = db
    .prepare(
      `SELECT a.*, p.purchase_no
       FROM factory_payment_allocations a
       LEFT JOIN purchases p ON p.id = a.purchase_id
       WHERE a.payment_id = ? ORDER BY a.id ASC`
    )
    .all(paymentId) as Array<{
    id: number
    payment_id: number
    factory_id: number
    allocation_kind: 'purchase' | 'general_payable'
    purchase_id: number | null
    purchase_no: string | null
    amount_paisa: number
    status: 'draft' | 'posted' | 'reversed'
    ledger_entry_id: number | null
    reversal_of_allocation_id: number | null
    reversal_ledger_entry_id: number | null
    created_by_name: string
    created_at: string
  }>
  return rows.map((r) => ({
    id: r.id,
    paymentId: r.payment_id,
    factoryId: r.factory_id,
    allocationKind: r.allocation_kind,
    purchaseId: r.purchase_id,
    purchaseNo: r.purchase_no,
    amountPaisa: r.amount_paisa,
    status: r.status,
    ledgerEntryId: r.ledger_entry_id,
    reversalOfAllocationId: r.reversal_of_allocation_id,
    reversalLedgerEntryId: r.reversal_ledger_entry_id,
    createdByName: r.created_by_name,
    createdAt: r.created_at
  }))
}

function hydrateChequeForPayment(
  db: Database.Database,
  paymentId: number
): FactoryChequeRecord | null {
  const r = db
    .prepare(
      `SELECT c.*, fp.payment_no, f.name AS factory_name
       FROM factory_cheques c
       INNER JOIN factory_payments fp ON fp.id = c.payment_id
       INNER JOIN factories f ON f.id = c.factory_id
       WHERE c.payment_id = ?`
    )
    .get(paymentId) as
    | {
        id: number
        payment_id: number
        payment_no: string
        factory_id: number
        factory_name: string
        payment_kind: 'payable_settlement' | 'advance'
        cheque_no: string
        bank_name: string
        branch_name: string
        issue_date: string
        due_date: string
        amount_paisa: number
        status: 'issued_pending' | 'cleared' | 'bounced' | 'cancelled'
        cleared_date: string | null
        status_reason: string
        updated_by_name: string
        updated_at: string
      }
    | undefined
  if (!r) return null

  const events = db
    .prepare('SELECT * FROM factory_cheque_events WHERE cheque_id = ? ORDER BY id ASC')
    .all(r.id) as Array<{
    id: number
    cheque_id: number
    from_status: string | null
    to_status: string
    event_date: string
    reason: string
    actor_name: string
    actor_role: string
    created_at: string
  }>

  return {
    id: r.id,
    paymentId: r.payment_id,
    paymentNo: r.payment_no,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    paymentKind: r.payment_kind,
    chequeNo: r.cheque_no,
    bankName: r.bank_name,
    branchName: r.branch_name,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    amountPaisa: r.amount_paisa,
    status: r.status,
    clearedDate: r.cleared_date,
    statusReason: r.status_reason,
    updatedByName: r.updated_by_name,
    updatedAt: r.updated_at,
    events: events.map((ev) => ({
      id: ev.id,
      chequeId: ev.cheque_id,
      fromStatus: ev.from_status,
      toStatus: ev.to_status,
      eventDate: ev.event_date,
      reason: ev.reason,
      actorName: ev.actor_name,
      actorRole: ev.actor_role,
      createdAt: ev.created_at
    }))
  }
}

export function listPayments(db: Database.Database, factoryId?: number): FactoryPaymentRecord[] {
  requireOwnerRole('View Factory Payments')
  const where = factoryId ? 'WHERE fp.factory_id = ?' : ''
  const params = factoryId ? [factoryId] : []
  const rows = db
    .prepare(
      `SELECT fp.*, f.name AS factory_name
       FROM factory_payments fp
       INNER JOIN factories f ON f.id = fp.factory_id
       ${where}
       ORDER BY fp.id DESC`
    )
    .all(...params) as Array<{
    id: number
    payment_no: string
    factory_id: number
    factory_name: string
    payment_kind: 'payable_settlement' | 'advance'
    method: 'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'cheque'
    payment_date: string
    amount_paisa: number
    reference_no: string
    account_label: string
    notes: string
    split_group_id: string | null
    status: FactoryPaymentRecord['status']
    ledger_entry_id: number | null
    reversal_ledger_entry_id: number | null
    entered_by_name: string
    approved_by_name: string | null
    approved_at: string | null
    reversed_by_name: string | null
    reversed_at: string | null
    reversal_reason: string | null
    created_at: string
  }>

  return rows.map((r) => ({
    id: r.id,
    paymentNo: r.payment_no,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    paymentKind: r.payment_kind,
    method: r.method,
    paymentDate: r.payment_date,
    amountPaisa: r.amount_paisa,
    referenceNo: r.reference_no,
    accountLabel: r.account_label,
    notes: r.notes,
    splitGroupId: r.split_group_id,
    status: r.status,
    ledgerEntryId: r.ledger_entry_id,
    reversalLedgerEntryId: r.reversal_ledger_entry_id,
    enteredByName: r.entered_by_name,
    approvedByName: r.approved_by_name,
    approvedAt: r.approved_at,
    reversedByName: r.reversed_by_name,
    reversedAt: r.reversed_at,
    reversalReason: r.reversal_reason,
    createdAt: r.created_at,
    allocations: hydratePaymentAllocations(db, r.id),
    cheque: hydrateChequeForPayment(db, r.id)
  }))
}

export function listCheques(db: Database.Database, factoryId?: number): FactoryChequeRecord[] {
  requireOwnerRole('View Factory Cheques')
  const payments = listPayments(db, factoryId)
  return payments.map((p) => p.cheque).filter((c): c is FactoryChequeRecord => c !== null)
}

export function createPaymentDraft(
  db: Database.Database,
  rawInput: unknown
): FactoryPaymentRecord {
  const user = requireOwnerRole('Create Factory Payment Draft')
  const input = SavePaymentDraftInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const factory = db
      .prepare('SELECT id FROM factories WHERE id = ?')
      .get(input.factoryId)
    if (!factory) throw new Error('Selected factory does not exist.')

    const now = new Date().toISOString()
    const res = db
      .prepare(
        `INSERT INTO factory_payments (
           payment_no, idempotency_key, factory_id, payment_kind, method, payment_date,
           amount_paisa, reference_no, account_label, notes, split_group_id, status,
           entered_by_id, entered_by_name, entered_by_role, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`
      )
      .run(
        input.paymentNo,
        input.idempotencyKey,
        input.factoryId,
        input.paymentKind,
        input.method,
        input.paymentDate,
        input.amountPaisa,
        input.referenceNo,
        input.accountLabel,
        input.notes,
        input.splitGroupId,
        user.userId,
        user.userName,
        user.userRole,
        now,
        now
      )
    const paymentId = Number(res.lastInsertRowid)

    if (input.paymentKind === 'payable_settlement' && input.allocations.length > 0) {
      const insAlloc = db.prepare(
        `INSERT INTO factory_payment_allocations (
           payment_id, factory_id, allocation_kind, purchase_id, amount_paisa,
           status, ledger_entry_id, reversal_of_allocation_id, reversal_ledger_entry_id,
           created_by_name, created_at
         ) VALUES (?, ?, ?, ?, ?, 'draft', NULL, NULL, NULL, ?, ?)`
      )
      for (const alloc of input.allocations) {
        insAlloc.run(
          paymentId,
          input.factoryId,
          alloc.allocationKind,
          alloc.purchaseId,
          alloc.amountPaisa,
          user.userName,
          now
        )
      }
    }

    return paymentId
  })

  const id = tx.immediate()
  return listPayments(db, input.factoryId).find((p) => p.id === id)!
}

export function createSplitPaymentDraft(
  db: Database.Database,
  rawInput: unknown
): { splitGroupId: string; payablePayment: FactoryPaymentRecord; advancePayment: FactoryPaymentRecord } {
  requireOwnerRole('Create Split Factory Payment Draft')
  const input = SplitPaymentDraftInputSchema.parse(rawInput)
  const splitGroupId = `SPLIT-${randomUUID().slice(0, 12)}`

  const tx = db.transaction(() => {
    const payablePayment = createPaymentDraft(db, {
      paymentNo: input.payablePaymentNo,
      idempotencyKey: `${input.idempotencyKeyBase}:payable`,
      factoryId: input.factoryId,
      paymentKind: 'payable_settlement',
      method: input.method,
      paymentDate: input.paymentDate,
      amountPaisa: input.payableAmountPaisa,
      referenceNo: input.referenceNo,
      accountLabel: input.accountLabel,
      notes: input.notes,
      splitGroupId,
      allocations: input.payableAllocations
    })

    const advancePayment = createPaymentDraft(db, {
      paymentNo: input.advancePaymentNo,
      idempotencyKey: `${input.idempotencyKeyBase}:advance`,
      factoryId: input.factoryId,
      paymentKind: 'advance',
      method: input.method,
      paymentDate: input.paymentDate,
      amountPaisa: input.advanceAmountPaisa,
      referenceNo: input.referenceNo,
      accountLabel: input.accountLabel,
      notes: `${input.notes ? input.notes + ' | ' : ''}Explicit advance split (${splitGroupId})`,
      splitGroupId,
      allocations: []
    })

    return { splitGroupId, payablePayment, advancePayment }
  })

  return tx.immediate()
}

export function cancelDraftPayment(db: Database.Database, paymentId: number): FactoryPaymentRecord {
  requireOwnerRole('Cancel Draft Factory Payment')
  const tx = db.transaction(() => {
    const p = db
      .prepare('SELECT id, factory_id, status FROM factory_payments WHERE id = ?')
      .get(paymentId) as { id: number; factory_id: number; status: string } | undefined
    if (!p) throw new Error('Payment not found.')
    if (p.status !== 'draft') throw new Error('Only draft payments may be cancelled directly.')
    const now = new Date().toISOString()
    db.prepare("UPDATE factory_payments SET status = 'cancelled', updated_at = ? WHERE id = ?").run(
      now,
      paymentId
    )
    return p.factory_id
  })
  const fid = tx.immediate()
  return listPayments(db, fid).find((p) => p.id === paymentId)!
}

function finalizeDraftPaymentAllocations(
  db: Database.Database,
  paymentId: number,
  factoryId: number,
  paymentAmountPaisa: number,
  user: SessionUser,
  now: string
): void {
  const existing = db
    .prepare(
      "SELECT id, allocation_kind, purchase_id, amount_paisa FROM factory_payment_allocations WHERE payment_id = ? AND status = 'draft'"
    )
    .all(paymentId) as Array<{
    id: number
    allocation_kind: 'purchase' | 'general_payable'
    purchase_id: number | null
    amount_paisa: number
  }>

  const assignedSum = existing.reduce((s, a) => s + a.amount_paisa, 0)
  if (assignedSum > paymentAmountPaisa) {
    throw new Error('Draft allocations exceed payment amount.')
  }

  const remainder = paymentAmountPaisa - assignedSum
  if (remainder > 0) {
    const existingGen = existing.find((a) => a.allocation_kind === 'general_payable')
    if (existingGen) {
      db.prepare(
        'UPDATE factory_payment_allocations SET amount_paisa = amount_paisa + ? WHERE id = ?'
      ).run(remainder, existingGen.id)
    } else {
      db.prepare(
        `INSERT INTO factory_payment_allocations (
           payment_id, factory_id, allocation_kind, purchase_id, amount_paisa,
           status, ledger_entry_id, reversal_of_allocation_id, reversal_ledger_entry_id,
           created_by_name, created_at
         ) VALUES (?, ?, 'general_payable', NULL, ?, 'draft', NULL, NULL, NULL, ?, ?)`
      ).run(paymentId, factoryId, remainder, user.userName, now)
    }
  }
}

function validatePayableAllocationsAgainstPools(
  db: Database.Database,
  paymentId: number,
  factoryId: number,
  paymentAmountPaisa: number
): void {
  const totalPayable = computeFactoryPayablePaisa(db, factoryId)
  if (paymentAmountPaisa > totalPayable) {
    throw new Error(
      `Payment PKR ${(paymentAmountPaisa / 100).toFixed(2)} exceeds available Factory Payable PKR ${(totalPayable / 100).toFixed(2)}. Use an explicit split payment (Payable + Advance).`
    )
  }

  const allocs = db
    .prepare(
      "SELECT allocation_kind, purchase_id, amount_paisa FROM factory_payment_allocations WHERE payment_id = ? AND status = 'draft'"
    )
    .all(paymentId) as Array<{
    allocation_kind: 'purchase' | 'general_payable'
    purchase_id: number | null
    amount_paisa: number
  }>

  const sum = allocs.reduce((s, a) => s + a.amount_paisa, 0)
  if (sum !== paymentAmountPaisa) {
    throw new Error(
      `Allocation total (${sum} paisa) must equal payment amount (${paymentAmountPaisa} paisa).`
    )
  }

  for (const a of allocs) {
    if (a.allocation_kind === 'purchase' && a.purchase_id) {
      const avail = getPurchaseOutstandingPaisa(db, a.purchase_id)
      if (a.amount_paisa > avail) {
        throw new Error(
          `Allocation PKR ${(a.amount_paisa / 100).toFixed(2)} exceeds Purchase #${a.purchase_id} outstanding PKR ${(avail / 100).toFixed(2)}.`
        )
      }
    } else {
      const genPool = computeGeneralUnallocatedPayablePoolPaisa(db, factoryId)
      if (a.amount_paisa > genPool) {
        throw new Error(
          `General payable allocation PKR ${(a.amount_paisa / 100).toFixed(2)} exceeds General Unallocated Payable Pool PKR ${(genPool / 100).toFixed(2)}.`
        )
      }
    }
  }
}

export function approveAndPostPayment(
  db: Database.Database,
  paymentId: number
): FactoryPaymentRecord {
  const user = requireOwnerRole('Approve & Post Factory Payment')

  const tx = db.transaction(() => {
    const p = db
      .prepare('SELECT * FROM factory_payments WHERE id = ?')
      .get(paymentId) as
      | {
          id: number
          payment_no: string
          factory_id: number
          payment_kind: 'payable_settlement' | 'advance'
          method: 'cash' | 'bank_transfer' | 'jazzcash' | 'easypaisa' | 'cheque'
          payment_date: string
          amount_paisa: number
          status: string
        }
      | undefined
    if (!p) throw new Error('Payment not found.')
    if (p.status !== 'draft') throw new Error(`Only draft payments can be posted (current: ${p.status}).`)
    if (p.method === 'cheque') {
      throw new Error('Cheque payments must be issued to pending_clearance first, then cleared.')
    }

    const now = new Date().toISOString()

    if (p.payment_kind === 'payable_settlement') {
      finalizeDraftPaymentAllocations(db, p.id, p.factory_id, p.amount_paisa, user, now)
      validatePayableAllocationsAgainstPools(db, p.id, p.factory_id, p.amount_paisa)
    }

    const entryId = insertLedgerEntry(db, {
      entryNo: generateEntryNo(db, p.payment_kind === 'advance' ? 'FL-ADV' : 'FL-PAY'),
      idempotencyKey: `pay:${p.id}`,
      factoryId: p.factory_id,
      entryDate: p.payment_date,
      entryType: p.payment_kind === 'advance' ? 'advance_payment' : 'payment_payable',
      bucket: p.payment_kind === 'advance' ? 'advance' : 'payable',
      direction: 'debit',
      amountPaisa: p.amount_paisa,
      description: `${p.payment_kind === 'advance' ? 'Advance payment' : 'Payment'} ${p.payment_no} (${p.method})`,
      sourceType: 'factory_payment',
      sourceId: p.id,
      sourceRef: p.payment_no,
      purchaseId: null,
      user,
      createdAt: now
    })

    db.prepare(
      `UPDATE factory_payments
       SET status = 'posted', ledger_entry_id = ?, approved_by_id = ?, approved_by_name = ?,
           approved_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(entryId, user.userId, user.userName, now, now, p.id)

    if (p.payment_kind === 'payable_settlement') {
      db.prepare(
        `UPDATE factory_payment_allocations
         SET status = 'posted', ledger_entry_id = ?
         WHERE payment_id = ? AND status = 'draft'`
      ).run(entryId, p.id)
    }

    return p.factory_id
  })

  const fid = tx.immediate()
  return listPayments(db, fid).find((p) => p.id === paymentId)!
}

export function issueCheque(db: Database.Database, rawInput: unknown): FactoryPaymentRecord {
  const user = requireOwnerRole('Issue Factory Cheque')
  const input = IssueChequeInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const p = db
      .prepare('SELECT * FROM factory_payments WHERE id = ?')
      .get(input.paymentId) as
      | {
          id: number
          factory_id: number
          payment_kind: 'payable_settlement' | 'advance'
          method: string
          amount_paisa: number
          status: string
        }
      | undefined
    if (!p) throw new Error('Payment not found.')
    if (p.method !== 'cheque') throw new Error('Selected payment is not a cheque payment.')
    if (p.status !== 'draft') throw new Error('Only draft cheque payments can be issued.')

    const now = new Date().toISOString()

    if (p.payment_kind === 'payable_settlement') {
      finalizeDraftPaymentAllocations(db, p.id, p.factory_id, p.amount_paisa, user, now)
    }

    db.prepare(
      `UPDATE factory_payments
       SET status = 'pending_clearance', approved_by_id = ?, approved_by_name = ?,
           approved_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(user.userId, user.userName, now, now, p.id)

    const chqRes = db
      .prepare(
        `INSERT INTO factory_cheques (
           payment_id, factory_id, payment_kind, cheque_no, bank_name, branch_name,
           issue_date, due_date, amount_paisa, status, cleared_date, status_reason,
           updated_by_name, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'issued_pending', NULL, '', ?, ?)`
      )
      .run(
        p.id,
        p.factory_id,
        p.payment_kind,
        input.chequeNo,
        input.bankName,
        input.branchName,
        input.issueDate,
        input.dueDate,
        p.amount_paisa,
        user.userName,
        now
      )
    const chequeId = Number(chqRes.lastInsertRowid)

    db.prepare(
      `INSERT INTO factory_cheque_events (
         cheque_id, from_status, to_status, event_date, reason, actor_name, actor_role, created_at
       ) VALUES (?, NULL, 'issued_pending', ?, 'Cheque issued pending bank clearance', ?, ?, ?)`
    ).run(chequeId, input.issueDate, user.userName, user.userRole, now)

    return p.factory_id
  })

  const fid = tx.immediate()
  return listPayments(db, fid).find((p) => p.id === input.paymentId)!
}

export function transitionCheque(
  db: Database.Database,
  rawInput: unknown
): FactoryPaymentRecord {
  const user = requireOwnerRole('Update Cheque Status')
  const input = TransitionChequeInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const c = db
      .prepare('SELECT * FROM factory_cheques WHERE id = ?')
      .get(input.chequeId) as
      | {
          id: number
          payment_id: number
          factory_id: number
          payment_kind: 'payable_settlement' | 'advance'
          cheque_no: string
          bank_name: string
          amount_paisa: number
          status: string
        }
      | undefined
    if (!c) throw new Error('Cheque record not found.')
    if (c.status !== 'issued_pending') {
      throw new Error(`Cheque is already in terminal status "${c.status}".`)
    }

    const p = db
      .prepare('SELECT payment_no, status FROM factory_payments WHERE id = ?')
      .get(c.payment_id) as { payment_no: string; status: string }
    if (p.status !== 'pending_clearance') {
      throw new Error(`Parent payment status is "${p.status}", expected "pending_clearance".`)
    }

    const now = new Date().toISOString()

    if (input.toStatus === 'cleared') {
      if (c.payment_kind === 'payable_settlement') {
        validatePayableAllocationsAgainstPools(db, c.payment_id, c.factory_id, c.amount_paisa)
      }

      const entryId = insertLedgerEntry(db, {
        entryNo: generateEntryNo(db, c.payment_kind === 'advance' ? 'FL-CHQA' : 'FL-CHQP'),
        idempotencyKey: `pay:${c.payment_id}`,
        factoryId: c.factory_id,
        entryDate: input.eventDate,
        entryType: c.payment_kind === 'advance' ? 'advance_payment' : 'payment_payable',
        bucket: c.payment_kind === 'advance' ? 'advance' : 'payable',
        direction: 'debit',
        amountPaisa: c.amount_paisa,
        description: `Cheque cleared: ${c.bank_name} #${c.cheque_no} (${p.payment_no})`,
        sourceType: 'factory_payment',
        sourceId: c.payment_id,
        sourceRef: p.payment_no,
        purchaseId: null,
        user,
        createdAt: now
      })

      db.prepare(
        `UPDATE factory_payments
         SET status = 'posted', ledger_entry_id = ?, updated_at = ?
         WHERE id = ?`
      ).run(entryId, now, c.payment_id)

      if (c.payment_kind === 'payable_settlement') {
        db.prepare(
          `UPDATE factory_payment_allocations
           SET status = 'posted', ledger_entry_id = ?
           WHERE payment_id = ? AND status = 'draft'`
        ).run(entryId, c.payment_id)
      }

      db.prepare(
        `UPDATE factory_cheques
         SET status = 'cleared', cleared_date = ?, status_reason = ?, updated_by_name = ?, updated_at = ?
         WHERE id = ?`
      ).run(input.eventDate, input.reason || 'Bank clearance confirmed', user.userName, now, c.id)
    } else {
      db.prepare('UPDATE factory_payments SET status = ?, updated_at = ? WHERE id = ?').run(
        input.toStatus,
        now,
        c.payment_id
      )
      db.prepare(
        `UPDATE factory_cheques
         SET status = ?, status_reason = ?, updated_by_name = ?, updated_at = ?
         WHERE id = ?`
      ).run(input.toStatus, input.reason, user.userName, now, c.id)
    }

    db.prepare(
      `INSERT INTO factory_cheque_events (
         cheque_id, from_status, to_status, event_date, reason, actor_name, actor_role, created_at
       ) VALUES (?, 'issued_pending', ?, ?, ?, ?, ?, ?)`
    ).run(c.id, input.toStatus, input.eventDate, input.reason, user.userName, user.userRole, now)

    return { factoryId: c.factory_id, paymentId: c.payment_id }
  })

  const res = tx.immediate()
  return listPayments(db, res.factoryId).find((p) => p.id === res.paymentId)!
}

export function reversePayment(
  db: Database.Database,
  rawInput: unknown
): FactoryPaymentRecord {
  const user = requireOwnerRole('Reverse Factory Payment')
  const input = ReversePaymentInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const p = db
      .prepare('SELECT * FROM factory_payments WHERE id = ?')
      .get(input.paymentId) as
      | {
          id: number
          payment_no: string
          factory_id: number
          payment_kind: 'payable_settlement' | 'advance'
          method: string
          amount_paisa: number
          status: string
          ledger_entry_id: number | null
        }
      | undefined
    if (!p) throw new Error('Payment not found.')
    if (p.status !== 'posted' || !p.ledger_entry_id) {
      throw new Error(`Only posted payments can be reversed (current: ${p.status}).`)
    }

    if (p.payment_kind === 'advance') {
      const consumed = (
        db
          .prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN entry_kind = 'consume'  THEN amount_paisa ELSE 0 END), 0) -
               COALESCE(SUM(CASE WHEN entry_kind = 'reversal' THEN amount_paisa ELSE 0 END), 0) AS net
             FROM factory_advance_allocations WHERE source_ledger_entry_id = ?`
          )
          .get(p.ledger_entry_id) as { net: number }
      ).net
      if (consumed > 0) {
        const deps = db
          .prepare(
            `SELECT DISTINCT adj.adjustment_no
             FROM factory_advance_allocations a
             INNER JOIN factory_advance_adjustments adj ON adj.id = a.adjustment_id
             WHERE a.source_ledger_entry_id = ? AND a.entry_kind = 'consume' AND adj.status = 'posted'`
          )
          .all(p.ledger_entry_id) as Array<{ adjustment_no: string }>
        throw new Error(
          `Cannot reverse advance payment "${p.payment_no}": PKR ${(consumed / 100).toFixed(2)} is still consumed by active adjustments (${deps.map((d) => d.adjustment_no).join(', ')}). Reverse those adjustments first.`
        )
      }
    }

    let origPostedAllocs: Array<{
      id: number
      factory_id: number
      allocation_kind: 'purchase' | 'general_payable'
      purchase_id: number | null
      amount_paisa: number
    }> = []

    if (p.payment_kind === 'payable_settlement') {
      const draftCnt = (
        db
          .prepare(
            "SELECT COUNT(*) AS c FROM factory_payment_allocations WHERE payment_id = ? AND status = 'draft'"
          )
          .get(p.id) as { c: number }
      ).c
      if (draftCnt > 0) {
        throw new Error('Integrity failure: posted payment still has draft allocations.')
      }

      origPostedAllocs = db
        .prepare(
          `SELECT id, factory_id, allocation_kind, purchase_id, amount_paisa
           FROM factory_payment_allocations
           WHERE payment_id = ? AND status = 'posted'
           ORDER BY id ASC`
        )
        .all(p.id) as typeof origPostedAllocs

      const origSum = origPostedAllocs.reduce((s, a) => s + a.amount_paisa, 0)
      if (origSum !== p.amount_paisa) {
        throw new Error(
          `Integrity failure: posted allocation sum (${origSum}) does not equal payment amount (${p.amount_paisa}).`
        )
      }
    }

    const now = new Date().toISOString()
    const today = now.slice(0, 10)

    const revEntryId = insertReversalLedgerEntry(
      db,
      p.ledger_entry_id,
      `Reversal of payment ${p.payment_no}: ${input.reason}`,
      today,
      user,
      now
    )

    db.prepare(
      `UPDATE factory_payments
       SET status = 'reversed', reversal_ledger_entry_id = ?, reversed_by_name = ?,
           reversed_at = ?, reversal_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(revEntryId, user.userName, now, input.reason, now, p.id)

    if (p.payment_kind === 'payable_settlement') {
      const insRevAlloc = db.prepare(
        `INSERT INTO factory_payment_allocations (
           payment_id, factory_id, allocation_kind, purchase_id, amount_paisa,
           status, ledger_entry_id, reversal_of_allocation_id, reversal_ledger_entry_id,
           created_by_name, created_at
         ) VALUES (?, ?, ?, ?, ?, 'reversed', NULL, ?, ?, ?, ?)`
      )
      let revSum = 0
      for (const a of origPostedAllocs) {
        insRevAlloc.run(
          p.id,
          a.factory_id,
          a.allocation_kind,
          a.purchase_id,
          a.amount_paisa,
          a.id,
          revEntryId,
          user.userName,
          now
        )
        revSum += a.amount_paisa
      }
      if (revSum !== p.amount_paisa) {
        throw new Error('Reversal allocation sum mismatch.')
      }
    }

    if (p.method === 'cheque') {
      const chq = db
        .prepare('SELECT id FROM factory_cheques WHERE payment_id = ?')
        .get(p.id) as { id: number } | undefined
      if (chq) {
        db.prepare(
          `INSERT INTO factory_cheque_events (
             cheque_id, from_status, to_status, event_date, reason, actor_name, actor_role, created_at
           ) VALUES (?, 'cleared', 'reversed', ?, ?, ?, ?, ?)`
        ).run(chq.id, today, input.reason, user.userName, user.userRole, now)
      }
    }

    return p.factory_id
  })

  const fid = tx.immediate()
  return listPayments(db, fid).find((p) => p.id === input.paymentId)!
}

// ============================================================================
// Advance Adjustments (Source-Level Traceability)
// ============================================================================

export function listAdvanceAdjustments(
  db: Database.Database,
  factoryId?: number
): FactoryAdvanceAdjustmentRecord[] {
  requireOwnerRole('View Factory Advance Adjustments')
  const where = factoryId ? 'WHERE a.factory_id = ?' : ''
  const params = factoryId ? [factoryId] : []
  const rows = db
    .prepare(
      `SELECT a.*, f.name AS factory_name, p.purchase_no AS target_purchase_no
       FROM factory_advance_adjustments a
       INNER JOIN factories f ON f.id = a.factory_id
       LEFT JOIN purchases p ON p.id = a.target_purchase_id
       ${where}
       ORDER BY a.id DESC`
    )
    .all(...params) as Array<{
    id: number
    adjustment_no: string
    factory_id: number
    factory_name: string
    adjustment_date: string
    allocation_kind: 'purchase' | 'general_payable'
    target_purchase_id: number | null
    target_purchase_no: string | null
    amount_paisa: number
    notes: string
    status: 'posted' | 'reversed'
    payable_ledger_entry_id: number
    advance_ledger_entry_id: number
    reversal_payable_entry_id: number | null
    reversal_advance_entry_id: number | null
    created_by_name: string
    reversed_by_name: string | null
    reversed_at: string | null
    reversal_reason: string | null
    created_at: string
  }>

  const allocStmt = db.prepare(
    'SELECT * FROM factory_advance_allocations WHERE adjustment_id = ? ORDER BY id ASC'
  )

  return rows.map((r) => {
    const allocs = allocStmt.all(r.id) as Array<{
      id: number
      adjustment_id: number
      source_kind: 'advance_payment' | 'opening_advance'
      source_payment_id: number | null
      source_opening_balance_id: number | null
      source_ledger_entry_id: number
      amount_paisa: number
      entry_kind: 'consume' | 'reversal'
      reversal_of_alloc_id: number | null
      reversal_ledger_entry_id: number | null
      created_at: string
    }>
    return {
      id: r.id,
      adjustmentNo: r.adjustment_no,
      factoryId: r.factory_id,
      factoryName: r.factory_name,
      adjustmentDate: r.adjustment_date,
      allocationKind: r.allocation_kind,
      targetPurchaseId: r.target_purchase_id,
      targetPurchaseNo: r.target_purchase_no,
      amountPaisa: r.amount_paisa,
      notes: r.notes,
      status: r.status,
      payableLedgerEntryId: r.payable_ledger_entry_id,
      advanceLedgerEntryId: r.advance_ledger_entry_id,
      reversalPayableEntryId: r.reversal_payable_entry_id,
      reversalAdvanceEntryId: r.reversal_advance_entry_id,
      createdByName: r.created_by_name,
      reversedByName: r.reversed_by_name,
      reversedAt: r.reversed_at,
      reversalReason: r.reversal_reason,
      createdAt: r.created_at,
      allocations: allocs.map((a): FactoryAdvanceAllocationRecord => ({
        id: a.id,
        adjustmentId: a.adjustment_id,
        sourceKind: a.source_kind,
        sourcePaymentId: a.source_payment_id,
        sourceOpeningBalanceId: a.source_opening_balance_id,
        sourceLedgerEntryId: a.source_ledger_entry_id,
        amountPaisa: a.amount_paisa,
        entryKind: a.entry_kind,
        reversalOfAllocId: a.reversal_of_alloc_id,
        reversalLedgerEntryId: a.reversal_ledger_entry_id,
        createdAt: a.created_at
      }))
    }
  })
}

export function postAdvanceAdjustment(
  db: Database.Database,
  rawInput: unknown
): FactoryAdvanceAdjustmentRecord {
  const user = requireOwnerRole('Post Advance Adjustment')
  const input = PostAdvanceAdjustmentInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    if (input.allocationKind === 'purchase' && input.targetPurchaseId) {
      const avail = getPurchaseOutstandingPaisa(db, input.targetPurchaseId)
      if (input.amountPaisa > avail) {
        throw new Error(
          `Adjustment PKR ${(input.amountPaisa / 100).toFixed(2)} exceeds Purchase #${input.targetPurchaseId} outstanding PKR ${(avail / 100).toFixed(2)}.`
        )
      }
    } else {
      const genPool = computeGeneralUnallocatedPayablePoolPaisa(db, input.factoryId)
      if (input.amountPaisa > genPool) {
        throw new Error(
          `General advance adjustment PKR ${(input.amountPaisa / 100).toFixed(2)} exceeds General Unallocated Payable Pool PKR ${(genPool / 100).toFixed(2)}.`
        )
      }
    }

    const sources = listAdvanceSources(db, input.factoryId)
    const sourceMap = new Map(sources.map((s) => [s.sourceLedgerEntryId, s]))
    const seen = new Set<number>()
    let sum = 0
    for (const s of input.sources) {
      if (seen.has(s.sourceLedgerEntryId)) {
        throw new Error(`Duplicate advance source ledger entry #${s.sourceLedgerEntryId}.`)
      }
      seen.add(s.sourceLedgerEntryId)
      const availSrc = sourceMap.get(s.sourceLedgerEntryId)
      if (!availSrc || availSrc.isReversed) {
        throw new Error(`Advance source #${s.sourceLedgerEntryId} is invalid or reversed.`)
      }
      if (s.amountPaisa > availSrc.remainingAmountPaisa) {
        throw new Error(
          `Advance source ${availSrc.sourceRef} has only PKR ${(availSrc.remainingAmountPaisa / 100).toFixed(2)} remaining; cannot consume PKR ${(s.amountPaisa / 100).toFixed(2)}.`
        )
      }
      sum += s.amountPaisa
    }
    if (sum !== input.amountPaisa) {
      throw new Error('Advance source consumption total must equal adjustment amount.')
    }

    const adjId = reserveNextId(db, 'factory_advance_adjustments')
    const now = new Date().toISOString()

    const payEntryId = insertLedgerEntry(db, {
      entryNo: generateEntryNo(db, 'FL-ADJP'),
      idempotencyKey: `adj:pay:${adjId}`,
      factoryId: input.factoryId,
      entryDate: input.adjustmentDate,
      entryType: 'advance_adjustment',
      bucket: 'payable',
      direction: 'debit',
      amountPaisa: input.amountPaisa,
      description: `Advance adjustment ${input.adjustmentNo} (payable reduction)`,
      sourceType: 'advance_adjustment',
      sourceId: adjId,
      sourceRef: input.adjustmentNo,
      purchaseId: input.targetPurchaseId,
      user,
      createdAt: now
    })

    const advEntryId = insertLedgerEntry(db, {
      entryNo: generateEntryNo(db, 'FL-ADJA'),
      idempotencyKey: `adj:adv:${adjId}`,
      factoryId: input.factoryId,
      entryDate: input.adjustmentDate,
      entryType: 'advance_adjustment',
      bucket: 'advance',
      direction: 'credit',
      amountPaisa: input.amountPaisa,
      description: `Advance adjustment ${input.adjustmentNo} (advance consumed)`,
      sourceType: 'advance_adjustment',
      sourceId: adjId,
      sourceRef: input.adjustmentNo,
      purchaseId: null,
      user,
      createdAt: now
    })

    db.prepare(
      `INSERT INTO factory_advance_adjustments (
         id, adjustment_no, idempotency_key, factory_id, adjustment_date,
         allocation_kind, target_purchase_id, amount_paisa, notes, status,
         payable_ledger_entry_id, advance_ledger_entry_id, created_by_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?)`
    ).run(
      adjId,
      input.adjustmentNo,
      input.idempotencyKey,
      input.factoryId,
      input.adjustmentDate,
      input.allocationKind,
      input.targetPurchaseId,
      input.amountPaisa,
      input.notes,
      payEntryId,
      advEntryId,
      user.userName,
      now
    )

    const insAlloc = db.prepare(
      `INSERT INTO factory_advance_allocations (
         adjustment_id, factory_id, source_kind, source_payment_id, source_opening_balance_id,
         source_ledger_entry_id, amount_paisa, entry_kind, reversal_of_alloc_id,
         reversal_ledger_entry_id, created_by_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'consume', NULL, NULL, ?, ?)`
    )
    for (const s of input.sources) {
      insAlloc.run(
        adjId,
        input.factoryId,
        s.sourceKind,
        s.sourcePaymentId,
        s.sourceOpeningBalanceId,
        s.sourceLedgerEntryId,
        s.amountPaisa,
        user.userName,
        now
      )
    }

    return adjId
  })

  const id = tx.immediate()
  return listAdvanceAdjustments(db, input.factoryId).find((a) => a.id === id)!
}

export function reverseAdvanceAdjustment(
  db: Database.Database,
  rawInput: unknown
): FactoryAdvanceAdjustmentRecord {
  const user = requireOwnerRole('Reverse Advance Adjustment')
  const input = ReverseAdvanceAdjustmentInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const adj = db
      .prepare('SELECT * FROM factory_advance_adjustments WHERE id = ?')
      .get(input.adjustmentId) as
      | {
          id: number
          adjustment_no: string
          factory_id: number
          amount_paisa: number
          status: string
          payable_ledger_entry_id: number
          advance_ledger_entry_id: number
        }
      | undefined
    if (!adj) throw new Error('Advance adjustment not found.')
    if (adj.status !== 'posted') throw new Error('Advance adjustment is already reversed.')

    const consumes = db
      .prepare(
        "SELECT * FROM factory_advance_allocations WHERE adjustment_id = ? AND entry_kind = 'consume' ORDER BY id ASC"
      )
      .all(adj.id) as Array<{
      id: number
      factory_id: number
      source_kind: 'advance_payment' | 'opening_advance'
      source_payment_id: number | null
      source_opening_balance_id: number | null
      source_ledger_entry_id: number
      amount_paisa: number
    }>

    const consumeSum = consumes.reduce((s, c) => s + c.amount_paisa, 0)
    if (consumeSum !== adj.amount_paisa) {
      throw new Error('Integrity failure: advance consume allocation sum mismatch.')
    }

    const now = new Date().toISOString()
    const today = now.slice(0, 10)

    const revPayEntryId = insertReversalLedgerEntry(
      db,
      adj.payable_ledger_entry_id,
      `Reversal of advance adjustment ${adj.adjustment_no} (payable restored): ${input.reason}`,
      today,
      user,
      now
    )
    const revAdvEntryId = insertReversalLedgerEntry(
      db,
      adj.advance_ledger_entry_id,
      `Reversal of advance adjustment ${adj.adjustment_no} (advance restored): ${input.reason}`,
      today,
      user,
      now
    )

    db.prepare(
      `UPDATE factory_advance_adjustments
       SET status = 'reversed', reversal_payable_entry_id = ?, reversal_advance_entry_id = ?,
           reversed_by_name = ?, reversed_at = ?, reversal_reason = ?
       WHERE id = ?`
    ).run(revPayEntryId, revAdvEntryId, user.userName, now, input.reason, adj.id)

    const insRev = db.prepare(
      `INSERT INTO factory_advance_allocations (
         adjustment_id, factory_id, source_kind, source_payment_id, source_opening_balance_id,
         source_ledger_entry_id, amount_paisa, entry_kind, reversal_of_alloc_id,
         reversal_ledger_entry_id, created_by_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'reversal', ?, ?, ?, ?)`
    )
    for (const c of consumes) {
      insRev.run(
        adj.id,
        c.factory_id,
        c.source_kind,
        c.source_payment_id,
        c.source_opening_balance_id,
        c.source_ledger_entry_id,
        c.amount_paisa,
        c.id,
        revAdvEntryId,
        user.userName,
        now
      )
    }

    return adj.factory_id
  })

  const fid = tx.immediate()
  return listAdvanceAdjustments(db, fid).find((a) => a.id === input.adjustmentId)!
}

// ============================================================================
// Deductions (Non-Cash — Separate from Payments)
// ============================================================================

export function listDeductions(
  db: Database.Database,
  factoryId?: number
): FactoryDeductionRecord[] {
  requireOwnerRole('View Factory Deductions')
  const where = factoryId ? 'WHERE d.factory_id = ?' : ''
  const params = factoryId ? [factoryId] : []
  const rows = db
    .prepare(
      `SELECT d.*, f.name AS factory_name, p.purchase_no AS target_purchase_no
       FROM factory_deductions d
       INNER JOIN factories f ON f.id = d.factory_id
       LEFT JOIN purchases p ON p.id = d.target_purchase_id
       ${where}
       ORDER BY d.id DESC`
    )
    .all(...params) as Array<{
    id: number
    deduction_no: string
    factory_id: number
    factory_name: string
    deduction_date: string
    allocation_kind: 'purchase' | 'general_payable'
    target_purchase_id: number | null
    target_purchase_no: string | null
    amount_paisa: number
    reason: string
    supporting_ref_type: string
    supporting_ref_id: number | null
    supporting_ref_no: string
    notes: string
    status: FactoryDeductionRecord['status']
    ledger_entry_id: number | null
    reversal_ledger_entry_id: number | null
    entered_by_name: string
    approved_by_name: string | null
    approved_at: string | null
    reversed_by_name: string | null
    reversed_at: string | null
    reversal_reason: string | null
    created_at: string
  }>

  return rows.map((r) => ({
    id: r.id,
    deductionNo: r.deduction_no,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    deductionDate: r.deduction_date,
    allocationKind: r.allocation_kind,
    targetPurchaseId: r.target_purchase_id,
    targetPurchaseNo: r.target_purchase_no,
    amountPaisa: r.amount_paisa,
    reason: r.reason,
    supportingRefType: r.supporting_ref_type,
    supportingRefId: r.supporting_ref_id,
    supportingRefNo: r.supporting_ref_no,
    notes: r.notes,
    status: r.status,
    ledgerEntryId: r.ledger_entry_id,
    reversalLedgerEntryId: r.reversal_ledger_entry_id,
    enteredByName: r.entered_by_name,
    approvedByName: r.approved_by_name,
    approvedAt: r.approved_at,
    reversedByName: r.reversed_by_name,
    reversedAt: r.reversed_at,
    reversalReason: r.reversal_reason,
    createdAt: r.created_at
  }))
}

export function createDeductionDraft(
  db: Database.Database,
  rawInput: unknown
): FactoryDeductionRecord {
  const user = requireOwnerRole('Create Factory Deduction Draft')
  const input = SaveDeductionDraftInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const res = db
    .prepare(
      `INSERT INTO factory_deductions (
         deduction_no, idempotency_key, factory_id, deduction_date, allocation_kind,
         target_purchase_id, amount_paisa, reason, supporting_ref_type, supporting_ref_id,
         supporting_ref_no, notes, status, entered_by_name, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
    )
    .run(
      input.deductionNo,
      input.idempotencyKey,
      input.factoryId,
      input.deductionDate,
      input.allocationKind,
      input.targetPurchaseId,
      input.amountPaisa,
      input.reason,
      input.supportingRefType,
      input.supportingRefId,
      input.supportingRefNo,
      input.notes,
      user.userName,
      now,
      now
    )
  return listDeductions(db, input.factoryId).find((d) => d.id === Number(res.lastInsertRowid))!
}

export function cancelDraftDeduction(
  db: Database.Database,
  deductionId: number
): FactoryDeductionRecord {
  requireOwnerRole('Cancel Draft Factory Deduction')
  const tx = db.transaction(() => {
    const d = db
      .prepare('SELECT id, factory_id, status FROM factory_deductions WHERE id = ?')
      .get(deductionId) as { id: number; factory_id: number; status: string } | undefined
    if (!d) throw new Error('Deduction not found.')
    if (d.status !== 'draft') throw new Error('Only draft deductions may be cancelled.')
    db.prepare("UPDATE factory_deductions SET status = 'cancelled', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      deductionId
    )
    return d.factory_id
  })
  const fid = tx.immediate()
  return listDeductions(db, fid).find((d) => d.id === deductionId)!
}

export function approveAndPostDeduction(
  db: Database.Database,
  deductionId: number
): FactoryDeductionRecord {
  const user = requireOwnerRole('Approve & Post Factory Deduction')

  const tx = db.transaction(() => {
    const d = db
      .prepare('SELECT * FROM factory_deductions WHERE id = ?')
      .get(deductionId) as
      | {
          id: number
          deduction_no: string
          factory_id: number
          deduction_date: string
          allocation_kind: 'purchase' | 'general_payable'
          target_purchase_id: number | null
          amount_paisa: number
          reason: string
          status: string
        }
      | undefined
    if (!d) throw new Error('Deduction not found.')
    if (d.status !== 'draft') throw new Error('Only draft deductions can be posted.')

    if (d.allocation_kind === 'purchase' && d.target_purchase_id) {
      const avail = getPurchaseOutstandingPaisa(db, d.target_purchase_id)
      if (d.amount_paisa > avail) {
        throw new Error(
          `Deduction PKR ${(d.amount_paisa / 100).toFixed(2)} exceeds Purchase #${d.target_purchase_id} outstanding PKR ${(avail / 100).toFixed(2)}.`
        )
      }
    } else {
      const genPool = computeGeneralUnallocatedPayablePoolPaisa(db, d.factory_id)
      if (d.amount_paisa > genPool) {
        throw new Error(
          `General deduction PKR ${(d.amount_paisa / 100).toFixed(2)} exceeds General Unallocated Payable Pool PKR ${(genPool / 100).toFixed(2)}.`
        )
      }
    }

    const now = new Date().toISOString()
    const entryId = insertLedgerEntry(db, {
      entryNo: generateEntryNo(db, 'FL-DED'),
      idempotencyKey: `ded:${d.id}`,
      factoryId: d.factory_id,
      entryDate: d.deduction_date,
      entryType: 'deduction',
      bucket: 'payable',
      direction: 'debit',
      amountPaisa: d.amount_paisa,
      description: `Deduction ${d.deduction_no}: ${d.reason}`,
      sourceType: 'factory_deduction',
      sourceId: d.id,
      sourceRef: d.deduction_no,
      purchaseId: d.target_purchase_id,
      user,
      createdAt: now
    })

    db.prepare(
      `UPDATE factory_deductions
       SET status = 'posted', ledger_entry_id = ?, approved_by_name = ?, approved_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(entryId, user.userName, now, now, d.id)

    return d.factory_id
  })

  const fid = tx.immediate()
  return listDeductions(db, fid).find((d) => d.id === deductionId)!
}

export function reverseDeduction(
  db: Database.Database,
  rawInput: unknown
): FactoryDeductionRecord {
  const user = requireOwnerRole('Reverse Factory Deduction')
  const input = ReverseDeductionInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const d = db
      .prepare('SELECT * FROM factory_deductions WHERE id = ?')
      .get(input.deductionId) as
      | {
          id: number
          deduction_no: string
          factory_id: number
          status: string
          ledger_entry_id: number | null
        }
      | undefined
    if (!d) throw new Error('Deduction not found.')
    if (d.status !== 'posted' || !d.ledger_entry_id) {
      throw new Error('Only posted deductions can be reversed.')
    }

    const now = new Date().toISOString()
    const revEntryId = insertReversalLedgerEntry(
      db,
      d.ledger_entry_id,
      `Reversal of deduction ${d.deduction_no}: ${input.reason}`,
      now.slice(0, 10),
      user,
      now
    )

    db.prepare(
      `UPDATE factory_deductions
       SET status = 'reversed', reversal_ledger_entry_id = ?, reversed_by_name = ?,
           reversed_at = ?, reversal_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(revEntryId, user.userName, now, input.reason, now, d.id)

    return d.factory_id
  })

  const fid = tx.immediate()
  return listDeductions(db, fid).find((d) => d.id === input.deductionId)!
}

// ============================================================================
// Factory Statement Builder
// ============================================================================

export function getFactoryStatement(
  db: Database.Database,
  rawFilter: Partial<FactoryStatementFilter>
): FactoryStatementResult {
  requireOwnerRole('View Factory Ledger Statement')
  const filter = FactoryStatementFilterSchema.parse(rawFilter)
  const factory = db
    .prepare('SELECT id, code, name, phone, contact_person FROM factories WHERE id = ?')
    .get(filter.factoryId) as
    | { id: number; code: string; name: string; phone: string; contact_person: string }
    | undefined
  if (!factory) throw new Error(`Factory #${filter.factoryId} not found.`)

  let openingPayablePaisa = 0
  let openingAdvancePaisa = 0
  if (filter.dateFrom) {
    const op = db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN bucket = 'payable' AND direction = 'credit' THEN amount_paisa ELSE 0 END), 0) -
           COALESCE(SUM(CASE WHEN bucket = 'payable' AND direction = 'debit'  THEN amount_paisa ELSE 0 END), 0) AS pay_bal,
           COALESCE(SUM(CASE WHEN bucket = 'advance' AND direction = 'debit'  THEN amount_paisa ELSE 0 END), 0) -
           COALESCE(SUM(CASE WHEN bucket = 'advance' AND direction = 'credit' THEN amount_paisa ELSE 0 END), 0) AS adv_bal
         FROM factory_ledger_entries
         WHERE factory_id = ? AND entry_date < ?`
      )
      .get(filter.factoryId, filter.dateFrom) as { pay_bal: number; adv_bal: number }
    openingPayablePaisa = op.pay_bal
    openingAdvancePaisa = op.adv_bal
  }

  const conds = ['e.factory_id = ?']
  const params: Array<string | number> = [filter.factoryId]
  if (filter.dateFrom) {
    conds.push('e.entry_date >= ?')
    params.push(filter.dateFrom)
  }
  if (filter.dateTo) {
    conds.push('e.entry_date <= ?')
    params.push(filter.dateTo)
  }
  if (filter.entryType !== 'all') {
    conds.push('e.entry_type = ?')
    params.push(filter.entryType)
  }

  const rawRows = db
    .prepare(
      `SELECT e.*, p.purchase_no
       FROM factory_ledger_entries e
       LEFT JOIN purchases p ON p.id = e.purchase_id
       WHERE ${conds.join(' AND ')}
       ORDER BY e.entry_date ASC, e.id ASC`
    )
    .all(...params) as Array<{
    id: number
    entry_no: string
    entry_date: string
    entry_type: LedgerEntryType
    bucket: LedgerBucket
    direction: LedgerDirection
    amount_paisa: number
    source_type: LedgerSourceType
    source_id: number
    source_ref: string
    purchase_id: number | null
    purchase_no: string | null
    description: string
    reversal_of_entry_id: number | null
    created_by_name: string
    created_at: string
  }>

  let runPay = openingPayablePaisa
  let runAdv = openingAdvancePaisa
  let periodPayableCreditPaisa = 0
  let periodPayableDebitPaisa = 0
  let periodAdvanceDebitPaisa = 0
  let periodAdvanceCreditPaisa = 0

  const rows: FactoryStatementRow[] = rawRows.map((r) => {
    const payableCreditPaisa = r.bucket === 'payable' && r.direction === 'credit' ? r.amount_paisa : 0
    const payableDebitPaisa = r.bucket === 'payable' && r.direction === 'debit' ? r.amount_paisa : 0
    const advanceDebitPaisa = r.bucket === 'advance' && r.direction === 'debit' ? r.amount_paisa : 0
    const advanceCreditPaisa = r.bucket === 'advance' && r.direction === 'credit' ? r.amount_paisa : 0

    runPay += payableCreditPaisa - payableDebitPaisa
    runAdv += advanceDebitPaisa - advanceCreditPaisa
    periodPayableCreditPaisa += payableCreditPaisa
    periodPayableDebitPaisa += payableDebitPaisa
    periodAdvanceDebitPaisa += advanceDebitPaisa
    periodAdvanceCreditPaisa += advanceCreditPaisa

    return {
      id: r.id,
      entryNo: r.entry_no,
      entryDate: r.entry_date,
      entryType: r.entry_type,
      bucket: r.bucket,
      direction: r.direction,
      amountPaisa: r.amount_paisa,
      payableDebitPaisa,
      payableCreditPaisa,
      advanceDebitPaisa,
      advanceCreditPaisa,
      runningPayablePaisa: runPay,
      runningAdvancePaisa: runAdv,
      sourceType: r.source_type,
      sourceId: r.source_id,
      sourceRef: r.source_ref,
      purchaseId: r.purchase_id,
      purchaseNo: r.purchase_no,
      description: r.description,
      reversalOfEntryId: r.reversal_of_entry_id,
      createdByName: r.created_by_name,
      createdAt: r.created_at
    }
  })

  const summary = getFactoryBalanceSummary(db, filter.factoryId)
  return {
    factory: {
      id: factory.id,
      code: factory.code,
      name: factory.name,
      phone: factory.phone,
      contactPerson: factory.contact_person
    },
    dateFrom: filter.dateFrom,
    dateTo: filter.dateTo,
    openingPayablePaisa,
    openingAdvancePaisa,
    openingNetPositionPaisa: openingPayablePaisa - openingAdvancePaisa,
    rows,
    periodPayableCreditPaisa,
    periodPayableDebitPaisa,
    periodAdvanceDebitPaisa,
    periodAdvanceCreditPaisa,
    closingPayablePaisa: runPay,
    closingAdvancePaisa: runAdv,
    closingNetPositionPaisa: runPay - runAdv,
    pendingChequesPayablePaisa: summary.pendingChequesPayablePaisa,
    pendingChequesAdvancePaisa: summary.pendingChequesAdvancePaisa,
    purchaseOutstandings: listPurchaseOutstandings(db, filter.factoryId),
    advanceSources: listAdvanceSources(db, filter.factoryId),
    generatedAt: new Date().toISOString()
  }
}

// ============================================================================
// Independent End-to-End Reconciliation Engine
// ============================================================================

export function reconcileFactoryLedger(
  db: Database.Database,
  factoryId?: number
): FactoryLedgerReconciliationResult {
  requireOwnerRole('Reconcile Factory Ledger')
  const issues: LedgerReconciliationIssue[] = []
  const factoryRows = (
    factoryId
      ? db.prepare('SELECT id, name FROM factories WHERE id = ?').all(factoryId)
      : db.prepare('SELECT id, name FROM factories ORDER BY id ASC').all()
  ) as Array<{ id: number; name: string }>

  const pushErr = (
    issue: Omit<LedgerReconciliationIssue, 'severity'>
  ): void => {
    issues.push({ severity: 'error', ...issue })
  }

  // A1. Every confirmed inward batch has exact original stock tx, 1 link, exact ledger entry & recomputed amount
  const batches = db
    .prepare(
      factoryId
        ? "SELECT id, batch_no, factory_id, purchase_id, location_id, stock_transaction_id, total_received_pairs FROM inward_batches WHERE status = 'confirmed' AND factory_id = ?"
        : "SELECT id, batch_no, factory_id, purchase_id, location_id, stock_transaction_id, total_received_pairs FROM inward_batches WHERE status = 'confirmed'"
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    batch_no: string
    factory_id: number
    purchase_id: number
    location_id: number
    stock_transaction_id: number
    total_received_pairs: number
  }>

  for (const b of batches) {
    // Verify original inward stock transaction header & grouped (design, color, location, size) lines
    const origSt = db
      .prepare('SELECT id, reference_no, movement_type, source_location_id, destination_location_id FROM stock_transactions WHERE id = ?')
      .get(b.stock_transaction_id) as
      | {
          id: number
          reference_no: string
          movement_type: string
          source_location_id: number | null
          destination_location_id: number | null
        }
      | undefined
    if (
      !origSt ||
      origSt.movement_type !== 'factory_purchase_inward' ||
      origSt.source_location_id !== null ||
      origSt.destination_location_id !== b.location_id ||
      origSt.reference_no.toLowerCase() !== b.batch_no.toLowerCase()
    ) {
      pushErr({
        code: 'INWARD_ORIG_STOCK_TX_MISMATCH',
        message: `Inward batch "${b.batch_no}" original stock transaction #${b.stock_transaction_id} is missing or mismatched.`,
        factoryId: b.factory_id,
        purchaseId: b.purchase_id,
        inwardBatchId: b.id
      })
    } else {
      const expAgg = db
        .prepare(
          `SELECT bl.design_id, bl.color_id, bsq.size, SUM(bsq.received_pairs) AS qty
           FROM inward_batch_lines bl
           INNER JOIN inward_batch_size_quantities bsq ON bsq.batch_line_id = bl.id
           WHERE bl.batch_id = ?
           GROUP BY bl.design_id, bl.color_id, bsq.size
           HAVING SUM(bsq.received_pairs) > 0`
        )
        .all(b.id) as Array<{ design_id: number; color_id: number; size: number; qty: number }>

      const origLines = db
        .prepare(
          `SELECT design_id, color_id, location_id, size, delta_pairs
           FROM stock_transaction_lines WHERE transaction_id = ?`
        )
        .all(origSt.id) as Array<{
        design_id: number
        color_id: number
        location_id: number
        size: number
        delta_pairs: number
      }>

      const origMap = new Map<string, number>()
      let origInvalid = false
      for (const ol of origLines) {
        if (ol.delta_pairs <= 0 || ol.location_id !== b.location_id) origInvalid = true
        const key = `${ol.design_id}:${ol.color_id}:${ol.location_id}:${ol.size}`
        origMap.set(key, (origMap.get(key) ?? 0) + ol.delta_pairs)
      }
      if (origInvalid || origMap.size !== expAgg.length) {
        pushErr({
          code: 'INWARD_ORIG_STOCK_LINES_MISMATCH',
          message: `Inward batch "${b.batch_no}" original stock lines do not match received (design, color, location, size) totals.`,
          factoryId: b.factory_id,
          purchaseId: b.purchase_id,
          inwardBatchId: b.id
        })
      } else {
        for (const ea of expAgg) {
          const key = `${ea.design_id}:${ea.color_id}:${b.location_id}:${ea.size}`
          if (origMap.get(key) !== ea.qty) {
            pushErr({
              code: 'INWARD_ORIG_STOCK_LINES_MISMATCH',
              message: `Inward batch "${b.batch_no}" original stock line mismatch for design #${ea.design_id}, color #${ea.color_id}, size ${ea.size}: stock=${origMap.get(key) ?? 0}, batch=${ea.qty}.`,
              factoryId: b.factory_id,
              purchaseId: b.purchase_id,
              inwardBatchId: b.id
            })
            break
          }
        }
      }
    }

    const link = db
      .prepare('SELECT * FROM factory_inward_ledger_links WHERE inward_batch_id = ?')
      .get(b.id) as
      | {
          id: number
          ledger_entry_id: number
          computed_amount_paisa: number
          factory_id: number
          purchase_id: number
        }
      | undefined
    if (!link) {
      pushErr({
        code: 'MISSING_INWARD_LINK',
        message: `Confirmed inward batch "${b.batch_no}" has no factory ledger link.`,
        factoryId: b.factory_id,
        purchaseId: b.purchase_id,
        inwardBatchId: b.id
      })
      continue
    }

    const le = db
      .prepare('SELECT * FROM factory_ledger_entries WHERE id = ?')
      .get(link.ledger_entry_id) as
      | {
          id: number
          factory_id: number
          purchase_id: number | null
          entry_type: string
          bucket: string
          direction: string
          amount_paisa: number
          source_type: string
          source_id: number
        }
      | undefined
    if (
      !le ||
      le.factory_id !== b.factory_id ||
      le.purchase_id !== b.purchase_id ||
      le.entry_type !== 'inward_payable' ||
      le.bucket !== 'payable' ||
      le.direction !== 'credit' ||
      le.source_type !== 'inward_batch' ||
      le.source_id !== b.id ||
      le.amount_paisa !== link.computed_amount_paisa
    ) {
      pushErr({
        code: 'INWARD_LINK_LEDGER_MISMATCH',
        message: `Inward batch "${b.batch_no}" link does not match its factory ledger entry #${link.ledger_entry_id}.`,
        factoryId: b.factory_id,
        purchaseId: b.purchase_id,
        inwardBatchId: b.id,
        ledgerEntryId: link.ledger_entry_id
      })
    }

    try {
      const recomputed = computeVerifiedInwardAmountPaisa(db, b.id)
      if (recomputed.totalAmountPaisa !== link.computed_amount_paisa) {
        pushErr({
          code: 'INWARD_AMOUNT_MISMATCH',
          message: `Inward batch "${b.batch_no}" link (${link.computed_amount_paisa}) != recomputed (${recomputed.totalAmountPaisa}).`,
          factoryId: b.factory_id,
          purchaseId: b.purchase_id,
          inwardBatchId: b.id
        })
      }
    } catch (err) {
      pushErr({
        code: 'INWARD_VERIFY_FAILED',
        message: err instanceof Error ? err.message : String(err),
        factoryId: b.factory_id,
        inwardBatchId: b.id
      })
    }
  }

  // A2. Every inward batch reversal has exact grouped (design, color, location, size) stock reversal
  const inwardReversals = db
    .prepare(
      factoryId
        ? 'SELECT * FROM factory_inward_batch_reversals WHERE factory_id = ?'
        : 'SELECT * FROM factory_inward_batch_reversals'
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    reversal_no: string
    inward_batch_id: number
    inward_link_id: number
    purchase_id: number
    factory_id: number
    location_id: number
    reversal_stock_tx_id: number
    reversal_ledger_entry_id: number
    reversed_pairs: number
    reversed_amount_paisa: number
  }>

  for (const rev of inwardReversals) {
    const origAgg = db
      .prepare(
        `SELECT bl.design_id, bl.color_id, bsq.size, SUM(bsq.received_pairs) AS qty
         FROM inward_batch_lines bl
         INNER JOIN inward_batch_size_quantities bsq ON bsq.batch_line_id = bl.id
         WHERE bl.batch_id = ?
         GROUP BY bl.design_id, bl.color_id, bsq.size
         HAVING SUM(bsq.received_pairs) > 0`
      )
      .all(rev.inward_batch_id) as Array<{
      design_id: number
      color_id: number
      size: number
      qty: number
    }>

    const revLines = db
      .prepare(
        `SELECT design_id, color_id, location_id, size, delta_pairs
         FROM stock_transaction_lines WHERE transaction_id = ?`
      )
      .all(rev.reversal_stock_tx_id) as Array<{
      design_id: number
      color_id: number
      location_id: number
      size: number
      delta_pairs: number
    }>

    const revMap = new Map<string, number>()
    let revDup = false
    for (const rl of revLines) {
      const key = `${rl.design_id}:${rl.color_id}:${rl.location_id}:${rl.size}`
      if (revMap.has(key)) revDup = true
      revMap.set(key, (revMap.get(key) ?? 0) + rl.delta_pairs)
    }

    let stockMismatch = revDup || revLines.length !== origAgg.length
    if (!stockMismatch) {
      for (const oa of origAgg) {
        const key = `${oa.design_id}:${oa.color_id}:${rev.location_id}:${oa.size}`
        if (revMap.get(key) !== -oa.qty) {
          stockMismatch = true
          break
        }
      }
    }
    if (stockMismatch) {
      pushErr({
        code: 'INWARD_REVERSAL_STOCK_MISMATCH',
        message: `Inward reversal "${rev.reversal_no}" stock lines do not match grouped (design, color, location, size) quantities 1:1.`,
        factoryId: rev.factory_id,
        purchaseId: rev.purchase_id,
        inwardBatchId: rev.inward_batch_id
      })
    }

    const revLe = db
      .prepare('SELECT * FROM factory_ledger_entries WHERE id = ?')
      .get(rev.reversal_ledger_entry_id) as
      | { entry_type: string; bucket: string; direction: string; amount_paisa: number; reversal_of_entry_id: number | null }
      | undefined
    const origLink = db
      .prepare('SELECT ledger_entry_id, computed_amount_paisa FROM factory_inward_ledger_links WHERE id = ?')
      .get(rev.inward_link_id) as { ledger_entry_id: number; computed_amount_paisa: number } | undefined
    if (
      !revLe ||
      !origLink ||
      revLe.entry_type !== 'reversal' ||
      revLe.bucket !== 'payable' ||
      revLe.direction !== 'debit' ||
      revLe.reversal_of_entry_id !== origLink.ledger_entry_id ||
      revLe.amount_paisa !== origLink.computed_amount_paisa
    ) {
      pushErr({
        code: 'INWARD_REVERSAL_LEDGER_MISMATCH',
        message: `Inward reversal "${rev.reversal_no}" ledger entry does not mirror original inward payable.`,
        factoryId: rev.factory_id,
        purchaseId: rev.purchase_id,
        inwardBatchId: rev.inward_batch_id,
        ledgerEntryId: rev.reversal_ledger_entry_id
      })
    }
  }

  // B. Purchase received quantities & status vs confirmed non-reversed inward batches
  const purchasesToCheck = db
    .prepare(
      factoryId
        ? "SELECT id, purchase_no, factory_id, total_ordered_pairs, total_received_pairs, status FROM purchases WHERE factory_id = ? AND status != 'draft'"
        : "SELECT id, purchase_no, factory_id, total_ordered_pairs, total_received_pairs, status FROM purchases WHERE status != 'draft'"
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    purchase_no: string
    factory_id: number
    total_ordered_pairs: number
    total_received_pairs: number
    status: string
  }>

  for (const po of purchasesToCheck) {
    const lines = db
      .prepare('SELECT id, received_pairs FROM purchase_lines WHERE purchase_id = ?')
      .all(po.id) as Array<{ id: number; received_pairs: number }>

    let expectedTotalReceived = 0
    for (const pl of lines) {
      const szRows = db
        .prepare('SELECT size, ordered_pairs, received_pairs FROM purchase_line_size_quantities WHERE purchase_line_id = ?')
        .all(pl.id) as Array<{ size: number; ordered_pairs: number; received_pairs: number }>
      let expectedLineReceived = 0
      for (const sz of szRows) {
        const expSz = (
          db
            .prepare(
              `SELECT COALESCE(SUM(bsq.received_pairs), 0) AS qty
               FROM inward_batch_lines bl
               INNER JOIN inward_batches b ON b.id = bl.batch_id
               INNER JOIN inward_batch_size_quantities bsq ON bsq.batch_line_id = bl.id
               WHERE bl.purchase_line_id = ? AND bsq.size = ?
                 AND b.status = 'confirmed'
                 AND NOT EXISTS (SELECT 1 FROM factory_inward_batch_reversals r WHERE r.inward_batch_id = b.id)`
            )
            .get(pl.id, sz.size) as { qty: number }
        ).qty
        if (sz.received_pairs !== expSz) {
          pushErr({
            code: 'PURCHASE_SIZE_RECEIVED_MISMATCH',
            message: `Purchase "${po.purchase_no}" line #${pl.id} size ${sz.size}: stored received=${sz.received_pairs}, expected from active inward batches=${expSz}.`,
            factoryId: po.factory_id,
            purchaseId: po.id
          })
        }
        expectedLineReceived += expSz
      }
      if (pl.received_pairs !== expectedLineReceived) {
        pushErr({
          code: 'PURCHASE_LINE_RECEIVED_MISMATCH',
          message: `Purchase "${po.purchase_no}" line #${pl.id}: stored received=${pl.received_pairs}, expected=${expectedLineReceived}.`,
          factoryId: po.factory_id,
          purchaseId: po.id
        })
      }
      expectedTotalReceived += expectedLineReceived
    }

    if (po.total_received_pairs !== expectedTotalReceived) {
      pushErr({
        code: 'PURCHASE_TOTAL_RECEIVED_MISMATCH',
        message: `Purchase "${po.purchase_no}": stored total_received=${po.total_received_pairs}, expected=${expectedTotalReceived}.`,
        factoryId: po.factory_id,
        purchaseId: po.id
      })
    }
    const expectedStatus =
      expectedTotalReceived === 0
        ? 'confirmed'
        : expectedTotalReceived < po.total_ordered_pairs
          ? 'partially_received'
          : 'fully_received'
    if (po.status !== expectedStatus) {
      pushErr({
        code: 'PURCHASE_STATUS_MISMATCH',
        message: `Purchase "${po.purchase_no}": status="${po.status}", expected="${expectedStatus}" for ${expectedTotalReceived}/${po.total_ordered_pairs} pairs.`,
        factoryId: po.factory_id,
        purchaseId: po.id
      })
    }
  }

  // C. Opening balance chains, exact original/reversal ledger legs, cycle & active-count checks
  const obs = db
    .prepare(
      factoryId
        ? 'SELECT * FROM factory_opening_balances WHERE factory_id = ?'
        : 'SELECT * FROM factory_opening_balances'
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    factory_id: number
    opening_payable_paisa: number
    opening_advance_paisa: number
    status: 'active' | 'reversed'
    supersedes_opening_id: number | null
    payable_ledger_entry_id: number | null
    advance_ledger_entry_id: number | null
  }>

  const activeObByFactory = new Map<number, number>()
  const obMap = new Map(obs.map((o) => [o.id, o]))
  for (const ob of obs) {
    if (ob.status === 'active') {
      const cnt = (activeObByFactory.get(ob.factory_id) ?? 0) + 1
      activeObByFactory.set(ob.factory_id, cnt)
      if (cnt > 1) {
        pushErr({
          code: 'MULTIPLE_ACTIVE_OPENING_BALANCES',
          message: `Factory #${ob.factory_id} has more than one active opening balance.`,
          factoryId: ob.factory_id,
          openingBalanceId: ob.id
        })
      }
    }
    if (ob.supersedes_opening_id) {
      const prev = db
        .prepare('SELECT factory_id, status FROM factory_opening_balances WHERE id = ?')
        .get(ob.supersedes_opening_id) as { factory_id: number; status: string } | undefined
      if (!prev || prev.factory_id !== ob.factory_id || prev.status !== 'reversed') {
        pushErr({
          code: 'INVALID_OPENING_CHAIN',
          message: `Opening balance OB-${ob.id} supersedes invalid or non-reversed OB-${ob.supersedes_opening_id}.`,
          factoryId: ob.factory_id,
          openingBalanceId: ob.id
        })
      }
      // Cycle check along supersedes_opening_id
      const visited = new Set<number>([ob.id])
      let cur: number | null = ob.supersedes_opening_id
      while (cur !== null) {
        if (visited.has(cur)) {
          pushErr({
            code: 'OPENING_CHAIN_CYCLE',
            message: `Opening balance OB-${ob.id} contains a cycle in supersedes_opening_id.`,
            factoryId: ob.factory_id,
            openingBalanceId: ob.id
          })
          break
        }
        visited.add(cur)
        cur = obMap.get(cur)?.supersedes_opening_id ?? null
      }
    }
    if (ob.payable_ledger_entry_id) {
      const pe = db
        .prepare('SELECT factory_id, source_type, source_id, entry_type, bucket, direction, amount_paisa, purchase_id FROM factory_ledger_entries WHERE id = ?')
        .get(ob.payable_ledger_entry_id) as
        | { factory_id: number; source_type: string; source_id: number; entry_type: string; bucket: string; direction: string; amount_paisa: number; purchase_id: number | null }
        | undefined
      if (
        !pe || pe.factory_id !== ob.factory_id || pe.source_type !== 'opening_balance' ||
        pe.source_id !== ob.id || pe.entry_type !== 'opening_payable' ||
        pe.bucket !== 'payable' || pe.direction !== 'credit' ||
        pe.amount_paisa !== ob.opening_payable_paisa || pe.purchase_id !== null
      ) {
        pushErr({
          code: 'OPENING_PAYABLE_LEDGER_MISMATCH',
          message: `Opening balance OB-${ob.id} payable ledger entry #${ob.payable_ledger_entry_id} is missing or mismatched.`,
          factoryId: ob.factory_id,
          openingBalanceId: ob.id,
          ledgerEntryId: ob.payable_ledger_entry_id
        })
      }
      if (ob.status === 'reversed') {
        const rev = db
          .prepare('SELECT id, factory_id, bucket, direction, amount_paisa FROM factory_ledger_entries WHERE reversal_of_entry_id = ?')
          .get(ob.payable_ledger_entry_id) as
          | { id: number; factory_id: number; bucket: string; direction: string; amount_paisa: number }
          | undefined
        if (!rev || rev.factory_id !== ob.factory_id || rev.bucket !== 'payable' || rev.direction !== 'debit' || rev.amount_paisa !== ob.opening_payable_paisa) {
          pushErr({
            code: 'OPENING_PAYABLE_NOT_REVERSED',
            message: `Reversed OB-${ob.id} is missing exact opposite payable reversal entry.`,
            factoryId: ob.factory_id,
            openingBalanceId: ob.id,
            ledgerEntryId: ob.payable_ledger_entry_id
          })
        }
      }
    }
    if (ob.advance_ledger_entry_id) {
      const ae = db
        .prepare('SELECT factory_id, source_type, source_id, entry_type, bucket, direction, amount_paisa, purchase_id FROM factory_ledger_entries WHERE id = ?')
        .get(ob.advance_ledger_entry_id) as
        | { factory_id: number; source_type: string; source_id: number; entry_type: string; bucket: string; direction: string; amount_paisa: number; purchase_id: number | null }
        | undefined
      if (
        !ae || ae.factory_id !== ob.factory_id || ae.source_type !== 'opening_balance' ||
        ae.source_id !== ob.id || ae.entry_type !== 'opening_advance' ||
        ae.bucket !== 'advance' || ae.direction !== 'debit' ||
        ae.amount_paisa !== ob.opening_advance_paisa || ae.purchase_id !== null
      ) {
        pushErr({
          code: 'OPENING_ADVANCE_LEDGER_MISMATCH',
          message: `Opening balance OB-${ob.id} advance ledger entry #${ob.advance_ledger_entry_id} is missing or mismatched.`,
          factoryId: ob.factory_id,
          openingBalanceId: ob.id,
          ledgerEntryId: ob.advance_ledger_entry_id
        })
      }
      if (ob.status === 'reversed') {
        const rev = db
          .prepare('SELECT id, factory_id, bucket, direction, amount_paisa FROM factory_ledger_entries WHERE reversal_of_entry_id = ?')
          .get(ob.advance_ledger_entry_id) as
          | { id: number; factory_id: number; bucket: string; direction: string; amount_paisa: number }
          | undefined
        if (!rev || rev.factory_id !== ob.factory_id || rev.bucket !== 'advance' || rev.direction !== 'credit' || rev.amount_paisa !== ob.opening_advance_paisa) {
          pushErr({
            code: 'OPENING_ADVANCE_NOT_REVERSED',
            message: `Reversed OB-${ob.id} is missing exact opposite advance reversal entry.`,
            factoryId: ob.factory_id,
            openingBalanceId: ob.id,
            ledgerEntryId: ob.advance_ledger_entry_id
          })
        }
      }
    }
  }

  // D. Advance adjustments & source allocations
  const adjs = db
    .prepare(
      factoryId
        ? 'SELECT * FROM factory_advance_adjustments WHERE factory_id = ?'
        : 'SELECT * FROM factory_advance_adjustments'
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    adjustment_no: string
    factory_id: number
    allocation_kind: 'purchase' | 'general_payable'
    target_purchase_id: number | null
    amount_paisa: number
    status: 'posted' | 'reversed'
    payable_ledger_entry_id: number
    advance_ledger_entry_id: number
    reversal_payable_entry_id: number | null
    reversal_advance_entry_id: number | null
  }>

  for (const adj of adjs) {
    // Verify BOTH original ledger legs (payable debit + advance credit)
    const adjPayLe = db
      .prepare('SELECT factory_id, source_type, source_id, entry_type, bucket, direction, amount_paisa, purchase_id FROM factory_ledger_entries WHERE id = ?')
      .get(adj.payable_ledger_entry_id) as
      | { factory_id: number; source_type: string; source_id: number; entry_type: string; bucket: string; direction: string; amount_paisa: number; purchase_id: number | null }
      | undefined
    const expectedPayPurchaseId = adj.allocation_kind === 'purchase' ? adj.target_purchase_id : null
    if (
      !adjPayLe || adjPayLe.factory_id !== adj.factory_id || adjPayLe.source_type !== 'advance_adjustment' ||
      adjPayLe.source_id !== adj.id || adjPayLe.entry_type !== 'advance_adjustment' ||
      adjPayLe.bucket !== 'payable' || adjPayLe.direction !== 'debit' ||
      adjPayLe.amount_paisa !== adj.amount_paisa ||
      adjPayLe.purchase_id !== expectedPayPurchaseId
    ) {
      pushErr({
        code: 'ADV_ADJ_PAYABLE_LEG_MISMATCH',
        message: `Advance adjustment "${adj.adjustment_no}" payable ledger leg #${adj.payable_ledger_entry_id} is missing or mismatched (expected purchase_id=${expectedPayPurchaseId ?? 'NULL'}).`,
        factoryId: adj.factory_id,
        adjustmentId: adj.id,
        ledgerEntryId: adj.payable_ledger_entry_id
      })
    }
    if (adj.allocation_kind === 'purchase' && adj.target_purchase_id !== null) {
      const targetPo = db
        .prepare('SELECT factory_id FROM purchases WHERE id = ?')
        .get(adj.target_purchase_id) as { factory_id: number } | undefined
      if (!targetPo || targetPo.factory_id !== adj.factory_id) {
        pushErr({
          code: 'ADV_ADJ_TARGET_PURCHASE_FACTORY_MISMATCH',
          message: `Advance adjustment "${adj.adjustment_no}" target purchase #${adj.target_purchase_id} does not belong to factory #${adj.factory_id}.`,
          factoryId: adj.factory_id,
          adjustmentId: adj.id,
          purchaseId: adj.target_purchase_id
        })
      }
    }

    const adjAdvLe = db
      .prepare('SELECT factory_id, source_type, source_id, entry_type, bucket, direction, amount_paisa, purchase_id FROM factory_ledger_entries WHERE id = ?')
      .get(adj.advance_ledger_entry_id) as
      | { factory_id: number; source_type: string; source_id: number; entry_type: string; bucket: string; direction: string; amount_paisa: number; purchase_id: number | null }
      | undefined
    if (
      !adjAdvLe || adjAdvLe.factory_id !== adj.factory_id || adjAdvLe.source_type !== 'advance_adjustment' ||
      adjAdvLe.source_id !== adj.id || adjAdvLe.entry_type !== 'advance_adjustment' ||
      adjAdvLe.bucket !== 'advance' || adjAdvLe.direction !== 'credit' ||
      adjAdvLe.amount_paisa !== adj.amount_paisa || adjAdvLe.purchase_id !== null
    ) {
      pushErr({
        code: 'ADV_ADJ_ADVANCE_LEG_MISMATCH',
        message: `Advance adjustment "${adj.adjustment_no}" advance ledger leg #${adj.advance_ledger_entry_id} is missing or mismatched.`,
        factoryId: adj.factory_id,
        adjustmentId: adj.id,
        ledgerEntryId: adj.advance_ledger_entry_id
      })
    }

    if (adj.status === 'reversed') {
      const rp = adj.reversal_payable_entry_id
        ? (db.prepare('SELECT factory_id, bucket, direction, amount_paisa, reversal_of_entry_id FROM factory_ledger_entries WHERE id = ?').get(adj.reversal_payable_entry_id) as
            | { factory_id: number; bucket: string; direction: string; amount_paisa: number; reversal_of_entry_id: number | null }
            | undefined)
        : undefined
      const ra = adj.reversal_advance_entry_id
        ? (db.prepare('SELECT factory_id, bucket, direction, amount_paisa, reversal_of_entry_id FROM factory_ledger_entries WHERE id = ?').get(adj.reversal_advance_entry_id) as
            | { factory_id: number; bucket: string; direction: string; amount_paisa: number; reversal_of_entry_id: number | null }
            | undefined)
        : undefined
      if (
        !rp || rp.reversal_of_entry_id !== adj.payable_ledger_entry_id || rp.factory_id !== adj.factory_id ||
        rp.bucket !== 'payable' || rp.direction !== 'credit' || rp.amount_paisa !== adj.amount_paisa ||
        !ra || ra.reversal_of_entry_id !== adj.advance_ledger_entry_id || ra.factory_id !== adj.factory_id ||
        ra.bucket !== 'advance' || ra.direction !== 'debit' || ra.amount_paisa !== adj.amount_paisa
      ) {
        pushErr({
          code: 'ADV_ADJ_REVERSAL_LEG_MISMATCH',
          message: `Reversed advance adjustment "${adj.adjustment_no}" is missing exact opposite reversal ledger leg(s).`,
          factoryId: adj.factory_id,
          adjustmentId: adj.id
        })
      }
    }

    const allocs = db
      .prepare('SELECT * FROM factory_advance_allocations WHERE adjustment_id = ?')
      .all(adj.id) as Array<{
      id: number
      factory_id: number
      source_ledger_entry_id: number
      amount_paisa: number
      entry_kind: 'consume' | 'reversal'
      reversal_of_alloc_id: number | null
      reversal_ledger_entry_id: number | null
    }>
    const consumes = allocs.filter((a) => a.entry_kind === 'consume')
    const reversals = allocs.filter((a) => a.entry_kind === 'reversal')
    const cSum = consumes.reduce((s, a) => s + a.amount_paisa, 0)
    const rSum = reversals.reduce((s, a) => s + a.amount_paisa, 0)

    if (cSum !== adj.amount_paisa) {
      pushErr({
        code: 'ADV_ADJ_CONSUME_SUM_MISMATCH',
        message: `Advance adjustment "${adj.adjustment_no}" consume allocations (${cSum}) != amount (${adj.amount_paisa}).`,
        factoryId: adj.factory_id,
        adjustmentId: adj.id
      })
    }
    if (adj.status === 'reversed') {
      if (rSum !== cSum || reversals.length !== consumes.length) {
        pushErr({
          code: 'ADV_ADJ_REVERSAL_INCOMPLETE',
          message: `Reversed advance adjustment "${adj.adjustment_no}" has incomplete reversal allocations (${rSum}/${cSum}).`,
          factoryId: adj.factory_id,
          adjustmentId: adj.id
        })
      }
      for (const c of consumes) {
        const mirror = reversals.find(
          (r) =>
            r.reversal_of_alloc_id === c.id &&
            r.source_ledger_entry_id === c.source_ledger_entry_id &&
            r.amount_paisa === c.amount_paisa &&
            r.reversal_ledger_entry_id === adj.reversal_advance_entry_id
        )
        if (!mirror) {
          pushErr({
            code: 'MISSING_ADV_ALLOC_MIRROR',
            message: `Reversed adjustment "${adj.adjustment_no}" consume #${c.id} lacks exact mirrored reversal.`,
            factoryId: adj.factory_id,
            adjustmentId: adj.id
          })
        }
      }
    }
  }

  // E. Payments, allocations & cheque lifecycle events
  const payments = db
    .prepare(
      factoryId
        ? 'SELECT id, payment_no, factory_id, payment_kind, method, amount_paisa, status, ledger_entry_id, reversal_ledger_entry_id FROM factory_payments WHERE factory_id = ?'
        : 'SELECT id, payment_no, factory_id, payment_kind, method, amount_paisa, status, ledger_entry_id, reversal_ledger_entry_id FROM factory_payments'
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    payment_no: string
    factory_id: number
    payment_kind: 'payable_settlement' | 'advance'
    method: string
    amount_paisa: number
    status: string
    ledger_entry_id: number | null
    reversal_ledger_entry_id: number | null
  }>

  for (const p of payments) {
    if (['draft', 'pending_clearance', 'bounced', 'cancelled'].includes(p.status) && p.ledger_entry_id !== null) {
      pushErr({
        code: 'UNPOSTED_PAYMENT_HAS_LEDGER',
        message: `Payment "${p.payment_no}" (${p.status}) must not have a ledger entry.`,
        factoryId: p.factory_id,
        paymentId: p.id
      })
    }
    if (p.status === 'posted' || p.status === 'reversed') {
      const expectedEntryType = p.payment_kind === 'advance' ? 'advance_payment' : 'payment_payable'
      const expectedBucket = p.payment_kind === 'advance' ? 'advance' : 'payable'
      const payLe = p.ledger_entry_id
        ? (db
            .prepare(
              'SELECT id, factory_id, source_type, source_id, entry_type, bucket, direction, amount_paisa, purchase_id FROM factory_ledger_entries WHERE id = ?'
            )
            .get(p.ledger_entry_id) as
            | {
                id: number
                factory_id: number
                source_type: string
                source_id: number
                entry_type: string
                bucket: string
                direction: string
                amount_paisa: number
                purchase_id: number | null
              }
            | undefined)
        : undefined
      if (
        !payLe ||
        payLe.factory_id !== p.factory_id ||
        payLe.source_type !== 'factory_payment' ||
        payLe.source_id !== p.id ||
        payLe.entry_type !== expectedEntryType ||
        payLe.bucket !== expectedBucket ||
        payLe.direction !== 'debit' ||
        payLe.amount_paisa !== p.amount_paisa ||
        payLe.purchase_id !== null
      ) {
        pushErr({
          code: 'PAYMENT_ORIGINAL_LEDGER_MISMATCH',
          message: `Payment "${p.payment_no}" (${p.status}) original ledger entry #${p.ledger_entry_id ?? 'NULL'} is missing or mismatched.`,
          factoryId: p.factory_id,
          paymentId: p.id,
          ledgerEntryId: p.ledger_entry_id ?? undefined
        })
      }

      if (p.status === 'reversed') {
        const revLe = p.reversal_ledger_entry_id
          ? (db
              .prepare(
                'SELECT id, factory_id, source_type, source_id, entry_type, bucket, direction, amount_paisa, reversal_of_entry_id FROM factory_ledger_entries WHERE id = ?'
              )
              .get(p.reversal_ledger_entry_id) as
              | {
                  id: number
                  factory_id: number
                  source_type: string
                  source_id: number
                  entry_type: string
                  bucket: string
                  direction: string
                  amount_paisa: number
                  reversal_of_entry_id: number | null
                }
              | undefined)
          : undefined
        if (
          !revLe ||
          revLe.entry_type !== 'reversal' ||
          revLe.source_type !== 'ledger_reversal' ||
          revLe.source_id !== p.ledger_entry_id ||
          revLe.reversal_of_entry_id !== p.ledger_entry_id ||
          revLe.factory_id !== p.factory_id ||
          revLe.bucket !== expectedBucket ||
          revLe.direction !== 'credit' ||
          revLe.amount_paisa !== p.amount_paisa
        ) {
          pushErr({
            code: 'PAYMENT_REVERSAL_LEDGER_MISMATCH',
            message: `Reversed payment "${p.payment_no}" reversal ledger entry #${p.reversal_ledger_entry_id ?? 'NULL'} is missing or mismatched.`,
            factoryId: p.factory_id,
            paymentId: p.id,
            ledgerEntryId: p.reversal_ledger_entry_id ?? undefined
          })
        }
      }
    }
    if (p.payment_kind === 'payable_settlement' && (p.status === 'posted' || p.status === 'reversed')) {
      const allocs = hydratePaymentAllocations(db, p.id)
      const draftCnt = allocs.filter((a) => a.status === 'draft').length
      const posted = allocs.filter((a) => a.status === 'posted')
      const reversed = allocs.filter((a) => a.status === 'reversed')
      const postedSum = posted.reduce((s, a) => s + a.amountPaisa, 0)
      const revSum = reversed.reduce((s, a) => s + a.amountPaisa, 0)

      if (draftCnt > 0) {
        pushErr({
          code: 'POSTED_PAYMENT_HAS_DRAFT_ALLOC',
          message: `Payment "${p.payment_no}" (${p.status}) still has ${draftCnt} draft allocation(s).`,
          factoryId: p.factory_id,
          paymentId: p.id
        })
      }
      if (postedSum !== p.amount_paisa) {
        pushErr({
          code: 'PAYMENT_ALLOC_SUM_MISMATCH',
          message: `Payment "${p.payment_no}" posted allocations (${postedSum}) != payment amount (${p.amount_paisa}).`,
          factoryId: p.factory_id,
          paymentId: p.id
        })
      }
      if (p.status === 'reversed') {
        if (revSum !== p.amount_paisa || reversed.length !== posted.length) {
          pushErr({
            code: 'REVERSED_PAYMENT_ALLOC_INCOMPLETE',
            message: `Reversed payment "${p.payment_no}" has incomplete reversal allocations (${revSum}/${p.amount_paisa}).`,
            factoryId: p.factory_id,
            paymentId: p.id
          })
        }
        for (const orig of posted) {
          const mirror = reversed.find(
            (r) =>
              r.reversalOfAllocationId === orig.id &&
              r.amountPaisa === orig.amountPaisa &&
              r.factoryId === orig.factoryId &&
              r.allocationKind === orig.allocationKind &&
              r.purchaseId === orig.purchaseId &&
              r.reversalLedgerEntryId === p.reversal_ledger_entry_id
          )
          if (!mirror) {
            pushErr({
              code: 'MISSING_MIRRORED_ALLOC_REVERSAL',
              message: `Reversed payment "${p.payment_no}" allocation #${orig.id} has no matching reversal row.`,
              factoryId: p.factory_id,
              paymentId: p.id
            })
          }
        }
      }
    }
    if (p.method === 'cheque' && p.status !== 'draft') {
      const chq = hydrateChequeForPayment(db, p.id)
      if (!chq) {
        if (p.status !== 'cancelled') {
          pushErr({
            code: 'MISSING_CHEQUE_RECORD',
            message: `Cheque payment "${p.payment_no}" (${p.status}) has no factory_cheques record.`,
            factoryId: p.factory_id,
            paymentId: p.id
          })
        }
      } else {
        if (chq.factoryId !== p.factory_id) {
          pushErr({
            code: 'CHEQUE_FACTORY_MISMATCH',
            message: `Cheque #${chq.chequeNo} factory #${chq.factoryId} does not match payment "${p.payment_no}" factory #${p.factory_id}.`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if (chq.amountPaisa !== p.amount_paisa) {
          pushErr({
            code: 'CHEQUE_AMOUNT_MISMATCH',
            message: `Cheque #${chq.chequeNo} amount (${chq.amountPaisa}) does not match payment "${p.payment_no}" amount (${p.amount_paisa}).`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if (chq.paymentKind !== p.payment_kind) {
          pushErr({
            code: 'CHEQUE_PAYMENT_KIND_MISMATCH',
            message: `Cheque #${chq.chequeNo} kind "${chq.paymentKind}" does not match payment "${p.payment_no}" kind "${p.payment_kind}".`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if (p.status === 'pending_clearance' && chq.status !== 'issued_pending') {
          pushErr({
            code: 'CHEQUE_PAYMENT_STATUS_MISMATCH',
            message: `Cheque #${chq.chequeNo} status "${chq.status}" mismatches payment "${p.status}" (expected "issued_pending").`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if (p.status === 'bounced' && chq.status !== 'bounced') {
          pushErr({
            code: 'CHEQUE_PAYMENT_STATUS_MISMATCH',
            message: `Payment "${p.payment_no}" is "bounced" but cheque #${chq.chequeNo} is "${chq.status}" (expected "bounced").`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if (p.status === 'cancelled' && chq.status !== 'cancelled') {
          pushErr({
            code: 'CHEQUE_PAYMENT_STATUS_MISMATCH',
            message: `Payment "${p.payment_no}" is "cancelled" but cheque #${chq.chequeNo} is "${chq.status}" (expected "cancelled").`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if ((p.status === 'posted' || p.status === 'reversed') && chq.status !== 'cleared') {
          pushErr({
            code: 'CHEQUE_CLEARANCE_MISMATCH',
            message: `Payment "${p.payment_no}" is "${p.status}" but cheque #${chq.chequeNo} is "${chq.status}".`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if (p.status === 'reversed' && !chq.events.some((e) => e.toStatus === 'reversed')) {
          pushErr({
            code: 'MISSING_CHEQUE_REVERSAL_EVENT',
            message: `Reversed cheque payment "${p.payment_no}" lacks a 'reversed' cheque event.`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if ((chq.status === 'bounced' || chq.status === 'cancelled') && p.ledger_entry_id !== null) {
          pushErr({
            code: 'BOUNCED_OR_CANCELLED_CHEQUE_HAS_LEDGER',
            message: `Cheque #${chq.chequeNo} (${chq.status}) must not have a posted ledger entry.`,
            factoryId: p.factory_id,
            paymentId: p.id,
            chequeId: chq.id
          })
        }
        if (chq.events.length === 0) {
          pushErr({
            code: 'MISSING_CHEQUE_EVENTS',
            message: `Cheque #${chq.chequeNo} has no lifecycle events.`,
            factoryId: p.factory_id,
            chequeId: chq.id
          })
        } else {
          const lastEv = chq.events[chq.events.length - 1]
          const expectedLast = p.status === 'reversed' ? 'reversed' : chq.status
          if (lastEv.toStatus !== expectedLast) {
            pushErr({
              code: 'CHEQUE_TERMINAL_EVENT_MISMATCH',
              message: `Cheque #${chq.chequeNo} terminal event "${lastEv.toStatus}" disagrees with expected "${expectedLast}".`,
              factoryId: p.factory_id,
              chequeId: chq.id
            })
          }
        }
        for (let i = 0; i < chq.events.length; i++) {
          const ev = chq.events[i]
          if (i === 0 && (ev.fromStatus !== null || ev.toStatus !== 'issued_pending')) {
            pushErr({
              code: 'INVALID_CHEQUE_INITIAL_EVENT',
              message: `Cheque #${chq.chequeNo} has invalid initial event (${ev.fromStatus} -> ${ev.toStatus}).`,
              factoryId: p.factory_id,
              chequeId: chq.id
            })
          } else if (i > 0 && ev.fromStatus !== chq.events[i - 1].toStatus) {
            pushErr({
              code: 'CHEQUE_EVENT_SEQUENCE_BROKEN',
              message: `Cheque #${chq.chequeNo} event chain broken at event #${ev.id}.`,
              factoryId: p.factory_id,
              chequeId: chq.id
            })
          }
        }
      }
    }
  }

  // F1. Deductions
  const deds = db
    .prepare(
      factoryId
        ? 'SELECT * FROM factory_deductions WHERE factory_id = ?'
        : 'SELECT * FROM factory_deductions'
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    deduction_no: string
    factory_id: number
    target_purchase_id: number | null
    amount_paisa: number
    status: string
    ledger_entry_id: number | null
    reversal_ledger_entry_id: number | null
  }>

  for (const d of deds) {
    if ((d.status === 'draft' || d.status === 'cancelled') && d.ledger_entry_id !== null) {
      pushErr({
        code: 'UNPOSTED_DEDUCTION_HAS_LEDGER',
        message: `Deduction "${d.deduction_no}" (${d.status}) must not have a ledger entry.`,
        factoryId: d.factory_id,
        deductionId: d.id
      })
    }
    if ((d.status === 'posted' || d.status === 'reversed') && d.ledger_entry_id !== null) {
      const le = db
        .prepare('SELECT factory_id, purchase_id, entry_type, bucket, direction, amount_paisa FROM factory_ledger_entries WHERE id = ?')
        .get(d.ledger_entry_id) as
        | { factory_id: number; purchase_id: number | null; entry_type: string; bucket: string; direction: string; amount_paisa: number }
        | undefined
      if (
        !le ||
        le.factory_id !== d.factory_id ||
        le.purchase_id !== d.target_purchase_id ||
        le.entry_type !== 'deduction' ||
        le.bucket !== 'payable' ||
        le.direction !== 'debit' ||
        le.amount_paisa !== d.amount_paisa
      ) {
        pushErr({
          code: 'DEDUCTION_LEDGER_MISMATCH',
          message: `Deduction "${d.deduction_no}" does not match its ledger entry #${d.ledger_entry_id}.`,
          factoryId: d.factory_id,
          deductionId: d.id
        })
      }
      if (d.status === 'reversed') {
        const rev = d.reversal_ledger_entry_id
          ? (db.prepare('SELECT factory_id, bucket, direction, amount_paisa, reversal_of_entry_id FROM factory_ledger_entries WHERE id = ?').get(d.reversal_ledger_entry_id) as
              | { factory_id: number; bucket: string; direction: string; amount_paisa: number; reversal_of_entry_id: number | null }
              | undefined)
          : undefined
        if (!rev || rev.reversal_of_entry_id !== d.ledger_entry_id || rev.factory_id !== d.factory_id || rev.bucket !== 'payable' || rev.direction !== 'credit' || rev.amount_paisa !== d.amount_paisa) {
          pushErr({
            code: 'DEDUCTION_REVERSAL_LEDGER_MISSING_OR_MISMATCH',
            message: `Reversed deduction "${d.deduction_no}" is missing exact opposite reversal ledger entry.`,
            factoryId: d.factory_id,
            deductionId: d.id
          })
        }
      }
    }
  }

  // F1b. Global ledger_reversal integrity audit (duplicates, self/chain reversal, factory/bucket/direction/amount)
  const revEntries = db
    .prepare(
      factoryId
        ? "SELECT * FROM factory_ledger_entries WHERE entry_type = 'reversal' AND factory_id = ?"
        : "SELECT * FROM factory_ledger_entries WHERE entry_type = 'reversal'"
    )
    .all(...(factoryId ? [factoryId] : [])) as Array<{
    id: number
    entry_no: string
    factory_id: number
    bucket: string
    direction: string
    amount_paisa: number
    source_id: number
    reversal_of_entry_id: number | null
  }>
  const seenOrigRevs = new Set<number>()
  for (const r of revEntries) {
    if (!r.reversal_of_entry_id || r.source_id !== r.reversal_of_entry_id) {
      pushErr({
        code: 'INVALID_REVERSAL_REFERENCE',
        message: `Reversal entry ${r.entry_no} has invalid reversal_of_entry_id/source_id linkage.`,
        factoryId: r.factory_id,
        ledgerEntryId: r.id
      })
      continue
    }
    if (seenOrigRevs.has(r.reversal_of_entry_id)) {
      pushErr({
        code: 'DUPLICATE_LEDGER_REVERSAL',
        message: `Original ledger entry #${r.reversal_of_entry_id} has multiple reversal entries.`,
        factoryId: r.factory_id,
        ledgerEntryId: r.id
      })
    }
    seenOrigRevs.add(r.reversal_of_entry_id)

    const orig = db
      .prepare('SELECT id, factory_id, entry_type, bucket, direction, amount_paisa FROM factory_ledger_entries WHERE id = ?')
      .get(r.reversal_of_entry_id) as
      | { id: number; factory_id: number; entry_type: string; bucket: string; direction: string; amount_paisa: number }
      | undefined
    if (
      !orig ||
      orig.entry_type === 'reversal' ||
      orig.factory_id !== r.factory_id ||
      orig.bucket !== r.bucket ||
      orig.direction === r.direction ||
      orig.amount_paisa !== r.amount_paisa
    ) {
      pushErr({
        code: 'MISMATCHED_LEDGER_REVERSAL',
        message: `Reversal entry ${r.entry_no} does not match original entry #${r.reversal_of_entry_id}.`,
        factoryId: r.factory_id,
        ledgerEntryId: r.id
      })
    }
  }

  // F2. Orphan ledger entry checks across ALL 6 source_types
  const orphanChecks: Array<{ sourceType: string; sql: string; code: string }> = [
    {
      sourceType: 'opening_balance',
      code: 'ORPHAN_OPENING_LEDGER',
      sql: `SELECT e.id, e.entry_no, e.factory_id FROM factory_ledger_entries e
            WHERE e.source_type = 'opening_balance'
              AND NOT EXISTS (SELECT 1 FROM factory_opening_balances ob WHERE ob.id = e.source_id)`
    },
    {
      sourceType: 'advance_adjustment',
      code: 'ORPHAN_ADJUSTMENT_LEDGER',
      sql: `SELECT e.id, e.entry_no, e.factory_id FROM factory_ledger_entries e
            WHERE e.source_type = 'advance_adjustment'
              AND NOT EXISTS (SELECT 1 FROM factory_advance_adjustments a WHERE a.id = e.source_id)`
    },
    {
      sourceType: 'inward_batch',
      code: 'ORPHAN_INWARD_LEDGER',
      sql: `SELECT e.id, e.entry_no, e.factory_id FROM factory_ledger_entries e
            WHERE e.source_type = 'inward_batch'
              AND NOT EXISTS (SELECT 1 FROM inward_batches b WHERE b.id = e.source_id)`
    },
    {
      sourceType: 'factory_payment',
      code: 'ORPHAN_PAYMENT_LEDGER',
      sql: `SELECT e.id, e.entry_no, e.factory_id FROM factory_ledger_entries e
            WHERE e.source_type = 'factory_payment'
              AND NOT EXISTS (SELECT 1 FROM factory_payments fp WHERE fp.id = e.source_id)`
    },
    {
      sourceType: 'factory_deduction',
      code: 'ORPHAN_DEDUCTION_LEDGER',
      sql: `SELECT e.id, e.entry_no, e.factory_id FROM factory_ledger_entries e
            WHERE e.source_type = 'factory_deduction'
              AND NOT EXISTS (SELECT 1 FROM factory_deductions fd WHERE fd.id = e.source_id)`
    }
  ]

  for (const chk of orphanChecks) {
    const orphans = db.prepare(chk.sql).all() as Array<{
      id: number
      entry_no: string
      factory_id: number
    }>
    for (const o of orphans) {
      pushErr({
        code: chk.code,
        message: `Orphan ${chk.sourceType} ledger entry ${o.entry_no}.`,
        factoryId: o.factory_id,
        ledgerEntryId: o.id
      })
    }
  }

  // F2b. Cross-table source factory ownership checks across all 5 parent source tables
  const ownershipChecks: Array<{ sourceType: string; sql: string; code: string }> = [
    {
      sourceType: 'opening_balance',
      code: 'SOURCE_FACTORY_MISMATCH',
      sql: `SELECT e.id, e.entry_no, e.factory_id, ob.factory_id AS src_factory_id
            FROM factory_ledger_entries e
            INNER JOIN factory_opening_balances ob ON ob.id = e.source_id
            WHERE e.source_type = 'opening_balance' AND ob.factory_id != e.factory_id`
    },
    {
      sourceType: 'advance_adjustment',
      code: 'SOURCE_FACTORY_MISMATCH',
      sql: `SELECT e.id, e.entry_no, e.factory_id, a.factory_id AS src_factory_id
            FROM factory_ledger_entries e
            INNER JOIN factory_advance_adjustments a ON a.id = e.source_id
            WHERE e.source_type = 'advance_adjustment' AND a.factory_id != e.factory_id`
    },
    {
      sourceType: 'inward_batch',
      code: 'SOURCE_FACTORY_MISMATCH',
      sql: `SELECT e.id, e.entry_no, e.factory_id, b.factory_id AS src_factory_id
            FROM factory_ledger_entries e
            INNER JOIN inward_batches b ON b.id = e.source_id
            WHERE e.source_type = 'inward_batch' AND b.factory_id != e.factory_id`
    },
    {
      sourceType: 'factory_payment',
      code: 'SOURCE_FACTORY_MISMATCH',
      sql: `SELECT e.id, e.entry_no, e.factory_id, fp.factory_id AS src_factory_id
            FROM factory_ledger_entries e
            INNER JOIN factory_payments fp ON fp.id = e.source_id
            WHERE e.source_type = 'factory_payment' AND fp.factory_id != e.factory_id`
    },
    {
      sourceType: 'factory_deduction',
      code: 'SOURCE_FACTORY_MISMATCH',
      sql: `SELECT e.id, e.entry_no, e.factory_id, fd.factory_id AS src_factory_id
            FROM factory_ledger_entries e
            INNER JOIN factory_deductions fd ON fd.id = e.source_id
            WHERE e.source_type = 'factory_deduction' AND fd.factory_id != e.factory_id`
    }
  ]

  for (const chk of ownershipChecks) {
    const mismatches = db.prepare(chk.sql).all() as Array<{
      id: number
      entry_no: string
      factory_id: number
      src_factory_id: number
    }>
    for (const m of mismatches) {
      pushErr({
        code: chk.code,
        message: `Ledger entry ${m.entry_no} (factory #${m.factory_id}) references ${chk.sourceType} owned by factory #${m.src_factory_id}.`,
        factoryId: m.factory_id,
        ledgerEntryId: m.id
      })
    }
  }

  // G. Factory-level mathematical identity checks (all integer paisa)
  for (const f of factoryRows) {
    const payable = computeFactoryPayablePaisa(db, f.id)
    const advance = computeUnadjustedAdvancePaisa(db, f.id)
    const genPool = computeGeneralUnallocatedPayablePoolPaisa(db, f.id)
    const poList = listPurchaseOutstandings(db, f.id)
    const poSum = poList.reduce((s, p) => s + p.outstandingPayablePaisa, 0)
    const advSources = listAdvanceSources(db, f.id)
    const advSourceSum = advSources.reduce((s, a) => s + a.remainingAmountPaisa, 0)

    if (!Number.isSafeInteger(payable) || !Number.isSafeInteger(advance)) {
      pushErr({
        code: 'NON_INTEGER_BALANCE',
        message: `Factory "${f.name}" has non-integer paisa balance.`,
        factoryId: f.id
      })
    }
    if (payable < 0) {
      pushErr({
        code: 'NEGATIVE_FACTORY_PAYABLE',
        message: `Factory "${f.name}" has negative payable: ${payable} paisa.`,
        factoryId: f.id
      })
    }
    if (advance < 0) {
      pushErr({
        code: 'NEGATIVE_UNADJUSTED_ADVANCE',
        message: `Factory "${f.name}" has negative unadjusted advance: ${advance} paisa.`,
        factoryId: f.id
      })
    }
    if (genPool < 0) {
      pushErr({
        code: 'NEGATIVE_GENERAL_POOL',
        message: `Factory "${f.name}" has negative general payable pool: ${genPool} paisa.`,
        factoryId: f.id
      })
    }
    for (const po of poList) {
      if (po.outstandingPayablePaisa < 0) {
        pushErr({
          code: 'NEGATIVE_PURCHASE_OUTSTANDING',
          message: `Purchase "${po.purchaseNo}" has negative outstanding: ${po.outstandingPayablePaisa} paisa.`,
          factoryId: f.id,
          purchaseId: po.purchaseId
        })
      }
    }
    for (const src of advSources) {
      if (src.consumedNetPaisa > src.originalAmountPaisa) {
        pushErr({
          code: 'OVERCONSUMED_ADVANCE_SOURCE',
          message: `Advance source "${src.sourceRef}" consumed (${src.consumedNetPaisa}) exceeds original (${src.originalAmountPaisa}).`,
          factoryId: f.id,
          ledgerEntryId: src.sourceLedgerEntryId
        })
      }
      if (src.remainingAmountPaisa < 0) {
        pushErr({
          code: 'NEGATIVE_ADVANCE_SOURCE',
          message: `Advance source "${src.sourceRef}" has negative remaining balance: ${src.remainingAmountPaisa} paisa.`,
          factoryId: f.id,
          ledgerEntryId: src.sourceLedgerEntryId
        })
      }
    }
    if (poSum + genPool !== payable) {
      pushErr({
        code: 'PAYABLE_IDENTITY_BROKEN',
        message: `Factory "${f.name}": PO sum (${poSum}) + General pool (${genPool}) != Payable (${payable}).`,
        factoryId: f.id
      })
    }
    if (advSourceSum !== advance) {
      pushErr({
        code: 'ADVANCE_IDENTITY_BROKEN',
        message: `Factory "${f.name}": Advance source sum (${advSourceSum}) != Unadjusted advance (${advance}).`,
        factoryId: f.id
      })
    }
  }

  return {
    ok: issues.length === 0,
    checkedFactories: factoryRows.length,
    issues
  }
}
