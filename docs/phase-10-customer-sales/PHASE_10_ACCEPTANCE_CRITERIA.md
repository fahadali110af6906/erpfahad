# PHASE 10 — ACCEPTANCE CRITERIA
## Definition of Done for Future Phase 10 Implementation

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED

Phase 10 implementation may only be considered complete and merge-ready when **every criterion below** passes with verified evidence:

---

## 1. Architecture & Non-Regression
- [ ] Migrations v1–v6 remain untouched; Migration v7 applies cleanly to both empty DBs and populated v6 DBs.
- [ ] `PRAGMA integrity_check` returns `ok` and `PRAGMA foreign_key_check` returns zero rows after v7 migration and rollback tests.
- [ ] All **84/84** pre-existing Phase 03–09 Vitest tests pass without modification or skipping.
- [ ] Zero modifications to Phase 08 Unified Factory Ledger logic or tables.
- [ ] Locked UI reference image SHA-256 remains `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`.
- [ ] Exactly **12 horizontal ribbon tiles** remain; no vertical sidebar introduced.

## 2. Customer Master
- [ ] Supports `wholesaler`, `retailer`, and `other` types with unique, immutable `customer_code`.
- [ ] Deactivating a customer preserves 100% of historical invoices and ledger entries and blocks new drafts/approvals.
- [ ] **No fixed credit limit** blocks any customer invoice. Current and projected balances display clearly.

## 3. Sales Invoices & Atomic Posting
- [ ] Normal sales strictly enforce complete `6-pair` and `12-pair` packets (sizes 36–41 only); loose-pair keys are rejected.
- [ ] Unapproved `draft` invoices produce **zero** stock deduction and **zero** ledger entries.
- [ ] Discounts and rate overrides preserve `catalog_rate_paisa`, are visible on Approval Review & PDF, and write audit events.
- [ ] Salesman **cannot** approve or reverse invoices via UI, IPC, or direct service calls.
- [ ] Owner approval executes status check, authorization check, active checks, stock check, stock deduction, ledger debit, status update, and audit event inside **one atomic SQLite IMMEDIATE transaction**.
- [ ] Fault injection rolls back 100% of the approval transaction; duplicate/concurrent approval is safely prevented.
- [ ] Approved invoices are immutable; Owner reversal is permitted **ONLY `pre_handover`** (restores stock to original `location_id` + credit reversal after physical verification). Post-handover financial-only reversal is **blocked** at UI, service, and SQLite `CHECK` layers.
- [ ] New Salesman accounts receive explicit default grants including `sales.discount.apply` (visible, auditable, revocable by Owner); Owner approval remains mandatory for every invoice.
- [ ] Rejected drafts are **never deleted**; status becomes `rejected` retaining all lines, `rejected_by_*`, `rejected_at`, and `rejection_reason`, with zero `SINV-*`, zero stock impact, zero ledger impact, direct approval blocked, and traceable resubmission via `revised_from_invoice_id`.
- [ ] Customer balance displays clear Urdu/English labels: **DR — قابلِ وصول رقم (Customer owes the business)** and **CR — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)**.
- [ ] Standalone mock-data clickable HTML prototype under `docs/phase-10-customer-sales/prototype/` (`index.html`, `styles.css`, `app.js`) is created and verified (12 ribbon tiles, zero external API/DB dependencies, Urdu RTL / English LTR toggle, all 6 clickable workflows A–F) and awaiting Owner review before implementation begins.

## 4. Customer Ledger & Historical Import
- [ ] `customer_ledger_entries` is the **single authoritative financial source** (append-only, UPDATE/DELETE blocked by DB triggers, integer paisa exclusively). `customer_opening_balances` links 1:1 via `ledger_entry_id NOT NULL UNIQUE` and is never summed separately.
- [ ] Running balance, date-range filtering, printed/exported PDF invoice, and PDF statement all match integer-paisa calculations via `realPkrToPaisaStrict()`.
- [ ] `reconcileCustomerLedger()` passes on clean data and catches injected corruption (including opening metadata-vs-ledger mismatch and reversal stock-mode mismatch).
- [ ] Historical import supports ALL 3 modes (`opening_balance`, `historical_detail`, and **`combined`**) with non-overlapping date bounds, **cross-batch idempotent re-import**, explicit Owner approval, zero silent auto-balancing, and zero stock/factory-ledger side effects.

## 5. Quality & E2E Verification
- [ ] `npm.cmd run test`: 100% pass (0 failed, 0 skipped).
- [ ] `npm.cmd run typecheck`: exit 0, 0 errors.
- [ ] `npm.cmd run build`: clean production build.
- [ ] Electron 45 E2E passes all flows at `1366×768` and `1920×1080` with 0 JS errors and 0 horizontal overflow.
