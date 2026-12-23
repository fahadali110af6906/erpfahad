import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'crypto'
import { SCRYPT_PARAMS } from '../../shared/backup'

const MAGIC = Buffer.from('AFBK', 'ascii')
const FORMAT_BYTE = 0x01
const FLAG_ENCRYPTED = 0x01

export interface EncryptedEnvelopeHeader {
  kdf: 'scrypt'
  N: number
  r: number
  p: number
  saltHex: string
  ivHex: string
  authTagHex: string
}

/**
 * Asynchronous scrypt key derivation (never blocks Electron Main Process).
 */
export function deriveKeyAsync(
  password: string,
  salt: Buffer,
  params: { N: number; r: number; p: number; maxmem: number } = SCRYPT_PARAMS
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (typeof password !== 'string' || password.length === 0) {
      reject(new Error('Backup password is required.'))
      return
    }
    scrypt(
      password,
      salt,
      SCRYPT_PARAMS.keyLen,
      { N: params.N, r: params.r, p: params.p, maxmem: params.maxmem },
      (err, derivedKey) => {
        if (err) {
          reject(new Error('Key derivation failed.'))
          return
        }
        resolve(derivedKey as Buffer)
      }
    )
  })
}

export function isEncryptedBackupBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 10 &&
    buf.subarray(0, 4).equals(MAGIC) &&
    buf[4] === FORMAT_BYTE &&
    buf[5] === FLAG_ENCRYPTED
  )
}

/**
 * Encrypts a plain AFBK archive payload using AES-256-GCM + async scrypt().
 * Zero hardcoded keys; derived key buffer is cleared in finally.
 */
export async function encryptBackupPayload(
  plainPayload: Buffer,
  password: string
): Promise<Buffer> {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Encryption password must be at least 8 characters.')
  }

  const salt = randomBytes(SCRYPT_PARAMS.saltLen)
  const iv = randomBytes(SCRYPT_PARAMS.ivLen)
  const key = await deriveKeyAsync(password, salt)

  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const ciphertext = Buffer.concat([cipher.update(plainPayload), cipher.final()])
    const authTag = cipher.getAuthTag()

    const header: EncryptedEnvelopeHeader = {
      kdf: 'scrypt',
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
      saltHex: salt.toString('hex'),
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex')
    }
    const headerBuf = Buffer.from(JSON.stringify(header), 'utf8')
    const prefix = Buffer.alloc(10)
    MAGIC.copy(prefix, 0)
    prefix[4] = FORMAT_BYTE
    prefix[5] = FLAG_ENCRYPTED
    prefix.writeUInt32BE(headerBuf.length, 6)

    return Buffer.concat([prefix, headerBuf, ciphertext])
  } finally {
    key.fill(0)
  }
}

/**
 * Decrypts an encrypted AFBK archive payload and strictly verifies its GCM authentication tag.
 * Throws a safe generic error on wrong password or tampering.
 */
export async function decryptBackupPayload(
  encryptedBuf: Buffer,
  password: string
): Promise<Buffer> {
  if (!isEncryptedBackupBuffer(encryptedBuf)) {
    throw new Error('Invalid encrypted backup header.')
  }
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password is required to open this encrypted backup.')
  }

  const headerLen = encryptedBuf.readUInt32BE(6)
  if (headerLen <= 0 || headerLen > 65536 || 10 + headerLen > encryptedBuf.length) {
    throw new Error('Malformed encrypted backup header length.')
  }

  let header: EncryptedEnvelopeHeader
  try {
    header = JSON.parse(
      encryptedBuf.subarray(10, 10 + headerLen).toString('utf8')
    ) as EncryptedEnvelopeHeader
  } catch {
    throw new Error('Malformed encrypted backup metadata.')
  }

  if (
    header.kdf !== 'scrypt' ||
    typeof header.N !== 'number' ||
    typeof header.r !== 'number' ||
    typeof header.p !== 'number' ||
    typeof header.saltHex !== 'string' ||
    typeof header.ivHex !== 'string' ||
    typeof header.authTagHex !== 'string'
  ) {
    throw new Error('Unsupported or malformed encryption metadata.')
  }

  const salt = Buffer.from(header.saltHex, 'hex')
  const iv = Buffer.from(header.ivHex, 'hex')
  const authTag = Buffer.from(header.authTagHex, 'hex')
  if (
    salt.length !== SCRYPT_PARAMS.saltLen ||
    iv.length !== SCRYPT_PARAMS.ivLen ||
    authTag.length !== SCRYPT_PARAMS.authTagLen
  ) {
    throw new Error('Invalid cryptographic parameter lengths.')
  }

  const ciphertext = encryptedBuf.subarray(10 + headerLen)
  const key = await deriveKeyAsync(password, salt, {
    N: header.N,
    r: header.r,
    p: header.p,
    maxmem: SCRYPT_PARAMS.maxmem
  })

  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(authTag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()])
  } catch {
    throw new Error('Backup decryption failed: wrong password or corrupted/tampered archive.')
  } finally {
    key.fill(0)
  }
}
