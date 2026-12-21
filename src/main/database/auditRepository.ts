import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  AuditQueryFilterSchema,
  type AuditOutcome,
  type AuditQueryFilter,
  type AuthAuditLogRow
} from '../../shared/auth'

const SECRET_KEY_PATTERN = /password|passwd|pwd|hash|salt|secret|token|recovery/i
const REDACTED_MARKER = '[REDACTED]'

/**
 * Recursively redacts any sensitive key from metadata before writing to SQLite.
 */
export function redactAuditDetails(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[TRUNCATED]'
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditDetails(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entryVal] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        out[key] = REDACTED_MARKER
      } else {
        out[key] = redactAuditDetails(entryVal, depth + 1)
      }
    }
    return out
  }
  if (typeof value === 'string') {
    if (value.startsWith('scrypt$') || value.startsWith('AFSH-')) {
      return REDACTED_MARKER
    }
  }
  return value
}

export interface AppendAuditEventInput {
  actorUserId?: string | null
  actorUsername?: string | null
  actorRole?: string | null
  eventType: string
  targetType?: string | null
  targetId?: string | null
  outcome: AuditOutcome
  details?: Record<string, unknown> | null
}

/**
 * Append-only audit writer. Never provides update or delete methods.
 * Database triggers also enforce immutability against direct SQL UPDATE/DELETE.
 */
export function appendAuditEvent(
  db: Database.Database,
  input: AppendAuditEventInput
): string {
  const id = randomUUID()
  const occurredAt = new Date().toISOString()
  const safeDetails = input.details
    ? JSON.stringify(redactAuditDetails(input.details))
    : null

  db.prepare(
    `INSERT INTO auth_audit_logs (
       id, occurred_at, actor_user_id, actor_username, actor_role,
       event_type, target_type, target_id, outcome, details_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    occurredAt,
    input.actorUserId ?? null,
    input.actorUsername ?? null,
    input.actorRole ?? null,
    input.eventType,
    input.targetType ?? null,
    input.targetId ?? null,
    input.outcome,
    safeDetails
  )

  return id
}

interface RawAuditRow {
  id: string
  occurred_at: string
  actor_user_id: string | null
  actor_username: string | null
  actor_role: string | null
  event_type: string
  target_type: string | null
  target_id: string | null
  outcome: AuditOutcome
  details_json: string | null
}

export interface PaginatedAuditResult {
  rows: AuthAuditLogRow[]
  total: number
  page: number
  pageSize: number
}

export function queryAuditEvents(
  db: Database.Database,
  rawFilter: Partial<AuditQueryFilter> = {}
): PaginatedAuditResult {
  const filter = AuditQueryFilterSchema.parse(rawFilter)
  const where: string[] = []
  const params: unknown[] = []

  if (filter.dateFrom) {
    where.push('substr(occurred_at, 1, 10) >= ?')
    params.push(filter.dateFrom)
  }
  if (filter.dateTo) {
    where.push('substr(occurred_at, 1, 10) <= ?')
    params.push(filter.dateTo)
  }
  if (filter.actorUserId) {
    where.push('actor_user_id = ?')
    params.push(filter.actorUserId)
  }
  if (filter.eventType) {
    where.push('event_type = ?')
    params.push(filter.eventType)
  }
  if (filter.outcome) {
    where.push('outcome = ?')
    params.push(filter.outcome)
  }
  if (filter.search) {
    where.push(
      '(COALESCE(actor_username, \'\') LIKE ? OR event_type LIKE ? OR COALESCE(target_id, \'\') LIKE ? OR COALESCE(details_json, \'\') LIKE ?)'
    )
    const pat = `%${filter.search}%`
    params.push(pat, pat, pat, pat)
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM auth_audit_logs ${whereSql}`)
    .get(...params) as { cnt: number }

  const offset = (filter.page - 1) * filter.pageSize
  const rawRows = db
    .prepare(
      `SELECT id, occurred_at, actor_user_id, actor_username, actor_role,
              event_type, target_type, target_id, outcome, details_json
       FROM auth_audit_logs
       ${whereSql}
       ORDER BY occurred_at DESC, rowid DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, filter.pageSize, offset) as RawAuditRow[]

  return {
    rows: rawRows.map((r) => ({
      id: r.id,
      occurredAt: r.occurred_at,
      actorUserId: r.actor_user_id,
      actorUsername: r.actor_username,
      actorRole: r.actor_role,
      eventType: r.event_type,
      targetType: r.target_type,
      targetId: r.target_id,
      outcome: r.outcome,
      details: r.details_json ? (JSON.parse(r.details_json) as Record<string, unknown>) : null
    })),
    total: totalRow.cnt,
    page: filter.page,
    pageSize: filter.pageSize
  }
}
