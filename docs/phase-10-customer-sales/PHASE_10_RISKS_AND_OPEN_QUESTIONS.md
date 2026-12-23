# PHASE 10 — RISKS AND OPEN QUESTIONS
## Technical Risks & Unresolved Owner Decisions

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED

---

## 1. Technical & Business Risks

| ID | Severity | Risk | Mitigation Built Into Blueprint |
|---|---|---|---|
| **R-01** | **High** | `stock_transactions` rebuild in Migration v7 fails mid-migration and leaves broken FKs | Add `migration.version === 7` to `rebuildsStockTx` in `src/main/database/db.ts` (line 1813), automatic pre-migration backup (`createDatabaseBackup`), `PRAGMA foreign_keys = OFF/ON`, `PRAGMA foreign_key_check`, full rollback test. |
| **R-02** | **High** | Double counting during historical customer import (opening balance + full detail overlap) | Three explicit modes (`opening_balance`, `historical_detail`, `combined`) with strict date window `[historical_start_date, cutoff_date)` + cross-batch unique `idempotency_key` + Owner reconciliation blocking non-zero variances. |
| **R-03** | **High** | Partial commit during invoice approval (stock deducted without ledger debit or vice versa) | Single `db.transaction(...).immediate()` wrapping stock, ledger, invoice status, and audit event; fault-injection rollback tests. |
| **R-04** | **High** | Salesman bypassing UI to approve an invoice or apply unauthorized discount | Main-process `requireOwnerRole()` / `requirePermission()` inside both IPC handlers and service functions; renderer role flags ignored. |
| **R-05** | **Medium** | Concurrent / double-click approval causing duplicate stock deduction | `status === 'draft'` check inside `BEGIN IMMEDIATE` + `UNIQUE(stock_transaction_id)` + `UNIQUE(ledger_entry_id)` + `idempotency_key` on `customer_ledger_entries`. |
| **R-06** | **Medium** | Multi-line same-SKU stock over-commitment on a single invoice | Aggregate required pairs across all invoice lines by `(design_id, color_id, location_id, size 36–41)` before checking `stock_balances`. |
| **R-07** | **Medium** | Conversion drift from `product_pricing.per_pair_price` (`REAL`) to `*_paisa` (`INTEGER`) | Reuse existing `realPkrToPaisaStrict()` & `pkrInputToPaisaAllowZero()` in `src/shared/factoryLedger.ts` (rejects >2 decimal places, non-finite, `<=0`, overflow), snapshotted into `catalog_rate_paisa` at draft creation. |
| **R-09** | **High** | Financial loss from reversing an invoice after physical handover (customer keeps goods AND gets credit) | `post_handover_financial_only` reversal **REMOVED**. Phase 10 permits ONLY `pre_handover` reversal (SQLite `CHECK` + service guard + Owner verification checkboxes + `sales_invoice.reversal_blocked` audit event). Post-handover returns wait for future Phase 13. |
| **R-10** | **Medium** | Accidental loss of audit history if rejected drafts are deleted | Rejecting a draft sets immutable status `rejected` (never deletes), retains lines + `rejected_by_*` + `rejected_at` + `rejection_reason`, consumes no `SINV-*`, blocks direct approval, and clones revisions via `revised_from_invoice_id`. |
| **R-08** | **Low** | Large CSV import blocking Electron main thread | Stream/chunk parse with row cap (e.g., max 10,000 rows per batch) and show clear progress indicator. |

---

## 2. Proposed Owner Defaults (Pending Final Owner Review — NOT Yet Approved)

| # | Item | Proposed Default (Pending Final Review) |
|---|---|---|
| **OQ-01** | **Salesman Default Grants** | `customer.view`, `sales.invoice.view`, `sales.invoice.draft.create`, `sales.invoice.draft.edit` *(own drafts only)*, `sales.discount.apply` = **ALLOW** (revocable by Owner). `customer.create`, `customer.edit`, `customer_ledger.view` = **DENY** by default. |
| **OQ-02** | **Invoice Numbering** | **`SINV-000001`** format. Official `invoice_no` is assigned **ONLY** when Owner approves the draft. Drafts use internal **`DRF-000001`** and do **not** consume official invoice numbers. |
| **OQ-03** | **Customer Code Format** | **`CUS-0001`** format. Permanently immutable after creation. |
| **OQ-04** | **Salesman Stock Location Access** | Default access is **`SHOP` (*Main Shop*) only**. `WAREHOUSE` access is NOT granted by default; Owner may explicitly authorize additional locations via permission/configuration. |
| **OQ-05** | **Backup & Restore UI** | Keep as a separate **proposed Phase 09.5 task** before Phase 10 implementation (not implemented in Phase 10 design or prototype). |
| **OQ-06** | **GitHub Default Branch** | Recommend updating `origin HEAD` from `phase-03-desktop-shell` to **`main`**. No GitHub settings changed in this task. |
