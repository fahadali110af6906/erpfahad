import type Database from 'better-sqlite3'
import {
  AllocateAdvanceInputSchema,
  CreateReceiptDraftInputSchema,
  ReverseReceiptInputSchema,
  TransitionChequeInputSchema,
  type AllocateAdvanceInput,
  type CreateReceiptDraftInput,
  type CustomerChequeEventRecord,
  type CustomerChequeRecord,
  type CustomerReceiptAllocationRecord,
  type CustomerReceiptRecord,
  type InvoiceOutstandingRow,
  type ReverseReceiptInput,
  type TransitionChequeInput
} from '../../shared/customerReceipts'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'
import { insertCustomerLedgerEntry } from './customerLedgerRepository'

function nextReceiptNo(db: Database.Database): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM customer_receipts`)
    .get() as { max_id: number }
  return `RCPT-${String(row.max_id + 1).padStart(6, '0')}`
}

export function getInvoiceOutstandingPaisa(db: Database.Database, invoiceId: number): number {
  const inv = db
    .prepare(`SELECT net_total_paisa, status FROM sales_invoices WHERE id = ?`)
    .get(invoiceId) as { net_total_paisa: number; status: string } | undefined
  if (!inv || inv.status !== 'approved') return 0

  const rcptPaid = db
    .prepare(
      `SELECT COALESCE(SUM(allocated_paisa), 0) AS s
       FROM customer_receipt_allocations
       WHERE invoice_id = ? AND status = 'posted'`
    )
    .get(invoiceId) as { s: number }
  const advPaid = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS s
       FROM customer_advance_allocations
       WHERE invoice_id = ?`
    )
    .get(invoiceId) as { s: number }
  return Math.max(0, inv.net_total_paisa - rcptPaid.s - advPaid.s)
}

export function listCustomerInvoiceOutstandings(
  db: Database.Database,
  customerId: number
): InvoiceOutstandingRow[] {
  requirePermission('customer_receipt.view', 'List Customer Outstanding Invoices')
  const rows = db
    .prepare(
      `SELECT id, invoice_no, invoice_date, net_total_paisa
       FROM sales_invoices
       WHERE customer_id = ? AND status = 'approved'
       ORDER BY invoice_date ASC, id ASC`
    )
    .all(customerId) as Array<{
    id: number
    invoice_no: string
    invoice_date: string
    net_total_paisa: number
  }>
  return rows.map((r) => {
    const outstanding = getInvoiceOutstandingPaisa(db, r.id)
    return {
      invoiceId: r.id,
      invoiceNo: r.invoice_no,
      invoiceDate: r.invoice_date,
      netTotalPaisa: r.net_total_paisa,
      paidPaisa: r.net_total_paisa - outstanding,
      outstandingPaisa: outstanding
    }
  })
}

function getRemainingAdvanceForReceipt(db: Database.Database, receiptId: number, origAdvance: number): number {
  const used = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paisa), 0) AS s
       FROM customer_advance_allocations WHERE source_receipt_id = ?`
    )
    .get(receiptId) as { s: number }
  return Math.max(0, origAdvance - used.s)
}

function mapChequeRecord(db: Database.Database, receiptId: number): CustomerChequeRecord | null {
  const ch = db
    .prepare(
      `SELECT ch.*, r.receipt_no, c.name AS customer_name
       FROM customer_cheques ch
       JOIN customer_receipts r ON r.id = ch.receipt_id
       JOIN customers c ON c.id = ch.customer_id
       WHERE ch.receipt_id = ?`
    )
    .get(receiptId) as Record<string, unknown> | undefined
  if (!ch) return null

  const events = (
    db
      .prepare(
        `SELECT id, from_status, to_status, event_date, notes, created_by_name, created_at
         FROM customer_cheque_events WHERE cheque_id = ? ORDER BY id ASC`
      )
      .all(Number(ch.id)) as Array<Record<string, unknown>>
  ).map<CustomerChequeEventRecord>((e) => ({
    id: Number(e.id),
    fromStatus: e.from_status ? String(e.from_status) : null,
    toStatus: e.to_status as CustomerChequeEventRecord['toStatus'],
    eventDate: String(e.event_date),
    notes: String(e.notes ?? ''),
    createdByName: String(e.created_by_name),
    createdAt: String(e.created_at)
  }))

  return {
    id: Number(ch.id),
    receiptId: Number(ch.receipt_id),
    receiptNo: String(ch.receipt_no),
    customerId: Number(ch.customer_id),
    customerName: String(ch.customer_name),
    chequeNo: String(ch.cheque_no),
    bankName: String(ch.bank_name),
    chequeDate: String(ch.cheque_date),
    amountPaisa: Number(ch.amount_paisa),
    status: ch.status as CustomerChequeRecord['status'],
    events
  }
}

function mapReceiptRecord(db: Database.Database, id: number): CustomerReceiptRecord {
  const r = db
    .prepare(
      `SELECT cr.*, c.customer_code, c.name AS customer_name
       FROM customer_receipts cr
       JOIN customers c ON c.id = cr.customer_id
       WHERE cr.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined
  if (!r) throw new Error(`Customer receipt #${id} not found.`)

  const allocs = (
    db
      .prepare(
        `SELECT a.id, a.invoice_id, si.invoice_no, a.allocated_paisa, a.status
         FROM customer_receipt_allocations a
         JOIN sales_invoices si ON si.id = a.invoice_id
         WHERE a.receipt_id = ?
         ORDER BY a.id ASC`
      )
      .all(id) as Array<Record<string, unknown>>
  ).map<CustomerReceiptAllocationRecord>((a) => ({
    id: Number(a.id),
    invoiceId: Number(a.invoice_id),
    invoiceNo: a.invoice_no ? String(a.invoice_no) : null,
    allocatedPaisa: Number(a.allocated_paisa),
    status: a.status as 'posted' | 'reversed'
  }))

  const origAdvance = Number(r.unallocated_advance_paisa)
  const status = r.status as CustomerReceiptRecord['status']
  return {
    id: Number(r.id),
    receiptNo: String(r.receipt_no),
    customerId: Number(r.customer_id),
    customerCode: String(r.customer_code),
    customerName: String(r.customer_name),
    receiptDate: String(r.receipt_date),
    paymentMethod: r.payment_method as CustomerReceiptRecord['paymentMethod'],
    referenceNo: String(r.reference_no ?? ''),
    amountPaisa: Number(r.amount_paisa),
    allocatedPaisa: Number(r.allocated_paisa),
    unallocatedAdvancePaisa: origAdvance,
    remainingAdvancePaisa:
      status === 'posted' ? getRemainingAdvanceForReceipt(db, Number(r.id), origAdvance) : 0,
    status,
    notes: String(r.notes ?? ''),
    ledgerEntryId: r.ledger_entry_id ? Number(r.ledger_entry_id) : null,
    reversalLedgerEntryId: r.reversal_ledger_entry_id ? Number(r.reversal_ledger_entry_id) : null,
    reversalReason: r.reversal_reason ? String(r.reversal_reason) : null,
    createdByName: String(r.created_by_name),
    approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    allocations: allocs,
    cheque: mapChequeRecord(db, Number(r.id))
  }
}

export function listCustomerReceipts(
  db: Database.Database,
  customerId?: number
): CustomerReceiptRecord[] {
  requirePermission('customer_receipt.view', 'List Customer Receipts')
  const rows = customerId
    ? (db
        .prepare(`SELECT id FROM customer_receipts WHERE customer_id = ? ORDER BY id DESC`)
        .all(customerId) as Array<{ id: number }>)
    : (db.prepare(`SELECT id FROM customer_receipts ORDER BY id DESC`).all() as Array<{
        id: number
      }>)
  return rows.map((r) => mapReceiptRecord(db, r.id))
}

export function createCustomerReceiptDraft(
  db: Database.Database,
  rawInput: CreateReceiptDraftInput
): CustomerReceiptRecord {
  const actor = requirePermission('customer_receipt.draft.create', 'Create Receipt Draft')
  const input = CreateReceiptDraftInputSchema.parse(rawInput)

  const customer = db
    .prepare(`SELECT id, status FROM customers WHERE id = ?`)
    .get(input.customerId) as { id: number; status: string } | undefined
  if (!customer) throw new Error(`Customer #${input.customerId} not found.`)

  const amountPaisa = realPkrToPaisaStrict(input.amountPkr, 'receipt amount')
  if (input.paymentMethod === 'cheque') {
    if (!input.chequeNo?.trim() || !input.bankName?.trim() || !input.chequeDate) {
      throw new Error('Cheque number, bank name, and cheque date are required for cheque receipts.')
    }
  }

  // Duplicate payment reference check
  const normRef = input.referenceNo.trim()
  if (normRef) {
    const dup = db
      .prepare(
        `SELECT receipt_no FROM customer_receipts
         WHERE payment_method = ? AND reference_no = ? COLLATE NOCASE
           AND status NOT IN ('cancelled', 'bounced', 'reversed')`
      )
      .get(input.paymentMethod, normRef) as { receipt_no: string } | undefined
    if (dup) {
      throw new Error(
        `Duplicate payment reference "${normRef}" for ${input.paymentMethod} (already used in ${dup.receipt_no}).`
      )
    }
  }

  let totalAllocated = 0
  const allocs: Array<{ invoiceId: number; amountPaisa: number }> = []
  const seenInvoices = new Set<number>()
  for (const a of input.allocations) {
    if (seenInvoices.has(a.invoiceId)) {
      throw new Error(`Duplicate allocation entry for invoice #${a.invoiceId}.`)
    }
    seenInvoices.add(a.invoiceId)
    const inv = db
      .prepare(`SELECT id, customer_id, status FROM sales_invoices WHERE id = ?`)
      .get(a.invoiceId) as { id: number; customer_id: number; status: string } | undefined
    if (!inv || inv.customer_id !== input.customerId || inv.status !== 'approved') {
      throw new Error(`Invoice #${a.invoiceId} is not an approved invoice for this customer.`)
    }
    const allocPaisa = realPkrToPaisaStrict(a.amountPkr, 'allocation amount')
    const outstanding = getInvoiceOutstandingPaisa(db, a.invoiceId)
    if (allocPaisa > outstanding) {
      throw new Error(
        `Allocation exceeds invoice #${a.invoiceId} outstanding balance (outstanding: ${outstanding} paisa).`
      )
    }
    totalAllocated += allocPaisa
    allocs.push({ invoiceId: a.invoiceId, amountPaisa: allocPaisa })
  }

  if (totalAllocated > amountPaisa) {
    throw new Error('Total invoice allocations cannot exceed the receipt amount.')
  }
  const unallocatedAdvancePaisa = amountPaisa - totalAllocated

  let receiptId = 0
  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    const receiptNo = nextReceiptNo(db)
    const res = db
      .prepare(
        `INSERT INTO customer_receipts (
           receipt_no, customer_id, receipt_date, payment_method, reference_no,
           amount_paisa, allocated_paisa, unallocated_advance_paisa, status,
           notes, created_by_id, created_by_name, created_by_role, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?)`
      )
      .run(
        receiptNo,
        input.customerId,
        input.receiptDate,
        input.paymentMethod,
        normRef,
        amountPaisa,
        totalAllocated,
        unallocatedAdvancePaisa,
        input.notes,
        actor.userId,
        actor.userName,
        actor.userRole,
        now
      )
    receiptId = Number(res.lastInsertRowid)

    const insAlloc = db.prepare(
      `INSERT INTO customer_receipt_allocations (receipt_id, invoice_id, allocated_paisa, status, created_at)
       VALUES (?, ?, ?, 'posted', ?)`
    )
    for (const a of allocs) {
      insAlloc.run(receiptId, a.invoiceId, a.amountPaisa, now)
    }

    if (input.paymentMethod === 'cheque') {
      const chRes = db
        .prepare(
          `INSERT INTO customer_cheques (
             receipt_id, customer_id, cheque_no, bank_name, cheque_date,
             amount_paisa, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'issued_pending', ?, ?)`
        )
        .run(
          receiptId,
          input.customerId,
          input.chequeNo!.trim(),
          input.bankName!.trim(),
          input.chequeDate!,
          amountPaisa,
          now,
          now
        )
      db.prepare(
        `INSERT INTO customer_cheque_events (
           cheque_id, from_status, to_status, event_date, notes,
           created_by_id, created_by_name, created_at
         ) VALUES (?, NULL, 'issued_pending', ?, 'Cheque draft recorded', ?, ?, ?)`
      ).run(Number(chRes.lastInsertRowid), input.receiptDate, actor.userId, actor.userName, now)
    }

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer_receipt.draft_created',
      targetType: 'customer_receipt',
      targetId: String(receiptId),
      outcome: 'success',
      details: { receiptNo, paymentMethod: input.paymentMethod, amountPaisa, unallocatedAdvancePaisa }
    })
  })
  tx.immediate()

  return mapReceiptRecord(db, receiptId)
}

/**
 * Owner-only approval:
 * - For non-cheque methods: immediately posts credit entry to customer_ledger_entries.
 * - For cheque method: moves to 'pending_clearance' with ZERO ledger impact until cheque is cleared!
 */
export function approveCustomerReceipt(
  db: Database.Database,
  receiptId: number
): CustomerReceiptRecord {
  const actor = requireOwnerRole('Approve Customer Receipt')
  const tx = db.transaction(() => {
    const r = db.prepare(`SELECT * FROM customer_receipts WHERE id = ?`).get(receiptId) as
      | Record<string, unknown>
      | undefined
    if (!r) throw new Error(`Receipt #${receiptId} not found.`)
    if (r.status !== 'draft') {
      throw new Error(`Receipt cannot be approved (status: ${String(r.status)}).`)
    }
    const now = new Date().toISOString()

    if (r.payment_method === 'cheque') {
      db.prepare(
        `UPDATE customer_receipts SET status = 'pending_clearance', approved_by_id = ?, approved_by_name = ?, approved_at = ?
         WHERE id = ?`
      ).run(actor.userId, actor.userName, now, receiptId)
      appendAuditEvent(db, {
        actorUserId: actor.userId,
        actorUsername: actor.userName,
        actorRole: actor.userRole,
        eventType: 'customer_receipt.pending_clearance',
        targetType: 'customer_receipt',
        targetId: String(receiptId),
        outcome: 'success',
        details: { receiptNo: r.receipt_no }
      })
      return
    }

    const ledgerEntryId = insertCustomerLedgerEntry(db, {
      idempotencyKey: `cust_rcpt_post:${receiptId}`,
      customerId: Number(r.customer_id),
      entryDate: String(r.receipt_date),
      entryType: 'customer_receipt',
      direction: 'credit',
      amountPaisa: Number(r.amount_paisa),
      description: `Customer Receipt ${String(r.receipt_no)} (${String(r.payment_method)})`,
      sourceType: 'customer_receipt',
      sourceId: receiptId,
      sourceRef: String(r.receipt_no),
      originKind: 'system',
      user: actor,
      createdAt: now
    })

    db.prepare(
      `UPDATE customer_receipts
       SET status = 'posted', ledger_entry_id = ?, approved_by_id = ?, approved_by_name = ?, approved_at = ?
       WHERE id = ?`
    ).run(ledgerEntryId, actor.userId, actor.userName, now, receiptId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer_receipt.approved',
      targetType: 'customer_receipt',
      targetId: String(receiptId),
      outcome: 'success',
      details: { receiptNo: r.receipt_no, amountPaisa: r.amount_paisa, ledgerEntryId }
    })
  })
  tx.immediate()
  return mapReceiptRecord(db, receiptId)
}

/**
 * Owner-only cheque lifecycle transition.
 * ONLY 'cleared' posts the credit ledger entry; 'bounced' & 'cancelled' leave ZERO ledger impact.
 */
export function transitionCustomerCheque(
  db: Database.Database,
  rawInput: TransitionChequeInput
): CustomerReceiptRecord {
  const actor = requireOwnerRole('Manage Customer Cheque')
  const input = TransitionChequeInputSchema.parse(rawInput)
  let receiptId = 0

  const tx = db.transaction(() => {
    const ch = db.prepare(`SELECT * FROM customer_cheques WHERE id = ?`).get(input.chequeId) as
      | Record<string, unknown>
      | undefined
    if (!ch) throw new Error(`Cheque #${input.chequeId} not found.`)
    if (ch.status !== 'issued_pending') {
      throw new Error(`Cheque cannot transition from terminal status "${String(ch.status)}".`)
    }
    receiptId = Number(ch.receipt_id)
    const rcpt = db.prepare(`SELECT * FROM customer_receipts WHERE id = ?`).get(receiptId) as Record<
      string,
      unknown
    >
    const now = new Date().toISOString()

    db.prepare(`UPDATE customer_cheques SET status = ?, updated_at = ? WHERE id = ?`).run(
      input.targetStatus,
      now,
      input.chequeId
    )
    db.prepare(
      `INSERT INTO customer_cheque_events (
         cheque_id, from_status, to_status, event_date, notes,
         created_by_id, created_by_name, created_at
       ) VALUES (?, 'issued_pending', ?, ?, ?, ?, ?, ?)`
    ).run(input.chequeId, input.targetStatus, input.eventDate, input.notes, actor.userId, actor.userName, now)

    if (input.targetStatus === 'cleared') {
      const ledgerEntryId = insertCustomerLedgerEntry(db, {
        idempotencyKey: `cust_rcpt_post:${receiptId}`,
        customerId: Number(rcpt.customer_id),
        entryDate: input.eventDate,
        entryType: 'customer_receipt',
        direction: 'credit',
        amountPaisa: Number(rcpt.amount_paisa),
        description: `Cleared Cheque Receipt ${String(rcpt.receipt_no)} (#${String(ch.cheque_no)})`,
        sourceType: 'customer_receipt',
        sourceId: receiptId,
        sourceRef: String(rcpt.receipt_no),
        originKind: 'system',
        user: actor,
        createdAt: now
      })
      db.prepare(`UPDATE customer_receipts SET status = 'posted', ledger_entry_id = ? WHERE id = ?`).run(
        ledgerEntryId,
        receiptId
      )
    } else {
      db.prepare(`UPDATE customer_receipts SET status = ? WHERE id = ?`).run(
        input.targetStatus,
        receiptId
      )
      db.prepare(
        `UPDATE customer_receipt_allocations SET status = 'reversed' WHERE receipt_id = ?`
      ).run(receiptId)
    }

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: `customer_cheque.${input.targetStatus}`,
      targetType: 'customer_cheque',
      targetId: String(input.chequeId),
      outcome: 'success',
      details: { receiptNo: rcpt.receipt_no, chequeNo: ch.cheque_no }
    })
  })
  tx.immediate()
  return mapReceiptRecord(db, receiptId)
}

/**
 * Owner-only traceable receipt reversal: inserts exact opposite DEBIT ledger entry,
 * never edits/deletes original ledger row.
 */
export function reverseCustomerReceipt(
  db: Database.Database,
  rawInput: ReverseReceiptInput
): CustomerReceiptRecord {
  const actor = requireOwnerRole('Reverse Customer Receipt')
  const input = ReverseReceiptInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const r = db.prepare(`SELECT * FROM customer_receipts WHERE id = ?`).get(input.receiptId) as
      | Record<string, unknown>
      | undefined
    if (!r) throw new Error(`Receipt #${input.receiptId} not found.`)
    if (r.status !== 'posted') {
      throw new Error(`Only posted receipts can be reversed (status: ${String(r.status)}).`)
    }
    const usedAdv = db
      .prepare(`SELECT COALESCE(SUM(amount_paisa), 0) AS s FROM customer_advance_allocations WHERE source_receipt_id = ?`)
      .get(input.receiptId) as { s: number }
    if (usedAdv.s > 0) {
      throw new Error('Cannot reverse receipt whose unallocated advance has already been applied.')
    }

    const now = new Date().toISOString()
    const revLedgerId = insertCustomerLedgerEntry(db, {
      idempotencyKey: `cust_rcpt_rev:${input.receiptId}`,
      customerId: Number(r.customer_id),
      entryDate: now.slice(0, 10),
      entryType: 'customer_receipt_reversal',
      direction: 'debit',
      amountPaisa: Number(r.amount_paisa),
      description: `Reversal of Receipt ${String(r.receipt_no)}: ${input.reason}`,
      sourceType: 'customer_receipt',
      sourceId: input.receiptId,
      sourceRef: `REV-${String(r.receipt_no)}`,
      originKind: 'system',
      reversalOfEntryId: Number(r.ledger_entry_id),
      user: actor,
      createdAt: now
    })

    db.prepare(
      `UPDATE customer_receipt_allocations SET status = 'reversed' WHERE receipt_id = ?`
    ).run(input.receiptId)
    db.prepare(
      `UPDATE customer_receipts
       SET status = 'reversed', reversal_ledger_entry_id = ?, reversal_reason = ?,
           reversed_by_id = ?, reversed_by_name = ?, reversed_at = ?
       WHERE id = ?`
    ).run(revLedgerId, input.reason, actor.userId, actor.userName, now, input.receiptId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer_receipt.reversed',
      targetType: 'customer_receipt',
      targetId: String(input.receiptId),
      outcome: 'success',
      details: { receiptNo: r.receipt_no, reason: input.reason }
    })
  })
  tx.immediate()
  return mapReceiptRecord(db, input.receiptId)
}

/**
 * Owner-only: atomically allocates an existing unallocated customer advance to an approved invoice.
 */
export function allocateCustomerAdvance(
  db: Database.Database,
  rawInput: AllocateAdvanceInput
): CustomerReceiptRecord {
  const actor = requireOwnerRole('Allocate Customer Advance')
  const input = AllocateAdvanceInputSchema.parse(rawInput)
  const amountPaisa = realPkrToPaisaStrict(input.amountPkr, 'advance allocation amount')

  const tx = db.transaction(() => {
    const src = db
      .prepare(`SELECT * FROM customer_receipts WHERE id = ?`)
      .get(input.sourceReceiptId) as Record<string, unknown> | undefined
    if (!src || src.status !== 'posted' || Number(src.customer_id) !== input.customerId) {
      throw new Error('Source receipt must be a posted receipt for this customer.')
    }
    const remAdv = getRemainingAdvanceForReceipt(
      db,
      input.sourceReceiptId,
      Number(src.unallocated_advance_paisa)
    )
    if (amountPaisa > remAdv) {
      throw new Error(`Insufficient unallocated advance (remaining: ${remAdv} paisa).`)
    }
    const inv = db
      .prepare(`SELECT id, customer_id, status FROM sales_invoices WHERE id = ?`)
      .get(input.invoiceId) as { id: number; customer_id: number; status: string } | undefined
    if (!inv || inv.customer_id !== input.customerId || inv.status !== 'approved') {
      throw new Error('Target invoice must be an approved invoice for this customer.')
    }
    const out = getInvoiceOutstandingPaisa(db, input.invoiceId)
    if (amountPaisa > out) {
      throw new Error(`Allocation exceeds invoice outstanding (${out} paisa).`)
    }

    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO customer_advance_allocations (
         customer_id, source_receipt_id, invoice_id, amount_paisa,
         allocation_date, notes, created_by_id, created_by_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      input.customerId,
      input.sourceReceiptId,
      input.invoiceId,
      amountPaisa,
      input.allocationDate,
      input.notes,
      actor.userId,
      actor.userName,
      now
    )

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer_advance.allocated',
      targetType: 'customer_receipt',
      targetId: String(input.sourceReceiptId),
      outcome: 'success',
      details: { invoiceId: input.invoiceId, amountPaisa }
    })
  })
  tx.immediate()
  return mapReceiptRecord(db, input.sourceReceiptId)
}
