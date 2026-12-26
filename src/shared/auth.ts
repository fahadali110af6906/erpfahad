import { z } from 'zod'

/**
 * Approved Phase 09 business roles (strictly two roles).
 */
export const AuthRoleSchema = z.enum(['owner', 'salesman'])
export type AuthRole = z.infer<typeof AuthRoleSchema>

/**
 * Approved fixed security policy constants (Decisions E & password policy).
 * Owner cannot weaken lockout threshold or duration.
 */
export const AUTH_POLICY = {
  MIN_PASSWORD_LENGTH: 10,
  MAX_FAILED_LOGIN_ATTEMPTS: 5,
  LOCKOUT_DURATION_MINUTES: 15,
  DEFAULT_INACTIVITY_TIMEOUT_MINUTES: 10,
  ALLOWED_INACTIVITY_TIMEOUTS: [5, 10, 15, 30] as const,
  DEFAULT_AUDIT_PAGE_SIZE: 50,
  MAX_AUDIT_PAGE_SIZE: 200
} as const

/**
 * Canonical permission keys grantable to Salesman accounts.
 * Default Salesman baseline grants ONLY dashboard.view, catalog.view, stock.view.
 * factory.view, purchase.view, purchase.draft.create are default DENY (Decision C).
 */
export const DELEGABLE_PERMISSION_KEYS = [
  'dashboard.view',
  'catalog.view',
  'catalog.create',
  'catalog.edit',
  'stock.view',
  'stock.ledger.view',
  'damaged.view',
  'factory.view',
  'purchase.view',
  'purchase.draft.create',
  'purchase.draft.edit',
  // Phase 10 — Customer Master, Sales Invoices & Customer Ledger
  'customer.view',
  'customer.create',
  'customer.edit',
  'sales.invoice.view',
  'sales.invoice.draft.create',
  'sales.invoice.draft.edit',
  'sales.discount.apply',
  'customer_ledger.view',
  // Phase 11 — Customer Payments & Receipts
  'customer_receipt.view',
  'customer_receipt.draft.create',
  // Phase 12 — Cash & Bank Management (delegable draft/view)
  'cash_bank.view',
  'cash_bank.voucher.draft',
  // Phase 13 — Raw Material Management (delegable view/draft)
  'raw_material.view',
  'raw_material.draft',
  // Phase 14 — Production & Work Orders (delegable view)
  'production.view',
  // Phase 15 — Customer Claims (delegable view/draft)
  'customer_claim.view',
  'customer_claim.create',
  // Phase 16 — Repair Management (delegable view)
  'repair.view',
  // Phase 17 — Clearance Management (delegable view)
  'clearance.view',
  // Phase 18 — Delivery Management (delegable view)
  'delivery.view'
] as const

export const DEFAULT_SALESMAN_PERMISSIONS = [
  'dashboard.view',
  'catalog.view',
  'stock.view',
  // Approved Phase 10 Salesman defaults
  'customer.view',
  'sales.invoice.view',
  'sales.invoice.draft.create',
  'sales.invoice.draft.edit',
  'sales.discount.apply',
  // Phase 11 Salesman defaults (draft entry only; approval is Owner-only)
  'customer_receipt.view',
  'customer_receipt.draft.create'
] as const

/**
 * Strictly Owner-only, non-delegable permission keys.
 * stock.transfer.create is non-delegable per approved Decision D.
 */
export const OWNER_ONLY_PERMISSION_KEYS = [
  'users.manage',
  'permissions.manage',
  'security.manage',
  'audit.view',
  'auth.owner_recovery',
  'db.backup_restore',
  'catalog.status_change',
  'stock.opening.post',
  'stock.adjustment.approve',
  'stock.transfer.create',
  'damaged.manage',
  'factory.manage',
  'purchase.confirm',
  'purchase.inward.receive',
  'factory_ledger.view',
  'factory_ledger.opening.manage',
  'factory_ledger.payment.manage',
  'factory_ledger.payment.approve',
  'factory_ledger.adjustment.manage',
  'factory_ledger.deduction.manage',
  'factory_ledger.inward.reverse',
  // Phase 10 — Strictly Owner-only, non-delegable
  'customer.status_change',
  'customer.opening_balance.manage',
  'sales.invoice.approve',
  'sales.invoice.reverse',
  'customer_ledger.reconcile',
  'customer_import.manage',
  // Phase 11 — Strictly Owner-only, non-delegable
  'customer_receipt.approve',
  'customer_receipt.reverse',
  'customer_receipt.cheque.manage',
  'customer_receipt.advance.allocate',
  // Phase 12 — Strictly Owner-only, non-delegable
  'cash_bank.account.manage',
  'cash_bank.opening.manage',
  'cash_bank.voucher.approve',
  'cash_bank.transfer.manage',
  'cash_bank.expense.manage',
  'cash_bank.closing.manage',
  'cash_bank.reconcile.manage',
  'cash_bank.reverse',
  'cash_bank.link.manage',
  // Phase 13 — Strictly Owner-only, non-delegable
  'raw_material.manage',
  'raw_material.purchase.manage',
  'raw_material.issue.manage',
  'raw_material.return.manage',
  'raw_material.wastage.approve',
  'raw_material.adjust.approve',
  // Phase 14 — Strictly Owner-only, non-delegable
  'production.manage',
  'production.receive',
  'production.cost.approve',
  // Phase 15 — Strictly Owner-only, non-delegable
  'customer_claim.approve',
  'customer_claim.reject',
  'customer_claim.return.manage',
  // Phase 16 — Strictly Owner-only, non-delegable
  'repair.manage',
  'repair.cost.approve',
  // Phase 17 — Strictly Owner-only, non-delegable
  'clearance.approve',
  'clearance.reverse',
  // Phase 18 — Strictly Owner-only, non-delegable
  'delivery.manage',
  // Phase 29.1 — Staff & Payroll (Strictly Owner-only, non-delegable)
  'staff.view',
  'staff.manage',
  'staff.salary.manage',
  'attendance.view',
  'attendance.manage',
  'payroll.view',
  'payroll.draft.create',
  'payroll.approve',
  'payroll.reverse',
  'staff.payment.manage',
  'staff.settings.manage'
] as const

export type DelegablePermissionKey = (typeof DELEGABLE_PERMISSION_KEYS)[number]
export type OwnerOnlyPermissionKey = (typeof OWNER_ONLY_PERMISSION_KEYS)[number]
export type PermissionKey = DelegablePermissionKey | OwnerOnlyPermissionKey

export const DelegablePermissionSchema = z.enum(DELEGABLE_PERMISSION_KEYS)

/**
 * Stable error codes for trusted main-process auth operations.
 */
export type AuthErrorCode =
  | 'OWNER_ALREADY_EXISTS'
  | 'OWNER_NOT_FOUND'
  | 'USERNAME_ALREADY_EXISTS'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'REAUTH_FAILED'
  | 'INVALID_RECOVERY_CODE'
  | 'VALIDATION_ERROR'

export class AuthServiceError extends Error {
  readonly code: AuthErrorCode
  readonly lockedUntilUtc?: string

  constructor(code: AuthErrorCode, message: string, lockedUntilUtc?: string) {
    super(message)
    this.name = 'AuthServiceError'
    this.code = code
    this.lockedUntilUtc = lockedUntilUtc
  }
}

export const UsernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters.')
  .max(40, 'Username must be at most 40 characters.')
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    'Username must start with a letter or number and contain only letters, numbers, dots, underscores, or hyphens.'
  )
  .transform((v) => v.toLowerCase())

export const DisplayNameSchema = z
  .string()
  .trim()
  .min(2, 'Display name must be at least 2 characters.')
  .max(80, 'Display name must be at most 80 characters.')

export const PasswordSchema = z
  .string()
  .min(AUTH_POLICY.MIN_PASSWORD_LENGTH, `Password must be at least ${AUTH_POLICY.MIN_PASSWORD_LENGTH} characters.`)
  .max(256, 'Password is too long.')
  .refine((v) => v.trim().length > 0, 'Password cannot be whitespace only.')

export const OwnerBootstrapInputSchema = z
  .object({
    displayName: DisplayNameSchema,
    username: UsernameSchema,
    password: PasswordSchema,
    confirmPassword: z.string()
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  })
export type OwnerBootstrapInput = z.infer<typeof OwnerBootstrapInputSchema>

export const LoginCredentialsInputSchema = z.object({
  username: z.string().trim().min(1, 'Username is required.').max(64),
  password: z.string().min(1, 'Password is required.').max(256)
})
export type LoginCredentialsInput = z.infer<typeof LoginCredentialsInputSchema>

export const RotateRecoveryCodeInputSchema = z.object({
  ownerUserId: z.string().trim().min(1),
  currentPassword: z.string().min(1, 'Owner password is required.').max(256)
})
export type RotateRecoveryCodeInput = z.infer<typeof RotateRecoveryCodeInputSchema>

export const VerifyRecoveryCodeInputSchema = z.object({
  recoveryCode: z.string().trim().min(1, 'Recovery code is required.').max(64)
})

export const AuditOutcomeSchema = z.enum(['success', 'failure'])
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>

export const AuditQueryFilterSchema = z.object({
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  actorUserId: z.string().trim().min(1).optional(),
  eventType: z.string().trim().min(1).optional(),
  outcome: AuditOutcomeSchema.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.number().int().min(1).default(1),
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(AUTH_POLICY.MAX_AUDIT_PAGE_SIZE)
    .default(AUTH_POLICY.DEFAULT_AUDIT_PAGE_SIZE)
})
export type AuditQueryFilter = z.infer<typeof AuditQueryFilterSchema>

/**
 * Public-safe user projection (NEVER includes passwordHash or recovery codes).
 */
export interface PublicUserDto {
  id: string
  username: string
  displayName: string
  role: AuthRole
  isActive: boolean
  mustChangePassword: boolean
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SecuritySettingsDto {
  inactivityTimeoutMinutes: 5 | 10 | 15 | 30
  maxFailedLoginAttempts: 5
  lockoutDurationMinutes: 15
  minPasswordLength: number
  updatedAt: string
  updatedByUserId: string | null
}

export interface OwnerBootstrapResult {
  owner: PublicUserDto
  /** Shown EXACTLY ONCE at bootstrap boundary; stored strictly as a hash. */
  recoveryCode: string
}

export interface RotateRecoveryCodeResult {
  /** Shown EXACTLY ONCE at rotation boundary; stored strictly as a hash. */
  recoveryCode: string
  supersededCount: number
  rotatedAt: string
}

export interface AuthAuditLogRow {
  id: string
  occurredAt: string
  actorUserId: string | null
  actorUsername: string | null
  actorRole: string | null
  eventType: string
  targetType: string | null
  targetId: string | null
  outcome: AuditOutcome
  details: Record<string, unknown> | null
}

export interface PublicSessionDto {
  userId: string
  username: string
  displayName: string
  role: AuthRole
  permissions: PermissionKey[]
  locked: boolean
  mustChangePassword: boolean
}

export interface PaginatedAuditResult {
  rows: AuthAuditLogRow[]
  total: number
  page: number
  pageSize: number
}

export interface UserWithPermissionsDto extends PublicUserDto {
  permissions: string[]
  failedLoginAttempts: number
  lockedUntilUtc: string | null
}

export const CreateSalesmanInputSchema = z
  .object({
    displayName: DisplayNameSchema,
    username: UsernameSchema,
    temporaryPassword: PasswordSchema,
    confirmPassword: z.string(),
    permissions: z.array(z.string()).optional()
  })
  .refine((d) => d.temporaryPassword === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  })
export type CreateSalesmanInput = z.infer<typeof CreateSalesmanInputSchema>

export const UpdateUserDisplayNameInputSchema = z.object({
  userId: z.string().trim().min(1),
  displayName: DisplayNameSchema
})
export type UpdateUserDisplayNameInput = z.infer<typeof UpdateUserDisplayNameInputSchema>

export const SetUserActiveStatusInputSchema = z.object({
  userId: z.string().trim().min(1),
  isActive: z.boolean()
})
export type SetUserActiveStatusInput = z.infer<typeof SetUserActiveStatusInputSchema>

export const ResetSalesmanPasswordInputSchema = z
  .object({
    userId: z.string().trim().min(1),
    temporaryPassword: PasswordSchema,
    confirmPassword: z.string()
  })
  .refine((d) => d.temporaryPassword === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  })
export type ResetSalesmanPasswordInput = z.infer<typeof ResetSalesmanPasswordInputSchema>

export const SetSalesmanPermissionsInputSchema = z.object({
  userId: z.string().trim().min(1),
  permissions: z.array(z.string())
})
export type SetSalesmanPermissionsInput = z.infer<typeof SetSalesmanPermissionsInputSchema>

export const ChangeOwnPasswordInputSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(256),
    newPassword: PasswordSchema,
    confirmPassword: z.string()
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    message: 'New password must be different from your current password.',
    path: ['newPassword']
  })
export type ChangeOwnPasswordInput = z.infer<typeof ChangeOwnPasswordInputSchema>

export const UpdateSecuritySettingsInputSchema = z.object({
  inactivityTimeoutMinutes: z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(30)])
})
export type UpdateSecuritySettingsInput = z.infer<typeof UpdateSecuritySettingsInputSchema>

export const UnlockSessionInputSchema = z.object({
  password: z.string().min(1, 'Password is required.').max(256)
})

export const RecoverOwnerInputSchema = z
  .object({
    recoveryCode: z.string().trim().min(1, 'Recovery code is required.').max(64),
    newPassword: PasswordSchema,
    confirmPassword: z.string()
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  })
export type RecoverOwnerInput = z.infer<typeof RecoverOwnerInputSchema>
