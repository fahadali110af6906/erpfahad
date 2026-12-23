import type Database from 'better-sqlite3'
import {
  CreateCustomerInputSchema,
  CustomerFilterSchema,
  UpdateCustomerInputSchema,
  type CreateCustomerInput,
  type CustomerFilter,
  type CustomerRecord,
  type CustomerStatus,
  type UpdateCustomerInput
} from '../../shared/customers'
import { realPkrToPaisaStrict } from '../../shared/factoryLedger'
import { requireOwnerRole, requirePermission } from '../services/authSession'
import { appendAuditEvent } from './auditRepository'
import { getCustomerBalancePaisa, insertCustomerLedgerEntry } from './customerLedgerRepository'

function nextCustomerCode(db: Database.Database): string {
  const row = db
    .prepare(`SELECT COALESCE(MAX(id), 0) AS max_id FROM customers`)
    .get() as { max_id: number }
  const seqRow = db
    .prepare(`SELECT seq FROM sqlite_sequence WHERE name = 'customers'`)
    .get() as { seq: number } | undefined
  const next = Math.max(row.max_id, seqRow?.seq ?? 0) + 1
  return `CUS-${String(next).padStart(4, '0')}`
}

function mapCustomerRow(db: Database.Database, r: Record<string, unknown>): CustomerRecord {
  const id = Number(r.id)
  return {
    id,
    customerCode: String(r.customer_code),
    name: String(r.name),
    customerType: r.customer_type as CustomerRecord['customerType'],
    contactPerson: String(r.contact_person ?? ''),
    phone: String(r.phone),
    city: String(r.city ?? ''),
    address: String(r.address ?? ''),
    notes: String(r.notes ?? ''),
    status: r.status as CustomerStatus,
    currentBalancePaisa: getCustomerBalancePaisa(db, id),
    createdByName: String(r.created_by_name),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  }
}

export function listCustomers(
  db: Database.Database,
  rawFilter?: Partial<CustomerFilter>
): CustomerRecord[] {
  requirePermission('customer.view', 'List Customers')
  const filter = CustomerFilterSchema.parse(rawFilter ?? {})
  const clauses: string[] = []
  const params: unknown[] = []

  if (filter.status !== 'all') {
    clauses.push('status = ?')
    params.push(filter.status)
  }
  if (filter.customerType !== 'all') {
    clauses.push('customer_type = ?')
    params.push(filter.customerType)
  }
  if (filter.search) {
    const like = `%${filter.search}%`
    clauses.push(
      '(customer_code LIKE ? COLLATE NOCASE OR name LIKE ? COLLATE NOCASE OR city LIKE ? COLLATE NOCASE OR phone LIKE ?)'
    )
    params.push(like, like, like, like)
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db
    .prepare(`SELECT * FROM customers ${where} ORDER BY customer_code ASC`)
    .all(...params) as Array<Record<string, unknown>>
  return rows.map((r) => mapCustomerRow(db, r))
}

export function getCustomerById(db: Database.Database, id: number): CustomerRecord {
  requirePermission('customer.view', 'View Customer Details')
  const row = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined
  if (!row) throw new Error(`Customer #${id} not found.`)
  return mapCustomerRow(db, row)
}

export function createCustomer(
  db: Database.Database,
  rawInput: CreateCustomerInput
): CustomerRecord {
  const actor = requirePermission('customer.create', 'Create Customer')
  const input = CreateCustomerInputSchema.parse(rawInput)

  const hasOpening = (input.openingBalancePkr ?? 0) > 0
  if (hasOpening) {
    requireOwnerRole('Set Customer Opening Balance')
  }

  let createdId = 0
  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    const code = nextCustomerCode(db)
    const res = db
      .prepare(
        `INSERT INTO customers (
           customer_code, name, customer_type, contact_person, phone, city, address, notes,
           status, created_by_id, created_by_name, created_at, updated_by_id, updated_by_name, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        input.name,
        input.customerType,
        input.contactPerson,
        input.phone,
        input.city,
        input.address,
        input.notes,
        actor.userId,
        actor.userName,
        now,
        actor.userId,
        actor.userName,
        now
      )
    createdId = Number(res.lastInsertRowid)

    if (hasOpening) {
      const amountPaisa = realPkrToPaisaStrict(input.openingBalancePkr, 'opening balance')
      const dir = input.openingBalanceDirection ?? 'debit'
      const asOfDate = input.openingBalanceDate ?? now.slice(0, 10)

      const ledgerEntryId = insertCustomerLedgerEntry(db, {
        idempotencyKey: `cust_open:${createdId}:${asOfDate}:${dir}:${amountPaisa}`,
        customerId: createdId,
        entryDate: asOfDate,
        entryType: 'opening_balance',
        direction: dir,
        amountPaisa,
        description: `Opening Balance (${dir.toUpperCase()})`,
        sourceType: 'customer_opening_balance',
        sourceId: createdId,
        sourceRef: `OPEN-${code}`,
        originKind: 'opening',
        user: actor,
        createdAt: now
      })

      db.prepare(
        `INSERT INTO customer_opening_balances (
           customer_id, as_of_date, direction, amount_paisa, notes, source_mode,
           ledger_entry_id, status, created_by_id, created_by_name, created_at
         ) VALUES (?, ?, ?, ?, ?, 'manual', ?, 'posted', ?, ?, ?)`
      ).run(createdId, asOfDate, dir, amountPaisa, '', ledgerEntryId, actor.userId, actor.userName, now)
    }

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer.created',
      targetType: 'customer',
      targetId: String(createdId),
      outcome: 'success',
      details: { customerCode: code, name: input.name, hasOpening }
    })
  })
  tx.immediate()

  return getCustomerById(db, createdId)
}

export function updateCustomer(
  db: Database.Database,
  rawInput: UpdateCustomerInput
): CustomerRecord {
  const actor = requirePermission('customer.edit', 'Edit Customer')
  const input = UpdateCustomerInputSchema.parse(rawInput)

  const tx = db.transaction(() => {
    const existing = db.prepare(`SELECT id, customer_code FROM customers WHERE id = ?`).get(input.id) as
      | { id: number; customer_code: string }
      | undefined
    if (!existing) throw new Error(`Customer #${input.id} not found.`)

    const now = new Date().toISOString()
    db.prepare(
      `UPDATE customers
       SET name = ?, customer_type = ?, contact_person = ?, phone = ?,
           city = ?, address = ?, notes = ?, updated_by_id = ?, updated_by_name = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      input.name,
      input.customerType,
      input.contactPerson,
      input.phone,
      input.city,
      input.address,
      input.notes,
      actor.userId,
      actor.userName,
      now,
      input.id
    )

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer.updated',
      targetType: 'customer',
      targetId: String(input.id),
      outcome: 'success',
      details: { customerCode: existing.customer_code, name: input.name }
    })
  })
  tx.immediate()

  return getCustomerById(db, input.id)
}

export function setCustomerStatus(
  db: Database.Database,
  id: number,
  status: CustomerStatus
): CustomerRecord {
  const actor = requireOwnerRole('Change Customer Status')
  const tx = db.transaction(() => {
    const existing = db.prepare(`SELECT id, customer_code FROM customers WHERE id = ?`).get(id) as
      | { id: number; customer_code: string }
      | undefined
    if (!existing) throw new Error(`Customer #${id} not found.`)

    const now = new Date().toISOString()
    db.prepare(
      `UPDATE customers
       SET status = ?, updated_by_id = ?, updated_by_name = ?, updated_at = ?
       WHERE id = ?`
    ).run(status, actor.userId, actor.userName, now, id)

    appendAuditEvent(db, {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'customer.status_changed',
      targetType: 'customer',
      targetId: String(id),
      outcome: 'success',
      details: { customerCode: existing.customer_code, status }
    })
  })
  tx.immediate()

  return getCustomerById(db, id)
}
