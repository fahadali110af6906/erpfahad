# PHASE 10 — IMPLEMENTATION SEQUENCE
## Safe, Independently Testable Subphases (Proposal Only)

> **Status:** DESIGN COMPLETE — **NOT AUTHORIZED TO IMPLEMENT YET**  
> **Prerequisite (Proposed):** Separate **Phase 09.5** Backup & Restore UI task before starting Phase 10.1 (pending Owner review).

When the owner explicitly authorizes Phase 10 implementation, execute on a new branch `phase-10-customer-sales` created off `main` (`5a7668049a974dd541458e6199dc352b201c6838`) in **6 small, independently verified subphases**:

| Subphase | Scope | Dependencies | Likely Files Touched / Added | DB Impact | Key Risks & Tests |
|---|---|---|---|---|---|
| **10.1** | **Migration v7, Shared Schemas & RBAC Keys** | None | `db.ts` (add v7 + update `rebuildsStockTx` line 1813), `shared/customers.ts`, `shared/salesInvoices.ts`, `shared/auth.ts`, `permissionService.ts` | Migration v7 (rebuild `stock_transactions` + 8 new tables + triggers) | Risk: FK recovery on v7 rebuild. Tests: `migration-v7.test.ts` + all 84 existing tests. |
| **10.2** | **Customer Master & Opening Balances** | 10.1 | `customerRepository.ts`, `customerService.ts`, `customerLedgerRepository.ts` (opening entry helper), IPCs `customer:*`, `customerStore.ts`, `components/customers/*` (List, Form, Details, Summary) | Uses `customers`, `customer_opening_balances`, `customer_ledger_entries` | Risk: duplicate/mutable `customer_code`. Tests: `customer-master.test.ts`, `customer-auth-rbac.test.ts`. |
| **10.3** | **Customer Ledger, Statements & Reconciliation** | 10.2 | `customerLedgerService.ts`, `customerPdfService.ts`, IPCs `customer-ledger:*`, Ledger & Statement UI tabs | Read-only + `reconcileCustomerLedger()` | Risk: float math drift or ledger mutation. Tests: `customer-ledger-reconciliation.test.ts`, `customer-pdf.test.ts`. |
| **10.4** | **Sales Invoice Draft Workflow** | 10.2 | `salesInvoiceRepository.ts` (draft/edit/cancel), `salesInvoiceService.ts`, IPCs `sales:invoice-list/get/save-draft/cancel-draft`, `salesInvoiceStore.ts`, Draft Editor & Preview UI | Uses `sales_invoices`, `sales_invoice_lines`, `sales_invoice_line_size_quantities` | Risk: draft accidentally affecting stock/ledger, loose-pair lines. Tests: `sales-invoice-draft.test.ts`. |
| **10.5** | **Owner Approval, Atomic Posting & Reversal** | 10.3, 10.4 | `salesInvoiceRepository.ts` (approve/reverse tx), IPCs `sales:invoice-approval-queue/review/approve/reverse/export-pdf`, Approval Queue, Review & Reversal UI | Atomic `stock_transactions` + `stock_balances` + `customer_ledger_entries` + `auth_audit_logs` | Risk: partial commit, double approval, concurrent race. Tests: `sales-invoice-approval-atomic.test.ts`, `sales-invoice-concurrency-reversal.test.ts`. |
| **10.6** | **Historical Import, Permissions Matrix UI & E2E** | 10.3, 10.5 | `customerImportRepository.ts`, `customerImportService.ts`, IPCs `customer-import:*`, 4-step Import Wizard UI, Permissions Matrix update, `phase10-e2e.cjs` | Uses `customer_import_batches`, `customer_import_rows`, `customer_ledger_entries` | Risk: double counting, partial import, non-idempotency. Tests: `customer-historical-import.test.ts`, full Electron 45 E2E. |

### Gate Between Every Subphase
1. `npm.cmd run test` — 100% pass (new tests + all regressions).
2. `npm.cmd run typecheck` — 0 errors.
3. `npm.cmd run build` — clean build.
4. Commit atomically on `phase-10-customer-sales`.
