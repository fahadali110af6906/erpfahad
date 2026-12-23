import type Database from 'better-sqlite3'
import {
  AssignDeliveryPersonInputSchema,
  CreateDeliveryJobInputSchema,
  CreateDeliveryPersonInputSchema,
  TransitionDeliveryStatusInputSchema,
  type AssignDeliveryPersonInput,
  type CreateDeliveryJobInput,
  type CreateDeliveryPersonInput,
  type DeliveryJobEventRecord,
  type DeliveryJobRecord,
  type DeliveryPersonRecord,
  type DeliveryPersonReportRow,
  type DeliveryStatus,
  type TransitionDeliveryStatusInput
} from '../../shared/delivery'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'

function nextSeq(db: Database.Database, table: string, prefix: string): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM ${table}`)
    .get() as { max_id: number }
  return `${prefix}-${String(row.max_id + 1).padStart(6, '0')}`
}

const ALLOWED_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  pending: ['assigned', 'failed'],
  assigned: ['dispatched', 'failed'],
  dispatched: ['delivered', 'partially_delivered', 'failed', 'returned'],
  partially_delivered: ['delivered', 'failed', 'returned'],
  failed: ['assigned', 'returned'], // redelivery scheduling OR return
  delivered: [],
  returned: []
}

export function listDeliveryPersons(db: Database.Database): DeliveryPersonRecord[] {
  requirePermission('delivery.view', 'List Delivery Persons')
  const rows = db
    .prepare(`SELECT id, code, name, phone, vehicle_info, is_active FROM delivery_persons ORDER BY name ASC`)
    .all() as Array<{
    id: number
    code: string
    name: string
    phone: string
    vehicle_info: string
    is_active: number
  }>
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    phone: r.phone,
    vehicleInfo: r.vehicle_info,
    isActive: r.is_active === 1
  }))
}

export function createDeliveryPerson(
  db: Database.Database,
  rawInput: CreateDeliveryPersonInput
): DeliveryPersonRecord {
  const user = requireOwnerRole('Create Delivery Person')
  const input = CreateDeliveryPersonInputSchema.parse(rawInput)
  const now = new Date().toISOString()
  const res = db
    .prepare(
      `INSERT INTO delivery_persons (code, name, phone, vehicle_info, is_active, created_at)
       VALUES (?, ?, ?, ?, 1, ?)`
    )
    .run(input.code, input.name, input.phone, input.vehicleInfo, now)
  const id = Number(res.lastInsertRowid)
  appendAuditEvent(db, {
    eventType: 'delivery.person_created',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'delivery_person',
    targetId: String(id),
    outcome: 'success',
    details: { summary: `Added delivery person ${input.code} (${input.name}).` }
  })
  return {
    id,
    code: input.code,
    name: input.name,
    phone: input.phone,
    vehicleInfo: input.vehicleInfo,
    isActive: true
  }
}

export function setDeliveryPersonActive(
  db: Database.Database,
  id: number,
  isActive: boolean
): DeliveryPersonRecord {
  const user = requireOwnerRole('Toggle Delivery Person Status')
  db.prepare(`UPDATE delivery_persons SET is_active = ? WHERE id = ?`).run(isActive ? 1 : 0, id)
  appendAuditEvent(db, {
    eventType: 'delivery.person_status_updated',
    actorUserId: user.userId,
    actorUsername: user.userName,
    actorRole: user.userRole,
    targetType: 'delivery_person',
    targetId: String(id),
    outcome: 'success',
    details: { summary: `Set delivery person #${id} active=${isActive}.` }
  })
  return listDeliveryPersons(db).find((p) => p.id === id)!
}

function getJobRecord(db: Database.Database, jobId: number): DeliveryJobRecord {
  const j = db
    .prepare(
      `SELECT j.*, inv.invoice_no, c.name AS customer_name, dp.name AS delivery_person_name
       FROM delivery_jobs j
       JOIN sales_invoices inv ON inv.id = j.invoice_id
       JOIN customers c ON c.id = j.customer_id
       LEFT JOIN delivery_persons dp ON dp.id = j.delivery_person_id
       WHERE j.id = ?`
    )
    .get(jobId) as
    | {
        id: number
        job_no: string
        invoice_id: number
        invoice_no: string
        customer_id: number
        customer_name: string
        delivery_person_id: number | null
        delivery_person_name: string | null
        address: string
        contact_phone: string
        instructions: string
        promised_date: string
        delivery_charge_paisa: number
        status: DeliveryStatus
        dispatched_at: string | null
        delivered_at: string | null
        receiver_name: string | null
        evidence_note: string | null
        failure_reason: string | null
        created_at: string
      }
    | undefined
  if (!j) throw new Error('Delivery job not found.')

  const eventRows = db
    .prepare(
      `SELECT id, from_status, to_status, event_date, handover_ref, notes, created_by_name, created_at
       FROM delivery_job_events WHERE job_id = ? ORDER BY id ASC`
    )
    .all(jobId) as Array<{
    id: number
    from_status: DeliveryStatus | null
    to_status: DeliveryStatus
    event_date: string
    handover_ref: string
    notes: string
    created_by_name: string
    created_at: string
  }>

  const events: DeliveryJobEventRecord[] = eventRows.map((e) => ({
    id: e.id,
    fromStatus: e.from_status,
    toStatus: e.to_status,
    eventDate: e.event_date,
    handoverRef: e.handover_ref,
    notes: e.notes,
    createdByName: e.created_by_name,
    createdAt: e.created_at
  }))

  return {
    id: j.id,
    jobNo: j.job_no,
    invoiceId: j.invoice_id,
    invoiceNo: j.invoice_no,
    customerId: j.customer_id,
    customerName: j.customer_name,
    deliveryPersonId: j.delivery_person_id,
    deliveryPersonName: j.delivery_person_name,
    address: j.address,
    contactPhone: j.contact_phone,
    instructions: j.instructions,
    promisedDate: j.promised_date,
    deliveryChargePaisa: j.delivery_charge_paisa,
    status: j.status,
    dispatchedAt: j.dispatched_at,
    deliveredAt: j.delivered_at,
    receiverName: j.receiver_name,
    evidenceNote: j.evidence_note,
    failureReason: j.failure_reason,
    createdAt: j.created_at,
    events
  }
}

export function listDeliveryJobs(db: Database.Database): DeliveryJobRecord[] {
  requirePermission('delivery.view', 'List Delivery Jobs')
  const ids = db
    .prepare(`SELECT id FROM delivery_jobs ORDER BY id DESC LIMIT 200`)
    .all() as Array<{ id: number }>
  return ids.map((r) => getJobRecord(db, r.id))
}

export function createDeliveryJob(
  db: Database.Database,
  rawInput: CreateDeliveryJobInput
): DeliveryJobRecord {
  const user = requireOwnerRole('Create Delivery Job')
  const input = CreateDeliveryJobInputSchema.parse(rawInput)
  const chargePaisa = realPkrToPaisaStrict(input.deliveryChargePkr)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const inv = db
      .prepare(`SELECT id, invoice_no, customer_id, status FROM sales_invoices WHERE id = ?`)
      .get(input.invoiceId) as
      | { id: number; invoice_no: string; customer_id: number; status: string }
      | undefined
    if (!inv) throw new Error('Sales invoice not found.')
    if (inv.status !== 'approved') {
      throw new Error(
        `Only approved sales invoices can be scheduled for delivery (current: "${inv.status}").`
      )
    }

    if (input.deliveryPersonId) {
      const dp = db
        .prepare(`SELECT id, is_active FROM delivery_persons WHERE id = ?`)
        .get(input.deliveryPersonId) as { id: number; is_active: number } | undefined
      if (!dp || dp.is_active !== 1) throw new Error('Selected delivery person is inactive or missing.')
    }

    const jobNo = nextSeq(db, 'delivery_jobs', 'DLV')
    const initialStatus: DeliveryStatus = input.deliveryPersonId ? 'assigned' : 'pending'

    const res = db
      .prepare(
        `INSERT INTO delivery_jobs
         (job_no, invoice_id, customer_id, delivery_person_id, address, contact_phone, instructions,
          promised_date, delivery_charge_paisa, status, created_by_id, created_by_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        jobNo,
        inv.id,
        inv.customer_id,
        input.deliveryPersonId ?? null,
        input.address,
        input.contactPhone,
        input.instructions,
        input.promisedDate,
        chargePaisa,
        initialStatus,
        user.userId,
        user.userName,
        now,
        now
      )
    const jobId = Number(res.lastInsertRowid)

    db.prepare(
      `INSERT INTO delivery_job_events
       (job_id, from_status, to_status, event_date, handover_ref, notes, created_by_id, created_by_name, created_at)
       VALUES (?, NULL, ?, ?, '', ?, ?, ?, ?)`
    ).run(
      jobId,
      initialStatus,
      now.slice(0, 10),
      `Created from approved invoice ${inv.invoice_no}`,
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: 'delivery.job_created',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'delivery_job',
      targetId: String(jobId),
      outcome: 'success',
      details: { summary: `Created delivery job ${jobNo} for approved invoice ${inv.invoice_no}.` }
    })
    return jobId
  })

  const id = tx.immediate()
  return getJobRecord(db, id)
}

export function assignDeliveryPerson(
  db: Database.Database,
  rawInput: AssignDeliveryPersonInput
): DeliveryJobRecord {
  const user = requireOwnerRole('Assign Delivery Person')
  const input = AssignDeliveryPersonInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const job = db
      .prepare(`SELECT id, job_no, status, promised_date FROM delivery_jobs WHERE id = ?`)
      .get(input.jobId) as { id: number; job_no: string; status: DeliveryStatus; promised_date: string } | undefined
    if (!job) throw new Error('Delivery job not found.')
    if (!['pending', 'failed', 'assigned'].includes(job.status)) {
      throw new Error(`Cannot assign delivery person while status is "${job.status}".`)
    }

    const dp = db
      .prepare(`SELECT id, name, is_active FROM delivery_persons WHERE id = ?`)
      .get(input.deliveryPersonId) as { id: number; name: string; is_active: number } | undefined
    if (!dp || dp.is_active !== 1) throw new Error('Delivery person is inactive or not found.')

    db.prepare(
      `UPDATE delivery_jobs
       SET delivery_person_id = ?, promised_date = ?, status = 'assigned', updated_at = ?
       WHERE id = ?`
    ).run(dp.id, input.promisedDate ?? job.promised_date, now, job.id)

    db.prepare(
      `INSERT INTO delivery_job_events
       (job_id, from_status, to_status, event_date, handover_ref, notes, created_by_id, created_by_name, created_at)
       VALUES (?, ?, 'assigned', ?, '', ?, ?, ?, ?)`
    ).run(
      job.id,
      job.status,
      now.slice(0, 10),
      input.notes || `Assigned to ${dp.name}`,
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: 'delivery.person_assigned',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'delivery_job',
      targetId: String(job.id),
      outcome: 'success',
      details: { summary: `Assigned ${job.job_no} to ${dp.name}.` }
    })
  })
  tx.immediate()
  return getJobRecord(db, input.jobId)
}

export function transitionDeliveryStatus(
  db: Database.Database,
  rawInput: TransitionDeliveryStatusInput
): DeliveryJobRecord {
  const user = requireOwnerRole('Update Delivery Status')
  const input = TransitionDeliveryStatusInputSchema.parse(rawInput)
  const now = new Date().toISOString()

  const tx = db.transaction(() => {
    const job = db
      .prepare(`SELECT id, job_no, status, delivery_person_id FROM delivery_jobs WHERE id = ?`)
      .get(input.jobId) as
      | { id: number; job_no: string; status: DeliveryStatus; delivery_person_id: number | null }
      | undefined
    if (!job) throw new Error('Delivery job not found.')

    if (!ALLOWED_TRANSITIONS[job.status].includes(input.targetStatus)) {
      throw new Error(`Invalid delivery status transition: ${job.status} -> ${input.targetStatus}.`)
    }
    if (input.targetStatus === 'dispatched' && !job.delivery_person_id) {
      throw new Error('Assign an active delivery person before dispatching.')
    }
    if (input.targetStatus === 'delivered' && !input.receiverName.trim()) {
      throw new Error('Receiver name is required for proof of delivery.')
    }
    if (input.targetStatus === 'failed' && !input.reason.trim()) {
      throw new Error('Failure reason is required when marking a delivery failed.')
    }

    if (input.targetStatus === 'dispatched') {
      db.prepare(`UPDATE delivery_jobs SET status = ?, dispatched_at = ?, updated_at = ? WHERE id = ?`).run(
        input.targetStatus,
        now,
        now,
        job.id
      )
    } else if (input.targetStatus === 'delivered') {
      db.prepare(
        `UPDATE delivery_jobs
         SET status = ?, delivered_at = ?, receiver_name = ?, evidence_note = ?, updated_at = ?
         WHERE id = ?`
      ).run(input.targetStatus, now, input.receiverName, input.evidenceNote, now, job.id)
    } else if (input.targetStatus === 'failed') {
      db.prepare(
        `UPDATE delivery_jobs SET status = ?, failure_reason = ?, updated_at = ? WHERE id = ?`
      ).run(input.targetStatus, input.reason, now, job.id)
    } else {
      db.prepare(`UPDATE delivery_jobs SET status = ?, updated_at = ? WHERE id = ?`).run(
        input.targetStatus,
        now,
        job.id
      )
    }

    db.prepare(
      `INSERT INTO delivery_job_events
       (job_id, from_status, to_status, event_date, handover_ref, notes, created_by_id, created_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      job.id,
      job.status,
      input.targetStatus,
      input.eventDate,
      input.handoverRef,
      input.reason || input.evidenceNote || (input.receiverName ? `Received by ${input.receiverName}` : ''),
      user.userId,
      user.userName,
      now
    )

    appendAuditEvent(db, {
      eventType: 'delivery.status_changed',
      actorUserId: user.userId,
      actorUsername: user.userName,
      actorRole: user.userRole,
      targetType: 'delivery_job',
      targetId: String(job.id),
      outcome: 'success',
      details: { summary: `Delivery ${job.job_no}: ${job.status} -> ${input.targetStatus}.` }
    })
  })
  tx.immediate()
  return getJobRecord(db, input.jobId)
}

export function getDeliveryPersonReport(db: Database.Database): DeliveryPersonReportRow[] {
  requirePermission('delivery.view', 'Get Delivery Person Report')
  const persons = listDeliveryPersons(db)
  const jobs = listDeliveryJobs(db)
  return persons.map((p) => {
    const mine = jobs.filter((j) => j.deliveryPersonId === p.id)
    return {
      deliveryPersonId: p.id,
      code: p.code,
      name: p.name,
      totalJobs: mine.length,
      activeJobs: mine.filter((j) => ['assigned', 'dispatched', 'partially_delivered'].includes(j.status)).length,
      deliveredJobs: mine.filter((j) => j.status === 'delivered').length,
      failedJobs: mine.filter((j) => j.status === 'failed').length,
      totalChargesPaisa: mine.reduce((s, j) => s + j.deliveryChargePaisa, 0)
    }
  })
}
