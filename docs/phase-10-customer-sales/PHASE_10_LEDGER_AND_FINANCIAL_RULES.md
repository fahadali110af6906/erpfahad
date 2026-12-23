# PHASE 10 — LEDGER AND FINANCIAL RULES
## Integer-Paisa Accounting, Running Balance & Concrete Examples

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED

---

## 1. Core Accounting Convention (Receivables)

Unlike the Phase 08 **Factory Ledger** (payables to suppliers), the **Customer Ledger** tracks **accounts receivable** (money owed *to* the business by customers).

- **Monetary Storage:** Strict `INTEGER` paisa (`1 PKR = 100 paisa`). Example: PKR 1,250.50 → `125050` paisa. Zero floating-point arithmetic in database or ledger math.
- **Debit (`debit_paisa`):** Increases what the customer owes the business.
- **Credit (`credit_paisa`):** Decreases what the customer owes the business.
- **Deterministic Ordering Rule (Model B — Start-Boundary Snapshot):** Running balances, statements, and `reconcileCustomerLedger()` MUST sort entries deterministically by `(entry_date ASC, origin_priority ASC, id ASC)` where `origin_kind = 'opening'` → `0`, `'historical'` → `1`, `'system'` → `2`. When an opening balance and historical entry share the same `entry_date`, the opening snapshot is **always** applied first regardless of database insert order.
- **Formula:**
  `Running Receivable Balance (paisa) = Opening Balance (Dr − Cr, prio 0) + Σ(period debit_paisa) − Σ(period credit_paisa)`
  - Positive balance (`> 0`): **DR — قابلِ وصول رقم (Customer owes the business)**
  - Zero balance (`= 0`): Settled.
  - Negative balance (`< 0`): **CR — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)** *(Supported naturally without a separate bucket in Phase 10; future Phase 11 receipts can allocate seamlessly.)*

---

## 2. Phase 10 Ledger Entry Types & Future Extensibility

| `entry_type` | `direction` | `origin_kind` | `source_type` | Phase | Effect on Balance |
|---|---|---|---|---|---|
| `opening_balance` | `debit` or `credit` | `opening` | `customer_opening_balance` | **10** | `+Dr` / `−Cr` |
| `opening_balance_reversal` | opposite | `opening` | `customer_opening_balance` | **10** | Reverses opening |
| `sales_invoice` | `debit` | `system` | `sales_invoice` | **10** | `+net_total_paisa` |
| `sales_invoice_reversal` | `credit` | `system` | `sales_invoice` | **10** | `−net_total_paisa` |
| `historical_sale` | `debit` | `historical` | `historical_import` | **10** | `+amount_paisa` |
| `historical_receipt` | `credit` | `historical` | `historical_import` | **10** *(import only)* | `−amount_paisa` |
| `historical_adjustment` | `debit` or `credit` | `historical` | `historical_import` | **10** | `+Dr` / `−Cr` |
| `historical_reversal` | opposite | `historical` | `historical_import` | **10** | Reverses historical entry |
| `customer_receipt` *(reserved)* | `credit` | `system` | `customer_receipt` | *Future 11* | Decreases receivable |
| `sales_return` *(reserved)* | `credit` | `system` | `sales_return` | *Future 13* | Decreases receivable |
| `claim_credit` *(reserved)* | `credit` | `system` | `customer_claim` | *Future 13* | Decreases receivable |

*Strict Rule:* Phase 10 does **not** insert any `customer_receipt`, `sales_return`, or `claim_credit` rows.

---

## 2.1 Price Conversion & Discount Precision Policy

Reuses the existing repository helpers in `src/shared/factoryLedger.ts` (lines 7–37) — **never** invents a separate floating-point converter:
- **Catalog Rate Conversion:** `realPkrToPaisaStrict(value, contextLabel)`:
  - Requires `typeof value === 'number' && Number.isFinite(value) && value > 0`.
  - Computes `scaled = value * 100`, `rounded = Math.round(scaled)`.
  - **Rejects >2 decimal places:** if `Math.abs(scaled - rounded) > 1e-6`, throws explicit precision error (no silent rounding of sub-paisa fractions).
  - **Overflow Guard:** requires `Number.isSafeInteger(rounded) && rounded > 0`.
- **Discount / Zero-Allowed Conversion:** `pkrInputToPaisaAllowZero(value, contextLabel)` (returns `0` for `0`, delegates positive values to `realPkrToPaisaStrict`).
- **Pure Integer Arithmetic Thereafter:**
  - `line_gross_paisa = total_pairs * unit_rate_paisa` (both safe integers; validated `Number.isSafeInteger`).
  - `line_net_paisa = line_gross_paisa - line_discount_paisa` (`0 <= line_discount_paisa <= line_gross_paisa`).
  - `net_total_paisa = Σ(line_net_paisa) - invoice_discount_paisa` (`0 <= invoice_discount_paisa <= Σ(line_net_paisa)`).
  - Existing `product_pricing.per_pair_price` (`REAL`) is **read-only** and snapshotted into `sales_invoice_lines.catalog_rate_paisa` at draft creation.

---

## 3. Concrete Worked Calculation Examples

### Example 1: Draft Invoice with Strict 6-Pair & 12-Pair Lines, Rate Override & Discounts
Customer: **Al-Noor Shoes Lahore (`CUS-0001`)** — Existing Receivable: **PKR 50,000.00 (`5,000,000` paisa)**

| Line | Design / Color | Packing | Packets | Auto Pairs | Catalog Rate | Applied Rate | Gross (Paisa) | Line Discount | Net (Paisa) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Art-101 Black | `6-pair` | 3 | `18` | PKR 1,200 (`120,000`) | PKR 1,200 (`120,000`) | `2,160,000` | `0` | `2,160,000` |
| 2 | Art-204 Beige | `12-pair` | 2 | `24` | PKR 1,500 (`150,000`) | PKR 1,450 (`145,000`)* | `3,480,000` | `80,000` (PKR 800) | `3,400,000` |

*\*Rate override flagged (`has_rate_override = 1`) and visible on Approval Review & Audit Log.*

- Subtotal Gross: `2,160,000 + 3,480,000 = 5,640,000` (PKR 56,400.00)
- Line Discounts Total: `80,000` (PKR 800.00)
- After Line Discounts: `5,560,000` (PKR 55,600.00)
- Invoice-Level Discount: `60,000` (PKR 600.00)
- **Net Invoice Total:** `5,500,000` paisa (**PKR 55,000.00**)
- **While `draft`:** Stock deducted = `0`; Ledger entry = NONE; Customer Balance remains `5,000,000` paisa (PKR 50,000.00).
- **On Owner Approval (`sales_invoice`):**
  - Stock deducted atomically:
    - Art-101 Black: sizes `36–41` → **−3 pairs each** (`18` pairs total).
    - Art-204 Beige: sizes `36–41` → **−4 pairs each** (`24` pairs total).
  - Ledger entry posted: `debit = 5,500,000` paisa (`origin_kind = 'system'`).
  - **New Customer Balance:** `5,000,000 + 5,500,000 = 10,500,000` paisa (**PKR 105,000.00**).

### Example 2: Reversing the Approved Invoice (Pre-Handover ONLY)
Owner discovers an error **before physical handover** and confirms all goods remain physically present at the original `location_id`:
- Original invoice remains in DB with `status = 'reversed'` (never deleted).
- Reversing stock transaction (`sales_invoice_reversal`) restores Art-101 Black (+3 each size 36–41) & Art-204 Beige (+4 each size 36–41) to the original `location_id`.
- `reversal_mode = 'pre_handover'`, `stock_restored = 1`.
- Reversing ledger entry (`sales_invoice_reversal`, `reversal_of_entry_id = <orig_id>`) posts `credit = 5,500,000` paisa.
- **Restored Customer Balance:** `10,500,000 − 5,500,000 = 5,000,000` paisa (**PKR 50,000.00**).
- **If goods have already been handed over:** Ordinary reversal is **BLOCKED** in Phase 10 (no financial-only credit reversal, no fake customer return/credit note). Any post-handover return must wait for the separately authorized future workflow (Phase 13).

### Example 3: Running Balance with No Fixed Credit Limit
Customer **City Walk Karachi (`CUS-0002`)** already owes PKR 1,200,000.00 (`120,000,000` paisa). Salesman drafts a new invoice for PKR 250,000.00 (`25,000,000` paisa).
- System **does NOT block** the draft or approval.
- UI clearly displays: `Current Balance: PKR 1,200,000.00 → Projected After Approval: PKR 1,450,000.00`.
- Owner retains full discretion to approve or cancel.

---

## 4. `reconcileCustomerLedger()` Independent Checks

Mirroring Phase 08's `reconcileFactoryLedger()`, the Owner-only reconciliation engine verifies:
1. Every `sales_invoices` row with `status = 'approved'` or `'reversed'` has **exactly one** matching `customer_ledger_entries` debit (`source_type = 'sales_invoice'`, exact `amount_paisa = net_total_paisa`, matching `customer_id`).
2. Every `sales_invoices` row with `status = 'reversed'` MUST have `reversal_mode = 'pre_handover'`, `stock_restored = 1`, **exactly one** matching `sales_invoice_reversal` credit entry linking back via `reversal_of_entry_id`, AND **exactly one** matching `sales_invoice_reversal` stock transaction whose size lines are the exact opposite of the original `sales_invoice_outward` stock transaction at the original `location_id`. No `post_handover_financial_only` reversal may exist.
3. No `draft`, `rejected`, or `cancelled_draft` invoice has any linked `invoice_no` (`SINV-*`), `stock_transaction_id`, or `customer_ledger_entries` row. Every `rejected` invoice retains `rejected_by_id`, `rejected_at`, and `rejection_reason`.
4. **Opening Balance Single-Source-of-Truth Check:** Every `customer_opening_balances` row (`status = 'posted'`) has **exactly one** matching `opening_balance` ledger entry via `ledger_entry_id` with identical `customer_id`, `entry_date = as_of_date`, `direction`, and `amount_paisa`. Detects missing opening ledger entry, duplicate opening entry, metadata-vs-ledger amount/direction mismatch, and incorrect opening date.
5. No duplicate `idempotency_key` or orphaned `customer_id` / `reversal_of_entry_id` rows exist.
6. Line math audit: `net_total_paisa = Σ(line_net_paisa) - invoice_discount_paisa` and every `sales_invoice_line_size_quantities` sums to `total_pairs`.
7. **Zero Stock Impact** check for every `origin_kind IN ('opening', 'historical')` entry.
