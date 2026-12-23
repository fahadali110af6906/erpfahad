# PHASE 10 — BUSINESS RULES
## Fixed Domain & Operational Rules

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED

All rules below are **mandatory and non-negotiable** for Phase 10 implementation.

---

## 1. Customer Master Rules

| Rule ID | Rule Statement | Enforcement Layer |
|---|---|---|
| **BR-C01** | Supported customer types are `wholesaler`, `retailer`, and `other`. | Zod schema + SQLite `CHECK` |
| **BR-C02** | Every customer has a unique, case-insensitive `customer_code` (proposed default format `CUS-0001`, pending final Owner review). **Code is immutable after creation** (mirroring immutable username and stable entity identity). | DB `UNIQUE COLLATE NOCASE` + trigger + repo |
| **BR-C03** | Required identity fields: `customer_code`, `name`, `phone`, `customer_type`. Optional fields: `contact_person`, `city`, `address`, `notes`. | Zod schema + SQLite `NOT NULL` |
| **BR-C04** | Every customer has a persistent integer `id`. All invoices, ledger entries, and imports link via `customer_id` (`ON DELETE RESTRICT`). | Foreign key constraints |
| **BR-C05** | Customers can **never be hard-deleted** once referenced by any transaction (and UI exposes only **Deactivate / Reactivate**). Deactivating a customer preserves 100% of historical invoices and ledger entries. | No DELETE IPC + `ON DELETE RESTRICT` |
| **BR-C06** | An inactive customer **cannot** receive new draft invoices or newly approved invoices, except reversing an existing historical/posted invoice for accounting correction. | Service & repository validation |
| **BR-C07** | **No fixed credit limit.** Do NOT create a hard credit cap, auto-block, or hidden warning-based block for high outstanding balances. Display current outstanding balance and projected balance after invoice clearly so the Owner exercises discretion. | UI + Service contract |

---

## 2. Strict Packing & Sales Line Rules

| Rule ID | Rule Statement | Enforcement Layer |
|---|---|---|
| **BR-P01** | Normal sales support **ONLY** complete `6-pair` packets (1 pair each of sizes 36–41) and complete `12-pair` items (2 pairs each of sizes 36–41). | `expandPacketsToSizes()` in `src/shared/inventory.ts` + Zod `.strict()` + SQLite `CHECK` |
| **BR-P02** | No loose-pair sales, no 1-pair packing, no 2-pair packing, and no arbitrary size-wise overrides on sales invoice lines. | Zod `.strict()` rejects size keys |
| **BR-P03** | Every invoice line records: `design_id`, `color_id`, `packing_type` (`6-pair` \| `12-pair`), `packet_count` (positive integer), `total_pairs` (`packet_count * 6` or `* 12`), `catalog_rate_paisa` (snapshot of catalog price at draft time), `unit_rate_paisa` (actual applied per-pair rate), `line_gross_paisa`, `line_discount_paisa`, `line_net_paisa`. | Table schema + `CHECK` constraints |
| **BR-P04** | A design/color/packing combination must exist, be **active**, and have that packing type **enabled** in `packing_configurations` before approval. | Approval transaction revalidation |
| **BR-P05** | Multiple lines for the same `(design_id, color_id, packing_type)` on one invoice are aggregated when validating available stock across sizes 36–41 at the invoice's `location_id`. | Atomic approval stock check |

---

## 3. Pricing & Discount Rules

| Rule ID | Rule Statement | Enforcement Layer |
|---|---|---|
| **BR-D01** | Catalog wholesale rate (`product_pricing.per_pair_price`, `REAL`) is converted to integer paisa via the existing repo helper `realPkrToPaisaStrict()` (`src/shared/factoryLedger.ts`). Values with more than 2 decimal places (`Math.abs(scaled - rounded) > 1e-6`), `<= 0`, non-finite, or outside `Number.isSafeInteger` are **rejected**. Never silently modify `product_pricing`. | Draft builder + immutable catalog snapshot |
| **BR-D02** | Discretionary per-pair rate override and discount entry are enabled by default for Owner AND new Salesman accounts via `sales.discount.apply` (Owner may revoke). No arbitrary discount cap is imposed unless an approved business rule later requires one. `catalog_rate_paisa` is always preserved alongside `unit_rate_paisa` for variance audit, and discount amount + reason are always visible on draft and Owner Approval Review. Only Owner can approve the invoice. | Main-process permission check |
| **BR-D03** | Line discount (`line_discount_paisa`) must satisfy `0 <= line_discount_paisa <= line_gross_paisa`. Invoice-level discount (`invoice_discount_paisa`) must satisfy `0 <= invoice_discount_paisa <= subtotal_after_line_discounts_paisa`. | Zod + SQLite `CHECK` |
| **BR-D04** | Final net invoice payable (`net_total_paisa`) must be `>= 0`. If `net_total_paisa === 0`, approval is blocked unless Owner explicitly intends zero-value correction (Phase 10 requires `net_total_paisa > 0` for normal sales invoices). | Approval validation |
| **BR-D05** | Every discount and rate variance (`unit_rate_paisa !== catalog_rate_paisa`) is displayed on the Owner Approval Review screen, printed invoice, and recorded in `auth_audit_logs`. | UI + PDF + Audit |

---

## 4. Sales Invoice Lifecycle & Workflow Rules

| Status | Mutable? | Stock Effect | Ledger Effect | Who Can Set |
|---|---|---|---|---|
| `draft` | Editable by creator (if `sales.invoice.draft.edit`) or Owner | **NONE** | **NONE** | Salesman (`sales.invoice.draft.create`) / Owner |
| `rejected` | **Immutable** (history preserved forever; never deleted) | **NONE** | **NONE** | **Owner ONLY** (`sales.invoice.approve`) — mandatory rejection reason (min 5 chars), retains `rejected_by_*`, `rejected_at`, `rejection_reason`. Cannot be approved directly; resubmission creates a new traceable `DRF-*` linked via `revised_from_invoice_id`. |
| `cancelled_draft` | Immutable | **NONE** | **NONE** | Creator (own draft with `sales.invoice.draft.edit`) / Owner |
| `approved` | **Immutable** (never edited/deleted) | **Deducts** complete packets from `stock_balances` via `stock_transactions` (`sales_invoice_outward`) | **Posts** debit entry to `customer_ledger_entries` | **Owner ONLY** (`sales.invoice.approve`) |
| `reversed` | **Immutable** (terminal state) | **ONLY `pre_handover` allowed:** restores exact stock to original `location_id` via `sales_invoice_reversal` after Owner verifies all goods never left. **Post-handover reversal is BLOCKED in Phase 10.** | **Posts** exact opposite credit reversal entry to `customer_ledger_entries` | **Owner ONLY** (`sales.invoice.reverse`) |

| Rule ID | Rule Statement |
|---|---|
| **BR-I01** | An unapproved draft invoice **must never** reduce stock, create customer ledger entries, change customer outstanding balance, or create an irreversible financial record. |
| **BR-I02** | **Salesman can NEVER approve, post, or reverse an invoice**, even via direct IPC or service invocation. |
| **BR-I03** | **Atomic Approval Guarantee:** Status check, authorization check, active customer/design/color/packing check, stock check, rate/discount check, stock deduction, immutable customer ledger posting, status update to `approved`, and audit event ALL execute inside one `db.transaction(...).immediate()`. Any failure rolls back everything. |
| **BR-I04** | **Duplicate & Concurrent Approval Prevention:** Approval checks `status === 'draft'` inside the immediate write transaction, enforces `UNIQUE(invoice_id)` on `customer_ledger_entries` for `entry_type = 'sales_invoice'`, and uses an `idempotency_key` (`sales_inv_approve:<invoice_id>`). |
| **BR-I05** | **Approved Invoice Reversal & Handover Lock (Phase 10):** Posted invoices cannot be edited or deleted. Ordinary reversal is permitted **ONLY BEFORE physical handover** (`reversal_mode = 'pre_handover'`), requiring Owner confirmation that ALL goods remain physically present at the original `location_id` plus mandatory reason (min 5 chars). It atomically restores stock and posts a reversing ledger credit. **After physical handover, ordinary invoice reversal is BLOCKED in Phase 10** (no `post_handover_financial_only` reversal, no fake customer return or credit note). Customer returns/credit notes after delivery require a separately authorized future workflow (Phase 13). Repeated reversal is permanently impossible. |
| **BR-I06** | Invoices cannot be approved with `invoice_date` in an invalid format; dates are ISO `YYYY-MM-DD`. **Proposed default numbering (pending final Owner review):** Drafts use internal `draft_no` (`DRF-000001`) and never consume official numbers. Official `invoice_no` (`SINV-000001`) is assigned **ONLY** when Owner approves the draft. |

---

## 5. Customer Ledger Rules

| Rule ID | Rule Statement |
|---|---|
| **BR-L01** | Strictly **separate** from the Phase 08 Unified Factory Ledger. Never cross-link `customer_ledger_entries` into `factory_ledger_entries`. |
| **BR-L02** | All monetary values are stored as **INTEGER paisa** (`1 PKR = 100 paisa`). Zero floating-point arithmetic in ledger math. |
| **BR-L03** | **Receivable Sign Convention:** `debit_paisa` increases what the customer owes; `credit_paisa` decreases what the customer owes. `Running Receivable = Σ(debit_paisa) - Σ(credit_paisa)`. Displayed with Urdu/English labels: **DR — قابلِ وصول رقم (Customer owes the business)** and **CR — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)**. |
| **BR-L04** | Every row in `customer_ledger_entries` is **append-only / immutable**, protected by SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers that `RAISE(ABORT, ...)`. |
| **BR-L05** | Phase 10 does **not** create fake receipt rows. Future Phase 11 (`customer_receipt`, `sales_return`, `claim_credit`) will append rows using the reserved schema extensibility without altering Phase 10 tables. |

---

## 6. Historical Customer Account Import Rules

| Rule ID | Rule Statement |
|---|---|
| **BR-H01** | Supports **THREE** explicit modes: (1) `opening_balance` only, (2) `historical_detail` only, and (3) **`combined`** (Opening Balance as of `opening_balance_effective_date` + Historical Transactions occurring strictly in `[historical_start_date, historical_cutoff_date)`). A single customer **may** have both a pre-history opening balance AND detailed historical transactions after that date. |
| **BR-H02** | **Model B (Start-Boundary Snapshot) & Deterministic Ordering:** `opening_balance_effective_date` equals `historical_start_date` in `combined` mode (or `cutoff_date` in `opening_balance` mode). Opening snapshot (`origin_kind = 'opening'`, priority `0`) is logically applied **before** any transaction on that same date (`historical` priority `1`, `system` priority `2`), ordered deterministically by `(entry_date ASC, origin_priority ASC, id ASC)`. Historical rows must satisfy `historical_start_date <= entry_date < cutoff_date`; live ERP invoices must satisfy `invoice_date >= cutoff_date`. |
| **BR-H03** | Every imported batch goes through **Staging → Validation → Reconciliation → Owner Approval → Atomic Post**. Nothing enters `customer_ledger_entries` before Owner approval. |
| **BR-H04** | Every imported row carries a deterministic `idempotency_key` (`hist_cust_import:<customer_id>:<external_ref>:<entry_date>:<direction>:<amount_paisa>`). Re-importing the same file skips already-posted rows without creating duplicates. |
| **BR-H05** | Unmatched customer codes, ambiguous dates, invalid amounts, or reconciliation variances are **reported for review — never silently discarded or auto-balanced**. |
| **BR-H06** | Historical customer import **never modifies** `stock_balances`, `stock_transactions`, or any Phase 08 `factory_*` tables. |
