# PHASE 10 — HISTORICAL CUSTOMER ACCOUNT IMPORT PLAN
## Combined Opening + Detailed Migration, Double-Count Prevention & Reconciliation

> **Status:** SECOND TECHNICAL REVIEW COMPLETE — IMPLEMENTATION NOT STARTED  
> **Key Revision:** Replaced the overly restrictive "Opening OR Detail" rule with **3 explicit modes including `combined`**, enabling a customer to carry an Opening Balance as of a starting date PLUS detailed historical transactions after that date.

---

## 1. Three Supported Modes

| Mode | Use Case | What It Imports | Ledger `origin_kind` |
|---|---|---|---|
| **Mode A: `opening_balance`** | Customer has only a brought-forward balance as of Go-Live | One opening row per customer at `opening_balance_effective_date` | `opening` |
| **Mode B: `historical_detail`** | Customer starts from `0` with detailed historical transactions in `[historical_start_date, cutoff_date)` | Line-by-line historical entries (`historical_sale`, `historical_receipt`, `historical_adjustment`) | `historical` |
| **Mode C: `combined`** | Customer has an opening balance as of `opening_balance_effective_date` **PLUS** detailed transactions after that date up to `cutoff_date` | Opening balance (`origin_kind = 'opening'`) + detailed rows (`origin_kind = 'historical'`) | `opening` + `historical` |

*Note:* `historical_receipt` represents **imported legacy credit activity only** (for accurate historical statements). Live cash/bank receipt collection remains strictly OUT OF SCOPE until Phase 11. **Zero modes touch `stock_balances`, `stock_transactions`, or any Phase 08 `factory_*` tables.**

---

## 2. Exact Date Boundary Model — Model B (Start-Boundary Snapshot)

> **Single Authoritative Model Selected (Eliminates All Ambiguity):** **Model B — Start-Boundary Snapshot.**  
> `opening_balance_effective_date` represents the **start-boundary date itself** whose opening snapshot is logically applied **immediately before** any transaction occurring on that date. Model A ("day prior") is **NOT** used.

| Boundary | Exact Meaning (Model B) | Inclusive / Exclusive | Validation Rule |
|---|---|---|---|
| **Opening Balance Effective Date** (`opening_balance_effective_date`, $T_{\text{open}}$) | Start-boundary date whose opening snapshot is applied **before** all transactions on that date (`origin_priority = 0`) | Logical snapshot before transactions on $T_{\text{open}}$ | In `combined` mode: **$T_{\text{open}} = T_{\text{start}}$** (exact match required). In `opening_balance` mode: **$T_{\text{open}} = T_{\text{cutoff}}$**. |
| **Historical Start Date** (`historical_start_date`, $T_{\text{start}}$) | Earliest date allowed for imported historical transactions (`origin_priority = 1`) | **Inclusive** (`entry_date >= T_start`) | Reject any historical row with `entry_date < T_start` |
| **Historical Cutoff Date** (`cutoff_date`, $T_{\text{cutoff}}$) | Boundary separating legacy history from live ERP invoices (`origin_priority = 2`) | **Exclusive** for historical (`entry_date < T_cutoff`)<br/>**Inclusive** for live ERP invoices (`invoice_date >= T_cutoff`) | Reject historical rows with `entry_date >= T_cutoff`; reject live invoice approval with `invoice_date < T_cutoff` |

### Explicit Deterministic Ordering Rule (Ledger, Statements & Reconciliation)
To ensure running balances **never depend on accidental SQLite row insertion order** — especially when an opening snapshot and historical transaction share the same calendar date — **all** ledger queries, running-balance calculations, PDF statements, and `reconcileCustomerLedger()` MUST use:

```sql
ORDER BY entry_date ASC,
         CASE origin_kind
           WHEN 'opening'    THEN 0
           WHEN 'historical' THEN 1
           WHEN 'system'     THEN 2
         END ASC,
         id ASC
```
- **Same-day opening + historical entry:** `opening` (`0`) is **always** applied before `historical` (`1`), regardless of which row was inserted first.
- **Multiple historical entries sharing the same date/timestamp:** Ordered deterministically by `id ASC` (stable monotonic sequence matching import order).
- **Same-day cutoff boundary:** Live `system` entries (`2`) begin on `cutoff_date`, after all historical entries (`< cutoff_date`).

$$\text{Historical Closing Balance}(c) = \underbrace{O_c(T_{\text{open}}, \text{prio } 0)}_{\text{opening}} + \underbrace{\sum_{T_{\text{start}} \le t < T_{\text{cutoff}}} \left(D^{\text{hist}}_{c,t} - C^{\text{hist}}_{c,t}\right)}_{\text{historical detail, prio } 1}$$

$$\text{Live Balance}(c) = \text{Historical Closing Balance}(c) + \sum_{t \ge T_{\text{cutoff}}} \left(D^{\text{sys}}_{c,t} - C^{\text{sys}}_{c,t}\right)$$

### Worked Example 1 — Combined Mode (January 2026)
- Customer: **Al-Noor Shoes Lahore (`CUS-0001`)**
- `opening_balance_effective_date` = `historical_start_date` = **`2026-01-01`** → Opening Snapshot (`prio 0`): **PKR 50,000.00 Dr** (`5,000,000` paisa)
- `cutoff_date`: **`2026-02-01`** (exclusive for historical / inclusive for live ERP)
- Detailed historical transactions in `[2026-01-01, 2026-02-01)` (`prio 1`):
  - Historical Sale (`2026-01-10`): **PKR 30,000.00 Dr** (`+3,000,000` paisa)
  - Historical Receipt (`2026-01-20`): **PKR 20,000.00 Cr** (`−2,000,000` paisa)
- **Expected Historical Closing Balance:** `5,000,000 + 3,000,000 − 2,000,000 = 6,000,000` paisa (**PKR 60,000.00 Dr**)
- First live ERP invoice (`2026-02-01` or later, `prio 2`) starts cleanly from PKR 60,000.00 Dr. Zero overlap, zero gap.

### Worked Example 2 — Same-Date Opening + Historical Transaction & Cutoff Boundary
- Customer: **City Walk Karachi (`CUS-0002`)**
- `opening_balance_effective_date` = `historical_start_date` = **`2026-03-01`** → Opening Snapshot (`prio 0`): **PKR 10,000.00 Cr** (`−1,000,000` paisa advance)
- `cutoff_date`: **`2026-04-01`** (exclusive for historical / inclusive for live ERP)
- Historical transactions (`prio 1`):
  - Historical Sale on **`2026-03-01`** (same date as opening — **applied AFTER opening** due to `prio 0 < prio 1`): **PKR 45,000.00 Dr** (`+4,500,000` paisa → running balance = `3,500,000` paisa Dr)
  - Historical Receipt on **`2026-03-31`** (last day before cutoff — **INCLUDED**): **PKR 15,000.00 Cr** (`−1,500,000` paisa → running balance = `2,000,000` paisa Dr)
  - Row dated **`2026-04-01`** (exactly at cutoff — **REJECTED** as historical; belongs to live ERP)
- **Expected Historical Closing Balance:** `−1,000,000 + 4,500,000 − 1,500,000 = 2,000,000` paisa (**PKR 20,000.00 Dr**).
- Reconciliation passes ONLY if source closing balance equals **PKR 20,000.00 Dr** (`variance = 0`).

### Database & Service-Level Validation Rules
- In `combined` mode: `opening_balance_effective_date = historical_start_date` AND `historical_start_date < cutoff_date` enforced at Zod, service, and SQLite `CHECK` layers.
- In `opening_balance` mode: `opening_balance_effective_date = cutoff_date` (`historical_start_date IS NULL`).
- `entry_date >= historical_start_date AND entry_date < cutoff_date` enforced on every `historical_detail` / `combined` import row.
- Live `approveSalesInvoice()` checks `invoice_date >= customer.cutoff_date` if a committed historical import exists for that customer.

### Overlap Prevention Rules
1. Any detailed historical row with `entry_date < historical_start_date` or `entry_date >= cutoff_date` is **rejected** during validation.
2. In **Mode A (`opening_balance`)**, if the customer already has detailed historical rows dated `< cutoff_date`, validation rejects the batch to prevent double counting (user must use `combined` mode or reconcile dates).
3. In **Mode C (`combined`)**, if the customer already has a posted `customer_opening_balances` row, a second opening balance is rejected (`UNIQUE(customer_id)`); the existing opening balance is reused in the reconciliation formula without duplicating it.
4. No live system invoice may be approved with `invoice_date < cutoff_date` once historical migration is committed for that customer (prevents retroactive boundary overlap).

---

## 3. Historical Import & Reconciliation Flow Diagram

```mermaid
flowchart TD
  S1["1. Select Mode (opening_balance | historical_detail | combined)<br/>+ Dates (T_open, T_start, T_cutoff)"] --> S2["2. Read CSV/JSON & Compute SHA-256"]
  S2 --> S3["3. Column Mapping (External Code -> customers.id)"]
  S3 --> S4["4. Stage into customer_import_batches / rows"]
  S4 --> S5{"5. Validate Dates, Amounts, Match & Overlap"}
  S5 -->|"Errors / Out-of-Range / Unmatched"| R1["Report Exact Row Errors — Block Commit"]
  S5 -->|"Existing Idempotency Key (Same or Prior Batch)"| R2["Mark validation_status = 'duplicate' (Skip Safely)"]
  S5 -->|"Valid"| S6["6. Per-Customer Reconciliation<br/>Expected Closing vs Opening + Hist (Dr - Cr)"]
  S6 -->|"Variance != 0"| R3["Highlight Variance — Never Auto-Balance"]
  S6 -->|"Variance == 0"| S7["7. Owner Explicit Approval"]
  S7 --> S8["8. Atomic SQLite IMMEDIATE Tx<br/>Insert ledger (+ opening metadata link) + audit"]
  S8 --> S9["9. Import Completion Report"]
```

---

## 4. Cross-Batch Idempotency, Corrections & Rollback

- **Deterministic Idempotency Key (DB `UNIQUE` enforced on `customer_ledger_entries.idempotency_key`):**
  - Opening Balance: `hist_open:<customer_id>:<as_of_date>:<direction>:<amount_paisa>`
  - Historical Detail: `hist_detail:<customer_id>:<normalized_external_ref>:<entry_date>:<direction>:<amount_paisa>`
- **Cross-Batch Duplicate Detection:** Before commit, staging checks both the current batch AND all committed rows in `customer_ledger_entries`. Matching keys are marked `duplicate` and safely skipped — **zero duplicate postings even across repeated or overlapping file uploads**.
- **Rollback Strategy:**
  - Before commit: Reject batch (`status = 'rejected'`).
  - During commit: Single `db.transaction(...).immediate()` rolls back 100% on any failure.
  - After commit: Immutable entries are corrected only via Owner-authorized `historical_reversal` rows (`reversal_of_entry_id`).
- **Audit Trail:** `customer_import.staged`, `customer_import.committed`, and `customer_import.rejected` record batch ID, mode, dates, file SHA-256, posted count, skipped duplicates, and total debit/credit paisa.
