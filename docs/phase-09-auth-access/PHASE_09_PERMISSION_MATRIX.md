# PHASE 09 — PERMISSION MATRIX
## Owner vs. Salesman — Mapped to Real ERP Modules & IPC Handlers

Every permission below maps directly to **existing** ERP modules and IPC handlers found in `src/main/index.ts` as of commit `9e74df8e22f59f4ddc6e868ef729bc984e1bbe37`.  
`—` indicates the action does not exist in the module or is intentionally excluded.  
`🔒 OWNER ONLY` indicates **non-delegable** permissions that **cannot** be assigned to a Salesman in Phase 09.

---

## 1. Module-Level Permission Matrix

| Module / Sub-Module | Existing IPC / Operation | View | Create | Edit | Approve | Reverse | Delete | Default Salesman |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Dashboard (Operational)** | `DashboardView.vue` (non-financial KPIs) | Delegable | — | — | — | — | — | **ALLOW** (default) |
| **Product & Design Catalog** | `catalog:stats`, `catalog:list`, `catalog:get`, `catalog:colors` | Delegable | — | — | — | — | — | **ALLOW** (default) |
| **Product & Design Catalog (Write)** | `catalog:create`, `catalog:update`, `catalog:set-status`, `catalog:pick-image` | — | Delegable | Delegable | — | — | 🔒 OWNER ONLY | Deny (owner may grant Create/Edit) |
| **Stock Overview & Size Matrix** | `stock:locations`, `stock:overview`, `stock:matrix` | Delegable | — | — | — | — | — | **ALLOW** (default) |
| **Stock Ledger & Reconciliation** | `stock:ledger`, `stock:reconcile` | Delegable | — | — | — | — | — | Deny (optional View) |
| **Opening Stock** | `stock:opening-post` | — | 🔒 OWNER ONLY | — | — | — | — | NEVER |
| **Stock Adjustment** | `stock:adjustment-post` | — | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | — | — | NEVER |
| **Shop / Warehouse Transfer** | `stock:transfer-post` | — | 🔒 OWNER ONLY | — | — | — | — | NEVER |
| **Damaged / Wasted Stock Exceptions** | `damaged:list`, `damaged:create`, `damaged:reverse` | Delegable | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | Deny (optional View) |
| **Factory Master** | `factory:list`, `factory:create`, `factory:update`, `factory:set-status` | Delegable | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | — | 🔒 OWNER ONLY | Deny |
| **Factory Purchases (Drafts)** | `purchase:list`, `purchase:get`, `purchase:create-draft`, `purchase:update-draft` | Delegable | Delegable | Delegable | — | — | — | Deny |
| **Factory Purchases (Confirm & Inward)** | `purchase:confirm`, `purchase:receive-inward`, `purchase:list-batches` | Delegable | — | — | 🔒 OWNER ONLY | — | — | Deny |
| **Unified Factory Ledger (Read/Export)** | `factory-ledger:summary`, `statement`, `purchase-outstandings`, `advance-sources`, `opening-list`, `payments-list`, `cheques-list`, `adjustments-list`, `deductions-list`, `inward-links`, `reconcile`, `export-pdf`, `print` | 🔒 OWNER ONLY | — | — | — | — | — | NEVER |
| **Factory Opening Balances** | `factory-ledger:opening-set`, `opening-reverse` | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | NEVER |
| **Factory Payments & Cheques** | `factory-ledger:payment-create-draft`, `payment-create-split`, `payment-cancel-draft`, `payment-approve`, `payment-reverse`, `cheque-issue`, `cheque-transition` | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | NEVER |
| **Factory Advance Adjustments** | `factory-ledger:adjustment-post`, `adjustment-reverse` | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | NEVER |
| **Factory Deductions** | `factory-ledger:deduction-create-draft`, `deduction-cancel-draft`, `deduction-approve`, `deduction-reverse` | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | NEVER |
| **Inward Batch Reversal** | `factory-ledger:inward-reverse` | 🔒 OWNER ONLY | — | — | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | NEVER |
| **Database Backup & Restore** | `createDatabaseBackup`, `restoreDatabaseFromBackup` | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | 🔒 OWNER ONLY | 🔒 OWNER ONLY | NEVER |
| **User Management** | (Phase 09 future IPCs `users:*`) | 🔒 OWNER ONLY | 🔒 OWNER ONLY | 🔒 OWNER ONLY | — | — | 🔒 OWNER ONLY (Deactivate only) | NEVER |
| **Permissions Assignment** | (Phase 09 future IPC `users:set-permissions`) | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | — | — | — | NEVER |
| **Security Settings & Lockout Policy** | (Phase 09 future IPC `security:*`) | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | — | — | — | NEVER |
| **Owner Credential Recovery** | (Phase 09 future IPC `auth:recover-owner`) | 🔒 OWNER ONLY | — | 🔒 OWNER ONLY | — | — | — | NEVER |
| **Audit Trail** | (Phase 09 future IPC `audit:list`) | 🔒 OWNER ONLY | — | — | — | — | — | NEVER |
| **Own Password Change** | (Phase 09 future IPC `auth:change-own-password`) | — | — | Self Only | — | — | — | **ALLOW (own account only)** |
| **Own Session Lock / Logout** | (Phase 09 future IPCs `auth:lock`, `auth:unlock`, `auth:logout`) | — | — | Self Only | — | — | — | **ALLOW (own session only)** |

---

## 2. Canonical Permission Keys (Proposed for Production Phase 09)

### Safe Delegable Keys (Grantable to Salesman)
- `dashboard.view` *(default ON)*
- `catalog.view` *(default ON)*
- `catalog.create`
- `catalog.edit`
- `stock.view` *(default ON)*
- `stock.ledger.view`
- `damaged.view`
- `factory.view`
- `purchase.view`
- `purchase.draft.create`
- `purchase.draft.edit`

### Strict Non-Delegable Owner-Only Keys (Rejected if ever assigned to `salesman`)
- `users.manage`
- `permissions.manage`
- `security.manage`
- `audit.view`
- `auth.owner_recovery`
- `db.backup_restore`
- `catalog.status_change` (archive/delete equivalent)
- `stock.opening.post`
- `stock.adjustment.approve`
- `stock.transfer.create` *(approved Owner-only, Decision D)*
- `damaged.manage` (create & reverse exceptions)
- `factory.manage`
- `purchase.confirm`
- `purchase.inward.receive`
- `factory_ledger.view`
- `factory_ledger.opening.manage`
- `factory_ledger.payment.manage`
- `factory_ledger.payment.approve`
- `factory_ledger.adjustment.manage`
- `factory_ledger.deduction.manage`
- `factory_ledger.inward.reverse`

---

## 3. Non-Bypassable Business Invariants

1. **No Self-Escalation:** A Salesman cannot modify their own permissions, role, active status, or password reset flag.
2. **Owner-Only List Enforced in Main Process:** Even if someone manually inserts a row in `user_permissions` assigning a non-delegable key to a `salesman` user, the main-process guard **must reject** it (database CHECK trigger + runtime allowlist).
3. **Zero Implicit Access:** Absence of a permission key always means **DENY** (fail-closed).
4. **Draft vs. Post Separation:** Granting `purchase.draft.create` never grants `purchase.confirm` or `purchase.inward.receive`.
5. **Financial Isolation:** No combination of delegable operational permissions grants access to the Unified Factory Ledger, payments, cheques, deductions, opening balances, or reversals.
