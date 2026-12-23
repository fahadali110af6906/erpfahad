import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { closeDatabase, initDatabase } from '../src/main/database/db'
import { setSessionUserForTesting } from '../src/main/services/authSession'
import {
  packPlainArchive,
  sha256Hex,
  unpackPlainArchive,
  validateSafeArchivePath
} from '../src/main/services/backupArchive'
import {
  decryptBackupPayload,
  encryptBackupPayload
} from '../src/main/services/backupCrypto'
import {
  createBackupPackage,
  deleteBackupFile,
  detectAndRecoverInterruptedRestore,
  getBackupDashboard,
  getJournalPath,
  previewRetentionCleanup,
  restoreBackupPackage,
  runDailyStartupBackupIfNeeded,
  saveBackupConfig,
  validateBackupForRestore,
  writeJsonDurable
} from '../src/main/services/backupService'
import { CURRENT_DB_SCHEMA_VERSION, type BackupManifest, type RestoreJournal } from '../src/shared/backup'

const OWNER = { userId: 'owner-1', userName: 'Owner', userRole: 'owner' as const }
const SALESMAN = { userId: 'sales-1', userName: 'Salesman', userRole: 'salesman' as const }

describe('Phase 09.5 — Complete Backup, Encryption, Coordinated Restore & Recovery', () => {
  const dirs: string[] = []

  function mkDir(prefix: string): string {
    const d = mkdtempSync(join(tmpdir(), prefix))
    dirs.push(d)
    return d
  }

  function seedEnv() {
    setSessionUserForTesting(OWNER)
    const dataDir = mkDir('af-p095-data-')
    const docsDir = mkDir('af-p095-docs-')
    const db = initDatabase(dataDir)
    const imgDir = join(dataDir, 'product-images')
    mkdirSync(imgDir, { recursive: true })
    const img1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
    writeFileSync(join(imgDir, 'shoe-alpha.png'), img1)

    db.prepare(
      `INSERT INTO product_designs (article_code, name, description, status, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?)`
    ).run('ART-095', 'Test Heel', 'WAL test', new Date().toISOString(), new Date().toISOString())
    return { dataDir, docsDir, db, imgDir, img1 }
  }

  afterEach(() => {
    setSessionUserForTesting(OWNER)
    closeDatabase()
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('encrypts & decrypts asynchronously with AES-256-GCM and rejects wrong password or tampering', async () => {
    const plain = Buffer.from('AFBK-synthetic-test-payload-12345')
    const enc = await encryptBackupPayload(plain, 'StrongPass!99')
    expect(enc.equals(plain)).toBe(false)

    const dec = await decryptBackupPayload(enc, 'StrongPass!99')
    expect(dec.equals(plain)).toBe(true)

    await expect(decryptBackupPayload(enc, 'WrongPassword')).rejects.toThrow(/wrong password|tampered/i)

    const tampered = Buffer.from(enc)
    tampered[tampered.length - 1] ^= 0xff
    await expect(decryptBackupPayload(tampered, 'StrongPass!99')).rejects.toThrow(/wrong password|tampered/i)
  })

  it('blocks path traversal, absolute paths, unexpected files, duplicate entries & manifest tampering', () => {
    expect(() => validateSafeArchivePath('../evil.db')).toThrow(/traversal/i)
    expect(() => validateSafeArchivePath('/etc/passwd')).toThrow(/absolute/i)
    expect(() => validateSafeArchivePath('C:/windows/win.ini')).toThrow(/absolute/i)
    expect(() => validateSafeArchivePath('random/other.txt')).toThrow(/unexpected/i)
    expect(validateSafeArchivePath('af-shoes-erp.db')).toBe('af-shoes-erp.db')
    expect(validateSafeArchivePath('product-images/a1.png')).toBe('product-images/a1.png')

    const dbBuf = Buffer.from('fake-db-bytes')
    const manifest: BackupManifest = {
      formatVersion: 1,
      manifestSchemaVersion: 1,
      backupId: 'b1',
      createdAtUtc: new Date().toISOString(),
      trigger: 'manual',
      appVersion: '0.3.0',
      schemaVersion: CURRENT_DB_SCHEMA_VERSION,
      encrypted: false,
      database: { filename: 'af-shoes-erp.db', byteSize: dbBuf.length, sha256: sha256Hex(dbBuf), tableCount: 1 },
      attachments: { included: true, count: 0, totalBytes: 0, files: [] }
    }

    expect(() =>
      packPlainArchive(manifest, [
        { relativePath: 'af-shoes-erp.db', data: dbBuf },
        { relativePath: 'af-shoes-erp.db', data: dbBuf }
      ])
    ).toThrow(/duplicate/i)

    const packed = packPlainArchive(manifest, [{ relativePath: 'af-shoes-erp.db', data: dbBuf }])
    const unpacked = unpackPlainArchive(packed)
    expect(unpacked.manifest.backupId).toBe('b1')

    // Tamper payload byte -> SHA-256 mismatch
    const bad = Buffer.from(packed)
    bad[bad.length - 1] ^= 0x01
    expect(() => unpackPlainArchive(bad)).toThrow(/checksum mismatch/i)
  })

  it('creates WAL-consistent manual backup (with product-images/) and blocks disk-full failure cleanly', async () => {
    const { dataDir, docsDir, db } = seedEnv()

    await expect(
      createBackupPackage({
        db,
        dataDir,
        documentsDir: docsDir,
        appVersion: '0.3.0',
        trigger: 'manual',
        simulatedFreeDiskBytes: 1024
      })
    ).rejects.toThrow(/insufficient disk space/i)

    const entry = await createBackupPackage({
      db,
      dataDir,
      documentsDir: docsDir,
      appVersion: '0.3.0',
      trigger: 'manual',
      includeImages: true
    })
    expect(existsSync(entry.filePath)).toBe(true)
    expect(entry.imageCount).toBe(1)
    expect(entry.verifiedOk).toBe(true)
    expect(entry.encrypted).toBe(false)
    expect(existsSync(`${entry.filePath}.partial`)).toBe(false)
  })

  it('validates & restores encrypted backup (DB + product-images/) and blocks newer schema version', async () => {
    const { dataDir, docsDir, db, imgDir, img1 } = seedEnv()
    const entry = await createBackupPackage({
      db,
      dataDir,
      documentsDir: docsDir,
      appVersion: '0.3.0',
      trigger: 'manual',
      includeImages: true,
      encrypt: true,
      password: 'OwnerBackupPassword123'
    })

    // Newer schema blocked
    const newer = await validateBackupForRestore({
      backupPath: entry.filePath,
      dataDir,
      password: 'OwnerBackupPassword123',
      maxSupportedSchemaVersion: CURRENT_DB_SCHEMA_VERSION - 1
    })
    expect(newer.report.canProceed).toBe(false)
    expect(newer.report.compatibility).toBe('newer_blocked')

    // Mutate DB & image after backup
    db.prepare('DELETE FROM product_designs').run()
    writeFileSync(join(imgDir, 'shoe-alpha.png'), Buffer.from('corrupted-new-img'))

    // Restore both DB and product-images
    const res = await restoreBackupPackage({
      backupPath: entry.filePath,
      dataDir,
      password: 'OwnerBackupPassword123'
    })
    expect(res.restored).toBe(true)
    expect(res.safetyDbPath && existsSync(res.safetyDbPath)).toBe(true)
    expect(res.safetyImagesDir && existsSync(res.safetyImagesDir)).toBe(true)

    const reopened = initDatabase(dataDir)
    const count = (reopened.prepare('SELECT COUNT(*) AS c FROM product_designs').get() as { c: number }).c
    expect(count).toBe(1)
    expect(readFileSync(join(imgDir, 'shoe-alpha.png')).equals(img1)).toBe(true)
  })

  it('rolls back BOTH database and product-images when failure occurs after DB activation or image activation', async () => {
    const { dataDir, docsDir, db, imgDir } = seedEnv()
    const entry = await createBackupPackage({
      db,
      dataDir,
      documentsDir: docsDir,
      appVersion: '0.3.0',
      trigger: 'manual',
      includeImages: true
    })

    // Add a newer row and image that must survive rollback
    db.prepare(
      `INSERT INTO product_designs (article_code, name, description, status, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, ?)`
    ).run('ART-NEW', 'Keep Me', '', new Date().toISOString(), new Date().toISOString())
    const keepImg = Buffer.from('keep-this-image')
    writeFileSync(join(imgDir, 'keep.png'), keepImg)

    await expect(
      restoreBackupPackage({
        backupPath: entry.filePath,
        dataDir,
        hooks: {
          afterDbActivated: () => {
            throw new Error('simulated crash after DB activation')
          }
        }
      })
    ).rejects.toThrow(/simulated crash after DB activation/)

    const dbAfter1 = initDatabase(dataDir)
    expect((dbAfter1.prepare('SELECT COUNT(*) AS c FROM product_designs').get() as { c: number }).c).toBe(2)
    expect(existsSync(join(imgDir, 'keep.png'))).toBe(true)

    await expect(
      restoreBackupPackage({
        backupPath: entry.filePath,
        dataDir,
        hooks: {
          afterImagesActivated: () => {
            throw new Error('simulated crash after image activation')
          }
        }
      })
    ).rejects.toThrow(/simulated crash after image activation/)

    const dbAfter2 = initDatabase(dataDir)
    expect((dbAfter2.prepare('SELECT COUNT(*) AS c FROM product_designs').get() as { c: number }).c).toBe(2)
    expect(readFileSync(join(imgDir, 'keep.png')).equals(keepImg)).toBe(true)
    expect(existsSync(getJournalPath(dataDir))).toBe(false)
  })

  it('recovers interrupted restore journal on startup and halts on corrupt journal', async () => {
    const { dataDir, docsDir, db, imgDir } = seedEnv()
    const targetDb = join(dataDir, 'af-shoes-erp.db')
    const displacedDb = `${targetDb}.old-test.bak`
    const displacedImgs = `${imgDir}.old-test`
    closeDatabase()

    // Simulate crash after DB activation before image activation
    writeFileSync(displacedDb, readFileSync(targetDb))
    mkdirSync(displacedImgs, { recursive: true })
    writeFileSync(join(displacedImgs, 'orig.png'), Buffer.from('orig'))

    const partialJournal: RestoreJournal = {
      operationId: 'op-1',
      backupId: 'b-1',
      stage: 'db_swapped',
      startedAtUtc: new Date().toISOString(),
      originalDbPath: targetDb,
      stagedDbPath: join(dataDir, 'missing-stage'),
      safetyDbPath: null,
      displacedDbPath: displacedDb,
      originalImagesDir: imgDir,
      stagedImagesDir: null,
      safetyImagesDir: null,
      displacedImagesDir: displacedImgs,
      includesImages: true,
      oldMovedAside: true,
      newDbActivated: true,
      newImagesActivated: false,
      finalValidationPassed: false
    }
    writeJsonDurable(getJournalPath(dataDir), partialJournal)
    const rec1 = detectAndRecoverInterruptedRestore(dataDir)
    expect(rec1.status).toBe('recovered_rollback')
    expect(existsSync(join(imgDir, 'orig.png'))).toBe(true)
    expect(existsSync(getJournalPath(dataDir))).toBe(false)

    // Corrupt journal -> recovery_required without deleting
    writeFileSync(getJournalPath(dataDir), '{not-valid-json')
    const rec2 = detectAndRecoverInterruptedRestore(dataDir)
    expect(rec2.status).toBe('recovery_required')
    expect(existsSync(getJournalPath(dataDir))).toBe(true)
    void docsDir
  })

  it('enforces daily auto-backup, retention preservation of last valid backup, and Owner-only RBAC', async () => {
    const { dataDir, docsDir, db } = seedEnv()

    const auto1 = await runDailyStartupBackupIfNeeded(db, dataDir, docsDir, '0.3.0')
    expect(auto1).not.toBeNull()
    expect(auto1?.encrypted).toBe(false)

    const auto2 = await runDailyStartupBackupIfNeeded(db, dataDir, docsDir, '0.3.0')
    expect(auto2).toBeNull() // skipped because today's backup already exists

    // Never delete last valid backup
    expect(() => deleteBackupFile(dataDir, docsDir, auto1!.filePath)).toThrow(/last known valid/i)

    // Storage cap conflict cannot delete last valid backup
    const preview = previewRetentionCleanup(dataDir, docsDir, { maxStorageMb: 0 })
    expect(preview.toKeep.length).toBe(1)
    expect(preview.capConflict).toBe(true)

    // Salesman denied across Owner-only operations
    setSessionUserForTesting(SALESMAN)
    expect(() => getBackupDashboard(dataDir, docsDir)).toThrow(/owner/i)
    expect(() => saveBackupConfig(dataDir, docsDir, { keepDaily: 5 })).toThrow(/owner/i)
    await expect(
      createBackupPackage({ db, dataDir, documentsDir: docsDir, appVersion: '0.3.0', trigger: 'manual' })
    ).rejects.toThrow(/owner/i)
  })
})
