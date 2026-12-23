# PHASE 10 — TECHNICAL ARCHITECTURE
## Services, Repositories, Transactions & PDF Infrastructure

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED

---

## 1. Layering Architecture (Matching Existing Repo Conventions)

```
Renderer (Vue 3 + Pinia)
  ├── stores/customerStore.ts          (typed IPC state, fail-closed errors)
  ├── stores/salesInvoiceStore.ts      (typed IPC state, draft & approval queue)
  ├── components/customers/*           (List, Form, Details, Ledger, Statement, Import Wizard)
  └── components/sales/*               (Invoice List, Draft Editor, Approval Queue, Review, Reversal)
         │
         ▼ (contextBridge typed API — src/preload/index.ts & index.d.ts)
Electron Main Process (src/main/)
  ├── index.ts                         (Zod validation + IPC registration + auth gate)
  ├── services/
  │   ├── customerService.ts           (RBAC gate + orchestration + audit)
  │   ├── salesInvoiceService.ts       (RBAC gate + draft/approval/reversal orchestration)
  │   ├── customerLedgerService.ts     (RBAC gate + statement & reconciliation)
  │   ├── customerImportService.ts     (CSV/JSON parse, SHA-256, staging, mapping, validation, commit)
  │   └── customerPdfService.ts        (Hidden sandboxed BrowserWindow PDF export — invoice & statement)
  └── database/
      ├── customerRepository.ts        (customers + customer_opening_balances CRUD)
      ├── salesInvoiceRepository.ts    (sales_invoices + lines + size expansion + atomic approval/reversal)
      ├── customerLedgerRepository.ts  (append-only ledger + running balance + reconcileCustomerLedger())
      └── customerImportRepository.ts  (staging batches, rows, idempotent commit)
         │
         ▼ (Shared schemas & pure math — src/shared/)
Shared (src/shared/)
  ├── customers.ts                     (Zod schemas, customer types, ledger/statement/import types)
  ├── salesInvoices.ts                 (Zod schemas, strict packing line math, invoice DTOs)
  └── auth.ts                          (Add Phase 10 permission keys — zero weakening of Phase 09 keys)
```

---

## 2. Reused Infrastructure & Stock Location Model

| Existing Component | How Phase 10 Reuses It |
|---|---|
| `stock_locations` (`seedDefaultLocations()` in `src/main/database/db.ts` lines 1568–1576) | Existing seeded locations are `SHOP` (*Main Shop*, `shop`) and `WAREHOUSE` (*Main Warehouse*, `warehouse`). **Proposed Owner defaults (pending final review):** default access for Salesman is **`SHOP` only** (`WAREHOUSE` access is NOT granted by default; Owner may explicitly authorize additional locations through permission/configuration). Owner may select any active location on an invoice. Reversal (`pre_handover` ONLY) strictly restores stock to the invoice's **original `location_id`**. |
| `src/shared/inventory.ts` (`expandPacketsToSizes`) | Generates `sales_invoice_line_size_quantities` strictly from `packing_type` + `packet_count`. |
| `src/shared/factoryLedger.ts` (`realPkrToPaisaStrict`, `pkrInputToPaisaAllowZero`) | Reused verbatim for strict integer-paisa conversion of `product_pricing.per_pair_price` and discounts. |
| `src/main/database/stockRepository.ts` | Stock deduction and reversal helpers write directly to `stock_transactions`, `stock_transaction_lines`, and `stock_balances`. |
| `src/main/services/authSession.ts` | Every protected service calls `requireOwnerRole()` or `requirePermission(...)` after `verifyActiveInDatabase()`. |
| `src/main/database/auditRepository.ts` | `appendAuditEvent(db, ...)` runs **inside** the same SQLite transaction as the business mutation so state and audit commit/roll back atomically. |
| `src/main/services/factoryLedgerPdf.ts` pattern | `customerPdfService.ts` uses an identical hidden `BrowserWindow` with `sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false` and HTML-escaped templates. |

---

## 3. Atomic Invoice Approval Sequence Diagram

```mermaid
sequenceDiagram
  actor Owner
  participant UI as Renderer (Approval Review)
  participant IPC as Main IPC (sales:invoice-approve)
  participant SVC as salesInvoiceService
  participant DB as SQLite IMMEDIATE Transaction
  participant STK as stock_balances & stock_transactions
  participant LED as customer_ledger_entries
  participant AUD as auth_audit_logs

  Owner->>UI: Click "Approve & Post Invoice"
  UI->>IPC: invoke('sales:invoice-approve', { invoiceId })
  IPC->>SVC: approveSalesInvoice({ invoiceId })
  SVC->>SVC: requireOwnerRole() + verifyActiveInDatabase()
  SVC->>DB: BEGIN IMMEDIATE
  DB->>DB: Load invoice & verify status === 'draft'
  DB->>DB: Verify customer is 'active'
  DB->>DB: Revalidate design/color/packing active & enabled
  DB->>DB: Aggregate total required pairs by (design, color, size 36..41)
  DB->>STK: Verify stock_balances >= required for EVERY size
  alt Insufficient stock or invalid state
    DB-->>SVC: THROW → ROLLBACK
    SVC-->>UI: Safe error with per-size shortfall details
  else Valid
    DB->>DB: Revalidate rates, discounts & net_total_paisa > 0
    DB->>DB: Assign official invoice_no (proposed default SINV-000001; drafts use DRF-*)
    DB->>STK: Insert stock_transactions ('sales_invoice_outward') + lines + decrement stock_balances
    DB->>LED: Insert immutable debit entry (idempotency_key = sales_inv_approve:<id>)
    DB->>DB: Update sales_invoices status='approved', approved_by, stock_transaction_id, ledger_entry_id
    DB->>AUD: appendAuditEvent('sales_invoice.approved', outcome='success')
    DB-->>SVC: COMMIT
    SVC-->>UI: Approved Invoice DTO + Ledger Entry No
  end
```

---

## 4. Transactional Boundaries Summary

| Operation | Transaction Mode | Atomic Writes Included |
|---|---|---|
| `createCustomer` | `tx.immediate()` | `customers` + optional `customer_opening_balances` + `customer_ledger_entries` (opening) + `auth_audit_logs` |
| `updateCustomer` / `setCustomerStatus` | `tx.immediate()` | `customers` + `auth_audit_logs` |
| `saveDraftInvoice` | `tx.immediate()` | `sales_invoices` + `sales_invoice_lines` + `sales_invoice_line_size_quantities` + `auth_audit_logs` |
| `cancelDraftInvoice` | `tx.immediate()` | `sales_invoices` (`draft → cancelled_draft`) + `auth_audit_logs` |
| `approveSalesInvoice` | `tx.immediate()` | Stock check + `stock_transactions` + `stock_transaction_lines` + `stock_balances` + `customer_ledger_entries` + `sales_invoices` + `auth_audit_logs` |
| `reverseSalesInvoice` | `tx.immediate()` | **Pre-handover ONLY:** rejects if `physicalGoodsVerified !== true` or `notHandedOverConfirmed !== true` (logs `sales_invoice.reversal_blocked` on denial). When valid: writes `stock_transactions` (reversal to original `location_id`) + `stock_transaction_lines` + `stock_balances` restore + `customer_ledger_entries` (credit reversal) + `sales_invoices` (`approved → reversed`, `reversal_mode = 'pre_handover'`, `stock_restored = 1`) + `auth_audit_logs` |
| `commitHistoricalImportBatch` | `tx.immediate()` | `customer_opening_balances` (if opening mode) + `customer_ledger_entries` (idempotent) + `customer_import_rows` (`posted`) + `customer_import_batches` (`approved_posted`) + `auth_audit_logs` |

*Zero partial commits are possible in any Phase 10 mutation.*

**Historical Ledger Ordering (Model B — Start-Boundary Snapshot):** All service/repository queries computing running balances (`customerLedgerRepository.ts`, `customerLedgerService.ts`, `customerPdfService.ts`, and `reconcileCustomerLedger()`) MUST sort deterministically by `ORDER BY entry_date ASC, CASE origin_kind WHEN 'opening' THEN 0 WHEN 'historical' THEN 1 WHEN 'system' THEN 2 END ASC, id ASC`.
