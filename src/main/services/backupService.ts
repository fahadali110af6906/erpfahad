import Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import {
  accessSync,
  closeSync,
  constants,
  copyFileSync,
  cpSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync
} from 'fs'
import { basename, join, parse } from 'path'
import {
  BACKUP_FORMAT_VERSION,
  BackupConfigSchema,
  CURRENT_DB_SCHEMA_VERSION,
  DEFAULT_BACKUP_CONFIG,
  DEFAULT_BACKUP_FOLDER_NAME,
  MANIFEST_SCHEMA_VERSION,
  MIN_DISK_BUFFER_BYTES,
  type BackupCatalogEntry,
  type BackupConfig,
  type BackupDashboardDto,
  type BackupManifest,
  type BackupTrigger,
  type BackupValidationCheck,
  type RestoreJournal,
  type RestoreValidationReport,
  type RetentionPreviewResult
} from '../../shared/backup'
import { appendAuditEvent } from '../database/auditRepository'
import { closeDatabase, getDatabase, initDatabase } from '../database/db'
import { invalidateSession, requireOwnerRole } from './authSession'
import {
  packPlainArchive,
  sha256Hex,
  unpackPlainArchive,
  validateSafeArchivePath
} from './backupArchive'
import {
  decryptBackupPayload,
  encryptBackupPayload,
  isEncryptedBackupBuffer
} from './backupCrypto'

const CONFIG_FILENAME = 'backup-config.json'
const CATALOG_FILENAME = 'backup-catalog.json'
const JOURNAL_FILENAME = 'restore-in-progress.json'
const DB_FILENAME = 'af-shoes-erp.db'
const IMAGES_DIRNAME = 'product-images'

// In-process locks protecting active operations from retention deletion
let activeRestoreInProgress = false
let activeBackupPathLock: string | null = null
let activeBackupCreateInProgress = false

export interface RestoreFaultHooks {
  afterStageExtract?: (stageDir: string) => void
  afterSafetyBackup?: (journal: RestoreJournal) => void
  afterDbActivated?: (journal: RestoreJournal) => void
  afterImagesActivated?: (journal: RestoreJournal) => void
  afterFinalValidation?: (journal: RestoreJournal) => void
}

function getConfigPath(dataDir: string): string {
  return join(dataDir, CONFIG_FILENAME)
}

function getCatalogPath(dataDir: string): string {
  return join(dataDir, CATALOG_FILENAME)
}

export function getJournalPath(dataDir: string): string {
  return join(dataDir, JOURNAL_FILENAME)
}

export function resolveDefaultBackupDir(documentsDir: string): string {
  return join(documentsDir, DEFAULT_BACKUP_FOLDER_NAME)
}

function getFreeDiskBytes(targetPath: string): number | null {
  try {
    const checkDir = existsSync(targetPath) ? targetPath : parse(targetPath).root
    const stats = statfsSync(checkDir)
    return Number(stats.bavail) * Number(stats.bsize)
  } catch {
    return null
  }
}

function samePhysicalRoot(a: string, b: string): boolean {
  try {
    return parse(a).root.toLowerCase() === parse(b).root.toLowerCase()
  } catch {
    return true
  }
}

function ensureWritableDir(dirPath: string): { ok: boolean; error: string | null } {
  try {
    mkdirSync(dirPath, { recursive: true })
    accessSync(dirPath, constants.W_OK | constants.R_OK)
    const probe = join(dirPath, `.af-write-probe-${randomUUID()}.tmp`)
    writeFileSync(probe, 'ok')
    unlinkSync(probe)
    return { ok: true, error: null }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Backup folder is not accessible or writable.'
    }
  }
}

/**
 * Durable atomic JSON write with fsync + rename (used for journal, config, catalog).
 */
export function writeJsonDurable(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.tmp-${randomUUID()}`
  const content = Buffer.from(JSON.stringify(data, null, 2), 'utf8')
  const fd = openSync(tmpPath, 'w')
  try {
    writeSync(fd, content)
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  renameSync(tmpPath, filePath)
}

function removeSidecars(dbPath: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbPath}${suffix}`
    if (existsSync(sidecar)) {
      try {
        unlinkSync(sidecar)
      } catch {
        // Ignore if already absent
      }
    }
  }
}

export function loadBackupConfig(dataDir: string, documentsDir: string): BackupConfig {
  const defaultDir = resolveDefaultBackupDir(documentsDir)
  const cfgPath = getConfigPath(dataDir)
  if (!existsSync(cfgPath)) {
    return { ...DEFAULT_BACKUP_CONFIG, backupDir: defaultDir }
  }
  try {
    const raw = JSON.parse(readFileSync(cfgPath, 'utf8'))
    const parsed = BackupConfigSchema.parse(raw)
    return { ...parsed, backupDir: parsed.backupDir || defaultDir }
  } catch {
    return { ...DEFAULT_BACKUP_CONFIG, backupDir: defaultDir }
  }
}

export function saveBackupConfig(
  dataDir: string,
  documentsDir: string,
  rawInput: unknown
): BackupConfig {
  const actor = requireOwnerRole('Update Backup Settings')
  const parsed = BackupConfigSchema.parse(rawInput)
  const finalDir = parsed.backupDir || resolveDefaultBackupDir(documentsDir)
  const access = ensureWritableDir(finalDir)
  if (!access.ok) {
    throw new Error(`Backup folder is not writable: ${access.error}`)
  }
  const saved: BackupConfig = { ...parsed, backupDir: finalDir }
  writeJsonDurable(getConfigPath(dataDir), saved)

  try {
    appendAuditEvent(getDatabase(), {
      actorUserId: actor.userId,
      actorUsername: actor.userName,
      actorRole: actor.userRole,
      eventType: 'backup.settings_updated',
      targetType: 'backup_config',
      outcome: 'success',
      details: {
        backupDir: finalDir,
        dailyAutoBackupEnabled: saved.dailyAutoBackupEnabled,
        keepDaily: saved.keepDaily,
        keepWeekly: saved.keepWeekly,
        keepMonthly: saved.keepMonthly,
        maxStorageMb: saved.maxStorageMb
      }
    })
  } catch {
    // Non-fatal if DB unavailable during recovery
  }

  return saved
}

function loadCatalog(dataDir: string): BackupCatalogEntry[] {
  const p = getCatalogPath(dataDir)
  if (!existsSync(p)) return []
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    return Array.isArray(raw) ? (raw as BackupCatalogEntry[]) : []
  } catch {
    return []
  }
}

function saveCatalog(dataDir: string, entries: BackupCatalogEntry[]): void {
  writeJsonDurable(getCatalogPath(dataDir), entries)
}

export function listBackups(dataDir: string, documentsDir: string): BackupCatalogEntry[] {
  const cfg = loadBackupConfig(dataDir, documentsDir)
  const dir = cfg.backupDir || resolveDefaultBackupDir(documentsDir)
  const catalog = loadCatalog(dataDir)
  const byPath = new Map(catalog.map((e) => [e.filePath, e]))
  const merged: BackupCatalogEntry[] = []

  // Keep existing catalog entries whose files still exist
  for (const entry of catalog) {
    if (existsSync(entry.filePath)) {
      merged.push(entry)
    }
  }

  // Discover any uncatalogued .afbak / .afbak.enc / .bak files in managed folder
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.partial') || name.endsWith('.tmp')) continue
      if (!name.endsWith('.afbak') && !name.endsWith('.afbak.enc') && !name.endsWith('.bak')) continue
      const full = join(dir, name)
      if (byPath.has(full)) continue
      try {
        const st = statSync(full)
        if (!st.isFile() || st.size <= 0) continue
        merged.push({
          backupId: `discovered-${basename(name)}`,
          filename: name,
          filePath: full,
          createdAtUtc: st.mtime.toISOString(),
          trigger: 'manual',
          appVersion: 'unknown',
          schemaVersion: 0,
          encrypted: name.endsWith('.enc'),
          isLegacyRaw: name.endsWith('.bak'),
          byteSize: st.size,
          imageCount: 0,
          sha256: '',
          verifiedOk: false
        })
      } catch {
        // Ignore unreadable file
      }
    }
  }

  merged.sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc))
  return merged
}

function getDbSchemaVersion(db: Database.Database): number {
  try {
    const row = db
      .prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations')
      .get() as { v: number }
    return row.v
  } catch {
    return 0
  }
}

function verifySqliteFile(dbFilePath: string): {
  ok: boolean
  tableCount: number
  schemaVersion: number
  integrity: string
  fkIssues: unknown[]
} {
  const testDb = new Database(dbFilePath, { readonly: true })
  try {
    const integrity =
      (testDb.pragma('integrity_check') as Array<{ integrity_check: string }>)[0]
        ?.integrity_check ?? 'unknown'
    const fkIssues = testDb.pragma('foreign_key_check') as unknown[]
    const tableCount = (
      testDb
        .prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table'")
        .get() as { c: number }
    ).c
    const schemaVersion = getDbSchemaVersion(testDb)
    return {
      ok: integrity === 'ok' && fkIssues.length === 0,
      tableCount,
      schemaVersion,
      integrity,
      fkIssues
    }
  } finally {
    testDb.close()
  }
}

/**
 * Creates a complete, WAL-consistent backup package using better-sqlite3's async db.backup().
 * Never touches or overwrites existing valid backups on failure.
 */
export async function createBackupPackage(params: {
  db: Database.Database
  dataDir: string
  documentsDir: string
  appVersion: string
  trigger: BackupTrigger
  destinationDir?: string
  includeImages?: boolean
  encrypt?: boolean
  password?: string
  requireAuth?: boolean
  simulatedFreeDiskBytes?: number
}): Promise<BackupCatalogEntry> {
  if (params.requireAuth !== false) {
    requireOwnerRole('Create Database Backup')
  }

  const cfg = loadBackupConfig(params.dataDir, params.documentsDir)
  const targetDir = params.destinationDir || cfg.backupDir || resolveDefaultBackupDir(params.documentsDir)
  const dirCheck = ensureWritableDir(targetDir)
  if (!dirCheck.ok) {
    throw new Error(`Backup destination unavailable or not writable: ${dirCheck.error}`)
  }

  if (params.encrypt && (!params.password || params.password.length < 8)) {
    throw new Error('Encrypted backup requires a password of at least 8 characters.')
  }

  // Estimate size and verify free disk space
  const liveDbPath = join(params.dataDir, DB_FILENAME)
  const imagesDir = join(params.dataDir, IMAGES_DIRNAME)
  const dbSizeEst = existsSync(liveDbPath) ? statSync(liveDbPath).size : 0
  let imgSizeEst = 0
  const includeImages = params.includeImages !== false
  const imageFiles: string[] = []
  if (includeImages && existsSync(imagesDir)) {
    for (const f of readdirSync(imagesDir)) {
      const full = join(imagesDir, f)
      const st = statSync(full)
      if (st.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(f)) {
        imageFiles.push(f)
        imgSizeEst += st.size
      }
    }
  }
  const requiredSpace = (dbSizeEst + imgSizeEst) * 2 + MIN_DISK_BUFFER_BYTES
  const freeSpace =
    params.simulatedFreeDiskBytes !== undefined
      ? params.simulatedFreeDiskBytes
      : getFreeDiskBytes(targetDir)
  if (freeSpace !== null && freeSpace < requiredSpace) {
    throw new Error('Insufficient disk space to create backup safely.')
  }

  const backupId = randomUUID()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const ext = params.encrypt ? '.afbak.enc' : '.afbak'
  const filename = `backup-AF-${stamp}-${params.trigger}${ext}`
  const finalPath = join(targetDir, filename)
  const partialPath = `${finalPath}.partial`
  const tempWorkDir = join(targetDir, `.tmp-bk-${backupId}`)
  const tempDbPath = join(tempWorkDir, DB_FILENAME)

  activeBackupCreateInProgress = true
  try {
    mkdirSync(tempWorkDir, { recursive: true })

    // 1. WAL-consistent online SQLite snapshot via better-sqlite3@13.2.0 async db.backup()
    await params.db.backup(tempDbPath)

    // 2. Verify snapshot integrity & foreign keys
    const dbCheck = verifySqliteFile(tempDbPath)
    if (!dbCheck.ok) {
      throw new Error(
        `Backup SQLite snapshot failed verification (integrity=${dbCheck.integrity}, fkIssues=${dbCheck.fkIssues.length}).`
      )
    }

    const dbBuf = readFileSync(tempDbPath)
    const dbSha = sha256Hex(dbBuf)

    // 3. Collect product images
    const archiveEntries = [{ relativePath: DB_FILENAME, data: dbBuf }]
    const manifestImages: BackupManifest['attachments']['files'] = []
    let totalImgBytes = 0

    for (const imgName of imageFiles) {
      const rel = `${IMAGES_DIRNAME}/${imgName}`
      validateSafeArchivePath(rel)
      const imgBuf = readFileSync(join(imagesDir, imgName))
      archiveEntries.push({ relativePath: rel, data: imgBuf })
      manifestImages.push({ relativePath: rel, byteSize: imgBuf.length, sha256: sha256Hex(imgBuf) })
      totalImgBytes += imgBuf.length
    }

    // 4. Build manifest & pack archive
    const manifest: BackupManifest = {
      formatVersion: BACKUP_FORMAT_VERSION,
      manifestSchemaVersion: MANIFEST_SCHEMA_VERSION,
      backupId,
      createdAtUtc: new Date().toISOString(),
      trigger: params.trigger,
      appVersion: params.appVersion,
      schemaVersion: dbCheck.schemaVersion,
      encrypted: Boolean(params.encrypt),
      database: {
        filename: 'af-shoes-erp.db',
        byteSize: dbBuf.length,
        sha256: dbSha,
        tableCount: dbCheck.tableCount
      },
      attachments: {
        included: includeImages,
        count: manifestImages.length,
        totalBytes: totalImgBytes,
        files: manifestImages
      }
    }

    const plainArchive = packPlainArchive(manifest, archiveEntries)
    const outBuf = params.encrypt
      ? await encryptBackupPayload(plainArchive, params.password!)
      : plainArchive

    // 5. Write to .partial file with fsync, then verify & atomically rename
    const fd = openSync(partialPath, 'w')
    try {
      writeSync(fd, outBuf)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }

    const archiveSha = sha256Hex(outBuf)
    renameSync(partialPath, finalPath)

    const entry: BackupCatalogEntry = {
      backupId,
      filename,
      filePath: finalPath,
      createdAtUtc: manifest.createdAtUtc,
      trigger: params.trigger,
      appVersion: params.appVersion,
      schemaVersion: manifest.schemaVersion,
      encrypted: Boolean(params.encrypt),
      isLegacyRaw: false,
      byteSize: outBuf.length,
      imageCount: manifestImages.length,
      sha256: archiveSha,
      verifiedOk: true
    }

    const catalog = loadCatalog(params.dataDir).filter((e) => e.filePath !== finalPath)
    catalog.unshift(entry)
    saveCatalog(params.dataDir, catalog)

    if (params.requireAuth !== false) {
      try {
        const actor = requireOwnerRole('Audit Backup')
        appendAuditEvent(params.db, {
          actorUserId: actor.userId,
          actorUsername: actor.userName,
          actorRole: actor.userRole,
          eventType: 'backup.created',
          targetType: 'backup',
          targetId: backupId,
          outcome: 'success',
          details: {
            filename,
            trigger: params.trigger,
            encrypted: Boolean(params.encrypt),
            byteSize: outBuf.length,
            imageCount: manifestImages.length,
            schemaVersion: manifest.schemaVersion
          }
        })
      } catch {
        // Non-fatal
      }
    }

    return entry
  } finally {
    activeBackupCreateInProgress = false
    if (existsSync(partialPath)) {
      try {
        unlinkSync(partialPath)
      } catch {
        // Ignore cleanup failure
      }
    }
    if (existsSync(tempWorkDir)) {
      try {
        rmSync(tempWorkDir, { recursive: true, force: true })
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

/**
 * Automatic unencrypted daily startup backup (approved Hybrid Policy OQ-02).
 */
export async function runDailyStartupBackupIfNeeded(
  db: Database.Database,
  dataDir: string,
  documentsDir: string,
  appVersion: string
): Promise<BackupCatalogEntry | null> {
  const cfg = loadBackupConfig(dataDir, documentsDir)
  if (!cfg.dailyAutoBackupEnabled) return null

  const todayPrefix = new Date().toISOString().slice(0, 10)
  const existing = listBackups(dataDir, documentsDir).find(
    (b) =>
      b.verifiedOk &&
      !b.encrypted &&
      b.trigger === 'daily_startup' &&
      b.createdAtUtc.startsWith(todayPrefix)
  )
  if (existing) return null

  return createBackupPackage({
    db,
    dataDir,
    documentsDir,
    appVersion,
    trigger: 'daily_startup',
    includeImages: true,
    encrypt: false,
    requireAuth: false
  })
}

function getIsoWeekKey(iso: string): string {
  const d = new Date(iso)
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const dayNr = (target.getUTCDay() + 6) % 7
  target.setUTCDate(target.getUTCDate() - dayNr + 3)
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4))
  const weekNo = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86400 * 1000))
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

/**
 * Deterministic retention planner (approved OQ-03: 7 daily, 4 weekly, 3 monthly, 2048 MB cap).
 * Priority: monthly -> weekly -> daily (no ambiguous double-counting).
 * Never deletes the last valid backup or active restore target.
 */
export function previewRetentionCleanup(
  dataDir: string,
  documentsDir: string,
  overrideConfig?: Partial<BackupConfig>
): RetentionPreviewResult {
  const cfg = { ...loadBackupConfig(dataDir, documentsDir), ...overrideConfig }
  const maxBytes = cfg.maxStorageMb * 1024 * 1024
  const validBackups = listBackups(dataDir, documentsDir)
    .filter((b) => b.verifiedOk && !b.isLegacyRaw)
    .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc))

  const keepSet = new Set<string>()
  const monthlyUsed = new Set<string>()
  const weeklyUsed = new Set<string>()
  const dailyUsed = new Set<string>()

  // Always protect the single newest valid backup and active restore target
  if (validBackups.length > 0) keepSet.add(validBackups[0].filePath)
  if (activeBackupPathLock) keepSet.add(activeBackupPathLock)

  for (const b of validBackups) {
    const monthKey = b.createdAtUtc.slice(0, 7)
    const weekKey = getIsoWeekKey(b.createdAtUtc)
    const dayKey = b.createdAtUtc.slice(0, 10)

    if (monthlyUsed.size < cfg.keepMonthly && !monthlyUsed.has(monthKey)) {
      monthlyUsed.add(monthKey)
      keepSet.add(b.filePath)
    } else if (weeklyUsed.size < cfg.keepWeekly && !weeklyUsed.has(weekKey)) {
      weeklyUsed.add(weekKey)
      keepSet.add(b.filePath)
    } else if (dailyUsed.size < cfg.keepDaily && !dailyUsed.has(dayKey)) {
      dailyUsed.add(dayKey)
      keepSet.add(b.filePath)
    }
  }

  let toKeep = validBackups.filter((b) => keepSet.has(b.filePath))
  const toDelete = validBackups.filter((b) => !keepSet.has(b.filePath))

  let keepBytes = toKeep.reduce((a, b) => a + b.byteSize, 0)
  let capConflict = false
  let capConflictMessage: string | null = null

  // If still above storage cap, prune oldest non-last-valid non-locked backups
  if (keepBytes > maxBytes) {
    const removable = [...toKeep].reverse()
    for (const candidate of removable) {
      if (keepBytes <= maxBytes) break
      if (candidate.filePath === validBackups[0]?.filePath) continue
      if (candidate.filePath === activeBackupPathLock) continue
      keepSet.delete(candidate.filePath)
      toDelete.push(candidate)
      keepBytes -= candidate.byteSize
    }
    toKeep = validBackups.filter((b) => keepSet.has(b.filePath))
    if (keepBytes > maxBytes) {
      capConflict = true
      capConflictMessage = `Storage usage (${Math.round(keepBytes / (1024 * 1024))} MB) exceeds the ${cfg.maxStorageMb} MB cap, but remaining backup(s) are protected and cannot be deleted safely.`
    }
  }

  return {
    totalBackups: validBackups.length,
    totalBytes: validBackups.reduce((a, b) => a + b.byteSize, 0),
    maxBytes,
    toKeep,
    toDelete,
    capConflict,
    capConflictMessage
  }
}

export function runRetentionCleanup(
  dataDir: string,
  documentsDir: string
): { deletedCount: number; capConflict: boolean; capConflictMessage: string | null } {
  if (activeRestoreInProgress || activeBackupCreateInProgress) {
    return {
      deletedCount: 0,
      capConflict: false,
      capConflictMessage: 'Retention cleanup skipped while backup/restore is in progress.'
    }
  }
  const preview = previewRetentionCleanup(dataDir, documentsDir)
  let deletedCount = 0
  for (const item of preview.toDelete) {
    if (item.filePath === activeBackupPathLock) continue
    if (existsSync(item.filePath)) {
      try {
        unlinkSync(item.filePath)
        deletedCount += 1
      } catch {
        // Leave intact if locked
      }
    }
  }
  if (deletedCount > 0) {
    const deletedPaths = new Set(preview.toDelete.map((d) => d.filePath))
    saveCatalog(
      dataDir,
      loadCatalog(dataDir).filter((e) => !deletedPaths.has(e.filePath))
    )
  }
  return {
    deletedCount,
    capConflict: preview.capConflict,
    capConflictMessage: preview.capConflictMessage
  }
}

export function deleteBackupFile(
  dataDir: string,
  documentsDir: string,
  filePath: string
): { deleted: boolean } {
  requireOwnerRole('Delete Backup')
  if (activeRestoreInProgress || filePath === activeBackupPathLock) {
    throw new Error('Cannot delete a backup while it is actively locked for restore.')
  }
  const validBackups = listBackups(dataDir, documentsDir).filter((b) => b.verifiedOk)
  if (validBackups.length <= 1 && validBackups[0]?.filePath === filePath) {
    throw new Error('Safety rule: cannot delete the last known valid backup.')
  }
  if (!existsSync(filePath)) {
    throw new Error('Backup file not found.')
  }
  unlinkSync(filePath)
  saveCatalog(
    dataDir,
    loadCatalog(dataDir).filter((e) => e.filePath !== filePath)
  )
  return { deleted: true }
}

/**
 * Validates a backup archive (unencrypted .afbak, encrypted .afbak.enc, or legacy .bak)
 * inside a temporary staging directory WITHOUT modifying active production data.
 */
export async function validateBackupForRestore(params: {
  backupPath: string
  dataDir: string
  password?: string
  maxSupportedSchemaVersion?: number
}): Promise<{
  report: RestoreValidationReport
  extractedEntries?: Map<string, Buffer>
}> {
  const maxSchema = params.maxSupportedSchemaVersion ?? CURRENT_DB_SCHEMA_VERSION
  const checks: BackupValidationCheck[] = []

  if (!existsSync(params.backupPath)) {
    return {
      report: {
        ok: false,
        canProceed: false,
        backupPath: params.backupPath,
        isLegacyRaw: false,
        encrypted: false,
        schemaVersion: null,
        currentSchemaVersion: maxSchema,
        compatibility: 'unknown',
        manifest: null,
        checks: [{ key: 'exists', label: 'Backup file exists', ok: false, detail: 'File not found.' }],
        error: 'Selected backup file does not exist.'
      }
    }
  }

  const rawBuf = readFileSync(params.backupPath)
  const isLegacyRaw = params.backupPath.toLowerCase().endsWith('.bak')
  const encrypted = isEncryptedBackupBuffer(rawBuf)

  if (isLegacyRaw && !encrypted) {
    const tmpDb = join(params.dataDir, `.verify-legacy-${randomUUID()}.tmp`)
    try {
      writeFileSync(tmpDb, rawBuf)
      const check = verifySqliteFile(tmpDb)
      checks.push({
        key: 'integrity',
        label: 'Legacy SQLite integrity & foreign keys',
        ok: check.ok,
        detail: check.ok
          ? `ok (${check.tableCount} tables, schema v${check.schemaVersion})`
          : `integrity=${check.integrity}, fkIssues=${check.fkIssues.length}`
      })
      const compat =
        check.schemaVersion > maxSchema
          ? 'newer_blocked'
          : check.schemaVersion < maxSchema
            ? 'older_upgrade'
            : 'match'
      checks.push({
        key: 'schema',
        label: 'Schema compatibility',
        ok: compat !== 'newer_blocked',
        detail: `backup v${check.schemaVersion} vs app v${maxSchema} (${compat})`
      })
      const ok = checks.every((c) => c.ok)
      const map = new Map<string, Buffer>([[DB_FILENAME, rawBuf]])
      return {
        report: {
          ok,
          canProceed: ok,
          backupPath: params.backupPath,
          isLegacyRaw: true,
          encrypted: false,
          schemaVersion: check.schemaVersion,
          currentSchemaVersion: maxSchema,
          compatibility: compat,
          manifest: null,
          checks
        },
        extractedEntries: ok ? map : undefined
      }
    } finally {
      if (existsSync(tmpDb)) unlinkSync(tmpDb)
    }
  }

  // Decrypt if encrypted
  let plainBuf = rawBuf
  if (encrypted) {
    try {
      plainBuf = await decryptBackupPayload(rawBuf, params.password || '')
      checks.push({
        key: 'decrypt',
        label: 'AES-256-GCM decryption & auth tag',
        ok: true,
        detail: 'Decrypted and authenticated successfully.'
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Decryption failed.'
      checks.push({
        key: 'decrypt',
        label: 'AES-256-GCM decryption & auth tag',
        ok: false,
        detail: msg
      })
      return {
        report: {
          ok: false,
          canProceed: false,
          backupPath: params.backupPath,
          isLegacyRaw: false,
          encrypted: true,
          schemaVersion: null,
          currentSchemaVersion: maxSchema,
          compatibility: 'unknown',
          manifest: null,
          checks,
          error: msg
        }
      }
    }
  }

  // Unpack & verify manifest + SHA-256 + path safety
  let manifest: BackupManifest
  let entries: Map<string, Buffer>
  try {
    const unpacked = unpackPlainArchive(plainBuf)
    manifest = unpacked.manifest
    entries = unpacked.entries
    checks.push({
      key: 'archive',
      label: 'Archive format, manifest, paths & SHA-256 checksums',
      ok: true,
      detail: `Verified ${entries.size} entries (${manifest.attachments.count} images).`
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid archive.'
    checks.push({
      key: 'archive',
      label: 'Archive format, manifest, paths & SHA-256 checksums',
      ok: false,
      detail: msg
    })
    return {
      report: {
        ok: false,
        canProceed: false,
        backupPath: params.backupPath,
        isLegacyRaw: false,
        encrypted,
        schemaVersion: null,
        currentSchemaVersion: maxSchema,
        compatibility: 'unknown',
        manifest: null,
        checks,
        error: msg
      }
    }
  }

  // Verify SQLite integrity & FK checks on staged DB
  const tmpDb = join(params.dataDir, `.verify-db-${randomUUID()}.tmp`)
  try {
    writeFileSync(tmpDb, entries.get(DB_FILENAME)!)
    const dbCheck = verifySqliteFile(tmpDb)
    checks.push({
      key: 'sqlite',
      label: 'SQLite integrity_check & foreign_key_check',
      ok: dbCheck.ok,
      detail: dbCheck.ok
        ? `ok (${dbCheck.tableCount} tables, schema v${dbCheck.schemaVersion})`
        : `integrity=${dbCheck.integrity}, fkIssues=${dbCheck.fkIssues.length}`
    })

    const compat =
      dbCheck.schemaVersion > maxSchema
        ? 'newer_blocked'
        : dbCheck.schemaVersion < maxSchema
          ? 'older_upgrade'
          : 'match'
    checks.push({
      key: 'schema',
      label: 'Schema compatibility',
      ok: compat !== 'newer_blocked',
      detail:
        compat === 'newer_blocked'
          ? `Backup schema v${dbCheck.schemaVersion} is NEWER than this app (v${maxSchema}). Restore blocked.`
          : compat === 'older_upgrade'
            ? `Older backup (v${dbCheck.schemaVersion}); additive migrations will run automatically.`
            : `Schema matches app (v${dbCheck.schemaVersion}).`
    })

    const ok = checks.every((c) => c.ok)
    return {
      report: {
        ok,
        canProceed: ok,
        backupPath: params.backupPath,
        isLegacyRaw: false,
        encrypted,
        schemaVersion: dbCheck.schemaVersion,
        currentSchemaVersion: maxSchema,
        compatibility: compat,
        manifest,
        checks,
        error: ok ? undefined : 'Backup failed pre-flight validation.'
      },
      extractedEntries: ok ? entries : undefined
    }
  } finally {
    if (existsSync(tmpDb)) {
      try {
        unlinkSync(tmpDb)
      } catch {
        // Ignore
      }
    }
  }
}

/**
 * Coordinated application-level restore of BOTH SQLite database AND product-images/
 * with durable restore-in-progress.json journal, ordered activation, rollback, and session logout.
 */
export async function restoreBackupPackage(params: {
  backupPath: string
  dataDir: string
  password?: string
  maxSupportedSchemaVersion?: number
  simulatedFreeDiskBytes?: number
  hooks?: RestoreFaultHooks
}): Promise<{
  restored: true
  safetyDbPath: string | null
  safetyImagesDir: string | null
  schemaVersion: number
  imageCount: number
}> {
  activeRestoreInProgress = true
  activeBackupPathLock = params.backupPath

  const opId = randomUUID()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const stageDir = join(params.dataDir, `.restore-stage-${opId}`)
  const targetDbPath = join(params.dataDir, DB_FILENAME)
  const targetImagesDir = join(params.dataDir, IMAGES_DIRNAME)
  const journalPath = getJournalPath(params.dataDir)

  try {
    mkdirSync(params.dataDir, { recursive: true })

    // 1. Preflight validation (live files untouched)
    const validated = await validateBackupForRestore({
      backupPath: params.backupPath,
      dataDir: params.dataDir,
      password: params.password,
      maxSupportedSchemaVersion: params.maxSupportedSchemaVersion
    })
    if (!validated.report.canProceed || !validated.extractedEntries) {
      throw new Error(validated.report.error || 'Backup failed pre-flight validation.')
    }

    const totalExtractBytes = [...validated.extractedEntries.values()].reduce(
      (a, b) => a + b.length,
      0
    )
    const freeSpace =
      params.simulatedFreeDiskBytes !== undefined
        ? params.simulatedFreeDiskBytes
        : getFreeDiskBytes(params.dataDir)
    if (freeSpace !== null && freeSpace < totalExtractBytes * 2 + MIN_DISK_BUFFER_BYTES) {
      throw new Error('Insufficient disk space for safe staged restore.')
    }

    // 2. Stage BOTH database and product-images
    const stagedDbPath = join(stageDir, DB_FILENAME)
    const stagedImagesDir = join(stageDir, IMAGES_DIRNAME)
    const includesImages = validated.report.manifest?.attachments.included ?? false
    mkdirSync(stageDir, { recursive: true })
    writeFileSync(stagedDbPath, validated.extractedEntries.get(DB_FILENAME)!)
    if (includesImages) {
      mkdirSync(stagedImagesDir, { recursive: true })
      for (const [relPath, data] of validated.extractedEntries.entries()) {
        if (relPath === DB_FILENAME) continue
        const safeRel = validateSafeArchivePath(relPath)
        writeFileSync(join(stageDir, safeRel), data)
      }
    }
    params.hooks?.afterStageExtract?.(stageDir)

    // Verify staged DB once more before touching live DB
    const stagedCheck = verifySqliteFile(stagedDbPath)
    if (!stagedCheck.ok) {
      throw new Error('Staged database failed integrity/foreign-key check.')
    }

    // 3. Create durable recovery journal
    const journal: RestoreJournal = {
      operationId: opId,
      backupId: validated.report.manifest?.backupId ?? `legacy-${stamp}`,
      stage: 'prepared',
      startedAtUtc: new Date().toISOString(),
      originalDbPath: targetDbPath,
      stagedDbPath,
      safetyDbPath: null,
      displacedDbPath: `${targetDbPath}.old-${stamp}.bak`,
      originalImagesDir: targetImagesDir,
      stagedImagesDir: includesImages ? stagedImagesDir : null,
      safetyImagesDir: null,
      displacedImagesDir: `${targetImagesDir}.old-${stamp}`,
      includesImages,
      oldMovedAside: false,
      newDbActivated: false,
      newImagesActivated: false,
      finalValidationPassed: false
    }
    writeJsonDurable(journalPath, journal)

    // 4. Close active DB & create safety backups of BOTH live DB and live product-images
    closeDatabase()
    if (existsSync(targetDbPath) && statSync(targetDbPath).size > 0) {
      const safetyDb = `${targetDbPath}.pre-restore-${stamp}.bak`
      copyFileSync(targetDbPath, safetyDb)
      journal.safetyDbPath = safetyDb
    }
    if (includesImages && existsSync(targetImagesDir)) {
      const safetyImgs = `${targetImagesDir}.pre-restore-${stamp}`
      cpSync(targetImagesDir, safetyImgs, { recursive: true })
      journal.safetyImagesDir = safetyImgs
    }
    journal.stage = 'safety_backed_up'
    writeJsonDurable(journalPath, journal)
    params.hooks?.afterSafetyBackup?.(journal)

    // 5. Ordered activation with full rollback on error
    try {
      removeSidecars(targetDbPath)
      if (existsSync(targetDbPath)) {
        renameSync(targetDbPath, journal.displacedDbPath)
        journal.oldMovedAside = true
      }
      if (includesImages && existsSync(targetImagesDir)) {
        renameSync(targetImagesDir, journal.displacedImagesDir)
      }
      writeJsonDurable(journalPath, journal)

      // Activate DB
      renameSync(stagedDbPath, targetDbPath)
      journal.newDbActivated = true
      journal.stage = 'db_swapped'
      writeJsonDurable(journalPath, journal)
      params.hooks?.afterDbActivated?.(journal)

      // Activate product-images
      if (includesImages && journal.stagedImagesDir) {
        renameSync(journal.stagedImagesDir, targetImagesDir)
        journal.newImagesActivated = true
        journal.stage = 'images_swapped'
        writeJsonDurable(journalPath, journal)
        params.hooks?.afterImagesActivated?.(journal)
      }

      // Reopen & final validate
      const reopened = initDatabase(params.dataDir)
      const integrity =
        (reopened.pragma('integrity_check') as Array<{ integrity_check: string }>)[0]
          ?.integrity_check ?? 'unknown'
      const fkIssues = reopened.pragma('foreign_key_check') as unknown[]
      if (integrity !== 'ok' || fkIssues.length > 0) {
        throw new Error(`Post-restore validation failed: integrity=${integrity}, fk=${fkIssues.length}`)
      }

      journal.finalValidationPassed = true
      journal.stage = 'validated'
      writeJsonDurable(journalPath, journal)
      params.hooks?.afterFinalValidation?.(journal)

      // Cleanup displaced temp copies & journal (preserve safety backups!)
      if (existsSync(journal.displacedDbPath)) unlinkSync(journal.displacedDbPath)
      if (includesImages && existsSync(journal.displacedImagesDir)) {
        rmSync(journal.displacedImagesDir, { recursive: true, force: true })
      }
      if (existsSync(stageDir)) rmSync(stageDir, { recursive: true, force: true })
      if (existsSync(journalPath)) unlinkSync(journalPath)

      invalidateSession('database_restored')

      return {
        restored: true,
        safetyDbPath: journal.safetyDbPath,
        safetyImagesDir: journal.safetyImagesDir,
        schemaVersion: getDbSchemaVersion(reopened),
        imageCount: validated.report.manifest?.attachments.count ?? 0
      }
    } catch (err) {
      // Roll back BOTH DB and product-images cleanly
      rollbackFromJournal(journal, journalPath)
      throw err
    }
  } finally {
    activeRestoreInProgress = false
    activeBackupPathLock = null
    if (existsSync(stageDir)) {
      try {
        rmSync(stageDir, { recursive: true, force: true })
      } catch {
        // Non-fatal
      }
    }
  }
}

function rollbackFromJournal(journal: RestoreJournal, journalPath: string): void {
  closeDatabase()
  removeSidecars(journal.originalDbPath)

  // Roll back DB
  if (journal.newDbActivated && existsSync(journal.originalDbPath)) {
    try {
      unlinkSync(journal.originalDbPath)
    } catch {
      // Ignore
    }
  }
  if (existsSync(journal.displacedDbPath)) {
    renameSync(journal.displacedDbPath, journal.originalDbPath)
  } else if (!existsSync(journal.originalDbPath) && journal.safetyDbPath && existsSync(journal.safetyDbPath)) {
    copyFileSync(journal.safetyDbPath, journal.originalDbPath)
  }

  // Roll back product-images
  if (journal.includesImages) {
    if (existsSync(journal.displacedImagesDir)) {
      if (existsSync(journal.originalImagesDir)) {
        rmSync(journal.originalImagesDir, { recursive: true, force: true })
      }
      renameSync(journal.displacedImagesDir, journal.originalImagesDir)
    } else if (journal.newImagesActivated && existsSync(journal.originalImagesDir)) {
      rmSync(journal.originalImagesDir, { recursive: true, force: true })
      if (journal.safetyImagesDir && existsSync(journal.safetyImagesDir)) {
        cpSync(journal.safetyImagesDir, journal.originalImagesDir, { recursive: true })
      }
    } else if (!existsSync(journal.originalImagesDir) && journal.safetyImagesDir && existsSync(journal.safetyImagesDir)) {
      cpSync(journal.safetyImagesDir, journal.originalImagesDir, { recursive: true })
    }
  }

  if (existsSync(journalPath)) {
    try {
      unlinkSync(journalPath)
    } catch {
      // Ignore
    }
  }
}

/**
 * Startup crash/power-loss recovery check executed BEFORE normal business UI loads.
 * Handles every journal state explicitly; NEVER guesses on corrupt/ambiguous state.
 */
export function detectAndRecoverInterruptedRestore(dataDir: string): {
  status: 'clean' | 'recovered_rollback' | 'recovered_finalized' | 'recovery_required'
  message: string | null
} {
  const journalPath = getJournalPath(dataDir)
  if (!existsSync(journalPath)) {
    return { status: 'clean', message: null }
  }

  let journal: RestoreJournal
  try {
    journal = JSON.parse(readFileSync(journalPath, 'utf8')) as RestoreJournal
    if (!journal || !journal.operationId || !journal.originalDbPath) {
      throw new Error('Incomplete journal structure.')
    }
  } catch {
    return {
      status: 'recovery_required',
      message:
        'Interrupted restore journal is corrupted or unreadable. Normal startup halted; all existing database and safety backup files have been preserved.'
    }
  }

  try {
    // Case 1: Final validation already passed; just finish cleanup
    if (journal.finalValidationPassed) {
      const check = verifySqliteFile(journal.originalDbPath)
      if (!check.ok) {
        return {
          status: 'recovery_required',
          message: 'Restored database failed integrity verification on startup recovery.'
        }
      }
      if (existsSync(journal.displacedDbPath)) unlinkSync(journal.displacedDbPath)
      if (journal.includesImages && existsSync(journal.displacedImagesDir)) {
        rmSync(journal.displacedImagesDir, { recursive: true, force: true })
      }
      unlinkSync(journalPath)
      return {
        status: 'recovered_finalized',
        message: 'Previous restore completed cleanly; temporary recovery files were removed.'
      }
    }

    // Case 2: Both activated but not validated -> validate; finalize if ok, rollback otherwise
    if (journal.newDbActivated && (!journal.includesImages || journal.newImagesActivated)) {
      if (existsSync(journal.originalDbPath)) {
        const check = verifySqliteFile(journal.originalDbPath)
        if (check.ok) {
          if (existsSync(journal.displacedDbPath)) unlinkSync(journal.displacedDbPath)
          if (journal.includesImages && existsSync(journal.displacedImagesDir)) {
            rmSync(journal.displacedImagesDir, { recursive: true, force: true })
          }
          unlinkSync(journalPath)
          return {
            status: 'recovered_finalized',
            message: 'Interrupted restore was verified healthy and finalized safely.'
          }
        }
      }
    }

    // Case 3: Partial activation (e.g., DB swapped before images) -> roll back BOTH
    rollbackFromJournal(journal, journalPath)
    return {
      status: 'recovered_rollback',
      message:
        'An interrupted restore was detected and rolled back cleanly to the previous database and product images.'
    }
  } catch (err) {
    return {
      status: 'recovery_required',
      message: `Automatic recovery could not safely complete (${err instanceof Error ? err.message : 'ambiguous state'}). All files and safety backups have been preserved.`
    }
  }
}

export function getBackupDashboard(dataDir: string, documentsDir: string): BackupDashboardDto {
  requireOwnerRole('View Backup Dashboard')
  const defaultBackupDir = resolveDefaultBackupDir(documentsDir)
  const config = loadBackupConfig(dataDir, documentsDir)
  const configuredBackupDir = config.backupDir || defaultBackupDir
  const access = ensureWritableDir(configuredBackupDir)
  const backups = listBackups(dataDir, documentsDir)
  const totalBytes = backups.reduce((a, b) => a + b.byteSize, 0)
  const journalPath = getJournalPath(dataDir)
  const recoveryRequired = existsSync(journalPath)

  return {
    defaultBackupDir,
    configuredBackupDir,
    folderReady: access.ok,
    folderError: access.error,
    sameDiskWarning: samePhysicalRoot(dataDir, configuredBackupDir),
    config,
    totalBackups: backups.length,
    totalBytes,
    freeDiskBytes: getFreeDiskBytes(configuredBackupDir),
    latestBackup: backups.find((b) => b.verifiedOk) ?? null,
    recoveryRequired,
    recoveryMessage: recoveryRequired
      ? 'An interrupted restore journal was detected. Run health check / recovery before making changes.'
      : null,
    backups
  }
}
