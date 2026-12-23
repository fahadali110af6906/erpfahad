# PHASE 09.5 — SECURITY AND ENCRYPTION

> **Hybrid Policy (Approved — `OQ-02`):** Unattended automatic daily local backups are **unencrypted** (protected by Windows user-folder permissions, clearly marked `Unencrypted` in UI). Manual and USB/off-site backups offer **optional AES-256-GCM encryption**.

---

## 1. Asynchronous Encryption Specification (Non-Blocking Main Process)

Production encryption **MUST** use Node's **asynchronous `crypto.scrypt()`** API (wrapped in a Promise), **NOT** `crypto.scryptSync()`, so Electron's Main Process never blocks during key derivation.

| Property | Specification |
|---|---|
| Cipher | **AES-256-GCM** (authenticated encryption — detects wrong password & tampering) |
| Key Derivation | **Async `crypto.scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, cb)`** |
| Salt | 32-byte cryptographically secure random salt (`crypto.randomBytes(32)`) per backup |
| Derived Key | 32 bytes (256-bit); zeroed in memory (`key.fill(0)`) inside `finally` after use |
| Nonce / IV | 12-byte cryptographically secure random IV (`crypto.randomBytes(12)`) per backup (never reused) |
| Auth Tag | 16-byte GCM authentication tag preserved in envelope header and verified before extracting any data |
| Envelope Header | Magic `AFBK`, formatVersion `1`, KDF name (`scrypt`), `N`/`r`/`p`, `saltHex`, `ivHex`, `authTagHex` |
| Hardcoded Keys / Escrow | **Strictly prohibited.** Zero backdoors, zero hidden password recovery |
| Logging & Storage | **Never** log or persist passwords, derived keys, decrypted payload contents, or unnecessary salt diagnostics |

## 2. Failure & Safety Rules
- Validate non-empty password input before derivation (min 8 chars for creation).
- Wrong password or GCM authentication-tag mismatch fails cleanly with a generic safe error and leaves target files untouched.
- Write encrypted output to `.afbak.enc.partial`, verify decryptability/header integrity, and atomically rename to `.afbak.enc` — never overwrite an existing backup with an incomplete encrypted archive.
- **Lost Password Warning:** If forgotten, an encrypted `.afbak.enc` backup is permanently unrecoverable.
