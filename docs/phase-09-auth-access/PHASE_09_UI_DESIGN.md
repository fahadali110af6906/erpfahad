# PHASE 09 — UI DESIGN SPECIFICATION
## Windows Desktop ERP Auth & Access Control Screens

**Locked UI Reference:** `C:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg`  
**Navigation Rule:** Top horizontal **12-tile ribbon bar** ONLY. **NO left vertical sidebar.** **NO 13th ribbon tile.**  
**Placement Decision:** User Management, Permissions Matrix, Security Settings, Audit Trail, and Change Own Password are placed inside the existing **`System Settings`** ribbon tile (`system-settings`), following the exact horizontal sub-tab hub pattern used by `StockInventoryHub.vue` and `FactoryPurchaseHub.vue`.

> Note on `demoData.ts`: The `system-settings` tile subtitle is `Config & Urdu RTL` and its phase note already designates it for *"full settings, roles, and Urdu translations."*

---

## 1. Visual Language (Inherited from `src/renderer/src/styles/main.css`)

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-titlebar` | `#fafbff` | Native-style title bar (30px height) |
| `--bg-menubar` | `#e9ebef` | Top menu bar (26px height) |
| `--bg-workspace` | `#ebeff2` | Main canvas & auth backdrop |
| `--bg-card` | `#ffffff` | Dialogs, panels, data tables |
| `--bg-statusbar` | `#f3f4f8` | Bottom desktop status bar |
| `--border-subtle` | `#dde3ea` | Card & row borders |
| `--border-strong` | `#c8d1dc` | Input & button borders |
| `--text-primary` | `#1f2937` | Headings, values, body copy |
| `--text-secondary` | `#526071` | Labels, metadata |
| `--text-muted` | `#6b7280` | Hints, timestamps |
| Primary Action Accent | `#3a6cdd` / `#28a4b0` | Login, Save, Confirm buttons |
| Owner Accent | `#ed5472` → `#e24675` | Owner badge & System Settings tile |
| Success / Active | `#20a168` | Active badges, valid checks |
| Warning / Lock | `#dc9c30` | Lockout, Must-Change-Password |
| Danger / Deactivate | `#ca4d2f` / `#e81123` | Failed auth, deactivate confirmations |
| Font Family | `'Segoe UI', system-ui, -apple-system, sans-serif` | Native Windows desktop feel |
| Radii | Cards `10px`, Buttons `7px`, Tiles `9px` | Matches locked shell |

Supported viewports: **1366×768** and **1920×1080** with **zero horizontal overflow**.

---

## 2. Pre-Shell vs. In-Shell Placement

```
Application Launch
  │
  ├── [No Owner in DB] ──► Screen 02: First-Time Owner Setup
  │                              │
  │                              ▼
  │                        Screen 03: Setup Complete & One-Time Recovery Code
  │                              │
  │                              ▼
  ├── [Owner Exists, No Session] ──► Screen 01: Login (also handles Screen 04 error/lock states)
  │                                        │
  │                       ┌────────────────┴────────────────┐
  │                       ▼                                 ▼
  │            Screen 05: ERP Shell (Owner)      Screen 06: ERP Shell (Salesman)
  │                       │                                 │
  │           [Inactivity Timeout / Manual Lock]            │
  │                       └────────► Screen 13: Screen Lock / Unlock
  │
  └── Inside Existing `System Settings` Ribbon Tile (Sub-Tab Hub):
        ├── Tab 1: Users (Screen 07 List, Screen 08 Create Salesman, Screen 09 Edit/Deactivate, Screen 11 Reset Password)
        ├── Tab 2: Permissions Matrix (Screen 10)
        ├── Tab 3: Security Settings (Screen 14)
        ├── Tab 4: Audit Trail (Screen 15)
        └── Tab 5: My Password (Screen 12 — accessible to BOTH Owner & Salesman)
```

Top Right Utility Bar Change (Minimal, Preserves Existing Layout):
- Existing user pill `Admin - AF Shoes (Owner)` dynamically displays the signed-in user's full name and role badge (`Owner` or `Salesman`).
- Two compact icon-buttons placed beside it in the existing utility row:
  - **Lock** (triggers Screen Lock immediately)
  - **Logout** (ends session and returns to Login)

---

## 3. Screen-by-Screen Specification (All 15 Prototype Screens)

### Screen 01 — Login Screen
- **Layout:** Centered Windows desktop card (max-width `440px`) inside the standard Title Bar + `#ebeff2` workspace backdrop + bottom Status Bar.
- **Elements:** AF Shoes logo/wordmark, subtle subtitle `Wholesale Ladies Footwear ERP — Offline Desktop`, Username input, Password input with Show/Hide toggle, `Sign In` button, inline error alert slot.
- **Omissions (Strict):** No "Remember Me", no "Forgot Password / Email Reset", no "Sign Up", no default credentials displayed.
- **Keyboard:** Focus starts on Username; `Enter` submits form.

### Screen 02 — First-Time Owner Setup
- **Layout:** Centered desktop setup card (max-width `520px`) with step indicator (`Step 1 of 2: Create Owner Account`).
- **Fields:** Full Display Name, Username (lowercase/alphanumeric rules), Password (with visibility toggle), Confirm Password (with visibility toggle).
- **Live Policy Checklist:** Minimum 10 characters, passwords match, username valid.
- **Info Banner:** Explains credentials are stored locally as salted cryptographic hashes (never plaintext) and only one Owner account can be created.
- **Action:** `Create Owner Account & Continue` (disabled until valid).

### Screen 03 — Setup Complete & One-Time Recovery Code
- **Layout:** Step 2 of 2 confirmation card (max-width `520px`).
- **Elements:** Success header, summary of created Owner account, highlighted monospaced **One-Time Recovery Code** box (e.g., `AFSH-XXXX-XXXX-XXXX` synthetic in prototype), `Copy Code` button, warning banner stating the code is shown **only once** and stored as a hash only.
- **Mandatory Checkbox:** "I have written down and stored this recovery code securely offline."
- **Action:** `Proceed to Sign In` (disabled until checkbox ticked).

### Screen 04 — Invalid Login & Locked Account States
- **State A (Invalid Credentials / Disabled Account):** Red inline banner: *"Invalid username or password. Please try again."* + neutral attempt guidance (*"Repeated failed attempts will temporarily lock the account."*). Does NOT confirm whether a username exists or is disabled (Decision B). True reason is logged internally in `auth_audit_logs`.
- **State B (Temporary Lockout):** Locked card banner with countdown indicator (e.g., *"Account temporarily locked due to 5 consecutive failed attempts. Try again in 15:00."*). Login inputs disabled while locked (fixed policy — Decision E).

### Screen 05 — Main ERP Shell Preview (Authenticated Owner)
- Preserves exact Title Bar, 12-item Menu Bar, **12 Horizontal Colorful Ribbon Tiles**, Brand & Quick Action Bar, Main Workspace, and Status Bar.
- Shows signed-in user pill `Owner` with Lock and Logout buttons.
- All 12 ribbon tiles active/navigable; Owner-only controls inside `System Settings` enabled.

### Screen 06 — Main ERP Shell Preview (Authenticated Salesman)
- Same exact 12-tile shell (tiles are NOT removed to preserve layout stability).
- Signed-in user pill shows `Salesman`.
- Modules/actions not granted to the Salesman appear clearly restricted with a lock badge and disabled state (tooltip: *"Requires Owner permission"*). Clicking a restricted module shows a clean desktop *Access Restricted* notice rather than leaking sensitive financial data.
- Emphasizes visually that UI hiding/disabling is UX only — real enforcement occurs in the Electron main process.

### Screen 07 — User Management List (`System Settings` -> `Users`)
- Summary KPI strip: Total Accounts, Active, Deactivated, Locked.
- Search + Status filter + `+ Create Salesman` primary button (Owner-only).
- Columns: Display Name, Username, Role Badge, Status Badge (`Active` / `Deactivated` / `Locked` / `Reset Pending`), Assigned Permissions summary, Last Login, Created Date, Actions (`Edit`, `Permissions`, `Reset Password`, `Deactivate` / `Reactivate`).
- Owner row: `Deactivate` and `Delete` actions are permanently disabled with tooltip *"Last active Owner cannot be deactivated."* No password or hash column ever exists.

### Screen 08 — Create Salesman Form (Modal / Sub-panel)
- Fields: Full Display Name, Username, Initial Temporary Password (min 10 chars, show/hide toggle), Confirm Password.
- Checkbox notice: *"User will be required to change this password at first login."* (checked & locked on).
- Quick permission preset selector: `Default Read-Only Salesman` (View Catalog, View Stock, View Dashboard Overview).
- Actions: `Cancel`, `Create Salesman`.

### Screen 09 — Edit User & Deactivate Confirmation
- **Edit Drawer/Modal:** Edit Display Name. Username and Role fields are read-only / immutable after account creation (Decision A).
- **Deactivate Confirmation Modal:** Explains consequences clearly: *"Deactivating this user immediately ends any active session and blocks sign-in. All historical orders and audit logs are preserved."* Requires explicit `Confirm Deactivate` click.

### Screen 10 — Permissions Matrix (`System Settings` -> `Permissions Matrix`)
- Salesman account selector dropdown at top.
- Grouped matrix table matching real ERP modules (`Product Catalog`, `Stock & Inventory`, `Factory Purchase`, `Unified Factory Ledger`, `Damaged Stock Exceptions`, `Reports`, `System & Security`).
- Action columns: `View`, `Create`, `Edit`, `Approve`, `Reverse`, `Delete` (`—` where action does not exist in module).
- Non-delegable Owner-only cells show a crisp lock icon + `Owner Only` badge and cannot be checked.
- Live summary panel updates immediately as checkboxes toggle: count of granted permissions + plain-English access summary.
- Buttons: `Reset to Safe Default`, `Save Permissions`.

### Screen 11 — Reset Salesman Password Dialog
- Shows target user's display name and username.
- Fields: New Temporary Password (min 10 chars, show/hide toggle), Confirm Temporary Password.
- Notice banner: *"The user's existing password cannot be viewed. After reset, they will be forced to set a new password on their next login."*
- Actions: `Cancel`, `Reset Password`.

### Screen 12 — Change Own Password (`System Settings` -> `My Password`)
- Accessible to both **Owner** and **Salesman** (also used for forced password change after reset).
- Fields: Current Password, New Password (min 10 chars), Confirm New Password (each with show/hide toggle).
- Live requirements checklist (≥10 chars, different from current, matches confirmation).
- Confirmation alert on success.

### Screen 13 — Screen Lock / Unlock
- Full-window blurred/muted desktop workspace overlay preserving the Title Bar & Status Bar.
- Displays AF Shoes logo, lock icon, currently locked user's full name & role badge, timestamp locked, Password field with show/hide toggle, `Unlock` button, and secondary `Sign Out / Switch User` button.
- Wrong password shows inline error and increments failed-attempt counter.

### Screen 14 — Security Settings (`System Settings` -> `Security Settings`, Owner-Only)
- Cards inside a 2-column desktop grid:
  1. **Session & Inactivity Lock:** Timeout selector (`5`, `10` [default], `15`, `30` minutes); read-only policy confirmation (*"No persistent Remember Me; sessions clear on app exit"*).
  2. **Login Protection:** Max consecutive failed attempts (`5`, read-only policy display), Temporary lockout duration (`15 min`).
  3. **Password Policy:** Minimum length (`10 chars`), hashing specification note (`Node.js crypto.scrypt + per-user random salt`).
  4. **Local Machine Security Notice:** Realistic offline desktop security reminder (Windows account lock, BitLocker/disk encryption, protected backups).

### Screen 15 — Audit Trail (`System Settings` -> `Audit Trail`, Owner-Only)
- Filter bar: Date From, Date To, User selector, Event Type selector, Outcome (`All` / `Success` / `Failure`), Search input, `Clear Filters`.
- Read-only notice banner: *"Append-only audit log. Records cannot be edited or deleted. Passwords, hashes, and recovery codes are never recorded."*
- Columns: Timestamp, User, Role, Event Type, Target, Outcome Badge (`Success` / `Failure`), Safe Details/Summary.
- Synthetic demo entries demonstrating all required event types.

---

## 4. Accessibility & Focus Rules

- Minimum contrast ratio 4.5:1 for all body text and badges.
- Visible `2px solid #3a6cdd` `:focus-visible` outline on inputs, buttons, checkboxes, and tabs.
- Logical tab order across forms and modals; `Esc` closes non-mandatory dialogs.
- Status badges always pair color with explicit text (never color alone).
- RTL compatibility: CSS uses logical properties (`padding-inline-start`, `inset-inline-start`, etc.) consistent with the existing ERP stylesheet.
