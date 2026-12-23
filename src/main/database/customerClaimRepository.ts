import type Database from 'better-sqlite3'
import {
  AcknowledgeFactoryReturnInputSchema,
  ConfirmClaimItemFactoryInputSchema,
  CreateCustomerClaimInputSchema,
  DispatchFactoryReturnInputSchema,
  RejectCustomerClaimInputSchema,
  SetClaimItemRoutingInputSchema,
  type AcknowledgeFactoryReturnInput,
  type ConfirmClaimItemFactoryInput,
  type CreateCustomerClaimInput,
  type CustomerClaimFactoryReturnRecord,
  type CustomerClaimItemRecord,
  type CustomerClaimRecord,
  type DispatchFactoryReturnInput,
  type FactoryRecoveryReportRow,
  type RejectCustomerClaimInput,
  type SetClaimItemRoutingInput
} from '../../shared/customerClaims'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

function nextSeq(db: Database.Database, table: string, prefix: string): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`)
    .get() as { max_id: number }
  return `${prefix}-${String(row.max_id + 1).padStart(6, '0')}`
}

/**
 * Auto-resolves responsible factory for a design from the most recent
 * production order or confirmed factory purchase line. Returns null for legacy items.
 */
function resolveResponsibleFactoryId(db: Database.Database, designId: number): number | null {
  const prodRow = db
    .prepare(
      `SELECT factory_id FROM production_orders
       WHERE design_id = ?
       ORDER BY order_date DESC, id DESC LIMIT 1`
    )
    .get(designId) as { factory_id: number } | undefined
  if (prodRow) return prodRow.factory_id

  const purchRow = db
    .prepare(
      `SELECT p.factory_id
       FROM purchase_lines pl
       JOIN purchases p ON p.id = pl.purchase_id
       WHERE pl.design_id = ? AND p.status IN ('confirmed', 'partially_received', 'fully_received')
       ORDER BY p.purchase_date DESC, p.id DESC LIMIT 1`
    )
    .get(designId) as { factory_id: number } | undefined
  return purchRow?.factory_id ?? null
}

function getClaimRecord(db: Database.Database, claimId: number): CustomerClaimRecord {
  const c = db
    .prepare(
      `SELECT cl.*, cust.name AS customer_name
       FROM customer_claims cl
       JOIN customers cust ON cust.id = cl.customer_id
       WHERE cl.id = ?`
    )
    .get(claimId) as
    | {
        id: number
        claim_no: string
        customer_id: number
        customer_name: string
        claim_date: string
        reference_no: string
        evidence_note: string
        total_pairs: number
        total_claim_paisa: number
        status: CustomerClaimRecord['status']
        rejection_reason: string | null
        created_by_name: string
        created_at: string
        approved_by_name: string | null
        approved_at: string | null
      }
    | undefined
  if (!c) throw new Error('Customer claim not found.')

  const itemRows = db
    .prepare(
      `SELECT i.*, inv.invoice_no, d.article_code AS design_code, d.name AS design_name,
              col.color_name, f.name AS factory_name
       FROM customer_claim_items i
       LEFT JOIN sales_invoices inv ON inv.id = i.invoice_id
       JOIN product_designs d ON d.id = i.design_id
       JOIN product_colors col ON col.id = i.color_id
       LEFT JOIN factories f ON f.id = i.factory_id
       WHERE i.claim_id = ?
       ORDER BY i.id ASC`
    )
    .all(claimId) as Array<{
    id: number
    claim_id: number
    invoice_id: number | null
    invoice_no: string | null
    design_id: number
    design_code: string
    design_name: string
    color_id: number
    color_name: string
    size: number
    factory_id: number | null
    factory_name: string | null
    factory_confirmed_by_owner: number
    defect_reason: string
    claim_amount_paisa: number
    routing_decision: CustomerClaimItemRecord['routingDecision']
    factory_ledger_entry_id: number | null
    return_id: number | null
  }>

  const retRows = db
    .prepare(
      `SELECT r.*, f.name AS factory_name
       FROM customer_claim_factory_returns r
       JOIN factories f ON f.id = r.factory_id
       WHERE r.claim_id = ?
       ORDER BY r.id ASC`
    )
    .all(claimId) as Array<{
    id: number
    return_no: string
    claim_id: number
    factory_id: number
    factory_name: string
    dispatch_date: string
    challan_ref: string
    pair_count: number
    status: 'dispatched' | 'acknowledged'
    acknowledged_date: string | null
    acknowledged_by_note: string | null
    notes: string
  }>

  return {
    id: c.id,
    claimNo: c.claim_no,
    customerId: c.customer_id,
    customerName: c.customer_name,
    claimDate: c.claim_date,
    referenceNo: c.reference_no,
    evidenceNote: c.evidence_note,
    totalPairs: c.total_pairs,
    totalClaimPaisa: c.total_claim_paisa,
    status: c.status,
    rejectionReason: c.rejection_reason,
    createdByName: c.created_by_name,
    createdAt: c.created_at,
    approvedByName: c.approved_by_name,
    approvedAt: c.approved_at,
    items: itemRows.map((i) => ({
      id: i.id,
      claimId: i.claim_id,
      invoiceId: i.invoice_id,
      invoiceNo: i.invoice_no,
      designId: i.design_id,
      designCode: i.design_code,
      designName: i.design_name,
      colorId: i.color_id,
      colorName: i.color_name,
      size: i.size,
      factoryId: i.factory_id,
      factoryName: i.factory_name,
      factoryConfirmedByOwner: i.factory_confirmed_by_owner === 1,
      defectReason: i.defect_reason,
      claimAmountPaisa: i.claim_amount_paisa,
      routingDecision: i.routing_decision,
      factoryLedgerEntryId: i.factory_ledger_entry_id,
      returnId: i.return_id
    })),
    returns: retRows.map((r) => ({
      id: r.id,
      returnNo: r.return_no,
      claimId: r.claim_id,
      factoryId: r.factory_id,
      factoryName: r.factory_name,
      dispatchDate: r.dispatch_date,
      challanRef: r.challan_ref,
      pairCount: r.pair_count,
      status: r.status,
      acknowledgedDate: r.acknowledged_date,
      acknowledgedByNote: r.acknowledged_by_note,
      notes: r.notes
    }))
  }
}

export function listCustomerClaims(db: Database.Database): CustomerClaimRecord[] {
  requirePermission('customer_claim.view', 'List Customer Claims')
  const rows = db
    .prepare(`SELECT id FROM customer_claims ORDER BY claim_date DESC, id DESC LIMIT 200`)
    .all() as Array<{ id: number }>
  return rows.map((r) => getClaimRecord(db, r.id))
}

export function createCustomerClaim(
  db: Database.Database,
  rawInput: CreateCustomerClaimInput
): CustomerClaimRecord {
  const user = requirePermission('customer_claim.create', 'Register Customer Claim')
  const input = CreateCustomerClaimInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const claimNo = nextSeq(db, 'customer_claims', 'CLM')
    const resolvedItems: Array<{
      invoiceId: number | null
      designId: number
      colorId: number
      size: number
      factoryId: number | null
      confirmed: number
      defectReason: string
      amountPaisa: number
      routing: string
    }> = []

    let totalClaimPaisa = 0
    for (const item of input.items) {
      const design = db
        .prepare(
          `SELECT d.id, pp.per_pair_price
           FROM product_designs d
           LEFT JOIN product_pricing pp ON pp.design_id = d.id
           WHERE d.id = ?`
        )
        .get(item.designId) as { id: number; per_pair_price: number | null } | undefined
      if (!design) throw new Error(`Design #${item.designId} not found.`)

      const color = db
        .prepare(`SELECT id FROM product_colors WHERE id = ? AND design_id = ?`)
        .get(item.colorId, item.designId)
      if (!color) throw new Error('Color does not belong to selected design.')

      const basePrice = design.per_pair_price ?? 0
      const amountPaisa =
        item.claimAmountPkr !== undefined
          ? realPkrToPaisaStrict(item.claimAmountPkr)
          : realPkrToPaisaStrict(basePrice)
      if (amountPaisa <= 0) throw new Error('Claim amount per pair must be positive.')

      const autoFactory = resolveResponsibleFactoryId(db, item.designId)
      const factoryId = item.factoryId ?? autoFactory
      const confirmed = item.factoryId && user.userRole === 'owner' ? 1 : autoFactory ? 1 : 0

      totalClaimPaisa += amountPaisa
      resolvedItems.push({
        invoiceId: item.invoiceId ?? null,
        designId: item.designId,
        colorId: item.colorId,
        size: item.size,
        factoryId,
        confirmed,
        defectReason: item.defectReason,
        amountPaisa,
        routing: item.routingDecision
      })
    }

    const res = db
      .prepare(
        `INSERT INTO customer_claims
         (claim_no, customer_id, claim_date, reference_no, evidence_note, total_pairs, total_claim_paisa,
          status, created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
      )
      .run(
        claimNo,
        input.customerId,
        input.claimDate,
        input.referenceNo,
        input.evidenceNote,
        resolvedItems.length,
        totalClaimPaisa,
        user.userId,
        user.userName,
        now
      )
    const claimId = Number(res.lastInsertRowid)

    const insItem = db.prepare(
      `INSERT INTO customer_claim_items
       (claim_id, invoice_id, design_id, color_id, size, factory_id, factory_confirmed_by_owner,
        defect_reason, claim_amount_paisa, routing_decision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const ri of resolvedItems) {
      insItem.run(
        claimId,
        ri.invoiceId,
        ri.designId,
        ri.colorId,
        ri.size,
        ri.factoryId,
        ri.confirmed,
        ri.defectReason,
        ri.amountPaisa,
        ri.routing
      )
    }

    appendAuditEvent(db, {
      eventType: 'customer_claim.created',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'customer_claim',
      targetId: String(claimId),
      outcome: 'success',
      details: {
        summary: `Registered claim ${claimNo} (${resolvedItems.length} pair(s), PKR ${(totalClaimPaisa / 100).toFixed(2)}).`
      }
    })
    return claimId
  })

  const id = tx.immediate()
  return getClaimRecord(db, id)
}

export function confirmClaimItemFactory(
  db: Database.Database,
  rawInput: ConfirmClaimItemFactoryInput
): CustomerClaimRecord {
  const user = requireOwnerRole('Confirm Responsible Factory for Legacy Claim Item')
  const input = ConfirmClaimItemFactoryInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const item = db
      .prepare(`SELECT id, claim_id FROM customer_claim_items WHERE id = ?`)
      .get(input.itemId) as { id: number; claim_id: number } | undefined
    if (!item) throw new Error('Claim item not found.')

    const factory = db
      .prepare(`SELECT id, name FROM factories WHERE id = ?`)
      .get(input.factoryId) as { id: number; name: string } | undefined
    if (!factory) throw new Error('Factory not found.')

    db.prepare(
      `UPDATE customer_claim_items SET factory_id = ?, factory_confirmed_by_owner = 1 WHERE id = ?`
    ).run(input.factoryId, input.itemId)

    appendAuditEvent(db, {
      eventType: 'customer_claim.factory_confirmed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'customer_claim_item',
      targetId: String(input.itemId),
      outcome: 'success',
      details: { summary: `Confirmed factory ${factory.name} for claim item #${input.itemId}.` }
    })
    return item.claim_id
  })

  const claimId = tx.immediate()
  return getClaimRecord(db, claimId)
}

export function setClaimItemRouting(
  db: Database.Database,
  rawInput: SetClaimItemRoutingInput
): CustomerClaimRecord {
  const user = requireOwnerRole('Set Claim Item Routing Decision')
  const input = SetClaimItemRoutingInputSchema.parse(rawInput)

  const item = db
    .prepare(`SELECT id, claim_id FROM customer_claim_items WHERE id = ?`)
    .get(input.itemId) as { id: number; claim_id: number } | undefined
  if (!item) throw new Error('Claim item not found.')

  db.prepare(`UPDATE customer_claim_items SET routing_decision = ? WHERE id = ?`).run(
    input.routingDecision,
    input.itemId
  )
  appendAuditEvent(db, {
    eventType: 'customer_claim.routing_updated',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'customer_claim_item',
    targetId: String(input.itemId),
    outcome: 'success',
    details: { summary: `Set routing decision "${input.routingDecision}" for claim item #${input.itemId}.` }
  })
  return getClaimRecord(db, item.claim_id)
}

export function approveCustomerClaim(db: Database.Database, claimId: number): CustomerClaimRecord {
  const user = requireOwnerRole('Approve Customer Claim & Post Factory Deduction')
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const claim = db
      .prepare(`SELECT * FROM customer_claims WHERE id = ?`)
      .get(claimId) as {
      id: number
      claim_no: string
      claim_date: string
      status: string
    } | undefined
    if (!claim) throw new Error('Claim not found.')
    if (claim.status !== 'draft') {
      throw new Error(`Only draft claims can be approved (current: ${claim.status}).`)
    }

    const items = db
      .prepare(`SELECT * FROM customer_claim_items WHERE claim_id = ?`)
      .all(claimId) as Array<{
      id: number
      factory_id: number | null
      factory_confirmed_by_owner: number
      claim_amount_paisa: number
    }>

    const missingFactory = items.find((i) => !i.factory_id)
    if (missingFactory) {
      throw new Error(
        `Legacy claim item #${missingFactory.id} has no responsible factory linkage. Owner must confirm factory before approval.`
      )
    }

    // Group total claim deduction by responsible factory (strictly distinct traceable debit entry per factory)
    const byFactory = new Map<number, { totalPaisa: number; itemIds: number[] }>()
    for (const i of items) {
      const fId = i.factory_id!
      const cur = byFactory.get(fId) ?? { totalPaisa: 0, itemIds: [] }
      cur.totalPaisa += i.claim_amount_paisa
      cur.itemIds.push(i.id)
      byFactory.set(fId, cur)
    }

    for (const [factoryId, group] of byFactory.entries()) {
      const dedNo = nextSeq(db, 'factory_deductions', 'FDED')
      const entryNo = nextSeq(db, 'factory_ledger_entries', 'FLE')
      const idemKey = `customer_claim:${claim.id}:factory:${factoryId}`

      const dedRes = db
        .prepare(
          `INSERT INTO factory_deductions
           (deduction_no, idempotency_key, factory_id, deduction_date, allocation_kind,
            target_purchase_id, amount_paisa, reason, supporting_ref_type, supporting_ref_id,
            supporting_ref_no, notes, status, ledger_entry_id, entered_by_name, approved_by_name,
            approved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'general_payable', NULL, ?, ?, 'customer_claim', ?, ?, '', 'draft', NULL, ?, ?, ?, ?, ?)`
        )
        .run(
          dedNo,
          idemKey,
          factoryId,
          claim.claim_date,
          group.totalPaisa,
          `Customer claim deduction ${claim.claim_no}`,
          claim.id,
          claim.claim_no,
          user.userName,
          user.userName,
          now,
          now,
          now
        )
      const dedId = Number(dedRes.lastInsertRowid)

      const ledRes = db
        .prepare(
          `INSERT INTO factory_ledger_entries
           (entry_no, idempotency_key, factory_id, entry_date, entry_type, bucket, direction,
            amount_paisa, description, source_type, source_id, source_ref, purchase_id,
            reversal_of_entry_id, created_by_id, created_by_name, created_by_role, created_at)
           VALUES (?, ?, ?, ?, 'deduction', 'payable', 'debit', ?, ?, 'factory_deduction', ?, ?, NULL, NULL, ?, ?, ?, ?)`
        )
        .run(
          entryNo,
          idemKey,
          factoryId,
          claim.claim_date,
          group.totalPaisa,
          `Customer claim ${claim.claim_no} (${group.itemIds.length} defective pair(s))`,
          dedId,
          dedNo,
          user.userId,
          user.userName,
          user.userRole,
          now
        )
      const ledgerEntryId = Number(ledRes.lastInsertRowid)

      db.prepare(
        `UPDATE factory_deductions SET status = 'posted', ledger_entry_id = ? WHERE id = ?`
      ).run(ledgerEntryId, dedId)

      for (const itemId of group.itemIds) {
        db.prepare(
          `UPDATE customer_claim_items SET factory_deduction_id = ?, factory_ledger_entry_id = ? WHERE id = ?`
        ).run(dedId, ledgerEntryId, itemId)
      }
    }

    db.prepare(
      `UPDATE customer_claims
       SET status = 'approved', approved_by_id = ?, approved_by_name = ?, approved_at = ?
       WHERE id = ?`
    ).run(user.userId, user.userName, now, claim.id)

    appendAuditEvent(db, {
      eventType: 'customer_claim.approved',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'customer_claim',
      targetId: String(claim.id),
      outcome: 'success',
      details: {
        summary: `Approved claim ${claim.claim_no} and posted factory claim deductions across ${byFactory.size} factory account(s).`
      }
    })
  })

  tx.immediate()
  return getClaimRecord(db, claimId)
}

export function rejectCustomerClaim(
  db: Database.Database,
  rawInput: RejectCustomerClaimInput
): CustomerClaimRecord {
  const user = requireOwnerRole('Reject Customer Claim')
  const input = RejectCustomerClaimInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const claim = db
      .prepare(`SELECT id, claim_no, status FROM customer_claims WHERE id = ?`)
      .get(input.claimId) as { id: number; claim_no: string; status: string } | undefined
    if (!claim) throw new Error('Claim not found.')
    if (claim.status !== 'draft') throw new Error('Only draft claims can be rejected.')

    db.prepare(
      `UPDATE customer_claims SET status = 'rejected', rejection_reason = ? WHERE id = ?`
    ).run(input.reason, claim.id)
    db.prepare(
      `UPDATE customer_claim_items SET routing_decision = 'rejected' WHERE claim_id = ?`
    ).run(claim.id)

    appendAuditEvent(db, {
      eventType: 'customer_claim.rejected',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'customer_claim',
      targetId: String(claim.id),
      outcome: 'success',
      details: { summary: `Rejected claim ${claim.claim_no}: ${input.reason}` }
    })
  })

  tx.immediate()
  return getClaimRecord(db, input.claimId)
}

export function dispatchFactoryReturn(
  db: Database.Database,
  rawInput: DispatchFactoryReturnInput
): CustomerClaimRecord {
  const user = requireOwnerRole('Dispatch Defective Return to Factory')
  const input = DispatchFactoryReturnInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const claim = db
      .prepare(`SELECT id, claim_no, status FROM customer_claims WHERE id = ?`)
      .get(input.claimId) as { id: number; claim_no: string; status: string } | undefined
    if (!claim) throw new Error('Claim not found.')
    if (claim.status !== 'approved' && claim.status !== 'returned_to_factory') {
      throw new Error('Defective shoes can only be returned after Owner claim approval.')
    }

    const countRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM customer_claim_items
         WHERE claim_id = ? AND factory_id = ? AND routing_decision = 'return_to_factory'`
      )
      .get(input.claimId, input.factoryId) as { cnt: number }
    if (countRow.cnt <= 0) {
      throw new Error('No defective pairs marked for return to this factory in this claim.')
    }

    const returnNo = nextSeq(db, 'customer_claim_factory_returns', 'FRET')
    const rRes = db
      .prepare(
        `INSERT INTO customer_claim_factory_returns
         (return_no, claim_id, factory_id, dispatch_date, challan_ref, pair_count, status, notes,
          created_by_id, created_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'dispatched', ?, ?, ?, ?)`
      )
      .run(
        returnNo,
        input.claimId,
        input.factoryId,
        input.dispatchDate,
        input.challanRef,
        countRow.cnt,
        input.notes,
        user.userId,
        user.userName,
        now
      )
    const returnId = Number(rRes.lastInsertRowid)

    db.prepare(
      `UPDATE customer_claim_items SET return_id = ?
       WHERE claim_id = ? AND factory_id = ? AND routing_decision = 'return_to_factory'`
    ).run(returnId, input.claimId, input.factoryId)

    db.prepare(`UPDATE customer_claims SET status = 'returned_to_factory' WHERE id = ?`).run(
      input.claimId
    )

    appendAuditEvent(db, {
      eventType: 'customer_claim.factory_return_dispatched',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'customer_claim_return',
      targetId: String(returnId),
      outcome: 'success',
      details: {
        summary: `Dispatched ${countRow.cnt} defective pair(s) for ${claim.claim_no} (${returnNo}, challan: ${input.challanRef}).`
      }
    })
  })

  tx.immediate()
  return getClaimRecord(db, input.claimId)
}

export function acknowledgeFactoryReturn(
  db: Database.Database,
  rawInput: AcknowledgeFactoryReturnInput
): CustomerClaimRecord {
  const user = requireOwnerRole('Acknowledge Factory Return Receipt')
  const input = AcknowledgeFactoryReturnInputSchema.parse(rawInput)

  const row = db
    .prepare(`SELECT id, claim_id, return_no FROM customer_claim_factory_returns WHERE id = ?`)
    .get(input.returnId) as { id: number; claim_id: number; return_no: string } | undefined
  if (!row) throw new Error('Factory return record not found.')

  db.prepare(
    `UPDATE customer_claim_factory_returns
     SET status = 'acknowledged', acknowledged_date = ?, acknowledged_by_note = ?
     WHERE id = ?`
  ).run(input.acknowledgedDate, input.acknowledgedByNote, row.id)

  appendAuditEvent(db, {
    eventType: 'customer_claim.factory_return_acknowledged',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'customer_claim_return',
    targetId: String(row.id),
    outcome: 'success',
    details: { summary: `Factory acknowledged return ${row.return_no}: ${input.acknowledgedByNote}` }
  })
  return getClaimRecord(db, row.claim_id)
}

export function getFactoryRecoveryReport(db: Database.Database): FactoryRecoveryReportRow[] {
  requirePermission('customer_claim.view', 'Get Factory Recovery Report')
  const rows = db
    .prepare(
      `SELECT f.id AS factory_id, f.name AS factory_name,
              COUNT(DISTINCT i.claim_id) AS claim_count,
              COUNT(i.id) AS total_pairs,
              SUM(CASE WHEN cl.status IN ('approved', 'returned_to_factory') THEN i.claim_amount_paisa ELSE 0 END) AS total_deducted,
              SUM(CASE WHEN i.return_id IS NOT NULL THEN 1 ELSE 0 END) AS returned_pairs,
              SUM(CASE WHEN i.routing_decision = 'repair' THEN 1 ELSE 0 END) AS repair_pairs
       FROM customer_claim_items i
       JOIN customer_claims cl ON cl.id = i.claim_id
       JOIN factories f ON f.id = i.factory_id
       WHERE cl.status != 'rejected'
       GROUP BY f.id
       ORDER BY f.name ASC`
    )
    .all() as Array<{
    factory_id: number
    factory_name: string
    claim_count: number
    total_pairs: number
    total_deducted: number
    returned_pairs: number
    repair_pairs: number
  }>
  return rows.map((r) => ({
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    claimCount: r.claim_count,
    totalPairs: r.total_pairs,
    totalDeductedPaisa: r.total_deducted ?? 0,
    returnedPairs: r.returned_pairs ?? 0,
    repairRoutedPairs: r.repair_pairs ?? 0
  }))
}
