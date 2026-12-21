# PHASE 09 — PRODUCTION IMPLEMENTATION BLUEPRINT
## Authentication & Role-Based Access Control (Technical Plan Only — No Production Code)

**Repository:** `https://github.com/fahadali110af6906/erpfahad.git`  
**Approved Design Branch:** `phase-09-auth-ui-design`  
**Approved Design Commit:** `a0529e3886e2067f30b07eda38f0a77c9dcd174b`  
**Base Integration Commit (`main`):** `9e74df8e22f59f4ddc6e868ef729bc984e1bbe37`  
**Locked UI Reference:** `C:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg`  
**Reference SHA-256:** `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`  
**Status:** TECHNICAL PLANNING ONLY — NO `src/`, `tests/`, OR DATABASE CHANGES AUTHORIZED

---

## 0. Authoritative Approved Decisions (A–G — Locked)

| ID | Decision |
| :--- | :--- |
| **A** | Username is **immutable** after account creation. |
| **B** | Disabled accounts receive the **generic** login failure message (*"Invalid username or password. Please try again."*). Never disclose existence or disabled status. |
| **C** | Salesman default access to `factory.view`, `purchase.view`, and `purchase.draft.create` is **denied**. |
| **D** | `stock.transfer.create` is **Owner-only and non-delegable**. |
| **E** | Lockout is **fixed at 5 consecutive failed attempts and 15 minutes**. Owner cannot weaken this policy. |
| **F** | Recovery-code regeneration requires **recent Owner password re-authentication**, immediately invalidates previous unused code(s), creates an audit event, and never stores plaintext recovery codes. |
| **G** | Security audit records have **no automatic deletion**, remain searchable and paginated (default 50 rows/page). Export is a separate future feature. |

---

## 1. Verified Current Codebase Findings (Actual Source Inspection)

- **Main-Process Session (`src/main/services/authSession.ts`):**
  - Hardcodes `owner-local` (`userRole: 'owner'`) in module-level memory.
  - Exports `UserRole = 'owner' | 'staff'`, `getCurrentSessionUser()`, `setSessionUserForTesting()`, and `requireOwnerRole(actionLabel)`.
  - Zero password hashing, zero login/logout, zero inactivity lock, zero persistent users.
- **IPC Layer (`src/main/index.ts`):**
  - Registers 63+ `ipcMain.handle` channels with Zod validation and `contextIsolation: true`, `nodeIntegration: false`.
  - Contains `stock:session-user` (L311) returning `getCurrentSessionUser()` — currently **not** exposed in `src/preload/index.ts`.
  - Has **no** authentication/session gate on startup or on IPC entry.
- **Preload (`src/preload/index.ts`):**
  - Exposes strict `window.afErp` object (`catalog`, `stock`, `purchase`, `damaged`, `factoryLedger`, window controls). No `auth`, `users`, `security`, or `audit` namespaces yet.
- **Renderer (`src/renderer/src/`):**
  - `App.vue` mounts `<TitleBar />`, `<MenuBar />`, `<RibbonNav />`, `<BrandUtilityBar />`, workspace, and `<StatusBar />` immediately with no pre-shell login/setup gate.
  - `BrandUtilityBar.vue` (L136) **hardcodes** `"Admin - AF Shoes (Owner)"`.
  - `system-settings` ribbon tile currently falls through to `<PlannedModuleView />`.
- **Database (`src/main/database/db.ts`):**
  - Migrations `v1`–`v5` run inside atomic `runMigrations()` with `PRAGMA foreign_keys = ON`, `integrity_check`, and `foreign_key_check`.
  - `createDatabaseBackup()` and hardened staged `restoreDatabaseFromBackup()` already exist (Phase 07).
- **Existing Test Suite (`tests/` — 7 files, 49 tests):**
  - All 7 test files import `setSessionUserForTesting` and set `OWNER = { userId: 'owner-local', ..., userRole: 'owner' }`.
  - `tests/authorization.test.ts` and `tests/factory-ledger.test.ts` use `userRole: 'staff'` — must be updated cleanly when `'staff'` transitions to `'salesman'`.
- **Existing Security Gaps:**
  1. Hardcoded Owner session grants full access unconditionally on app launch.
  2. 5 draft-level `factory-ledger:*` handlers lack `requireOwnerRole()` guards.
  3. 13 read/export `factory-ledger:*` handlers lack role guards.
  4. `catalog:*`, `stock:*` read handlers, `factory:list`, `purchase:list/get/list-batches`, and `damaged:list` lack authentication/permission checks.

---

## 2. Architecture & Trust Boundaries

```
[Renderer: Vue 3 — UNTRUSTED]
  ├── AuthGate (Screen 01 Login / 02 Setup / 03 Recovery Code / Forced Pw Change)
  ├── Authenticated Shell (Exact 12-tile Ribbon, dynamic user pill + Lock/Logout)
  │     └── System Settings Hub (Users, Permissions Matrix, Security, Audit, My Password)
  └── Screen Lock Overlay (Screen 13)
         │
         │  contextBridge (`window.afErp.*`) — NO userId / role / permissions accepted
         ▼
[Main Process — TRUSTED AUTHORIZATION AUTHORITY]
  ├── Zod Input Validation (on every IPC boundary)
  ├── Auth Service (`src/main/services/authService.ts`)
  │     └── scrypt + 16-byte random salt + timingSafeEqual + lockout + recovery code
  ├── Session Service (`src/main/services/authSession.ts`)
  │     └── In-memory session ONLY (no disk persistence; idle timer; immediate revocation)
  ├── Permission Service (`src/main/services/permissionService.ts`)
  │     └── Fail-closed allowlist; non-delegable Owner-only enforcement
  ├── Audit Service (`src/main/database/auditRepository.ts`)
  │     └── Append-only `auth_audit_logs` (zero secrets)
  └── Existing Repositories (defense-in-depth guards on every sensitive operation)
         │
         ▼
[SQLite via better-sqlite3 — WAL, foreign_keys = ON, Migration v6]
```

**Trust Rules:**
1. Renderer NEVER decides authorization. Hidden/disabled UI elements are UX hints only.
2. Renderer NEVER supplies `userId`, `userRole`, or `permissions` to IPC calls.
3. All mutating and sensitive read IPCs validate session state (`authenticated`, `!locked`, `!mustChangePassword`, `is_active === 1`) AND required permission in **both** IPC layer and repository layer.
4. No session token or password hash is ever returned to the renderer.

---

## 3. Database Migration v6 Plan (Additive — v1–v5 Untouched)

Append `{ version: 6, name: 'create_auth_rbac_audit_schema', up: (db) => { ... } }` inside `MIGRATIONS` in `src/main/database/db.ts`.

### Tables (5 New Tables)
1. **`users`**
   - `id TEXT PRIMARY KEY`
   - `username TEXT NOT NULL UNIQUE COLLATE NOCASE` (immutable by trigger `BEFORE UPDATE OF username`)
   - `display_name TEXT NOT NULL`
   - `role TEXT NOT NULL CHECK (role IN ('owner', 'salesman'))`
   - `password_hash TEXT NOT NULL` (`scrypt$16384$8$1$<saltHex>$<derivedHex>`)
   - `is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))`
   - `must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1))`
   - `failed_login_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0)`
   - `locked_until_utc TEXT NULL`
   - `last_login_at TEXT NULL`
   - `password_changed_at TEXT NOT NULL`
   - `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
   - `created_by_user_id TEXT NULL REFERENCES users(id) ON DELETE RESTRICT`
   - Unique partial index: `uq_users_single_owner ON users(role) WHERE role = 'owner'`
   - Triggers: block Owner delete, block Owner deactivate/demote, block `username` update (Decision A).
2. **`user_permissions`**
   - `id TEXT PRIMARY KEY`, `user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `permission_key TEXT NOT NULL`, `granted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `granted_at TEXT NOT NULL`, `UNIQUE (user_id, permission_key)`
   - `BEFORE INSERT` / `BEFORE UPDATE` trigger rejecting any non-delegable Owner-only key (including `stock.transfer.create` — Decision D).
3. **`owner_recovery_codes`**
   - `id TEXT PRIMARY KEY`, `owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT`, `code_hash TEXT NOT NULL`, `created_at TEXT NOT NULL`, `used_at TEXT NULL`, `superseded_at TEXT NULL`
   - Never stores plaintext code.
4. **`security_settings`**
   - Singleton `id INTEGER PRIMARY KEY CHECK (id = 1)`
   - `inactivity_timeout_minutes INTEGER NOT NULL DEFAULT 10 CHECK (inactivity_timeout_minutes IN (5, 10, 15, 30))`
   - `max_failed_login_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_failed_login_attempts = 5)` *(Decision E — immutable)*
   - `lockout_duration_minutes INTEGER NOT NULL DEFAULT 15 CHECK (lockout_duration_minutes = 15)` *(Decision E — immutable)*
   - `min_password_length INTEGER NOT NULL DEFAULT 10 CHECK (min_password_length >= 10)`
   - `updated_at TEXT NOT NULL`, `updated_by_user_id TEXT NULL REFERENCES users(id) ON DELETE RESTRICT`
5. **`auth_audit_logs`**
   - `id TEXT PRIMARY KEY`, `occurred_at TEXT NOT NULL`, `actor_user_id TEXT NULL REFERENCES users(id) ON DELETE RESTRICT`, `actor_username TEXT NULL`, `actor_role TEXT NULL`, `event_type TEXT NOT NULL`, `target_type TEXT NULL`, `target_id TEXT NULL`, `outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure'))`, `details_json TEXT NULL`
   - Indexes on `occurred_at DESC`, `actor_user_id`, `event_type`, `outcome`.
   - Triggers: `BEFORE UPDATE` and `BEFORE DELETE` raise `ABORT` *(Decision G — no deletion/mutation)*.

### Compatibility & Rollback
- Existing historical `'owner-local'` rows across Phase 04–08 tables remain **100% intact** (no foreign keys added onto historical tables; no amounts or ownership changed).
- Pre-migration verified backup via `createDatabaseBackup()` before applying `v6`.
- Atomic transaction in `runMigrations()`; any failure rolls back completely and leaves `schema_migrations` without version `6`.

---

## 4. Password, Recovery & Session Security

- **Hashing:** Node.js `crypto.scrypt` (`N=16384, r=8, p=1, keylen=64`), unique 16-byte random salt per user/reset, `crypto.timingSafeEqual` verification.
- **Policy:** Minimum 10 characters; reject empty/whitespace-only; no truncation; never logged or returned.
- **Recovery Code:** 128-bit random code formatted `AFSH-XXXX-XXXX-XXXX-XXXX`; shown **once** on setup or regeneration; stored only as `scrypt` hash. Regeneration requires recent Owner password re-authentication (`reauth`), atomically sets `superseded_at` on prior unused codes, inserts new hashed code, and logs `auth.recovery.regenerated` *(Decision F)*.
- **First-Owner Bootstrap Race Protection:** Execute `setup-owner` inside a synchronous `better-sqlite3` `BEGIN IMMEDIATE` transaction (plus in-process guard flag). Check `SELECT COUNT(*) FROM users WHERE role = 'owner'`; if `> 0`, abort with `OWNER_ALREADY_EXISTS`. `uq_users_single_owner` enforces uniqueness at the SQLite engine level even under external contention.
- **Audit Secret Redaction:** `auditRepository.ts` must run a recursive key denylist sanitizer stripping any field matching `/password|hash|secret|token|recovery/i` before serializing `details_json`, preventing accidental secret persistence.
- **Session Lifecycle (In-Memory Only):**
  - App start / crash restart: `activeSession = null` (never persisted on disk). Check `users` for `role = 'owner'` → `setup` if `0`, else `login`.
  - No default credentials; no "Remember Me".
  - App close, logout, AND `restoreDatabaseFromBackup()` immediately clear `activeSession = null` and destroy any active inactivity timer (`clearInterval` / `clearTimeout`).
  - Idle timer checks `lastActivityAt` against `security_settings.inactivity_timeout_minutes` (5/10/15/30, default 10). When locked, timer pauses and all protected IPCs reject with `SESSION_LOCKED`.
  - Unlock requires current user's password (wrong attempt increments failed counter / triggers 5→15m lockout; cannot be reset from renderer data).
  - Account deactivation inside SQLite transaction clears matching active session immediately; every guard re-checks `is_active = 1`.
  - `must_change_password = 1` blocks all operational IPCs until `auth:change-own-password` succeeds.

---

## 5. Authorization Matrix (Canonical Keys)

- **Owner (`owner`):** Inherently permitted for all modules and non-delegable keys.
- **Salesman (`salesman`):** Fail-closed. Safe default keys at creation: `dashboard.view`, `catalog.view`, `stock.view`.
- **Optional Delegable Keys (explicit Owner grant only — denied by default per Decision C):**
  - `catalog.create`, `catalog.edit`, `stock.ledger.view`, `damaged.view`, `factory.view`, `purchase.view`, `purchase.draft.create`, `purchase.draft.edit`.
- **Strictly Owner-Only Non-Delegable Keys:**
  - `users.manage`, `permissions.manage`, `security.manage`, `audit.view`, `auth.owner_recovery`, `db.backup_restore`, `catalog.status_change`, `stock.opening.post`, `stock.adjustment.approve`, **`stock.transfer.create` *(Decision D)***, `damaged.manage`, `factory.manage`, `purchase.confirm`, `purchase.inward.receive`, **all `factory_ledger.*` keys**.

---

## 6A. Complete 65-Handler IPC Authorization Inventory (All Namespaces)

Verified against `src/main/index.ts` (**65 total `ipcMain.handle` channels** across 8 namespaces):

| Namespace | Count | Channels | Auth Required? | Policy / Required Permission |
| :--- | :---: | :--- | :---: | :--- |
| `window:*` | 4 | `minimize`, `toggle-maximize`, `close`, `is-maximized` | No | Public pre-auth (window chrome only; zero DB/business data) |
| `app:*` | 1 | `app:get-info` | No | Public pre-auth (app/Electron version only; zero DB/business data) |
| `catalog:*` | 8 | `stats`, `list`, `get`, `colors` | Yes | `catalog.view` (default ON for Salesman) |
| | | `create` | Yes | `catalog.create` (optional delegable) |
| | | `update` | Yes | `catalog.edit` (optional delegable) |
| | | `pick-image` | Yes | `catalog.create` **OR** `catalog.edit` (prevents unauthorized file dialog pre-auth / read-only) |
| | | `set-status` | Yes | **Owner-only** (`catalog.status_change`) |
| `stock:*` | 9 | `session-user` | — | **Remove / replace** with `auth:me` (never expose pre-auth) |
| | | `locations`, `overview`, `matrix` | Yes | `stock.view` (default ON for Salesman) |
| | | `ledger` | Yes | `stock.ledger.view` (optional delegable) |
| | | `reconcile` | Yes | **Owner-only** (system integrity diagnostic) |
| | | `opening-post` | Yes | **Owner-only** (`stock.opening.post`) |
| | | `adjustment-post` | Yes | **Owner-only** (`stock.adjustment.approve`) |
| | | `transfer-post` | Yes | **Owner-only** (`stock.transfer.create` — **Decision D**) |
| `factory:*` | 4 | `list` | Yes | `factory.view` (default **DENY** — **Decision C**) |
| | | `create`, `update`, `set-status` | Yes | **Owner-only** (`factory.manage`) |
| `purchase:*` | 7 | `list`, `get`, `list-batches` | Yes | `purchase.view` (default **DENY** — **Decision C**) |
| | | `create-draft` | Yes | `purchase.draft.create` (default **DENY** — **Decision C**) |
| | | `update-draft` | Yes | `purchase.draft.edit` (optional delegable) |
| | | `confirm` | Yes | **Owner-only** (`purchase.confirm`) |
| | | `receive-inward` | Yes | **Owner-only** (`purchase.inward.receive`) |
| `damaged:*` | 3 | `list` | Yes | `damaged.view` (optional delegable) |
| | | `create`, `reverse` | Yes | **Owner-only** (`damaged.manage`) |
| `factory-ledger:*` | 29 | All 29 handlers (see Section 6 table below) | Yes | **ALL 29 Owner-only (`requireOwner()`)** |

**Planned New Pre-Auth / Auth IPCs (Subphase 9.1–9.2):** `auth:bootstrap-status` (public), `auth:setup-owner` (public only when Owner count = 0; atomic `BEGIN IMMEDIATE` + `uq_users_single_owner`), `auth:login` (public), `auth:recover-owner` (public, rate-limited 5→15m), `auth:me`, `auth:logout`, `auth:lock`, `auth:unlock`, `auth:heartbeat`, `auth:change-own-password` (`requireAuthenticated()`). All `users:*`, `security:*`, and `audit:*` IPCs are **Owner-only**.

---

## 6. All 29 Factory Ledger IPC Handlers — Individual Protection Table

**Policy:** ALL 29 handlers are **Owner-only (`requireOwner()`)** in both IPC handler and repository layer.

| # | IPC Channel | Repository / Service Function | Current Guard Status | Required Future Guard | Required Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `factory-ledger:summary` | `getFactoryBalanceSummary` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 2 | `factory-ledger:statement` | `getFactoryStatement` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 3 | `factory-ledger:purchase-outstandings` | `listPurchaseOutstandings` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 4 | `factory-ledger:advance-sources` | `listAdvanceSources` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 5 | `factory-ledger:opening-list` | `listOpeningBalances` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 6 | `factory-ledger:opening-set` | `setOpeningBalance` | `requireOwnerRole` (L957) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 7 | `factory-ledger:opening-reverse` | `reverseOpeningBalance` | `requireOwnerRole` (L1057) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 8 | `factory-ledger:payments-list` | `listPayments` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 9 | `factory-ledger:payment-create-draft` | `createPaymentDraft` | `getCurrentSessionUser()` only (L1342) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 10 | `factory-ledger:payment-create-split` | `createSplitPaymentDraft` | **NONE** (delegates to L1342) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 11 | `factory-ledger:payment-cancel-draft` | `cancelDraftPayment` | **NONE** (L1452) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 12 | `factory-ledger:payment-approve` | `approveAndPostPayment` | `requireOwnerRole` (L1566) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 13 | `factory-ledger:payment-reverse` | `reversePayment` | `requireOwnerRole` (L1814) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 14 | `factory-ledger:cheques-list` | `listCheques` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 15 | `factory-ledger:cheque-issue` | `issueCheque` | `requireOwnerRole` (L1637) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 16 | `factory-ledger:cheque-transition` | `transitionCheque` | `requireOwnerRole` (L1710) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 17 | `factory-ledger:adjustments-list` | `listAdvanceAdjustments` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 18 | `factory-ledger:adjustment-post` | `postAdvanceAdjustment` | `requireOwnerRole` (L2069) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 19 | `factory-ledger:adjustment-reverse` | `reverseAdvanceAdjustment` | `requireOwnerRole` (L2206) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 20 | `factory-ledger:deductions-list` | `listDeductions` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 21 | `factory-ledger:deduction-create-draft` | `createDeductionDraft` | `getCurrentSessionUser()` only (L2380) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 22 | `factory-ledger:deduction-cancel-draft` | `cancelDraftDeduction` | **NONE** (L2412) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 23 | `factory-ledger:deduction-approve` | `approveAndPostDeduction` | `requireOwnerRole` (L2436) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 24 | `factory-ledger:deduction-reverse` | `reverseDeduction` | `requireOwnerRole` (L2509) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 25 | `factory-ledger:inward-links` | `listInwardLedgerLinks` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 26 | `factory-ledger:inward-reverse` | `reverseInwardBatch` | `requireOwnerRole` (L643) | `requireOwner()` (IPC + repo) | Salesman denied, DB unchanged |
| 27 | `factory-ledger:reconcile` | `reconcileFactoryLedger` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 28 | `factory-ledger:export-pdf` | `exportFactoryLedgerPdf` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |
| 29 | `factory-ledger:print` | `printFactoryLedgerStatement` | **NONE** | `requireOwner()` | Salesman denied; Owner allowed |

---

## 7. Phased Implementation Sequence (4 Independently Testable Subphases)

### Subphase 9.1 — Auth & Database Foundation
- **Scope:** Migration `v6` (5 tables + constraints + triggers), `passwordHasher.ts` (`scrypt` + `timingSafeEqual` + recovery code), `authRepository.ts`, `auditRepository.ts`, `authService.ts` (bootstrap, login, lockout, recovery rotation, change password).
- **Files:** `src/shared/auth.ts` (new), `src/main/database/db.ts` (append v6 only), `src/main/services/passwordHasher.ts` (new), `src/main/database/authRepository.ts` (new), `src/main/database/auditRepository.ts` (new), `src/main/services/authService.ts` (new).
- **Tests:** Hashing/salt uniqueness, first-owner bootstrap, single-owner enforcement, immutable username trigger, lockout (5→15m), disabled-account generic message, recovery rotation, audit immutability, migration v6 rollback.
- **Rollback:** Drop/revert commit or restore pre-v6 backup; `v1`–`v5` untouched.

### Subphase 9.2 — Main-Process Authorization, Session & IPC Enforcement
- **Scope:** Replace hardcoded `authSession.ts` (`'staff'` → `'salesman'`, in-memory session, idle timer, lock/unlock, deactivation revocation). Add `permissionService.ts`. Enforce guards across all IPC handlers in `src/main/index.ts` and all 29 `factory-ledger:*` handlers. Expose strict `auth`, `users`, `security`, `audit` namespaces in `src/preload/index.ts` + `index.d.ts`. Replace `stock:session-user` with `auth:me`.
- **Files:** `src/main/services/authSession.ts`, `src/main/services/permissionService.ts` (new), `src/main/database/factoryLedgerRepository.ts` (add `requireOwner()` to 5 draft writes + 13 reads), `src/main/database/stockRepository.ts` (ensure `stock.transfer.create` is Owner-only), `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`, update `tests/*.ts` fixtures (`'staff'` → `'salesman'`).
- **Tests:** All 29 `factory-ledger:*` IPC denial tests, `stock.transfer.create` denial, IPC + repo defense-in-depth, renderer spoofed `userId`/`userRole` ignored, session lock/unlock, forced password change gate, immediate deactivation revocation.

### Subphase 9.3 — Auth Gate & System Settings UI (Preserving 12-Tile Shell)
- **Scope:** Pre-shell `<AuthGate />` (Login, First-Time Setup, Recovery Code screen, Forced Password Change), `<LockOverlay />`, dynamic user pill + Lock/Logout in `BrandUtilityBar.vue` (remove hardcoded `"Admin - AF Shoes (Owner)"`), `SystemSettingsHub.vue` inside existing `system-settings` ribbon tile (Users, Create/Edit/Deactivate/Reset modals, Permissions Matrix with locked `stock.transfer.create`, Security Settings with fixed 5/10/15 lockout display & recovery code regeneration modal, My Password).
- **Files:** `src/renderer/src/stores/authStore.ts` (new), `src/renderer/src/components/auth/*.vue` (new), `src/renderer/src/components/settings/*.vue` (new), `src/renderer/src/App.vue`, `src/renderer/src/components/BrandUtilityBar.vue`, `src/renderer/src/components/RibbonNav.vue` (restricted tile indicator only).
- **Tests:** Electron E2E at `1366×768` and `1920×1080`, zero horizontal overflow, LTR/RTL, keyboard navigation, exact 12 ribbon tiles preserved.

### Subphase 9.4 — Audit Trail UI, Full Security Integration & Regression Pass
- **Scope:** `AuditTrailTab.vue` (date range, user, event type, outcome, search, 50-row pagination), wire every auth/admin/denial event into `auth_audit_logs`, run full regression suite covering Phases 03–08 (Product Catalog, strict 6/12 packing, Inventory, Factory Purchase/Inward, Unified Factory Ledger, Payments/Cheques, Backup/Restore, Migrations v1–v6).
- **Files:** `src/renderer/src/components/settings/AuditTrailTab.vue` (new), `tests/auth-phase09.test.ts` (new), `tests/factory-ledger-auth.test.ts` (new).
- **Acceptance:** `npm.cmd run test`, `npm.cmd run typecheck`, `npm.cmd run build` all exit 0; Electron smoke verified; `integrity_check=ok`, `foreign_key_check=[]`.

---

## 8. Regression & Compatibility Requirements

All existing workflows must continue passing unchanged for the authenticated Owner:
- Product & Design Catalog (create, edit, archive, images)
- Strict Packing Model (6-pair / 12-pair complete packets only)
- Stock Overview, Size Matrix, Opening Stock, Adjustments, Transfers, Damaged Exceptions
- Factory Master, Purchase Drafts, Confirm Purchase, Goods Inward
- Unified Factory Ledger (all 14 scenarios, payments, cheques, advance adjustments, deductions, inward reversal, PDF/print, reconcile)
- Backup & Restore (staged restore rollback)
- Migrations `v1`–`v5` + `v6` rollback safety

---

## 9. Branch Strategy (Recommended — Do Not Execute Yet)

1. Commit and push `docs/phase-09-auth-access/PHASE_09_IMPLEMENTATION_BLUEPRINT.md` onto `phase-09-auth-ui-design` **first**, so the updated design branch HEAD preserves both the approved design checkpoint (`a0529e3`) and this blueprint in Git history.
2. When implementation is authorized, create branch **`phase-09-auth-implementation`** from the **updated `phase-09-auth-ui-design` HEAD** (NOT from `a0529e3` without the blueprint, and NOT from `main`).
3. Implement and verify Subphases 9.1 → 9.4 as small, independently tested commits on `phase-09-auth-implementation`.
4. After owner acceptance of Phase 09, perform a controlled fast-forward merge into `main` (preserving all historical branches `phase-03` through `phase-09-auth-ui-design`).

---

## 10. Technical Risks to Watch During Implementation

1. **Test Fixture Churn:** All 7 existing Vitest files call `setSessionUserForTesting` with `'owner-local'` / `'staff'` — update carefully without weakening any existing assertion.
2. **Pre-v6 AppData DB Upgrade:** Existing user DBs have no `users` table; Migration `v6` must trigger First-Time Owner Setup seamlessly without touching historical financial tables.
3. **Dev-Mode Timing / Lock Timer Cleanup:** Ensure inactivity `setInterval` timers are cleanly destroyed on logout and `app.on('before-quit')`.
4. **Offline Local-Machine Limits:** Windows Administrator or direct `.db` file access can bypass app-level RBAC; document Windows account + BitLocker recommendations in Owner setup notes.
