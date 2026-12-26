import type Database from 'better-sqlite3'
import { expectedPairsPerSize, SHOE_SIZES, type PackingType } from '../../shared/catalog'
import { pkrInputToPaisaAllowZero, realPkrToPaisaStrict } from '../../shared/factoryLedger'
import { expandPacketsToSizes } from '../../shared/inventory'
import {
  CancelDraftInputSchema,
  RejectDraftInputSchema,
  ReverseInvoiceInputSchema,
  SalesInvoiceFilterSchema,
  SaveSalesDraftInputSchema,
  type CancelDraftInput,
  type RejectDraftInput,
  type ReverseInvoiceInput,
  type SalesInvoiceFilter,
  type SalesInvoiceLineRecord,
  type SalesInvoiceRecord,
  type SaveSalesDraftInput
} from '../../shared/salesInvoices'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'
import { insertCustomerLedgerEntry } from './customerLedgerRepository'

function nextDraftNo(db: Database.Database): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM sales_invoices`)
    .get() as { max_id: number }
  const seqRow = db
    .prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'sales_invoices'`)
    .get() as { seq: number } | undefined
  return `DRF-${String(Math.max(row.max_id, seqRow?.seq ?? 0) + 1).padStart(6, '0')}`
}

function nextOfficialInvoiceNo(db: Database.Database): string {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM sales_invoices WHERE invoice_no IS NOT NULL`
    )
    .get() as { cnt: number }
  let seq = row.cnt + 1
  while (
    db
      .prepare(`SELECT 1 FROM sales_invoices WHERE invoice_no = ?`)
      .get(`SINV-${String(seq).padStart(6, '0')}`)
  ) {
    seq += 1
  }
  return `SINV-${String(seq).padStart(6, '0')}`
}

function mapInvoiceRecord(db: Database.Database, id: number): SalesInvoiceRecord {
  const r = db
    .prepare(
      `SELECT si.*, c.customer_code, c.name AS customer_name,
              sl.code AS location_code, sl.name AS location_name
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       JOIN stock_locations sl ON sl.id = si.location_id
       WHERE si.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined
  if (!r) throw new Error(`Sales invoice #${id} not found.`)

  const lineRows = db
    .prepare(
      `SELECT l.*, d.article_code, d.name AS design_name, pc.color_name
       FROM sales_invoice_lines l
       JOIN product_designs d ON d.id = l.design_id
       JOIN product_colors pc ON pc.id = l.color_id
       WHERE l.invoice_id = ?
       ORDER BY l.line_no ASC`
    )
    .all(id) as Array<Record<string, unknown>>

  const sizeStmt = db.prepare(
    `SELECT size, pairs_qty FROM sales_invoice_line_size_quantities WHERE invoice_line_id = ? ORDER BY size ASC`
  )

  const lines: SalesInvoiceLineRecord[] = lineRows.map((l) => {
    const lineId = Number(l.id)
    const sizes = (sizeStmt.all(lineId) as Array<{ size: number; pairs_qty: number }>).map(
      (s) => ({ size: s.size, pairsQty: s.pairs_qty })
    )
    return {
      id: lineId,
      lineNo: Number(l.line_no),
      designId: Number(l.design_id),
      articleCode: String(l.article_code),
      designName: String(l.design_name),
      colorId: Number(l.color_id),
      colorName: String(l.color_name),
      packingType: l.packing_type as PackingType,
      packetCount: Number(l.packet_count),
      totalPairs: Number(l.total_pairs),
      catalogRatePaisa: Number(l.catalog_rate_paisa),
      unitRatePaisa: Number(l.unit_rate_paisa),
      lineGrossPaisa: Number(l.line_gross_paisa),
      lineDiscountPaisa: Number(l.line_discount_paisa),
      lineNetPaisa: Number(l.line_net_paisa),
      notes: String(l.notes ?? ''),
      sizes
    }
  })

  return {
    id: Number(r.id),
    draftNo: String(r.draft_no),
    invoiceNo: r.invoice_no ? String(r.invoice_no) : null,
    revisedFromInvoiceId: r.revised_from_invoice_id ? Number(r.revised_from_invoice_id) : null,
    customerId: Number(r.customer_id),
    customerCode: String(r.customer_code),
    customerName: String(r.customer_name),
    locationId: Number(r.location_id),
    locationCode: String(r.location_code),
    locationName: String(r.location_name),
    invoiceDate: String(r.invoice_date),
    status: r.status as SalesInvoiceRecord['status'],
    subtotalGrossPaisa: Number(r.subtotal_gross_paisa),
    lineDiscountTotalPaisa: Number(r.line_discount_total_paisa),
    invoiceDiscountPaisa: Number(r.invoice_discount_paisa),
    netTotalPaisa: Number(r.net_total_paisa),
    totalPackets6: Number(r.total_packets_6),
    totalPackets12: Number(r.total_packets_12),
    totalPairs: Number(r.total_pairs),
    hasRateOverride: Number(r.has_rate_override) === 1,
    notes: String(r.notes ?? ''),
    createdById: String(r.created_by_id),
    createdByName: String(r.created_by_name),
    createdByRole: String(r.created_by_role),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    rejectedByName: r.rejected_by_name ? String(r.rejected_by_name) : null,
    rejectedAt: r.rejected_at ? String(r.rejected_at) : null,
    rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
    approvedByName: r.approved_by_name ? String(r.approved_by_name) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    stockTransactionId: r.stock_transaction_id ? Number(r.stock_transaction_id) : null,
    ledgerEntryId: r.ledger_entry_id ? Number(r.ledger_entry_id) : null,
    reversedByName: r.reversed_by_name ? String(r.reversed_by_name) : null,
    reversedAt: r.reversed_at ? String(r.reversed_at) : null,
    reversalReason: r.reversal_reason ? String(r.reversal_reason) : null,
    reversalMode: r.reversal_mode ? 'pre_handover' : null,
    stockRestored: Number(r.stock_restored) === 1,
    lines
  }
}

export function listSalesInvoices(
  db: Database.Database,
  rawFilter?: Partial<SalesInvoiceFilter>
): SalesInvoiceRecord[] {
  requirePermission('sales.invoice.view', 'List Sales Invoices')
  const filter = SalesInvoiceFilterSchema.parse(rawFilter ?? {})
  const clauses: string[] = []
  const params: unknown[] = []

  if (filter.status !== 'all') {
    clauses.push('si.status = ?')
    params.push(filter.status)
  }
  if (filter.customerId) {
    clauses.push('si.customer_id = ?')
    params.push(filter.customerId)
  }
  if (filter.search) {
    const like = `%${filter.search}%`
    clauses.push(
      '(si.draft_no LIKE ? COLLATE NOCASE OR COALESCE(si.invoice_no, "") LIKE ? COLLATE NOCASE OR c.name LIKE ? COLLATE NOCASE OR c.customer_code LIKE ? COLLATE NOCASE)'
    )
    params.push(like, like, like, like)
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const ids = db
    .prepare(
      `SELECT si.id FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       ${where}
       ORDER BY si.id DESC`
    )
    .all(...params) as Array<{ id: number }>

  return ids.map((r) => mapInvoiceRecord(db, r.id))
}

export function getSalesInvoiceById(db: Database.Database, id: number): SalesInvoiceRecord {
  requirePermission('sales.invoice.view', 'View Sales Invoice')
  return mapInvoiceRecord(db, id)
}

export function saveSalesInvoiceDraft(
  db: Database.Database,
  rawInput: SaveSalesDraftInput
): SalesInvoiceRecord {
  const isEdit = Boolean(rawInput.id)
  const actor = requirePermission(
    isEdit ? 'sales.invoice.draft.edit' : 'sales.invoice.draft.create',
    isEdit ? 'Edit Draft Sales Invoice' : 'Create Draft Sales Invoice'
  )
  const input = SaveSalesDraftInputSchema.parse(rawInput)

  // Salesman default location restriction: SHOP only
  const loc = db
    .prepare(`SELECT id, code, is_active FROM stock_locations WHERE id = ?`)
    .get(input.locationId) as { id: number; code: string; is_active: number } | undefined
  if (!loc || loc.is_active !== 1) {
    throw new Error('Selected stock location is invalid or inactive.')
  }
  if (actor.userRole === 'salesman' && loc.code !== 'SHOP') {
    throw new Error('Salesman default access is restricted to SHOP location only.')
  }

  const customer = db
    .prepare(`SELECT id, status FROM customers WHERE id = ?`)
    .get(input.customerId) as { id: number; status: string } | undefined
  if (!customer || customer.status !== 'active') {
    throw new Error('Customer must exist and be active to create a sales invoice draft.')
  }

  let savedId = 0
  const tx = db.transaction(() => {
    const now = new Date().toISOString()

    // Compute strict integer paisa totals & verify rate overrides/discounts
    const seenLineKeys = new Set<string>()
    let subtotalGrossPaisa = 0
    let lineDiscountTotalPaisa = 0
    let totalPackets6 = 0
    let totalPackets12 = 0
    let totalPairs = 0
    let hasRateOverride = 0
    let needsDiscountPerm = false

    const computedLines = input.lines.map((line, idx) => {
      const lineKey = `${line.designId}:${line.colorId}:${line.packingType}`
      if (seenLineKeys.has(lineKey)) {
        throw new Error(
          `Line ${idx + 1}: Duplicate design/color/packing combination in this order. Adjust packet count on the existing line instead.`
        )
      }
      seenLineKeys.add(lineKey)
      const design = db
        .prepare(
          `SELECT d.id, d.status, pp.per_pair_price
           FROM product_designs d
           JOIN product_pricing pp ON pp.design_id = d.id
           WHERE d.id = ?`
        )
        .get(line.designId) as { id: number; status: string; per_pair_price: number } | undefined
      if (!design || design.status !== 'active') {
        throw new Error(`Line ${idx + 1}: Design is missing or inactive.`)
      }
      const color = db
        .prepare(`SELECT id FROM product_colors WHERE id = ? AND design_id = ?`)
        .get(line.colorId, line.designId) as { id: number } | undefined
      if (!color) {
        throw new Error(`Line ${idx + 1}: Color does not belong to selected design.`)
      }
      const packCfg = db
        .prepare(
          `SELECT id FROM packing_configurations WHERE design_id = ? AND packing_type = ? AND is_enabled = 1`
        )
        .get(line.designId, line.packingType) as { id: number } | undefined
      if (!packCfg) {
        throw new Error(`Line ${idx + 1}: Packing type ${line.packingType} is not enabled for this design.`)
      }

      const catalogRatePaisa = realPkrToPaisaStrict(design.per_pair_price, `line ${idx + 1} catalog rate`)
      const unitRatePaisa = realPkrToPaisaStrict(line.unitRatePkr, `line ${idx + 1} unit rate`)
      const lineDiscountPaisa = pkrInputToPaisaAllowZero(
        line.lineDiscountPkr ?? 0,
        `line ${idx + 1} discount`
      )
      if (unitRatePaisa !== catalogRatePaisa) hasRateOverride = 1
      if (unitRatePaisa !== catalogRatePaisa || lineDiscountPaisa > 0) needsDiscountPerm = true

      const pairsPerPacket = expectedPairsPerSize(line.packingType) * 6
      const linePairs = pairsPerPacket * line.packetCount
      const lineGrossPaisa = linePairs * unitRatePaisa
      if (!Number.isSafeInteger(lineGrossPaisa) || lineDiscountPaisa > lineGrossPaisa) {
        throw new Error(`Line ${idx + 1}: Invalid gross or discount amount.`)
      }
      const lineNetPaisa = lineGrossPaisa - lineDiscountPaisa

      subtotalGrossPaisa += lineGrossPaisa
      lineDiscountTotalPaisa += lineDiscountPaisa
      if (line.packingType === '6-pair') totalPackets6 += line.packetCount
      else totalPackets12 += line.packetCount
      totalPairs += linePairs

      return {
        lineNo: idx + 1,
        designId: line.designId,
        colorId: line.colorId,
        packingType: line.packingType,
        packetCount: line.packetCount,
        totalPairs: linePairs,
        catalogRatePaisa,
        unitRatePaisa,
        lineGrossPaisa,
        lineDiscountPaisa,
        lineNetPaisa,
        notes: line.notes ?? ''
      }
    })

    const invoiceDiscountPaisa = pkrInputToPaisaAllowZero(
      input.invoiceDiscountPkr ?? 0,
      'invoice discount'
    )
    if (invoiceDiscountPaisa > 0) needsDiscountPerm = true

    if (needsDiscountPerm) {
      requirePermission('sales.discount.apply', 'Apply Sales Discount or Rate Override')
    }

    const afterLineDiscounts = subtotalGrossPaisa - lineDiscountTotalPaisa
    if (invoiceDiscountPaisa > afterLineDiscounts) {
      throw new Error('Invoice discount cannot exceed subtotal after line discounts.')
    }
    const netTotalPaisa = afterLineDiscounts - invoiceDiscountPaisa
    if (netTotalPaisa <= 0) {
      throw new Error('Net invoice total must be greater than zero.')
    }

    if (input.id) {
      const existing = db
        .prepare(`SELECT id, status, created_by_id, draft_no FROM sales_invoices WHERE id = ?`)
        .get(input.id) as
        | { id: number; status: string; created_by_id: string; draft_no: string }
        | undefined
      if (!existing) throw new Error(`Draft invoice #${input.id} not found.`)
      if (existing.status !== 'draft') {
        throw new Error(`Only draft invoices can be edited (current status: ${existing.status}).`)
      }
      if (actor.userRole === 'salesman' && existing.created_by_id !== actor.userId) {
        throw new Error('Salesman can only edit their own draft invoices.')
      }

      db.prepare(
        `UPDATE sales_invoices
         SET customer_id = ?, location_id = ?, invoice_date = ?,
             subtotal_gross_paisa = ?, line_discount_total_paisa = ?,
             invoice_discount_paisa = ?, net_total_paisa = ?,
             total_packets_6 = ?, total_packets_12 = ?, total_pairs = ?,
             has_rate_override = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        input.customerId,
        input.locationId,
        input.invoiceDate,
        subtotalGrossPaisa,
        lineDiscountTotalPaisa,
        invoiceDiscountPaisa,
        netTotalPaisa,
        totalPackets6,
        totalPackets12,
        totalPairs,
        hasRateOverride,
        input.notes,
        now,
        input.id
      )
      db.prepare(`DELETE FROM sales_invoice_lines WHERE invoice_id = ?`).run(input.id)
      savedId = input.id
    } else {
      const draftNo = nextDraftNo(db)
      const res = db
        .prepare(
          `INSERT INTO sales_invoices (
             draft_no, invoice_no, revised_from_invoice_id, customer_id, location_id,
             invoice_date, status, subtotal_gross_paisa, line_discount_total_paisa,
             invoice_discount_paisa, net_total_paisa, total_packets_6, total_packets_12,
             total_pairs, has_rate_override, notes, created_by_id, created_by_name,
             created_by_role, created_at, updated_at
           ) VALUES (?, NULL, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          draftNo,
          input.revisedFromInvoiceId ?? null,
          input.customerId,
          input.locationId,
          input.invoiceDate,
          subtotalGrossPaisa,
          lineDiscountTotalPaisa,
          invoiceDiscountPaisa,
          netTotalPaisa,
          totalPackets6,
          totalPackets12,
          totalPairs,
          hasRateOverride,
          input.notes,
          actor.userId,
          actor.userName,
          actor.userRole,
          now,
          now
        )
      savedId = Number(res.lastInsertRowid)
    }

    const insLine = db.prepare(
      `INSERT INTO sales_invoice_lines (
         invoice_id, line_no, design_id, color_id, packing_type, packet_count,
         total_pairs, catalog_rate_paisa, unit_rate_paisa, line_gross_paisa,
         line_discount_paisa, line_net_paisa, notes
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const insSize = db.prepare(
      `INSERT INTO sales_invoice_line_size_quantities (invoice_line_id, size, pairs_qty)
       VALUES (?, ?, ?)`
    )

    for (const l of computedLines) {
      const lRes = insLine.run(
        savedId,
        l.lineNo,
        l.designId,
        l.colorId,
        l.packingType,
        l.packetCount,
        l.totalPairs,
        l.catalogRatePaisa,
        l.unitRatePaisa,
        l.lineGrossPaisa,
        l.lineDiscountPaisa,
        l.lineNetPaisa,
        l.notes
      )
      const lineId = Number(lRes.lastInsertRowid)
      const sizes = expandPacketsToSizes(l.packingType, l.packetCount)
      for (const sz of SHOE_SIZES) {
        insSize.run(lineId, sz, sizes[sz])
      }
    }

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'sales_invoice.draft_saved',
      targetType: 'sales_invoice',
      targetId: String(savedId),
      outcome: 'success',
      details: {
        isEdit,
        netTotalPaisa,
        hasRateOverride: Boolean(hasRateOverride),
        discountTotalPaisa: lineDiscountTotalPaisa + invoiceDiscountPaisa
      }
    })
  })
  tx.immediate()

  return mapInvoiceRecord(db, savedId)
}

/**
 * Owner-only atomic invoice approval:
 * Validates status, active customer, historical cutoff boundary, aggregated per-size stock,
 * assigns official SINV-000001, deducts stock, posts immutable debit ledger entry, and audits.
 */
export function approveSalesInvoice(
  db: Database.Database,
  invoiceId: number
): SalesInvoiceRecord {
  const actor = requireOwnerRole('Approve Sales Invoice')

  const tx = db.transaction(() => {
    const inv = db
      .prepare(`SELECT * FROM sales_invoices WHERE id = ?`)
      .get(invoiceId) as Record<string, unknown> | undefined
    if (!inv) throw new Error(`Sales invoice #${invoiceId} not found.`)
    if (inv.status !== 'draft') {
      throw new Error(`Invoice cannot be approved (current status: ${String(inv.status)}).`)
    }

    const customerId = Number(inv.customer_id)
    const locationId = Number(inv.location_id)
    const invoiceDate = String(inv.invoice_date)
    const netTotalPaisa = Number(inv.net_total_paisa)

    const cust = db
      .prepare(`SELECT id, status, customer_code FROM customers WHERE id = ?`)
      .get(customerId) as { id: number; status: string; customer_code: string } | undefined
    if (!cust || cust.status !== 'active') {
      throw new Error('Cannot approve invoice for missing or inactive customer.')
    }

    // Historical import cutoff enforcement: live invoices MUST be >= cutoff_date
    const cutoffRow = db
      .prepare(
        `SELECT MAX(b.cutoff_date) AS max_cutoff
         FROM customer_import_batches b
         JOIN customer_import_rows r ON r.batch_id = b.id
         WHERE b.status = 'approved_posted' AND r.customer_id = ?`
      )
      .get(customerId) as { max_cutoff: string | null }
    if (cutoffRow.max_cutoff && invoiceDate < cutoffRow.max_cutoff) {
      throw new Error(
        `Invoice date (${invoiceDate}) is before customer's historical import cutoff (${cutoffRow.max_cutoff}).`
      )
    }

    // Aggregate required pairs by (design_id, color_id, size)
    const reqRows = db
      .prepare(
        `SELECT l.design_id, l.color_id, s.size, SUM(s.pairs_qty) AS required_qty
         FROM sales_invoice_lines l
         JOIN sales_invoice_line_size_quantities s ON s.invoice_line_id = l.id
         WHERE l.invoice_id = ?
         GROUP BY l.design_id, l.color_id, s.size`
      )
      .all(invoiceId) as Array<{
      design_id: number
      color_id: number
      size: number
      required_qty: number
    }>
    if (reqRows.length === 0) {
      throw new Error('Invoice has no line items to approve.')
    }

    const getBal = db.prepare(
      `SELECT quantity_pairs FROM stock_balances
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )
    for (const req of reqRows) {
      const bal = getBal.get(req.design_id, req.color_id, locationId, req.size) as
        | { quantity_pairs: number }
        | undefined
      const available = bal?.quantity_pairs ?? 0
      if (available < req.required_qty) {
        throw new Error(
          `Insufficient stock for design #${req.design_id}, color #${req.color_id}, size ${req.size}: available ${available}, required ${req.required_qty}.`
        )
      }
    }

    const officialNo = nextOfficialInvoiceNo(db)
    const now = new Date().toISOString()

    // Deduct stock via existing stock_transactions & stock_transaction_lines
    const txRes = db
      .prepare(
        `INSERT INTO stock_transactions (
           reference_no, movement_type, transaction_date, source_location_id,
           destination_location_id, reason, notes, user_id, user_name, user_role, created_at
         ) VALUES (?, 'sales_invoice_outward', ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `SOUT-${officialNo}`,
        invoiceDate,
        locationId,
        `Approved Sales Invoice ${officialNo}`,
        `Customer ${cust.customer_code}`,
        actor.userId,
        actor.userName,
        actor.userRole,
        now
      )
    const stockTxId = Number(txRes.lastInsertRowid)

    const insStockLine = db.prepare(
      `INSERT INTO stock_transaction_lines (
         transaction_id, design_id, color_id, location_id, size, delta_pairs, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    const decBal = db.prepare(
      `UPDATE stock_balances SET quantity_pairs = quantity_pairs - ?, updated_at = ?
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )

    for (const req of reqRows) {
      insStockLine.run(stockTxId, req.design_id, req.color_id, locationId, req.size, -req.required_qty, now)
      decBal.run(req.required_qty, now, req.design_id, req.color_id, locationId, req.size)
    }

    // Post immutable customer ledger debit
    const ledgerEntryId = insertCustomerLedgerEntry(db, {
      idempotencyKey: `sales_inv_approve:${invoiceId}`,
      customerId,
      entryDate: invoiceDate,
      entryType: 'sales_invoice',
      direction: 'debit',
      amountPaisa: netTotalPaisa,
      description: `Sales Invoice ${officialNo}`,
      sourceType: 'sales_invoice',
      sourceId: invoiceId,
      sourceRef: officialNo,
      originKind: 'system',
      user: actor,
      createdAt: now
    })

    // Mark invoice approved with official SINV number
    db.prepare(
      `UPDATE sales_invoices
       SET invoice_no = ?, status = 'approved', approved_by_id = ?, approved_by_name = ?,
           approved_at = ?, stock_transaction_id = ?, ledger_entry_id = ?, updated_at = ?
       WHERE id = ?`
    ).run(officialNo, actor.userId, actor.userName, now, stockTxId, ledgerEntryId, now, invoiceId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'sales_invoice.approved',
      targetType: 'sales_invoice',
      targetId: String(invoiceId),
      outcome: 'success',
      details: { invoiceNo: officialNo, netTotalPaisa, stockTxId, ledgerEntryId }
    })
  })
  tx.immediate()

  return mapInvoiceRecord(db, invoiceId)
}

/**
 * Owner-only draft rejection: retains draft & all lines permanently with status='rejected',
 * consumes NO SINV number, causes ZERO stock or ledger impact.
 */
export function rejectSalesInvoiceDraft(
  db: Database.Database,
  rawInput: RejectDraftInput
): SalesInvoiceRecord {
  const actor = requireOwnerRole('Reject Draft Sales Invoice')
  const input = RejectDraftInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const inv = db
      .prepare(`SELECT id, status, draft_no FROM sales_invoices WHERE id = ?`)
      .get(input.invoiceId) as { id: number; status: string; draft_no: string } | undefined
    if (!inv) throw new Error(`Sales invoice #${input.invoiceId} not found.`)
    if (inv.status !== 'draft') {
      throw new Error(`Only draft invoices can be rejected (current status: ${inv.status}).`)
    }

    const now = new Date().toISOString()
    db.prepare(
      `UPDATE sales_invoices
       SET status = 'rejected', rejected_by_id = ?, rejected_by_name = ?,
           rejected_at = ?, rejection_reason = ?, updated_at = ?
       WHERE id = ?`
    ).run(actor.userId, actor.userName, now, input.reason, now, input.invoiceId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'sales_invoice.draft_rejected',
      targetType: 'sales_invoice',
      targetId: String(input.invoiceId),
      outcome: 'success',
      details: { draftNo: inv.draft_no, reason: input.reason }
    })
  })
  tx.immediate()

  return mapInvoiceRecord(db, input.invoiceId)
}

/**
 * Cancel a draft wholesale order / sales invoice while preserving history permanently.
 * Owner can cancel any draft; Salesman can cancel only their own draft.
 * Consumes NO SINV number and causes ZERO stock or ledger impact.
 */
export function cancelSalesInvoiceDraft(
  db: Database.Database,
  rawInput: CancelDraftInput
): SalesInvoiceRecord {
  const actor = requirePermission('sales.invoice.draft.edit', 'Cancel Draft Sales Order')
  const input = CancelDraftInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const inv = db
      .prepare(`SELECT id, status, draft_no, created_by_id, notes FROM sales_invoices WHERE id = ?`)
      .get(input.invoiceId) as
      | { id: number; status: string; draft_no: string; created_by_id: string; notes: string }
      | undefined
    if (!inv) throw new Error(`Sales order draft #${input.invoiceId} not found.`)
    if (inv.status !== 'draft') {
      throw new Error(`Only draft orders can be cancelled (current status: ${inv.status}).`)
    }
    if (actor.userRole === 'salesman' && inv.created_by_id !== actor.userId) {
      throw new Error('Salesman can only cancel their own draft orders.')
    }

    const now = new Date().toISOString()
    const cancelNote = `[CANCELLED by ${actor.userName} (${actor.userRole}) on ${now.slice(0, 10)}: ${input.reason}]`
    const updatedNotes = inv.notes ? `${inv.notes}\n${cancelNote}` : cancelNote

    db.prepare(
      `UPDATE sales_invoices
       SET status = 'cancelled_draft', notes = ?, updated_at = ?
       WHERE id = ?`
    ).run(updatedNotes, now, input.invoiceId)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'sales_invoice.draft_cancelled',
      targetType: 'sales_invoice',
      targetId: String(input.invoiceId),
      outcome: 'success',
      details: { draftNo: inv.draft_no, reason: input.reason }
    })
  })
  tx.immediate()

  return mapInvoiceRecord(db, input.invoiceId)
}

/**
 * Creates a traceable new DRF-* draft cloning a rejected invoice while preserving the original rejected record.
 */
export function reviseRejectedInvoiceDraft(
  db: Database.Database,
  rejectedInvoiceId: number
): SalesInvoiceRecord {
  const actor = requirePermission('sales.invoice.draft.create', 'Revise Rejected Draft')
  const src = mapInvoiceRecord(db, rejectedInvoiceId)
  if (src.status !== 'rejected') {
    throw new Error('Only rejected draft invoices can be revised into a new draft.')
  }
  if (actor.userRole === 'salesman' && src.createdById !== actor.userId) {
    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'sales_invoice.revise_denied',
      targetType: 'sales_invoice',
      targetId: String(src.id),
      outcome: 'failure',
      details: {
        draftNo: src.draftNo,
        originalCreatedById: src.createdById,
        reason: 'salesman_not_owner_of_rejected_draft'
      }
    })
    throw new Error('Salesman can only revise their own rejected draft orders.')
  }
  const revised = saveSalesInvoiceDraft(db, {
    revisedFromInvoiceId: src.id,
    customerId: src.customerId,
    locationId: src.locationId,
    invoiceDate: src.invoiceDate,
    invoiceDiscountPkr: src.invoiceDiscountPaisa / 100,
    notes: src.notes,
    lines: src.lines.map((l) => ({
      designId: l.designId,
      colorId: l.colorId,
      packingType: l.packingType,
      packetCount: l.packetCount,
      unitRatePkr: l.unitRatePaisa / 100,
      lineDiscountPkr: l.lineDiscountPaisa / 100,
      notes: l.notes
    }))
  })
  appendAuditEvent(db, {
    actorUserId: actor.userId,
    actorUsername: actor.userName,
    actorRole: actor.userRole,
    eventType: 'sales_invoice.draft_revised',
    targetType: 'sales_invoice',
    targetId: String(revised.id),
    outcome: 'success',
    details: {
      revisedFromInvoiceId: src.id,
      originalDraftNo: src.draftNo,
      newDraftNo: revised.draftNo
    }
  })
  return revised
}

/**
 * Owner-only PRE-HANDOVER reversal ONLY.
 * Strictly blocks post-handover financial-only reversal.
 */
export function reverseSalesInvoice(
  db: Database.Database,
  rawInput: ReverseInvoiceInput
): SalesInvoiceRecord {
  const actor = requireOwnerRole('Reverse Sales Invoice')
  const input = ReverseInvoiceInputSchema.parse(rawInput)

  if (!input.physicalGoodsVerified || !input.notHandedOverConfirmed) {
    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'sales_invoice.reversal_blocked',
      targetType: 'sales_invoice',
      targetId: String(input.invoiceId),
      outcome: 'failure',
      details: { reason: 'Post-handover or unverified physical goods reversal blocked in Phase 10.' }
    })
    throw new Error(
      'Reversal blocked: Phase 10 permits ONLY pre-handover reversal after confirming goods are physically present at the original location and have not been handed over.'
    )
  }

  const tx = db.transaction(() => {
    const inv = db
      .prepare(`SELECT * FROM sales_invoices WHERE id = ?`)
      .get(input.invoiceId) as Record<string, unknown> | undefined
    if (!inv) throw new Error(`Sales invoice #${input.invoiceId} not found.`)
    if (inv.status !== 'approved') {
      throw new Error(`Only approved invoices can be reversed (current status: ${String(inv.status)}).`)
    }

    const officialNo = String(inv.invoice_no)
    const locationId = Number(inv.location_id)
    const customerId = Number(inv.customer_id)
    const netTotalPaisa = Number(inv.net_total_paisa)
    const origStockTxId = Number(inv.stock_transaction_id)
    const origLedgerId = Number(inv.ledger_entry_id)
    const now = new Date().toISOString()

    // Restore exact opposite stock lines to original location_id
    const origLines = db
      .prepare(
        `SELECT design_id, color_id, location_id, size, delta_pairs
         FROM stock_transaction_lines WHERE transaction_id = ?`
      )
      .all(origStockTxId) as Array<{
      design_id: number
      color_id: number
      location_id: number
      size: number
      delta_pairs: number
    }>

    const revTxRes = db
      .prepare(
        `INSERT INTO stock_transactions (
           reference_no, movement_type, transaction_date, source_location_id,
           destination_location_id, reason, notes, user_id, user_name, user_role, created_at
         ) VALUES (?, 'sales_invoice_reversal', ?, NULL, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `SREV-${officialNo}`,
        now.slice(0, 10),
        locationId,
        `Pre-handover reversal of ${officialNo}`,
        input.reason,
        actor.userId,
        actor.userName,
        actor.userRole,
        now
      )
    const revStockTxId = Number(revTxRes.lastInsertRowid)

    const insLine = db.prepare(
      `INSERT INTO stock_transaction_lines (
         transaction_id, design_id, color_id, location_id, size, delta_pairs, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    const incBal = db.prepare(
      `UPDATE stock_balances SET quantity_pairs = quantity_pairs + ?, updated_at = ?
       WHERE design_id = ? AND color_id = ? AND location_id = ? AND size = ?`
    )

    for (const l of origLines) {
      const restoreQty = -l.delta_pairs
      insLine.run(revStockTxId, l.design_id, l.color_id, l.location_id, l.size, restoreQty, now)
      incBal.run(restoreQty, now, l.design_id, l.color_id, l.location_id, l.size)
    }

    // Post exact opposite reversing credit ledger entry
    const revLedgerId = insertCustomerLedgerEntry(db, {
      idempotencyKey: `sales_inv_reverse:${input.invoiceId}`,
      customerId,
      entryDate: now.slice(0, 10),
      entryType: 'sales_invoice_reversal',
      direction: 'credit',
      amountPaisa: netTotalPaisa,
      description: `Pre-handover Reversal of ${officialNo}: ${input.reason}`,
      sourceType: 'sales_invoice',
      sourceId: input.invoiceId,
      sourceRef: `REV-${officialNo}`,
      originKind: 'system',
      reversalOfEntryId: origLedgerId,
      user: actor,
      createdAt: now
    })

    db.prepare(
      `UPDATE sales_invoices
       SET status = 'reversed', reversed_by_id = ?, reversed_by_name = ?,
           reversed_at = ?, reversal_reason = ?, reversal_mode = 'pre_handover',
           stock_restored = 1, reversal_stock_transaction_id = ?,
           reversal_ledger_entry_id = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      actor.userId,
      actor.userName,
      now,
      input.reason,
      revStockTxId,
      revLedgerId,
      now,
      input.invoiceId
    )

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'sales_invoice.reversed',
      targetType: 'sales_invoice',
      targetId: String(input.invoiceId),
      outcome: 'success',
      details: {
        invoiceNo: officialNo,
        reversalMode: 'pre_handover',
        stockRestored: true,
        reason: input.reason
      }
    })
  })
  tx.immediate()

  return mapInvoiceRecord(db, input.invoiceId)
}
