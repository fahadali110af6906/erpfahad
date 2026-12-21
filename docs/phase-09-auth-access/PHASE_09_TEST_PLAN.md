# PHASE 09 — TEST PLAN
## Unit, Integration, Authorization, Migration, Session & UI Test Cases

To be executed in the future Phase 09 implementation phase using Vitest (isolated temp SQLite DBs) and Electron UI verification. **None of these backend tests are executed in this design-only phase.**

---

## 1. Unit Tests — Password Hashing & Policy
- `scrypt` generates unique salts for identical passwords.
- Verification succeeds with correct password and fails with wrong password.
- Constant-time comparison handles mismatched lengths safely.
- Passwords shorter than 10 characters or whitespace-only are rejected.
- Recovery code generator produces high-entropy codes; stored hash verifies exact code and rejects altered code.

## 2. Integration Tests — First-Time Owner Setup
- Fresh migrated v6 DB reports `needsOwnerSetup: true`.
- Setup creates exactly one `owner` user, hashes password (plaintext absent from DB), hashes recovery code (plaintext absent from DB), and logs `auth.setup.completed`.
- Calling `setup-owner` a second time fails unconditionally and leaves DB unchanged.
- Unauthenticated protected IPCs reject before Owner setup completes.

## 3. Integration Tests — Login & Lockout Protection
- Valid credentials succeed, reset `failed_login_attempts` to `0`, update `last_login_at`, and log `auth.login.success`.
- Invalid password and unknown username return identical generic error message.
- 5 consecutive failed attempts set `locked_until_utc` (+15 min) and log `auth.login.locked`.
- Login attempt during active lockout rejects even with correct password.
- After lockout window expires, valid login succeeds and clears lockout.
- Deactivated account (`is_active = 0`) rejects even with correct password.

## 4. Authorization & RBAC Matrix Tests
- Every **Owner-only non-delegable** IPC rejects `salesman` even if the database manually has extra permission rows.
- Read-only `factory-ledger:*` IPCs AND draft creation/cancellation IPCs (`payment-create-draft`, `payment-create-split`, `payment-cancel-draft`, `deduction-create-draft`, `deduction-cancel-draft`) ALL reject `salesman`.
- Default Salesman can access `dashboard`, `catalog:list/get/stats/colors`, and `stock:overview/matrix/locations`.
- Granting `purchase.draft.create` allows draft creation without granting `purchase.confirm` or `purchase.inward.receive`.
- Renderer-supplied `userId` / `userRole` / `permissions` payloads are completely ignored.
- Failed authorization checks leave SQLite completely unchanged and log `authz.denied`.

## 5. Session & Inactivity Lock Tests
- Session exists in memory only; restarting app requires fresh login.
- Logout clears session; subsequent IPCs reject with `UNAUTHENTICATED`.
- Inactivity timeout (5, 10, 15, 30 min) locks session; all protected IPCs reject with `SESSION_LOCKED`.
- Unlock succeeds only with current user's password; wrong password fails and counts toward lockout.
- Deactivating an active Salesman immediately revokes their session on the next IPC call.
- `must_change_password = 1` blocks operational IPCs until `auth:change-own-password` succeeds.

## 6. Database Migration v6 & Trigger Tests
- Migration v6 runs cleanly on top of v1–v5 DB with existing historical data preserved (`'owner-local'` rows untouched).
- `uq_users_single_owner` blocks inserting a second Owner row.
- Triggers block deleting or deactivating the Owner account.
- Triggers block UPDATE and DELETE on `auth_audit_logs`.
- Simulated mid-migration failure rolls back v6 completely; `integrity_check = 'ok'`, `foreign_key_check = []`, version `6` not recorded.

## 7. UI & Accessibility Verification (Electron + Prototype)
- Layout verified at **1366×768** and **1920×1080** with zero horizontal overflow.
- Top horizontal 12-tile ribbon preserved; zero 13th tile; zero left sidebar.
- Keyboard-only navigation (`Tab`, `Enter`, `Esc`) works across Login, Setup, Modals, and Screen Lock.
- RTL direction preview (`dir="rtl"`) renders without clipped inputs or overlapping controls.
- Audit Trail filters (date range, user, event type, outcome, search) return exact expected rows.
