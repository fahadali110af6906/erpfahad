import type Database from 'better-sqlite3'
import {
  CustomerLedgerFilterSchema,
  originPriority,
  type CustomerLedgerDirection,
  type CustomerLedgerEntryType,
  type CustomerLedgerFilter,
  type CustomerLedgerStatementRow,
  type CustomerOriginKind,
  type CustomerReconciliationIssue,
  type CustomerReconciliationResult,
  type CustomerRecord,
  type CustomerStatementResult
} from '../../shared/customers'
import type { SessionUser } from '../services/authSession'

function nextLedgerSeq(db: Database.Database): number {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM customer_ledger_entries`)
    .get() as { max_id: number }
  const seqRow = db
    .prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'customer_ledger_entries'`)
    .get() as { seq: number } | undefined
  return Math.max(row.max_id, seqRow?.seq ?? 0) + 1
}

export function insertCustomerLedgerEntry(
  db: Database.Database,
  params: {
    idempotencyKey: string
    customerId: number
    entryDate: string
    entryType: CustomerLedgerEntryType
    direction: CustomerLedgerDirection
    amountPaisa: number
    description: string
    sourceType:
      | 'customer_opening_balance'
      | 'sales_invoice'
      | 'historical_import'
      | 'customer_receipt'
      | 'customer_advance_allocation'
    sourceId: number
    sourceRef: string
    originKind: CustomerOriginKind
    reversalOfEntryId?: number | null
    importBatchId?: number | null
    user: SessionUser
    createdAt?: string
  }
): number {
  if (!Number.isSafeInteger(params.amountPaisa) || params.amountPaisa <= 0) {
    throw new Error('Ledger amount must be a positive integer paisa value.')
  }
  const seq = nextLedgerSeq(db)
  const entryNo = `CLE-${String(seq).padStart(6, '0')}`
  const createdAt = params.createdAt ?? new Date().toISOString()

  const res = db
    .prepare(
      `INSERT INTO customer_ledger_entries (
         entry_no, idempotency_key, customer_id, entry_date, entry_type,
         direction, amount_paisa, description, source_type, source_id,
         source_ref, origin_kind, reversal_of_entry_id, import_batch_id,
         created_by_id, created_by_name, created_by_role, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entryNo,
      params.idempotencyKey,
      params.customerId,
      params.entryDate,
      params.entryType,
      params.direction,
      params.amountPaisa,
      params.description,
      params.sourceType,
      params.sourceId,
      params.sourceRef,
      params.originKind,
      params.reversalOfEntryId ?? null,
      params.importBatchId ?? null,
      params.user.userId,
      params.user.userName,
      params.user.userRole,
      createdAt
    )
  return Number(res.lastInsertRowid)
}

/**
 * Single financial source of truth: sums customer_ledger_entries ONLY.
 * Positive = DR (customer owes business); Negative = CR (credit balance).
 */
export function getCustomerBalancePaisa(db: Database.Database, customerId: number): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(
         CASE WHEN direction = 'debit' THEN amount_paisa ELSE -amount_paisa END
       ), 0) AS bal
       FROM customer_ledger_entries
       WHERE customer_id = ?`
    )
    .get(customerId) as { bal: number }
  return row.bal
}

function getCustomerRowBasic(db: Database.Database, customerId: number): CustomerRecord {
  const r = db
    .prepare(
      `SELECT id, customer_code, name, customer_type, contact_person, phone, city,
              address, notes, status, created_by_name, created_at, updated_at
       FROM customers WHERE id = ?`
    )
    .get(customerId) as
    | {
        id: number
        customer_code: string
        name: string
        customer_type: 'wholesaler' | 'retailer' | 'other'
        contact_person: string
        phone: string
        city: string
        address: string
        notes: string
        status: 'active' | 'inactive'
        created_by_name: string
        created_at: string
        updated_at: string
      }
    | undefined

  if (!r) throw new Error(`Customer #${customerId} not found.`)

  return {
    id: r.id,
    customerCode: r.customer_code,
    name: r.name,
    customerType: r.customer_type,
    contactPerson: r.contact_person,
    phone: r.phone,
    city: r.city,
    address: r.address,
    notes: r.notes,
    status: r.status,
    currentBalancePaisa: getCustomerBalancePaisa(db, r.id),
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

/**
 * Builds customer statement using the locked Model B deterministic ordering:
 * ORDER BY entry_date ASC, CASE origin_kind WHEN 'opening' THEN 0 WHEN 'historical' THEN 1 WHEN 'system' THEN 2 END ASC, id ASC
 */
export function getCustomerStatement(
  db: Database.Database,
  rawFilter: Partial<CustomerLedgerFilter>
): CustomerStatementResult {
  const filter = CustomerLedgerFilterSchema.parse(rawFilter)
  const customer = getCustomerRowBasic(db, filter.customerId)

  const allEntries = db
    .prepare(
      `SELECT id, entry_no, entry_date, origin_kind, entry_type, source_ref,
              description, direction, amount_paisa
       FROM customer_ledger_entries
       WHERE customer_id = ?
       ORDER BY entry_date ASC,
                CASE origin_kind
                  WHEN 'opening' THEN 0
                  WHEN 'historical' THEN 1
                  WHEN 'system' THEN 2
                END ASC,
                id ASC`
    )
    .all(filter.customerId) as Array<{
    id: number
    entry_no: string
    entry_date: string
    origin_kind: CustomerOriginKind
    entry_type: CustomerLedgerEntryType
    source_ref: string
    description: string
    direction: CustomerLedgerDirection
    amount_paisa: number
  }>

  let running = 0
  let openingBalancePaisa = 0
  let periodDebitPaisa = 0
  let periodCreditPaisa = 0
  const rows: CustomerLedgerStatementRow[] = []

  for (const e of allEntries) {
    const dr = e.direction === 'debit' ? e.amount_paisa : 0
    const cr = e.direction === 'credit' ? e.amount_paisa : 0
    running += dr - cr

    if (e.origin_kind === 'opening') {
      openingBalancePaisa += dr - cr
    }
    if (filter.originKind !== 'all' && e.origin_kind !== filter.originKind) continue
    if (filter.dateFrom && e.entry_date < filter.dateFrom) continue
    if (filter.dateTo && e.entry_date > filter.dateTo) continue

    periodDebitPaisa += dr
    periodCreditPaisa += cr
    rows.push({
      id: e.id,
      entryNo: e.entry_no,
      entryDate: e.entry_date,
      originKind: e.origin_kind,
      originPriority: originPriority(e.origin_kind),
      entryType: e.entry_type,
      sourceRef: e.source_ref,
      description: e.description,
      debitPaisa: dr,
      creditPaisa: cr,
      runningBalancePaisa: running
    })
  }

  return {
    customer,
    dateFrom: filter.dateFrom,
    dateTo: filter.dateTo,
    openingBalancePaisa,
    periodDebitPaisa,
    periodCreditPaisa,
    closingBalancePaisa: running,
    rows,
    generatedAt: new Date().toISOString()
  }
}

/**
 * Independent reconciliation audit verifying invoice<->ledger, reversal<->stock,
 * opening-balance 1:1 parity, and draft/rejected isolation.
 */
export function reconcileCustomerLedger(
  db: Database.Database,
  customerId?: number
): CustomerReconciliationResult {
  const issues: CustomerReconciliationIssue[] = []
  const whereCust = customerId ? 'WHERE customer_id = ?' : ''
  const args = customerId ? [customerId] : []

  // 1. Draft / rejected / cancelled drafts must never have SINV, stock tx, or ledger entry
  const badDrafts = db
    .prepare(
      `SELECT id, draft_no, status, invoice_no, stock_transaction_id, ledger_entry_id
       FROM sales_invoices
       ${customerId ? 'WHERE customer_id = ? AND' : 'WHERE'}
       status IN ('draft', 'rejected', 'cancelled_draft')
       AND (invoice_no IS NOT NULL OR stock_transaction_id IS NOT NULL OR ledger_entry_id IS NOT NULL)`
    )
    .all(...args) as Array<{ id: number; draft_no: string; status: string }>
  for (const d of badDrafts) {
    issues.push({
      severity: 'error',
      code: 'DRAFT_HAS_POSTING',
      message: `Non-posted invoice ${d.draft_no} (${d.status}) has unexpected posting reference.`
    })
  }

  // 2. Approved / reversed invoices must match exactly one debit ledger entry
  const posted = db
    .prepare(
      `SELECT id, invoice_no, customer_id, net_total_paisa, status, ledger_entry_id,
              stock_transaction_id, reversal_mode, stock_restored,
              reversal_stock_transaction_id, reversal_ledger_entry_id
       FROM sales_invoices
       ${customerId ? 'WHERE customer_id = ? AND' : 'WHERE'}
       status IN ('approved', 'reversed')`
    )
    .all(...args) as Array<{
    id: number
    invoice_no: string
    customer_id: number
    net_total_paisa: number
    status: string
    ledger_entry_id: number | null
    stock_transaction_id: number | null
    reversal_mode: string | null
    stock_restored: number
    reversal_stock_transaction_id: number | null
    reversal_ledger_entry_id: number | null
  }>

  for (const inv of posted) {
    const le = inv.ledger_entry_id
      ? (db
          .prepare(
            `SELECT id, customer_id, direction, amount_paisa, entry_type
             FROM customer_ledger_entries WHERE id = ?`
          )
          .get(inv.ledger_entry_id) as
          | { id: number; customer_id: number; direction: string; amount_paisa: number; entry_type: string }
          | undefined)
      : undefined

    if (
      !le ||
      le.customer_id !== inv.customer_id ||
      le.direction !== 'debit' ||
      le.amount_paisa !== inv.net_total_paisa ||
      le.entry_type !== 'sales_invoice'
    ) {
      issues.push({
        severity: 'error',
        code: 'INVOICE_LEDGER_MISMATCH',
        message: `Invoice ${inv.invoice_no} debit ledger entry is missing or mismatched.`
      })
    }

    if (inv.status === 'reversed') {
      if (
        inv.reversal_mode !== 'pre_handover' ||
        inv.stock_restored !== 1 ||
        !inv.reversal_stock_transaction_id ||
        !inv.reversal_ledger_entry_id
      ) {
        issues.push({
          severity: 'error',
          code: 'INVALID_REVERSAL_MODE',
          message: `Reversed invoice ${inv.invoice_no} violates pre_handover stock-restoration invariant.`
        })
      }
      const revLe = inv.reversal_ledger_entry_id
        ? (db
            .prepare(
              `SELECT direction, amount_paisa, reversal_of_entry_id, entry_type
               FROM customer_ledger_entries WHERE id = ?`
            )
            .get(inv.reversal_ledger_entry_id) as
            | { direction: string; amount_paisa: number; reversal_of_entry_id: number | null; entry_type: string }
            | undefined)
        : undefined
      if (
        !revLe ||
        revLe.direction !== 'credit' ||
        revLe.amount_paisa !== inv.net_total_paisa ||
        revLe.reversal_of_entry_id !== inv.ledger_entry_id ||
        revLe.entry_type !== 'sales_invoice_reversal'
      ) {
        issues.push({
          severity: 'error',
          code: 'REVERSAL_LEDGER_MISMATCH',
          message: `Reversed invoice ${inv.invoice_no} credit reversal entry is missing or mismatched.`
        })
      }
    }
  }

  // 3. Opening balance 1:1 parity against authoritative customer_ledger_entries
  const openings = db
    .prepare(
      `SELECT id, customer_id, as_of_date, direction, amount_paisa, ledger_entry_id, status
       FROM customer_opening_balances ${whereCust}`
    )
    .all(...args) as Array<{
    id: number
    customer_id: number
    as_of_date: string
    direction: string
    amount_paisa: number
    ledger_entry_id: number
    status: string
  }>

  for (const ob of openings) {
    const le = db
      .prepare(
        `SELECT customer_id, entry_date, direction, amount_paisa, entry_type
         FROM customer_ledger_entries WHERE id = ?`
      )
      .get(ob.ledger_entry_id) as
      | { customer_id: number; entry_date: string; direction: string; amount_paisa: number; entry_type: string }
      | undefined
    if (
      !le ||
      le.customer_id !== ob.customer_id ||
      le.entry_date !== ob.as_of_date ||
      le.direction !== ob.direction ||
      le.amount_paisa !== ob.amount_paisa ||
      le.entry_type !== 'opening_balance'
    ) {
      issues.push({
        severity: 'error',
        code: 'OPENING_METADATA_MISMATCH',
        message: `Opening balance #${ob.id} does not match authoritative ledger entry #${ob.ledger_entry_id}.`
      })
    }
  }

  return {
    ok: issues.every((i) => i.severity !== 'error'),
    checkedAt: new Date().toISOString(),
    issues
  }
}
