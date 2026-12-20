export type UserRole = 'owner' | 'staff'

export interface SessionUser {
  userId: string
  userName: string
  userRole: UserRole
}

// Single-desktop trusted main-process session context.
// Renderer-supplied userId/role fields are NEVER accepted or trusted.
let currentSessionUser: SessionUser = {
  userId: 'owner-local',
  userName: 'Admin - AF Shoes (Owner)',
  userRole: 'owner'
}

export function getCurrentSessionUser(): SessionUser {
  return { ...currentSessionUser }
}

/**
 * Used by automated security tests to verify that non-owner roles are rejected.
 */
export function setSessionUserForTesting(user: SessionUser): void {
  currentSessionUser = { ...user }
}

export function requireOwnerRole(actionLabel: string): SessionUser {
  if (currentSessionUser.userRole !== 'owner') {
    throw new Error(
      `Authorization denied: Owner permission is required for ${actionLabel}.`
    )
  }
  return getCurrentSessionUser()
}
