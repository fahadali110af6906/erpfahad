import { z } from 'zod'

export const BACKUP_FORMAT_VERSION = 1
export const MANIFEST_SCHEMA_VERSION = 1
export const CURRENT_DB_SCHEMA_VERSION = 13
export const DEFAULT_BACKUP_FOLDER_NAME = 'AF-Shoes-ERP-Backups'
export const MAX_ARCHIVE_ENTRIES = 5000
export const MAX_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024 // 2 GB safety cap
export const MAX_HEADER_BYTES = 4 * 1024 * 1024 // 4 MB header cap
export const MIN_DISK_BUFFER_BYTES = 50 * 1024 * 1024 // 50 MB buffer

export const SCRYPT_PARAMS = {
  N: 32768,
  r: 8,
  p: 1,
  keyLen: 32,
  saltLen: 32,
  ivLen: 12,
  authTagLen: 16,
  maxmem: 64 * 1024 * 1024
} as const

export const DEFAULT_BACKUP_CONFIG = {
  dailyAutoBackupEnabled: true,
  keepDaily: 7,
  keepWeekly: 4,
  keepMonthly: 3,
  maxStorageMb: 2048
} as const

export const BackupTriggerSchema = z.enum([
  'manual',
  'daily_startup',
  'pre_migration',
  'pre_restore'
])
export type BackupTrigger = z.infer<typeof BackupTriggerSchema>

export const BackupConfigSchema = z.object({
  backupDir: z.string().trim().min(1).max(500).optional(),
  dailyAutoBackupEnabled: z.boolean().default(DEFAULT_BACKUP_CONFIG.dailyAutoBackupEnabled),
  keepDaily: z.number().int().min(1).max(90).default(DEFAULT_BACKUP_CONFIG.keepDaily),
  keepWeekly: z.number().int().min(0).max(52).default(DEFAULT_BACKUP_CONFIG.keepWeekly),
  keepMonthly: z.number().int().min(0).max(36).default(DEFAULT_BACKUP_CONFIG.keepMonthly),
  maxStorageMb: z.number().int().min(100).max(102400).default(DEFAULT_BACKUP_CONFIG.maxStorageMb)
})
export type BackupConfig = z.infer<typeof BackupConfigSchema>

export const BackupManifestFileEntrySchema = z.object({
  relativePath: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/i)
})

export const BackupManifestSchema = z.object({
  formatVersion: z.number().int().positive(),
  manifestSchemaVersion: z.number().int().positive(),
  backupId: z.string().min(1),
  createdAtUtc: z.string().min(1),
  trigger: BackupTriggerSchema,
  appVersion: z.string().min(1),
  schemaVersion: z.number().int().nonnegative(),
  encrypted: z.boolean(),
  database: z.object({
    filename: z.literal('af-shoes-erp.db'),
    byteSize: z.number().int().positive(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/i),
    tableCount: z.number().int().nonnegative()
  }),
  attachments: z.object({
    included: z.boolean(),
    count: z.number().int().nonnegative(),
    totalBytes: z.number().int().nonnegative(),
    files: z.array(BackupManifestFileEntrySchema)
  })
})
export type BackupManifest = z.infer<typeof BackupManifestSchema>

export const CreateManualBackupInputSchema = z.object({
  destinationDir: z.string().trim().min(1).max(500).optional(),
  includeImages: z.boolean().default(true),
  encrypt: z.boolean().default(false),
  password: z.string().max(256).optional()
})
export type CreateManualBackupInput = z.infer<typeof CreateManualBackupInputSchema>

export const ValidateRestoreInputSchema = z.object({
  backupPath: z.string().trim().min(1).max(1000),
  password: z.string().max(256).optional()
})
export type ValidateRestoreInput = z.infer<typeof ValidateRestoreInputSchema>

export const ExecuteRestoreInputSchema = z.object({
  backupPath: z.string().trim().min(1).max(1000),
  password: z.string().max(256).optional(),
  ownerCurrentPassword: z.string().min(1, 'Owner password is required for restore.'),
  confirmedReplace: z.literal(true)
})
export type ExecuteRestoreInput = z.infer<typeof ExecuteRestoreInputSchema>

export interface BackupCatalogEntry {
  backupId: string
  filename: string
  filePath: string
  createdAtUtc: string
  trigger: BackupTrigger
  appVersion: string
  schemaVersion: number
  encrypted: boolean
  isLegacyRaw: boolean
  byteSize: number
  imageCount: number
  sha256: string
  verifiedOk: boolean
  lastError?: string
}

export interface BackupValidationCheck {
  key: string
  label: string
  ok: boolean
  detail: string
}

export interface RestoreValidationReport {
  ok: boolean
  canProceed: boolean
  backupPath: string
  isLegacyRaw: boolean
  encrypted: boolean
  schemaVersion: number | null
  currentSchemaVersion: number
  compatibility: 'match' | 'older_upgrade' | 'newer_blocked' | 'unknown'
  manifest: BackupManifest | null
  checks: BackupValidationCheck[]
  error?: string
}

export interface RestoreJournal {
  operationId: string
  backupId: string
  stage:
    | 'prepared'
    | 'safety_backed_up'
    | 'db_swapped'
    | 'images_swapped'
    | 'validated'
    | 'failed_rollback'
  startedAtUtc: string
  originalDbPath: string
  stagedDbPath: string
  safetyDbPath: string | null
  displacedDbPath: string
  originalImagesDir: string
  stagedImagesDir: string | null
  safetyImagesDir: string | null
  displacedImagesDir: string
  includesImages: boolean
  oldMovedAside: boolean
  newDbActivated: boolean
  newImagesActivated: boolean
  finalValidationPassed: boolean
}

export interface RetentionPreviewResult {
  totalBackups: number
  totalBytes: number
  maxBytes: number
  toKeep: BackupCatalogEntry[]
  toDelete: BackupCatalogEntry[]
  capConflict: boolean
  capConflictMessage: string | null
}

export interface BackupDashboardDto {
  defaultBackupDir: string
  configuredBackupDir: string
  folderReady: boolean
  folderError: string | null
  sameDiskWarning: boolean
  config: BackupConfig
  totalBackups: number
  totalBytes: number
  freeDiskBytes: number | null
  latestBackup: BackupCatalogEntry | null
  recoveryRequired: boolean
  recoveryMessage: string | null
  backups: BackupCatalogEntry[]
}
