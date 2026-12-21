import type Database from 'better-sqlite3'
import type { AuditQueryFilter, PaginatedAuditResult } from '../../shared/auth'
import { queryAuditEvents } from '../database/auditRepository'
import { requireOwner } from './authSession'

/**
 * Authorized main-process service boundary for querying security audit logs.
 * Enforces Owner-only authorization independently of IPC and renderer visibility.
 */
export function listAuditEvents(
  db: Database.Database,
  rawFilter: Partial<AuditQueryFilter> = {}
): PaginatedAuditResult {
  requireOwner('View Audit Trail')
  return queryAuditEvents(db, rawFilter)
}
