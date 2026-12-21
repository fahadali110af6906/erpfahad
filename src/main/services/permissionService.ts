import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  DELEGABLE_PERMISSION_KEYS,
  OWNER_ONLY_PERMISSION_KEYS,
  type AuthRole,
  type DelegablePermissionKey,
  type PermissionKey
} from '../../shared/auth'
import { appendAuditEvent } from '../database/auditRepository'

const DELEGABLE_SET = new Set<string>(DELEGABLE_PERMISSION_KEYS)
const OWNER_ONLY_SET = new Set<string>(OWNER_ONLY_PERMISSION_KEYS)
const ALL_PERMISSION_KEYS: readonly PermissionKey[] = [
  ...DELEGABLE_PERMISSION_KEYS,
  ...OWNER_ONLY_PERMISSION_KEYS
]

export function isDelegablePermission(key: string): key is DelegablePermissionKey {
  return DELEGABLE_SET.has(key)
}

export function isOwnerOnlyPermission(key: string): boolean {
  return OWNER_ONLY_SET.has(key)
}

/**
 * Computes the effective runtime permission set for a user.
 * - Owner inherently holds ALL canonical permissions.
 * - Salesman strictly receives ONLY keys that are explicitly in DELEGABLE_PERMISSION_KEYS.
 *   Any manually injected Owner-only key (including stock.transfer.create or factory_ledger.*)
 *   is ALWAYS stripped at runtime (fail-closed defense-in-depth).
 */
export function computeEffectivePermissions(
  role: AuthRole,
  dbGrantedKeys: readonly string[]
): Set<PermissionKey> {
  if (role === 'owner') {
    return new Set<PermissionKey>(ALL_PERMISSION_KEYS)
  }

  const effective = new Set<PermissionKey>()
  for (const key of dbGrantedKeys) {
    if (isDelegablePermission(key)) {
      effective.add(key)
    }
  }
  return effective
}

/**
 * Fail-closed permission check against an effective permission set.
 */
export function hasEffectivePermission(
  role: AuthRole,
  effectivePermissions: ReadonlySet<PermissionKey>,
  requiredKey: PermissionKey
): boolean {
  if (role === 'owner') return true
  if (isOwnerOnlyPermission(requiredKey)) return false
  if (!isDelegablePermission(requiredKey)) return false
  return effectivePermissions.has(requiredKey)
}

export function listUserGrantedPermissionKeys(
  db: Database.Database,
  userId: string
): string[] {
  const rows = db
    .prepare(
      `SELECT permission_key FROM user_permissions WHERE user_id = ? ORDER BY permission_key`
    )
    .all(userId) as Array<{ permission_key: string }>
  return rows.map((r) => r.permission_key)
}

export function loadEffectivePermissionsForUser(
  db: Database.Database,
  userId: string,
  role: AuthRole
): Set<PermissionKey> {
  if (role === 'owner') {
    return computeEffectivePermissions('owner', [])
  }
  return computeEffectivePermissions('salesman', listUserGrantedPermissionKeys(db, userId))
}

/**
 * Atomically replaces a Salesman's delegable permissions and records an audit event.
 * Rejects ANY non-delegable Owner-only key (including stock.transfer.create — Decision D).
 */
export function replaceSalesmanPermissionsAtomic(
  db: Database.Database,
  params: {
    actor: { id: string; username: string; role: AuthRole }
    targetUserId: string
    targetUsername: string
    permissionKeys: readonly string[]
  }
): DelegablePermissionKey[] {
  const uniqueKeys = [...new Set(params.permissionKeys)]
  for (const key of uniqueKeys) {
    if (!isDelegablePermission(key)) {
      throw new Error(
        `Non-delegable or unknown permission cannot be assigned to a Salesman: ${key}`
      )
    }
  }

  const tx = db.transaction(() => {
    const now = new Date().toISOString()
    db.prepare(`DELETE FROM user_permissions WHERE user_id = ?`).run(params.targetUserId)

    const insert = db.prepare(
      `INSERT INTO user_permissions (id, user_id, permission_key, granted_by_user_id, granted_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    for (const key of uniqueKeys) {
      insert.run(randomUUID(), params.targetUserId, key, params.actor.id, now)
    }

    appendAuditEvent(db, {
      actorUserId: params.actor.id,
      actorUsername: params.actor.username,
      actorRole: params.actor.role,
      eventType: 'permission.updated',
      targetType: 'user',
      targetId: params.targetUserId,
      outcome: 'success',
      details: {
        targetUsername: params.targetUsername,
        grantedCount: uniqueKeys.length,
        grantedKeys: uniqueKeys
      }
    })
  })

  tx.immediate()
  return uniqueKeys as DelegablePermissionKey[]
}
