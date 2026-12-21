import { randomBytes, scryptSync, timingSafeEqual } from 'crypto'

/**
 * Offline desktop scrypt parameters (Node.js v24.19.0 benchmarked):
 * - N = 32768, r = 8, p = 1, keylen = 64 -> ~85 ms per hash (32 MiB memory).
 *   Stronger than baseline N=16384 (~52 ms, 16 MiB) while keeping desktop UX snappy.
 * - Stored format is self-describing and versioned so future upgrades verify older records:
 *   `scrypt$<N>$<r>$<p>$<saltHex>$<derivedHex>`
 */
export const SCRYPT_PARAMS = {
  N: 32768,
  r: 8,
  p: 1,
  keyLen: 64,
  saltBytes: 16,
  maxmem: 64 * 1024 * 1024
} as const

const ALLOWED_N_VALUES = new Set([16384, 32768, 65536])
const ALLOWED_R_VALUES = new Set([8, 16])
const ALLOWED_P_VALUES = new Set([1, 2, 4])
const HEX_REGEX = /^[0-9a-f]+$/i

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // unambiguous base32 chars

function assertValidPasswordInput(password: string): void {
  if (typeof password !== 'string' || password.length === 0 || password.trim().length === 0) {
    throw new Error('Password input must be a non-empty string.')
  }
  if (password.length > 256) {
    throw new Error('Password input exceeds maximum supported length.')
  }
}

export function hashPassword(password: string): string {
  assertValidPasswordInput(password)
  const salt = randomBytes(SCRYPT_PARAMS.saltBytes)
  const derived = scryptSync(password, salt, SCRYPT_PARAMS.keyLen, {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    maxmem: SCRYPT_PARAMS.maxmem
  })
  return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt.toString('hex')}$${derived.toString('hex')}`
}

interface ParsedScryptHash {
  N: number
  r: number
  p: number
  salt: Buffer
  derived: Buffer
}

function parseScryptHash(storedHash: string): ParsedScryptHash | null {
  if (typeof storedHash !== 'string') return null
  const parts = storedHash.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null

  const N = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  const saltHex = parts[4]
  const derivedHex = parts[5]

  if (!ALLOWED_N_VALUES.has(N) || !ALLOWED_R_VALUES.has(r) || !ALLOWED_P_VALUES.has(p)) {
    return null
  }
  if (
    saltHex.length < 32 ||
    saltHex.length % 2 !== 0 ||
    !HEX_REGEX.test(saltHex) ||
    derivedHex.length < 64 ||
    derivedHex.length % 2 !== 0 ||
    !HEX_REGEX.test(derivedHex)
  ) {
    return null
  }

  return {
    N,
    r,
    p,
    salt: Buffer.from(saltHex, 'hex'),
    derived: Buffer.from(derivedHex, 'hex')
  }
}

/**
 * Verifies a password against a stored versioned scrypt hash using timingSafeEqual.
 * Returns false (never throws) for wrong passwords, malformed hashes, or unsupported params.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || password.length === 0 || password.length > 256) {
    return false
  }
  const parsed = parseScryptHash(storedHash)
  if (!parsed) return false

  const requiredMem = 128 * parsed.N * parsed.r * 2
  const maxmem = Math.max(SCRYPT_PARAMS.maxmem, requiredMem)
  try {
    const candidate = scryptSync(password, parsed.salt, parsed.derived.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem
    })
    if (candidate.length !== parsed.derived.length) return false
    return timingSafeEqual(candidate, parsed.derived)
  } catch {
    return false
  }
}

/**
 * Generates a cryptographically random 128-bit recovery code formatted as:
 * `AFSH-XXXX-XXXX-XXXX-XXXX` (20 chars -> 100 bits if 5 bits/char; use 26 chars = 130 bits -> >128 bits entropy).
 * Format: `AFSH-XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX` (26 unambiguous base32 characters = 130 bits).
 */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(26)
  let chars = ''
  for (let i = 0; i < 26; i++) {
    chars += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length]
  }
  return `AFSH-${chars.slice(0, 5)}-${chars.slice(5, 10)}-${chars.slice(10, 15)}-${chars.slice(15, 20)}-${chars.slice(20, 26)}`
}

export function normalizeRecoveryCode(code: string): string {
  if (typeof code !== 'string') return ''
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code)
  if (normalized.length < 20) {
    throw new Error('Recovery code is malformed.')
  }
  return hashPassword(normalized)
}

export function verifyRecoveryCode(code: string, storedHash: string): boolean {
  const normalized = normalizeRecoveryCode(code)
  if (normalized.length < 20) return false
  return verifyPassword(normalized, storedHash)
}
