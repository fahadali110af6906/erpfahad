import type Database from 'better-sqlite3'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import {
  ApproveRepairCostInputSchema,
  CreateRepairCaseInputSchema,
  TransitionRepairStatusInputSchema,
  type ApproveRepairCostInput,
  type CreateRepairCaseInput,
  type RepairCaseRecord,
  type RepairEventRecord,
  type RepairFactoryReportRow,
  type RepairStatus,
  type TransitionRepairStatusInput
} from '../../shared/repairs'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

function nextSeq(db: Database.Database, table: string, prefix: string): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`)
    .get() as { max_id: number }
  return `${prefix}-${String(row.max_id + 1).padStart(6, '0')}`
}

const ALLOWED_TRANSITIONS: Record<RepairStatus, RepairStatus[]> = {
  created: ['sent_to_factory', 'failed'],
  sent_to_factory: ['received_by_factory', 'failed'],
  received_by_factory: ['in_progress', 'repaired', 'failed'],
  in_progress: ['repaired', 'failed'],
  repaired: ['qc_passed', 'failed'],
  qc_passed: ['returned_to_customer', 'failed'],
  returned_to_customer: [],
  failed: ['resolved_via_claim'],
  resolved_via_claim: []
}

function getRepairRecord(db: Database.Database, repairId: number): RepairCaseRecord {
  const r = db
    .prepare(
      `SELECT rc.*, cust.name AS customer_name, d.article_code AS design_code, d.name AS design_name,
              col.color_name, f.name AS factory_name
       FROM repair_cases rc
       JOIN customers cust ON cust.id = rc.customer_id
       JOIN product_designs d ON d.id = rc.design_id
       JOIN product_colors col ON col.id = rc.color_id
       JOIN factories f ON f.id = rc.factory_id
       WHERE rc.id = ?`
    )
    .get(repairId) as
    | {
        id: number
        repair_no: string
        claim_item_id: number | null
        customer_id: number
        customer_name: string
        invoice_id: number | null
        design_id: number
        design_code: string
        design_name: string
        color_id: number
        color_name: string
        size: number
        factory_id: number
        factory_name: string
        defect_description: string
        repair_instructions: string
        evidence_note: string
        status: RepairStatus
        due_date: string | null
        repair_cost_paisa: number
        cost_approved: number
        factory_deduction_id: number | null
        factory_ledger_entry_id: number | null
        customer_returned_date: string | null
        customer_ack_note: string | null
        created_at: string
      }
    | undefined
  if (!r) throw new Error('Repair case not found.')

  const eventRows = db
    .prepare(
      `SELECT id, from_status, to_status, event_date, handover_ref, notes, created_by_name, created_at
       FROM repair_case_events
       WHERE repair_id = ?
       ORDER BY id ASC`
    )
    .all(repairId) as Array<{
    id: number
    from_status: RepairStatus | null
    to_status: RepairStatus
    event_date: string
    handover_ref: string
    notes: string
    created_by_name: string
    created_at: string
  }>
  const events: RepairEventRecord[] = eventRows.map((e) => ({
    id: e.id,
    fromStatus: e.from_status,
    toStatus: e.to_status,
    eventDate: e.event_date,
    handoverRef: e.handover_ref,
    notes: e.notes,
    createdByName: e.created_by_name,
    createdAt: e.created_at
  }))

  const today = new Date().toISOString().slice(0, 10)
  const isFinal = r.status === 'returned_to_customer' || r.status === 'resolved_via_claim'
  const isOverdue = !isFinal && Boolean(r.due_date && r.due_date < today)

  return {
    id: r.id,
    repairNo: r.repair_no,
    claimItemId: r.claim_item_id,
    customerId: r.customer_id,
    customerName: r.customer_name,
    invoiceId: r.invoice_id,
    designId: r.design_id,
    designCode: r.design_code,
    designName: r.design_name,
    colorId: r.color_id,
    colorName: r.color_name,
    size: r.size,
    factoryId: r.factory_id,
    factoryName: r.factory_name,
    defectDescription: r.defect_description,
    repairInstructions: r.repair_instructions,
    evidenceNote: r.evidence_note,
    status: r.status,
    dueDate: r.due_date,
    repairCostPaisa: r.repair_cost_paisa,
    costApproved: r.cost_approved === 1,
    factoryDeductionId: r.factory_deduction_id,
    factoryLedgerEntryId: r.factory_ledger_entry_id,
    customerReturnedDate: r.customer_returned_date,
    customerAckNote: r.customer_ack_note,
    isOverdue,
    createdAt: r.created_at,
    events
  }
}

export function listRepairCases(db: Database.Database): RepairCaseRecord[] {
  requirePermission('repair.view', 'List Repair Cases')
  const ids = db
    .prepare(`SELECT id FROM repair_cases ORDER BY id DESC LIMIT 200`)
    .all() as Array<{ id: number }>
  return ids.map((r) => getRepairRecord(db, r.id))
}

export function createRepairCase(
  db: Database.Database,
  rawInput: CreateRepairCaseInput
): RepairCaseRecord {
  const user = requireOwnerRole('Create Repair Case')
  const input = CreateRepairCaseInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const repairNo = nextSeq(db, 'repair_cases', 'RPR')
    const res = db
      .prepare(
        `INSERT INTO repair_cases
         (repair_no, claim_item_id, customer_id, invoice_id, design_id, color_id, size, factory_id,
          defect_description, repair_instructions, evidence_note, status, due_date,
          created_by_id, created_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, ?, ?, ?, ?)`
      )
      .run(
        repairNo,
        input.claimItemId ?? null,
        input.customerId,
        input.invoiceId ?? null,
        input.designId,
        input.colorId,
        input.size,
        input.factoryId,
        input.defectDescription,
        input.repairInstructions,
        input.evidenceNote,
        input.dueDate ?? null,
        user.userId,
        user.userName,
        now,
        now
      )
    const repairId = Number(res.lastInsertRowid)

    db.prepare(
      `INSERT INTO repair_case_events
       (repair_id, from_status, to_status, event_date, handover_ref, notes, created_by_id, created_by_name, created_at)
       VALUES (?, NULL, 'created', ?, '', ?, ?, ?, ?)`
    ).run(repairId, now.slice(0, 10), input.defectDescription, user.userId, user.userName, now)

    appendAuditEvent(db, {
      eventType: 'repair.created',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'repair_case',
      targetId: String(repairId),
      outcome: 'success',
      details: { summary: `Created repair case ${repairNo} (factory #${input.factoryId}).` }
    })
    return repairId
  })

  const id = tx.immediate()
  return getRepairRecord(db, id)
}

export function transitionRepairStatus(
  db: Database.Database,
  rawInput: TransitionRepairStatusInput
): RepairCaseRecord {
  const user = requireOwnerRole('Update Repair Case Status')
  const input = TransitionRepairStatusInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const cur = db
      .prepare(`SELECT id, repair_no, status FROM repair_cases WHERE id = ?`)
      .get(input.repairId) as { id: number; repair_no: string; status: RepairStatus } | undefined
    if (!cur) throw new Error('Repair case not found.')

    if (!ALLOWED_TRANSITIONS[cur.status].includes(input.targetStatus)) {
      throw new Error(`Invalid repair status transition: ${cur.status} -> ${input.targetStatus}.`)
    }

    if (input.targetStatus === 'returned_to_customer') {
      db.prepare(
        `UPDATE repair_cases
         SET status = ?, customer_returned_date = ?, customer_ack_note = ?, updated_at = ?
         WHERE id = ?`
      ).run(input.targetStatus, input.eventDate, input.notes || input.handoverRef, now, cur.id)
    } else {
      db.prepare(`UPDATE repair_cases SET status = ?, updated_at = ? WHERE id = ?`).run(
        input.targetStatus,
        now,
        cur.id
      )
    }

    db.prepare(
      `INSERT INTO repair_case_events
       (repair_id, from_status, to_status, event_date, handover_ref, notes, created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      cur.id,
      cur.status,
      input.targetStatus,
      input.eventDate,
      input.handoverRef,
      input.notes,
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: 'repair.status_changed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'repair_case',
      targetId: String(cur.id),
      outcome: 'success',
      details: { summary: `Repair ${cur.repair_no}: ${cur.status} -> ${input.targetStatus}.` }
    })
  })

  tx.immediate()
  return getRepairRecord(db, input.repairId)
}

export function approveRepairCostDeduction(
  db: Database.Database,
  rawInput: ApproveRepairCostInput
): RepairCaseRecord {
  const user = requireOwnerRole('Approve Repair Cost Factory Deduction')
  const input = ApproveRepairCostInputSchema.parse(rawInput)
  const costPaisa = realPkrToPaisaStrict(input.costPkr)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const r = db
      .prepare(`SELECT id, repair_no, factory_id, cost_approved FROM repair_cases WHERE id = ?`)
      .get(input.repairId) as
      | { id: number; repair_no: string; factory_id: number; cost_approved: number }
      | undefined
    if (!r) throw new Error('Repair case not found.')
    if (r.cost_approved === 1) {
      throw new Error(`Repair cost for ${r.repair_no} has already been approved and posted.`)
    }

    const dedNo = nextSeq(db, 'factory_deductions', 'FDED')
    const entryNo = nextSeq(db, 'factory_ledger_entries', 'FLE')
    const idemKey = `repair_cost:${r.id}`

    const dedRes = db
      .prepare(
        `INSERT INTO factory_deductions
         (deduction_no, idempotency_key, factory_id, deduction_date, allocation_kind,
          target_purchase_id, amount_paisa, reason, supporting_ref_type, supporting_ref_id,
          supporting_ref_no, notes, status, ledger_entry_id, entered_by_name, approved_by_name,
          approved_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'general_payable', NULL, ?, ?, 'repair_case', ?, ?, ?, 'draft', NULL, ?, ?, ?, ?, ?)`
      )
      .run(
        dedNo,
        idemKey,
        r.factory_id,
        input.effectiveDate,
        costPaisa,
        `Factory-responsible repair cost ${r.repair_no}`,
        r.id,
        r.repair_no,
        input.notes,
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
        r.factory_id,
        input.effectiveDate,
        costPaisa,
        `Repair cost deduction ${r.repair_no}`,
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

    db.prepare(
      `UPDATE repair_cases
       SET repair_cost_paisa = ?, cost_approved = 1, factory_deduction_id = ?,
           factory_ledger_entry_id = ?, updated_at = ?
       WHERE id = ?`
    ).run(costPaisa, dedId, ledgerEntryId, now, r.id)

    appendAuditEvent(db, {
      eventType: 'repair.cost_approved',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'repair_case',
      targetId: String(r.id),
      outcome: 'success',
      details: {
        summary: `Approved repair cost PKR ${(costPaisa / 100).toFixed(2)} for ${r.repair_no} (deduction ${dedNo}).`
      }
    })
  })

  tx.immediate()
  return getRepairRecord(db, input.repairId)
}

export function getRepairFactoryReport(db: Database.Database): RepairFactoryReportRow[] {
  requirePermission('repair.view', 'Get Repair Factory Report')
  const cases = listRepairCases(db)
  const map = new Map<number, RepairFactoryReportRow>()
  for (const c of cases) {
    const cur = map.get(c.factoryId) ?? {
      factoryId: c.factoryId,
      factoryName: c.factoryName,
      totalCases: 0,
      pendingCases: 0,
      overdueCases: 0,
      completedCases: 0,
      failedCases: 0,
      totalApprovedCostPaisa: 0
    }
    cur.totalCases += 1
    if (c.status === 'returned_to_customer') cur.completedCases += 1
    else if (c.status === 'failed' || c.status === 'resolved_via_claim') cur.failedCases += 1
    else cur.pendingCases += 1
    if (c.isOverdue) cur.overdueCases += 1
    if (c.costApproved) cur.totalApprovedCostPaisa += c.repairCostPaisa
    map.set(c.factoryId, cur)
  }
  return [...map.values()]
}
