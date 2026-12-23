# PHASE 10 — IPC AND RBAC DESIGN
## Permissions, Channels, Validation & Defense-in-Depth

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED  
> **Zero Weakening Guarantee:** Existing Phase 09 permissions (including non-delegable `stock.transfer.create`, default-deny `factory.view` / `purchase.view`, and all 29 Owner-only `factory_ledger.*` permissions) remain completely unchanged.

---

## 1. Proposed Phase 10 Permission Keys (`src/shared/auth.ts`)

### Three-Tier Permission Model (Proposed Owner Defaults — Pending Final Review)
> **Note:** The default grants below are **proposed Owner defaults pending final Owner review**, not yet approved production configuration.

1. **Unknown / unrecognized permissions:** Always default **DENY** (fail-closed in `permissionService.ts`).
2. **New Salesman role proposed default grants** (revocable by Owner in Permissions Matrix):
   - `customer.view`
   - `sales.invoice.view`
   - `sales.invoice.draft.create`
   - `sales.invoice.draft.edit` *(own unapproved drafts only)*
   - `sales.discount.apply` *(discretionary discount/rate override visible & auditable; Owner approval still mandatory)*
   - **Location scope default:** **`SHOP` (*Main Shop*) only.** `WAREHOUSE` access is NOT granted by default; Owner may explicitly authorize additional locations.
3. **Salesman default-DENY (Owner-only by default; Owner may optionally delegate where listed):**
   - `customer.create`
   - `customer.edit`
   - `customer_ledger.view`
4. **Strictly Owner-only, non-delegable:**
   - `customer.status_change`, `customer.opening_balance.manage`, `sales.invoice.approve`, `sales.invoice.reverse`, `customer_ledger.reconcile`, `customer_import.manage`.

### Delegable Permission Keys (Grantable/Revocable by Owner)
| Permission Key | Default for New Salesman | Purpose |
|---|---|---|
| `customer.view` | **ALLOW** *(explicit default grant)* | View customer list, details, and account summary |
| `sales.invoice.view` | **ALLOW** *(explicit default grant)* | View sales invoices list & details |
| `sales.invoice.draft.create` | **ALLOW** *(explicit default grant)* | Create draft sales invoices |
| `sales.invoice.draft.edit` | **ALLOW** *(own drafts only)* | Edit own unapproved draft invoices |
| `sales.discount.apply` | **ALLOW** *(explicit default grant; revocable)* | Apply discretionary discount or rate override on draft invoices (always audited; Owner approves) |
| `customer.create` | **DENY** *(Owner-only by default)* | Create new customer records (without opening balance unless Owner) |
| `customer.edit` | **DENY** *(Owner-only by default)* | Edit customer contact/address fields (never `customer_code` or status) |
| `customer_ledger.view` | **DENY** *(Owner-only by default)* | View customer ledger & statement |

### Strictly Owner-Only, Non-Delegable Permission Keys
| Permission Key | Owner-Only Reason |
|---|---|
| `customer.status_change` | Activating/deactivating customer accounts |
| `customer.opening_balance.manage` | Setting or reversing opening balances |
| `sales.invoice.approve` | Approving/posting draft invoices (stock deduction + ledger debit) |
| `sales.invoice.reverse` | Reversing posted invoices (stock restore + ledger credit) |
| `customer_ledger.reconcile` | Running ledger reconciliation diagnostics |
| `customer_import.manage` | Uploading, mapping, validating, approving, and committing historical imports |

---

## 2. Screen-to-Permission Matrix

| Screen | Required Permission | Salesman (if delegated) | Owner |
|---|---|---|---|
| Customer List / Details / Account Summary | `customer.view` | Allowed | Allowed |
| Add Customer | `customer.create` | Allowed (no opening bal) | Allowed |
| Edit Customer | `customer.edit` | Allowed (no status toggle) | Allowed |
| Deactivate / Reactivate Customer | `customer.status_change` | **Denied** | Allowed |
| Customer Ledger / Statement | `customer_ledger.view` | Allowed | Allowed |
| Create Draft Sales Invoice | `sales.invoice.draft.create` | Allowed | Allowed |
| Edit / Cancel Own Draft Invoice | `sales.invoice.draft.edit` | Allowed (own draft only) | Allowed |
| Apply Discount / Rate Override | `sales.discount.apply` | Allowed (audited) | Allowed |
| Owner Approval Queue | `sales.invoice.approve` | **Denied** | Allowed |
| Approve & Post Invoice | `sales.invoice.approve` | **Denied** | Allowed |
| Reverse Approved Invoice | `sales.invoice.reverse` | **Denied** | Allowed |
| Historical Import Wizard (All Steps) | `customer_import.manage` | **Denied** | Allowed |

---

## 3. Proposed IPC Endpoint Inventory (24 New Channels)

Total app IPC channels after Phase 10: `84 (existing) + 24 (new) = 108`.

| # | IPC Channel | Input (Zod) | Output | Auth Guard | Audit Event |
|---|---|---|---|---|---|
| 1 | `customer:list` | `CustomerFilterSchema` | `CustomerRecord[]` | `customer.view` | — |
| 2 | `customer:get` | `{ id }` | `CustomerDetailDto` | `customer.view` | — |
| 3 | `customer:create` | `CreateCustomerInputSchema` | `CustomerRecord` | `customer.create` (+ Owner if opening balance set) | `customer.created` |
| 4 | `customer:update` | `UpdateCustomerInputSchema` | `CustomerRecord` | `customer.edit` | `customer.updated` |
| 5 | `customer:set-status` | `{ id, status, reason }` | `CustomerRecord` | **Owner (`customer.status_change`)** | `customer.status_changed` |
| 6 | `customer-ledger:get` | `CustomerLedgerFilterSchema` | `CustomerStatementDto` | `customer_ledger.view` | — |
| 7 | `customer-ledger:summary` | `{ customerId }` | `CustomerBalanceSummary` | `customer.view` or `customer_ledger.view` | — |
| 8 | `customer-ledger:export-pdf` | `CustomerLedgerFilterSchema` | `{ saved, filePath? }` | `customer_ledger.view` | `customer_ledger.pdf_exported` |
| 9 | `customer-ledger:reconcile` | `{ customerId? }` | `CustomerReconciliationResult` | **Owner (`customer_ledger.reconcile`)** | `customer_ledger.reconciled` |
| 10 | `sales:invoice-list` | `SalesInvoiceFilterSchema` | `SalesInvoiceSummary[]` | `sales.invoice.view` | — |
| 11 | `sales:invoice-get` | `{ id }` | `SalesInvoiceDetailDto` | `sales.invoice.view` | — |
| 12 | `sales:invoice-save-draft` | `SaveSalesDraftInputSchema` | `SalesInvoiceDetailDto` | `sales.invoice.draft.create` / `.edit` (+ `sales.discount.apply` if discount/override) | `sales_invoice.draft_saved` |
| 13 | `sales:invoice-cancel-draft` | `{ id, reason }` | `SalesInvoiceDetailDto` | `sales.invoice.draft.edit` (own draft) or Owner | `sales_invoice.draft_cancelled` |
| 14 | `sales:invoice-approval-queue` | `{ search? }` | `ApprovalQueueRow[]` | **Owner (`sales.invoice.approve`)** | — |
| 15 | `sales:invoice-review` | `{ id }` | `ApprovalReviewDto` | **Owner (`sales.invoice.approve`)** | — |
| 16 | `sales:invoice-approve` | `{ id, idempotencyKey? }` | `SalesInvoiceDetailDto` | **Owner (`sales.invoice.approve`)** | `sales_invoice.approved` |
| 16b | `sales:invoice-reject-draft` | `{ id, reason }` | `SalesInvoiceDetailDto` | **Owner (`sales.invoice.approve`)** — sets `status='rejected'`, retains draft & lines forever, no `SINV` consumed | `sales_invoice.draft_rejected` |
| 16c | `sales:invoice-revise-rejected` | `{ rejectedInvoiceId }` | `SalesInvoiceDetailDto` | `sales.invoice.draft.create` — creates new `DRF-*` referencing `revised_from_invoice_id`; original rejected record untouched | `sales_invoice.draft_saved` |
| 17 | `sales:invoice-reverse` | `{ id, physicalGoodsVerified: true, notHandedOverConfirmed: true, reason }` | `SalesInvoiceDetailDto` | **Owner (`sales.invoice.reverse`)** — rejects any post-handover request | `sales_invoice.reversed` (or `sales_invoice.reversal_blocked` on denial) |
| 18 | `sales:invoice-export-pdf` | `{ id }` | `{ saved, filePath? }` | `sales.invoice.view` | `sales_invoice.pdf_exported` |
| 19 | `customer-import:select-file` | `{ importMode }` | `{ filename, sha256, headers, previewRows }` | **Owner (`customer_import.manage`)** | — |
| 20 | `customer-import:stage` | `StageImportInputSchema` | `ImportBatchSummary` | **Owner (`customer_import.manage`)** | `customer_import.staged` |
| 21 | `customer-import:validate` | `{ batchId }` | `ImportValidationResult` | **Owner (`customer_import.manage`)** | — |
| 22 | `customer-import:reconcile` | `{ batchId }` | `ImportReconciliationResult` | **Owner (`customer_import.manage`)** | — |
| 23 | `customer-import:commit` | `{ batchId }` | `ImportCompletionReport` | **Owner (`customer_import.manage`)** | `customer_import.committed` |
| 24 | `customer-import:reject` | `{ batchId, reason }` | `ImportBatchSummary` | **Owner (`customer_import.manage`)** | `customer_import.rejected` |

---

## 4. Enforcement Rule

Every IPC handler delegates to a main-process **service function** which independently executes `verifyActiveInDatabase()` + `requireOwnerRole()` / `requirePermission(...)`. Direct invocation of repository or service functions without an authenticated, authorized session fails closed. Renderer-supplied `userId`, `userRole`, or permission flags are **ignored**.
