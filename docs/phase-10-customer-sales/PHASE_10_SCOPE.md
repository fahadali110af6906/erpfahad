# PHASE 10 — SCOPE
## Customer Master, Sales Invoices & Customer Ledger

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED  
> **Baseline:** `main` @ `5a7668049a974dd541458e6199dc352b201c6838`  
> **Documentation Path:** `docs/phase-10-customer-sales/`  
> **Reference Stack:** Electron 45 · Vue 3 Composition API · TypeScript · Vite 8 / `electron-vite` · SQLite (`better-sqlite3`) · Zod 4 · Pinia · `electron-builder` / NSIS

---

## 1. Objective

Complete the **revenue and customer receivable side** of the Ladies Shoes Wholesale Desktop ERP by introducing:
1. **Customer Master** (wholesalers, retailers, and justified other customer types with persistent identity and opening balances).
2. **Sales Invoice Workflow** (Salesman/Owner draft entry, Owner-only atomic approval & posting, traceable reversal/correction).
3. **Strict Complete-Packet Sales Stock Deduction** (6-pair packets and 12-pair items only, reusing the existing `stock_balances` and `stock_transactions` architecture).
4. **Unified Customer Ledger & Statements** (integer paisa, append-only immutable ledger, date-range running balance, printable PDF statements, designed for clean integration with future receipt/return phases).
5. **Historical Customer Account Migration** (supporting BOTH Opening Balance import and Full Historical Transaction-Detail import with mathematically strict double-count prevention and idempotency).

---

## 2. In Scope

- **Customer Master**
  - Customer types: `wholesaler`, `retailer`, `other`.
  - Unique immutable customer code (case-insensitive unique), name, contact person, phone, city, address, notes, active/inactive status.
  - Opening balance (integer paisa, receivable debit or advance credit).
  - Persistent identity across all historical and live transactions; deactivation never deletes history.
  - Creation, modification, and deactivation audit events via existing `auth_audit_logs`.
- **Sales Invoices**
  - Draft creation & editing (Salesman with permission, or Owner).
  - Strict 6-pair / 12-pair packet lines referencing existing `product_designs`, `product_colors`, `packing_configurations`, and `stock_locations`.
  - Discretionary per-pair rate override (where authorized) and visible, auditable line/invoice discounts without silently modifying catalog `product_pricing`.
  - Owner-only approval queue & review screen.
  - Atomic Owner approval & posting inside a single SQLite `db.transaction(...).immediate()`.
  - Immutable posted invoices; traceable reversal/correction via explicit reversal records.
  - Printable Sales Invoice PDF (reusing hidden sandboxed `BrowserWindow` PDF pattern from `factoryLedgerPdf.ts`).
- **Customer Ledger & Statements**
  - Append-only `customer_ledger_entries` storing integer paisa (`*_paisa`).
  - Phase 10 transaction types only: `opening_balance`, `sales_invoice`, `historical_sale`, `historical_adjustment`, and their exact reversals.
  - Future-ready `source_type` / `entry_type` extensibility for receipts, sales returns, and claims without rewriting the ledger schema.
  - Running balance calculation, date-range filtering, account summary, and printable PDF Customer Statement.
  - Independent `reconcileCustomerLedger()` verification engine.
- **Historical Customer Account Import**
  - Three modes: `opening_balance`, `historical_detail`, and **`combined`** (Opening Balance + detailed history after starting date).
  - Strict date boundaries (`opening_balance_effective_date`, `historical_start_date`, `cutoff_date`) ensuring zero double counting.
  - Staging/preview mapping, validation, cross-batch duplicate detection, DB-enforced idempotency key, reconciliation, Owner approval, rollback on failure, and completion report.
- **Authorization & Audit**
  - Granular Phase 10 permission keys integrated into `src/shared/auth.ts` and `permissionService.ts`.
  - Main-process service & IPC authorization (fail-closed, never trusting renderer role/ID).
  - All mutations logged in `auth_audit_logs`.
- **UI Integration**
  - Hosted inside the existing **12-tile horizontal ribbon** (`dealers-retailers` and `invoices-billing`). No 13th tile, no vertical sidebar.

---

## 3. Out of Scope (Strictly Excluded)

The following modules are **NOT** part of Phase 10 and must NOT be built, stubbed as fake records, or bundled into Phase 10:

- Customer receipts / payment collection workflows
- Cash register & daily cash book
- Bank accounts, cheque collection, JazzCash / Easypaisa accounts
- Operating expenses
- Raw materials inventory & factory material issue
- Production orders & factory labor deductions
- Factory purchase workflows (Phase 06/08 remains untouched)
- Customer claims, defective returns, repair tracking & clearance sales (locked decisions remain in `FUTURE_PHASE_BUSINESS_DECISIONS.md`)
- Cargo / Bilty dispatch management
- Staff payroll
- Subscription systems or cloud synchronization
- Backup/Restore UI (proposed separate **Phase 09.5** task prior to Phase 10 implementation)
- Live Dashboard KPI overhaul (remains synthetic demo data until designated reporting phase)

---

## 4. Existing Architecture Preserved

| Existing System | Preservation Guarantee |
|---|---|
| `product_designs`, `product_colors`, `packing_configurations`, `product_pricing` | Referenced via FK only; **never duplicated**. |
| `stock_locations`, `stock_balances`, `stock_transactions`, `stock_transaction_lines` | Reused directly; Migration v7 only extends `stock_transactions.movement_type` CHECK constraint to add `sales_invoice_outward` and `sales_invoice_reversal`. No second stock ledger. |
| `factories`, `purchases`, `inward_batches`, all 11 Phase 08 `factory_*` tables | **Completely untouched.** Customer ledger is strictly separate from Factory Ledger. |
| `users`, `user_permissions`, `owner_recovery_codes`, `security_settings`, `auth_audit_logs` | Extended via new canonical permission keys in `src/shared/auth.ts` only. Existing Phase 09 rules A–G preserved verbatim. |
| Migrations v1–v6 | **Never modified or rewritten.** Phase 10 adds additive Migration v7 only. |
| Locked UI Reference | `Gemini_Generated_Image_00f3d48071cf184b.jpeg` (SHA-256 `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`) untouched; exactly 12 ribbon tiles. |

---

## 5. Module Dependency Map

```mermaid
flowchart TD
  AUTH["Phase 09: Auth, RBAC & Audit Trail"] --> CUST["Customer Master (Phase 10)"]
  AUTH --> INV["Sales Invoices (Phase 10)"]
  AUTH --> CLED["Customer Ledger (Phase 10)"]
  AUTH --> IMP["Historical Customer Import (Phase 10)"]

  CAT["Phase 04: Product Catalog & 6/12 Packing"] --> INV
  STK["Phase 05: Stock Locations & Balances"] --> INV

  CUST --> CLED
  CUST --> INV
  CUST --> IMP

  INV -->|"Owner Atomic Approval"| STK
  INV -->|"Owner Atomic Approval"| CLED
  IMP -->|"Owner Approved Batch"| CLED

  CLED -.->|"Future Phase 11: Receipts"| FUT1["Customer Receipts / Cash & Bank"]
  INV -.->|"Future Phase 13: Claims"| FUT2["Claims, Repair & Clearance"]
  INV -.->|"Future Phase 14: Dispatch"| FUT3["Cargo / Bilty Dispatch"]

  FL["Phase 08: Unified Factory Ledger"] -.->|"Strictly Separate"| CLED
```
