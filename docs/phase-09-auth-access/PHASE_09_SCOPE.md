# PHASE 09 — AUTHENTICATION & ROLE-BASED ACCESS CONTROL
## Scope & Functional Specification (Design-Only Phase)

**Project:** Ladies Shoes Wholesale Desktop ERP (`AF Shoes ERP v6.0`)  
**Repository:** `https://github.com/fahadali110af6906/erpfahad.git`  
**Base Integration Branch:** `main` @ `9e74df8e22f59f4ddc6e868ef729bc984e1bbe37`  
**Design Branch:** `phase-09-auth-ui-design`  
**Status:** DESIGN & SPECIFICATION ONLY — NO PRODUCTION IMPLEMENTATION AUTHORIZED  
**Locked UI Reference:** `C:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg`  
**Reference SHA-256:** `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`

---

## 1. Objective

Phase 09 replaces the temporary hardcoded local owner session (`src/main/services/authSession.ts` with `owner-local`) with offline-first, multi-user authentication and persistent Role-Based Access Control (RBAC) enforced in the Electron main process.

This **design-only** deliverable provides:
1. Complete functional scope and acceptance criteria.
2. Screen-by-screen UI design preserving the locked Windows desktop ERP shell.
3. Complete Owner / Salesman permission matrix mapped to actual ERP modules and IPC channels.
4. Production security architecture specification (main-process enforced).
5. Proposed SQLite Migration v6 database plan.
6. Comprehensive test plan.
7. Open owner decisions requiring sign-off before implementation.
8. An isolated, synthetic clickable HTML/CSS/JS prototype covering all 15 required screens.

---

## 2. Business Roles (Strictly Two Roles)

The business operates with **exactly two user roles**:

| Role Key | Display Name | Purpose |
| :--- | :--- | :--- |
| `owner` | Owner | Full authorized control of the ERP, financial approvals, security settings, and Salesman account management. Exactly one Owner account in Phase 09. |
| `salesman` | Salesman | Restricted day-to-day operational access determined solely by explicit permissions granted by the Owner. |

No additional roles (Admin, Manager, Accountant, Super Admin, etc.) are included in Phase 09.

> **Transition Note:** Existing `src/main/services/authSession.ts` defines `type UserRole = 'owner' | 'staff'`. Production Phase 09 will transition `'staff'` to `'salesman'` across types, guards, and tests.

---

## 3. In-Scope Functional Modules

### A. First-Time Owner Setup
- App startup checks whether an `owner` account exists in the local SQLite database.
- If no Owner exists, render the **First-Time Owner Setup** window **before** loading the authenticated ERP shell.
- No default username or password is created or suggested.
- Owner provides: Full Display Name, Username, Password (min 10 characters), and Confirm Password.
- Password visibility toggle on both password fields.
- Clear explanation that credentials are stored as salted cryptographic hashes (never plaintext).
- Unauthenticated access to the ERP shell or database IPC handlers is blocked until setup completes.
- One-time operation: once an Owner exists, the setup flow cannot be invoked again to create a second Owner.
- **Recovery Code:** Generate a high-entropy one-time Owner recovery code during setup, display it **exactly once** on the Setup Complete confirmation screen with a copy/print-reminder warning, and store only its cryptographic hash. No production recovery flow is implemented in this design phase.

### B. Login Screen
- Appears before the authenticated ERP shell whenever no active session exists.
- Inputs: Username, Password (with show/hide toggle), Login button.
- Clear inline validation for empty fields.
- Generic feedback for invalid credentials and disabled accounts (*"Invalid username or password. Please try again."*) — does not reveal whether a username exists or is disabled (Decision B). Temporary lockout displays wait guidance.
- Keyboard-friendly (`Enter` submits, logical `Tab` order, visible focus outlines).
- Loading/verifying state while checking credentials.
- No default credentials, no "Remember Me", no public signup or registration link.

### C. User Management (Inside Existing `System Settings` Ribbon Tile)
Owner can:
- View all user accounts (Owner + all Salesman accounts) in a structured table.
- Create a new Salesman account (full name, username, initial temporary password, initial permission presets/checkboxes).
- Edit user display name (username is immutable after account creation — Decision A).
- Activate or deactivate a Salesman account (with explicit confirmation dialog).
- Reset a Salesman's password (forces password change on that Salesman's next login).
- Inspect account status (`Active`, `Deactivated`, `Locked`, `Must Change Password`), role, assigned permission count/summary, creation date, and last successful login timestamp.

Constraints:
- Never display plaintext passwords or password hashes.
- Never allow deleting or deactivating the last active Owner.
- Do not allow creating a second Owner account in Phase 09.
- Deactivated users immediately lose active session access and cannot log in.
- Historical audit and business transaction records remain permanently intact after deactivation.

### D. Role-Based Permissions (Inside Existing `System Settings` Ribbon Tile)
- Granular per-Salesman permissions separated by module and action (`View`, `Create`, `Edit`, `Approve`, `Reverse`, `Delete`) only where those actions genuinely exist in the ERP.
- Default Salesman permissions (safe read-only baseline):
  - View Product / Design Catalog
  - View Available Stock & Size Matrix
  - View Non-Sensitive Operational Information (e.g., Dashboard non-financial overview)
- Owner-only **non-delegable** permissions cannot be toggled on for Salesman:
  - Create / edit / deactivate users
  - Assign or change permissions
  - Owner credential recovery
  - Security configuration
  - Database backup restoration
  - Factory ledger payment approval
  - Factory financial deductions (approval/posting)
  - Opening balance posting / reversal
  - Posted financial reversals (payments, adjustments, deductions, inward batches)
  - Sensitive stock adjustment approval and damaged/wasted stock exception approval

### E. Password Management
- Change own password (requires current password, new password >= 10 chars, confirm password).
- Owner resets Salesman password (sets temporary password >= 10 chars, sets `must_change_password = 1`).
- Force password change flow immediately after login when `must_change_password = 1`.
- Password requirements checklist shown inline.
- Clear success confirmation feedback; never echo existing passwords.
- Hashing design: Node.js `crypto.scrypt` with unique cryptographically random salt (minimum 16 bytes) and reviewed parameters (`N=16384, r=8, p=1, keylen=64` or stronger benchmarked on target Windows hardware).

### F. Session Management
- Authenticated session exists strictly in Electron main-process memory.
- Explicit Logout button clears the session and returns to Login.
- Closing the application immediately invalidates the session (no persistent session token on disk).
- **No "Remember Me"** option.
- Automatic screen lock after inactivity (default **10 minutes**; Owner configurable to **5, 10, 15, or 30 minutes**).
- Unlock screen requires the **currently signed-in user's password** (or explicit Switch User / Logout).
- Immediate session revocation when an account is deactivated.
- User switching occurs strictly through explicit logout -> login.

### G. Login Protection
- Track consecutive failed login attempts per username/account.
- Temporary lockout after **5 consecutive failed attempts**.
- Lockout duration: **15 minutes** (Owner configurable — see Open Decisions).
- Clear lockout message showing wait guidance without leaking internal state.
- Successful login resets failed-attempt counter to `0`.
- Deactivated accounts cannot log in even with a valid password.

### H. Audit Trail (Inside Existing `System Settings` Ribbon Tile)
- Read-only, filterable log table inside `System Settings`.
- Filters: Date range (From / To), User, Event Type, Outcome (`Success` / `Failure`), Free-text search.
- Events logged:
  - `auth.login.success`, `auth.login.failure`, `auth.login.locked`
  - `auth.logout`
  - `auth.session.lock`, `auth.session.unlock`
  - `auth.setup.completed`
  - `user.created`, `user.updated`, `user.deactivated`, `user.reactivated`
  - `password.changed`, `password.reset`
  - `permission.updated`
  - `security.settings.updated`
  - `authz.denied` (sensitive authorization failure attempts)
- Never logs plaintext passwords, password hashes, recovery codes, or session secrets.
- Append-only / protected against edit or delete by any UI user.

---

## 4. Explicit Exclusions (Out of Scope)

- Production authentication, password hashing, session manager, and RBAC guards.
- SQLite Migration v6 or any modification to migrations v1–v5.
- Sales invoices, customer ledger, payment collection, claims, repairs, clearance.
- Multi-company or multi-branch support.
- Cloud authentication, email/SMS OTP, or remote password reset.
- Subscription or licensing billing.
- Creating a 13th ribbon tile or left vertical sidebar.
- Modifying existing production UI screens from Phases 03–08.

---

## 5. Key Assumptions

1. Single Windows desktop installation operating offline-first with local SQLite (`better-sqlite3`).
2. Existing 12 horizontal ribbon tiles remain unchanged; Phase 09 management views live inside the existing **System Settings** tile (`system-settings`).
3. Strict Packing Model (complete 6-pair and 12-pair packets only) remains untouched.
4. All financial operations remain integer paisa (`*_paisa`) and Owner-approved.
5. Production auth implementation will be a separate, explicitly authorized follow-up task after owner review of this specification and prototype.

---

## 6. Design-Phase Acceptance Criteria

- [x] Dedicated branch `phase-09-auth-ui-design` branched cleanly from `main` (`9e74df8e22f59f4ddc6e868ef729bc984e1bbe37`).
- [x] Locked UI reference verified unchanged (SHA-256 `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`).
- [x] All 7 design documents created under `docs/phase-09-auth-access/`.
- [x] Isolated clickable prototype implements all 15 required screens with working synthetic interactions and `DEMO / DESIGN ONLY` banner.
- [x] Zero production source files, migrations, databases, or Phase 03–08 branches modified.
