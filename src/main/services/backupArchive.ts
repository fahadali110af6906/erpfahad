import { createHash } from 'crypto'
import { isAbsolute, normalize } from 'path'
import {
  BackupManifestSchema,
  MAX_ARCHIVE_ENTRIES,
  MAX_HEADER_BYTES,
  MAX_UNCOMPRESSED_BYTES,
  type BackupManifest
} from '../../shared/backup'

const MAGIC = Buffer.from('AFBK', 'ascii')
const FORMAT_BYTE = 0x01
const FLAG_PLAIN = 0x00

export interface ArchiveEntryInput {
  relativePath: string
  data: Buffer
}

interface ArchiveIndexEntry {
  relativePath: string
  byteSize: number
  sha256: string
}

interface PlainArchiveHeader {
  manifest: BackupManifest
  entries: ArchiveIndexEntry[]
}

export function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

/**
 * Strictly validates an archive entry path against absolute paths, traversal (..),
 * backslashes, null bytes, and unexpected file locations.
 */
export function validateSafeArchivePath(rawPath: string): string {
  if (!rawPath || typeof rawPath !== 'string' || rawPath.includes('\0')) {
    throw new Error(`Invalid archive entry path: ${rawPath}`)
  }
  if (rawPath.includes('\\')) {
    throw new Error(`Backslash not permitted in archive entry path: ${rawPath}`)
  }
  if (isAbsolute(rawPath) || rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    throw new Error(`Absolute path forbidden in backup archive: ${rawPath}`)
  }
  const parts = rawPath.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) {
    throw new Error(`Path traversal or empty segment forbidden in archive: ${rawPath}`)
  }
  const norm = normalize(rawPath).replace(/\\/g, '/')
  if (norm !== rawPath) {
    throw new Error(`Non-canonical path forbidden in archive: ${rawPath}`)
  }
  if (rawPath === 'af-shoes-erp.db') return rawPath
  if (parts.length === 2 && parts[0] === 'product-images') {
    if (!/^[a-zA-Z0-9._-]+$/.test(parts[1])) {
      throw new Error(`Unsafe image filename in archive: ${rawPath}`)
    }
    return rawPath
  }
  throw new Error(`Unexpected file forbidden in backup archive: ${rawPath}`)
}

export function isPlainArchiveBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 10 &&
    buf.subarray(0, 4).equals(MAGIC) &&
    buf[4] === FORMAT_BYTE &&
    buf[5] === FLAG_PLAIN
  )
}

/**
 * Packs a validated manifest + entries into a deterministic, unencrypted AFBK v1 binary archive.
 */
export function packPlainArchive(manifest: BackupManifest, entries: ArchiveEntryInput[]): Buffer {
  if (entries.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error(`Archive exceeds maximum entry count (${MAX_ARCHIVE_ENTRIES}).`)
  }
  const seen = new Set<string>()
  let totalBytes = 0
  const index: ArchiveIndexEntry[] = []
  const blobs: Buffer[] = []

  for (const entry of entries) {
    const safePath = validateSafeArchivePath(entry.relativePath)
    if (seen.has(safePath)) {
      throw new Error(`Duplicate archive entry forbidden: ${safePath}`)
    }
    seen.add(safePath)
    totalBytes += entry.data.length
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Archive exceeds maximum allowed uncompressed size.')
    }
    index.push({
      relativePath: safePath,
      byteSize: entry.data.length,
      sha256: sha256Hex(entry.data)
    })
    blobs.push(entry.data)
  }

  const parsedManifest = BackupManifestSchema.parse(manifest)
  const header: PlainArchiveHeader = { manifest: parsedManifest, entries: index }
  const headerBuf = Buffer.from(JSON.stringify(header), 'utf8')
  if (headerBuf.length > MAX_HEADER_BYTES) {
    throw new Error('Archive header exceeds maximum allowed size.')
  }

  const prefix = Buffer.alloc(10)
  MAGIC.copy(prefix, 0)
  prefix[4] = FORMAT_BYTE
  prefix[5] = FLAG_PLAIN
  prefix.writeUInt32BE(headerBuf.length, 6)

  return Buffer.concat([prefix, headerBuf, ...blobs])
}

/**
 * Strictly unpacks and validates an AFBK v1 plain archive buffer.
 * Verifies magic bytes, header bounds, manifest schema, path safety, duplicates,
 * unexpected files, total uncompressed size, and SHA-256 of EVERY entry.
 */
export function unpackPlainArchive(buf: Buffer): {
  manifest: BackupManifest
  entries: Map<string, Buffer>
} {
  if (!isPlainArchiveBuffer(buf)) {
    throw new Error('Invalid AFBK backup archive format.')
  }
  const headerLen = buf.readUInt32BE(6)
  if (headerLen <= 0 || headerLen > MAX_HEADER_BYTES || 10 + headerLen > buf.length) {
    throw new Error('Malformed archive header length.')
  }

  let parsedHeader: PlainArchiveHeader
  try {
    parsedHeader = JSON.parse(
      buf.subarray(10, 10 + headerLen).toString('utf8')
    ) as PlainArchiveHeader
  } catch {
    throw new Error('Malformed archive header JSON.')
  }

  const manifest = BackupManifestSchema.parse(parsedHeader.manifest)
  if (!Array.isArray(parsedHeader.entries) || parsedHeader.entries.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error('Invalid or excessive archive entry list.')
  }

  const entries = new Map<string, Buffer>()
  let offset = 10 + headerLen
  let totalBytes = 0

  for (const item of parsedHeader.entries) {
    const safePath = validateSafeArchivePath(item.relativePath)
    if (entries.has(safePath)) {
      throw new Error(`Duplicate archive entry detected: ${safePath}`)
    }
    if (!Number.isInteger(item.byteSize) || item.byteSize < 0) {
      throw new Error(`Invalid entry size for: ${safePath}`)
    }
    totalBytes += item.byteSize
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('Archive exceeds maximum allowed uncompressed size.')
    }
    if (offset + item.byteSize > buf.length) {
      throw new Error(`Truncated archive payload for: ${safePath}`)
    }
    const slice = buf.subarray(offset, offset + item.byteSize)
    offset += item.byteSize

    const actualSha = sha256Hex(slice)
    if (actualSha.toLowerCase() !== item.sha256.toLowerCase()) {
      throw new Error(`SHA-256 checksum mismatch for entry: ${safePath}`)
    }
    entries.set(safePath, slice)
  }

  if (offset !== buf.length) {
    throw new Error('Archive contains unexpected trailing bytes.')
  }

  // Verify DB presence & checksum matches manifest
  const dbBuf = entries.get('af-shoes-erp.db')
  if (!dbBuf) {
    throw new Error('Backup archive is missing af-shoes-erp.db.')
  }
  if (
    dbBuf.length !== manifest.database.byteSize ||
    sha256Hex(dbBuf).toLowerCase() !== manifest.database.sha256.toLowerCase()
  ) {
    throw new Error('Database entry does not match manifest metadata/checksum.')
  }

  // Verify exact attachment inventory matches manifest
  const expectedImages = new Map<string, { byteSize: number; sha256: string }>()
  for (const f of manifest.attachments.files) {
    const safe = validateSafeArchivePath(f.relativePath)
    if (expectedImages.has(safe)) {
      throw new Error(`Duplicate attachment entry in manifest: ${safe}`)
    }
    expectedImages.set(safe, { byteSize: f.byteSize, sha256: f.sha256.toLowerCase() })
  }
  if (expectedImages.size !== manifest.attachments.count) {
    throw new Error('Manifest attachment count does not match file list.')
  }

  for (const [entryPath, data] of entries.entries()) {
    if (entryPath === 'af-shoes-erp.db') continue
    const exp = expectedImages.get(entryPath)
    if (!exp) {
      throw new Error(`Unexpected image file not listed in manifest: ${entryPath}`)
    }
    if (data.length !== exp.byteSize || sha256Hex(data).toLowerCase() !== exp.sha256) {
      throw new Error(`Image checksum mismatch against manifest: ${entryPath}`)
    }
    expectedImages.delete(entryPath)
  }
  if (expectedImages.size > 0) {
    const missing = [...expectedImages.keys()].join(', ')
    throw new Error(`Missing product image(s) listed in manifest: ${missing}`)
  }

  return { manifest, entries }
}
