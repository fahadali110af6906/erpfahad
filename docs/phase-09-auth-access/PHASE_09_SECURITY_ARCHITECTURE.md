# PHASE 09 — SECURITY ARCHITECTURE SPECIFICATION
## Production Implementation Blueprint (NOT IMPLEMENTED IN THIS DESIGN PHASE)

This document specifies how Phase 09 will replace the temporary hardcoded session in `src/main/services/authSession.ts` with real offline-first authentication and RBAC in a future authorized implementation phase.

---

## 1. Current State Inspection (Verified on `main` @ `9e74df8e`)

- **`src/main/services/authSession.ts`**: Stores a hardcoded in-memory `currentSessionUser` (`userId: 'owner-local'`, `userRole: 'owner'`). Exports `getCurrentSessionUser()`, `setSessionUserForTesting()`, and `requireOwnerRole(actionLabel)`.
- **Repository Guards:** `requireOwnerRole()` is already called in:
  - `catalogRepository.ts` (`createDesign`, `updateDesign`, `setDesignStatus`)
  - `stockRepository.ts` (`postOpeningStock`, `postStockAdjustment`, `postStockTransfer`)
  - `damagedRepository.ts` (`create`, `reverse`)
  - `purchaseRepository.ts` (`createFactory`, `updateFactory`, `setFactoryStatus`, `createDraft`, `updateDraft`, `confirm`, `receiveInward`)
  - `factoryLedgerRepository.ts` (inward reversal, opening balances, payment approve/reverse, cheque issue/transition, adjustment post/reverse, deduction approve/reverse)
- **Gap Identified for Future Phase 09 Implementation:**
  - The following draft-level IPCs in `factoryLedgerRepository.ts` currently call `getCurrentSessionUser()` instead of an Owner-only guard:
    - `factory-ledger:payment-create-draft`
    - `factory-ledger:payment-create-split`
    - `factory-ledger:payment-cancel-draft`
    - `factory-ledger:deduction-create-draft`
    - `factory-ledger:deduction-cancel-draft`
  - Read-only `factory-ledger:*` IPCs (`summary`, `statement`, `purchase-outstandings`, `advance-sources`, etc.) currently have no role guard because the single-user shell assumed Owner.
  - **In production Phase 09, EVERY `factory-ledger:*` read and write IPC MUST enforce `requireOwner()` so Salesman accounts can never inspect or create factory financial data.**
- **Existing Electron Security Posture:** Preserved (`contextIsolation: true`, `nodeIntegration: false`, Zod validation on IPC inputs, all SQLite access in main process).

---

## 2. Target Main-Process Authentication Architecture

```
Renderer (Vue 3, Untrusted)
   │  window.afErp.auth.login({ username, password })
   │  (NO userId, NO role, NO sessionSecret ever returned or trusted)
   ▼
Preload Bridge (contextBridge, strict allowlist)
   ▼
Main Process IPC Layer (Zod-validated payloads)
   │
   ├── Auth Service (src/main/services/authService.ts)
   │     ├── Password Hasher (Node.js crypto.scrypt + 16-byte random salt)
   │     ├── Timing-safe comparison (crypto.timingSafeEqual)
   │     ├── Lockout & Failed Attempt Tracker (SQLite-backed)
   │     ├── First-Owner Bootstrap Guard (one-time transaction)
   │     └── One-Time Recovery Code Verifier (hash-only)
   │
   ├── Session Manager (src/main/services/authSession.ts)
   │     ├── In-memory session state ONLY (never written to disk)
   │     ├── Idle timer (5 / 10 / 15 / 30 min -> locked = true)
   │     ├── Immediate invalidation on app quit / logout / deactivation
   │     └── Exports: requireAuthenticated(), requireOwner(), requirePermission(key)
   │
   └── Audit Logger (src/main/database/auditRepository.ts)
         └── Append-only table `auth_audit_logs` (no passwords/hashes/secrets)
   ▼
SQLite Database (better-sqlite3, WAL, foreign_keys = ON)
```

---

## 3. Password Hashing Specification

- **Algorithm:** Node.js built-in `crypto.scrypt` (zero new native dependencies, safe on Electron/Windows).
- **Salt:** 16 cryptographically random bytes (`crypto.randomBytes(16).toString('hex')`) generated uniquely per user and per password reset.
- **Parameters:** `N = 16384`, `r = 8`, `p = 1`, `keylen = 64` (stored alongside version tag so parameters can be upgraded later, e.g. `scrypt$16384$8$1$<saltHex>$<derivedHex>`).
- **Comparison:** `crypto.timingSafeEqual(expectedBuf, actualBuf)` after verifying equal buffer lengths.
- **Policy:** Minimum 10 characters; reject empty/whitespace-only; never truncate; never log; never return hash over IPC.

---

## 4. Session Lifecycle & Inactivity Lock

1. **Startup:** No user is authenticated (`activeSession = null`). Query `SELECT COUNT(*) FROM users WHERE role = 'owner'`:
   - `0` → Renderer receives `{ needsOwnerSetup: true }` and shows Screen 02.
   - `≥ 1` → Renderer receives `{ needsOwnerSetup: false, authenticated: false }` and shows Screen 01.
2. **Login:** Validates username/password, checks lockout (`locked_until_utc`), checks `is_active === 1`, verifies scrypt hash. On success: resets `failed_login_attempts = 0`, sets `locked_until_utc = NULL`, updates `last_login_at`, creates in-memory session object containing `{ userId, username, displayName, role, permissions: Set<string>, mustChangePassword, locked: false, lastActivityAt }`, writes `auth.login.success` audit event.
3. **Inactivity Lock:** Main process tracks `lastActivityAt`. Renderer sends throttled heartbeat on user input (only while unlocked). If `Date.now() - lastActivityAt >= timeoutMinutes * 60_000`, main process sets `locked = true` and notifies renderer to display Screen 13. While locked, **all protected IPCs reject** with `SESSION_LOCKED`.
4. **Unlock:** Requires current session user's password verified via `scrypt` + `timingSafeEqual`. Wrong password increments `failed_login_attempts` and can trigger lockout.
5. **Logout / App Quit:** Sets `activeSession = null`, clears any timers, writes `auth.logout` audit event. Closing the app never persists session state.
6. **Account Deactivation:** Inside the same transaction that sets `users.is_active = 0`, check if `activeSession?.userId === targetUserId` and immediately clear it. Every `requirePermission()` call re-checks `is_active = 1` from SQLite (or invalidated version counter) so stale sessions never bypass deactivation.

---

## 5. Protected IPC Enforcement Rules

Every IPC handler in `src/main/index.ts` falls into one of four explicit tiers:

| Tier | Examples | Required Guard |
| :--- | :--- | :--- |
| **Public (Pre-Auth)** | `window:*`, `app:get-info`, `auth:bootstrap-status`, `auth:setup-owner`, `auth:login`, `auth:recover-owner` | No session required; `setup-owner` strictly fails if any Owner already exists. |
| **Authenticated Self** | `auth:me`, `auth:logout`, `auth:lock`, `auth:unlock`, `auth:heartbeat`, `auth:change-own-password` | `requireAuthenticated()` (allowed even when `mustChangePassword = true` for `change-own-password` & `logout`). |
| **Permission-Gated Operational** | `catalog:*`, `stock:*`, `damaged:list`, `factory:list`, `purchase:*` | `requirePermission('<key>')` — rejects if unauthenticated, locked, `mustChangePassword = true`, inactive, or missing key. |
| **Owner-Only Non-Delegable** | ALL `factory-ledger:*`, `damaged:create/reverse`, `stock:opening/adjustment`, `factory:create/update/status`, `purchase:confirm/inward`, `users:*`, `security:*`, `audit:*`, backup restore | `requireOwner()` — rejects any `salesman` role unconditionally. |

**Mandatory Defense-in-Depth:**
- Never accept `userId`, `userRole`, or `permissions` from renderer IPC payloads.
- Always enforce guards inside **both** the IPC handler and the repository mutation function (matching existing Phase 07/08 practice).
- Validate every input with Zod **before** querying or mutating SQLite.

---

## 6. First-Owner Bootstrap & Recovery Code

- **First-Owner Bootstrap:** Executes inside `db.transaction()` with `BEGIN IMMEDIATE`. Checks `SELECT COUNT(*) FROM users WHERE role = 'owner'`. If `> 0`, abort immediately and log `auth.setup.rejected`. Generates a random 128-bit recovery code formatted as `AFSH-XXXX-XXXX-XXXX-XXXX`, stores its `scrypt` hash in `owner_recovery_codes`, returns the plaintext code **once** in the IPC response, and never logs or persists it.
- **Recovery (Future Implementation):** Requires entering the exact valid unused recovery code + new password (>= 10 chars). Marks the old recovery code `used_at`, optionally issues a replacement code, resets lockout, logs `auth.recovery.used`. Wrong attempts are rate-limited with the same 5-attempt / 15-minute lockout.

---

## 7. Honest Security Limitations (Offline Windows Desktop)

This is a single-machine offline desktop ERP. The Owner must understand realistic threat boundaries:
1. **Local OS Admin / Direct File Access:** Anyone with Windows Administrator privileges or physical access to `af-shoes-erp.db` can copy, modify, or replace the SQLite file outside the application. Application-level RBAC cannot prevent offline file tampering.
2. **Mitigations Recommended for Deployment:** Use a dedicated Windows user account with a strong password, enable Windows BitLocker / Device Encryption, store backups in a restricted folder or encrypted USB drive, and lock Windows (`Win+L`) when leaving the counter.
3. **No Cloud / Email Recovery:** Lost Owner password AND lost recovery code cannot be recovered automatically. An offline database recovery procedure would require explicit physical/owner verification.
4. **No Screen-Capture / Malware Defense:** App-level security does not protect against keyloggers or malware already running inside the Windows session.
