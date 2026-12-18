import { randomUUID } from 'crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'fs'
import { basename, extname, join } from 'path'
import {
  ALLOWED_IMAGE_EXTENSIONS,
  MAX_IMAGE_BYTES,
  type ImagePayload
} from '../../shared/catalog'

const EXT_TO_MIME: Record<string, ImagePayload['mimeType']> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
}

export function getImagesDir(dataDir: string): string {
  const dir = join(dataDir, 'product-images')
  mkdirSync(dir, { recursive: true })
  return dir
}

function detectImageMime(buffer: Buffer, ext: string): ImagePayload['mimeType'] | null {
  if (buffer.length >= 8) {
    // PNG magic bytes
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png'
    }
    // JPEG magic bytes
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg'
    }
    // WebP magic bytes: RIFF....WEBP
    if (
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp'
    }
  }
  return EXT_TO_MIME[ext] ?? null
}

export function importProductImage(
  sourceFilePath: string,
  dataDir: string
): { metadata: ImagePayload; dataUrl: string } {
  if (!existsSync(sourceFilePath)) {
    throw new Error('Selected image file does not exist.')
  }

  const stat = statSync(sourceFilePath)
  if (!stat.isFile()) {
    throw new Error('Selected path is not a file.')
  }

  if (stat.size <= 0) {
    throw new Error('Selected image file is empty.')
  }

  if (stat.size > MAX_IMAGE_BYTES) {
    throw new Error('Image exceeds maximum allowed size of 5 MB.')
  }

  const ext = extname(sourceFilePath).toLowerCase()
  if (!(ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new Error('Unsupported image format. Please choose PNG, JPG, JPEG, or WebP.')
  }

  const buffer = readFileSync(sourceFilePath)
  const mimeType = detectImageMime(buffer, ext)
  if (!mimeType) {
    throw new Error('File contents do not match a valid supported image format.')
  }

  const imagesDir = getImagesDir(dataDir)
  const normalizedExt = ext === '.jpeg' ? '.jpg' : ext
  const storedFilename = `${randomUUID()}${normalizedExt}`
  const targetPath = join(imagesDir, storedFilename)

  // Copy preserves the original source image file untouched
  copyFileSync(sourceFilePath, targetPath)

  const metadata: ImagePayload = {
    originalName: basename(sourceFilePath),
    storedFilename,
    mimeType,
    byteSize: buffer.length
  }

  return {
    metadata,
    dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`
  }
}

export function readStoredImageDataUrl(
  storedFilename: string,
  mimeType: string,
  dataDir: string
): string | null {
  // Guard strictly against path traversal
  const safeName = basename(storedFilename)
  if (!safeName || safeName !== storedFilename) return null
  const fullPath = join(getImagesDir(dataDir), safeName)
  if (!existsSync(fullPath)) return null
  try {
    const buffer = readFileSync(fullPath)
    return `data:${mimeType};base64,${buffer.toString('base64')}`
  } catch {
    return null
  }
}

export function deleteStoredImageIfExists(storedFilename: string, dataDir: string): void {
  const safeName = basename(storedFilename)
  if (!safeName || safeName !== storedFilename) return
  const fullPath = join(getImagesDir(dataDir), safeName)
  if (existsSync(fullPath)) {
    try {
      unlinkSync(fullPath)
    } catch {
      // Non-fatal cleanup error
    }
  }
}
