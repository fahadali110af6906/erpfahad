# PHASE 10 — DATABASE BLUEPRINT
## Proposed Additive Migration v7 (`create_customer_sales_ledger_schema`)

> **Status:** DESIGN COMPLETE — **MIGRATION NOT CREATED**  
> **Previous Migrations:** v1–v6 (strictly preserved, zero rewrites)  
> **Critical Implementation Note:** In `src/main/database/db.ts` line 1813, `rebuildsStockTx` currently checks `migration.version === 3 || migration.version === 4 || migration.version === 5`. **Migration v7 MUST be added to this check** so `PRAGMA foreign_keys = OFF` / `ON` and `PRAGMA foreign_key_check` protect the `stock_transactions` rebuild.

---

## 1. Existing Tables Modified (Rebuild Only — Zero Data Loss)

### `stock_transactions` → `stock_transactions_v7`
Exact same columns, indexes, and foreign keys as `stock_transactions_v5`, adding **2 new values** to the `movement_type` CHECK constraint:
- `'sales_invoice_outward'`
- `'sales_invoice_reversal'`

All existing rows and IDs are copied verbatim (`INSERT INTO stock_transactions_v7 SELECT ... FROM stock_transactions`), followed by `DROP TABLE stock_transactions; ALTER TABLE stock_transactions_v7 RENAME TO stock_transactions;`.

---

## 2. New Tables (8 Tables)

### Table 1: `customers`
```sql
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  customer_type TEXT NOT NULL CHECK (customer_type IN ('wholesaler', 'retailer', 'other')),
  contact_person TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_by_id TEXT NOT NULL,
  updated_by_name TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customers_status_name ON customers(status, name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_customers_type ON customers(customer_type);
```
*Immutability trigger:* `BEFORE UPDATE OF customer_code ON customers` raises `ABORT` so `customer_code` is permanently immutable after creation.

### Table 2: `customer_opening_balances` *(Metadata & Uniqueness Registry Only — NOT a Second Financial Source)*
> **Single Source of Truth:** `customer_ledger_entries` is the **sole authoritative financial source**. Balance and statement queries **never** sum `customer_opening_balances`. This table exists solely to enforce `UNIQUE(customer_id)` and link the customer's opening balance metadata 1:1 to its authoritative `customer_ledger_entries` row via `ledger_entry_id NOT NULL UNIQUE`.

```sql
CREATE TABLE IF NOT EXISTS customer_opening_balances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL UNIQUE,
  as_of_date TEXT NOT NULL,                    -- Model B start-boundary date: = historical_start_date (combined) or cutoff_date (opening_balance); applied BEFORE entries on that date via origin_priority = 0
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  notes TEXT NOT NULL DEFAULT '',
  source_mode TEXT NOT NULL DEFAULT 'manual' CHECK (source_mode IN ('manual', 'historical_import')),
  import_batch_id INTEGER NULL,
  ledger_entry_id INTEGER NOT NULL UNIQUE,     -- Mandatory 1:1 link to authoritative ledger row
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  reversed_at TEXT NULL,
  reversed_by_id TEXT NULL,
  reversal_reason TEXT NULL,
  created_by_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY (import_batch_id) REFERENCES customer_import_batches(id) ON DELETE RESTRICT,
  FOREIGN KEY (ledger_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT
);
```
*Note:* Because `ledger_entry_id` is `NOT NULL UNIQUE`, the opening ledger entry is inserted first using a pre-reserved ID (matching the Phase 08 `reserveNextId()` pattern in `factoryLedgerRepository.ts`) inside a single `tx.immediate()`.

### Table 3: `sales_invoices`
```sql
CREATE TABLE IF NOT EXISTS sales_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft_no TEXT NOT NULL UNIQUE COLLATE NOCASE, -- Internal draft ID (e.g., DRF-000001); never consumes official SINV sequence
  invoice_no TEXT NULL UNIQUE COLLATE NOCASE,   -- Proposed default format SINV-000001; assigned ONLY on Owner approval
  revised_from_invoice_id INTEGER NULL,         -- Optional traceable link when creating a new draft from a rejected draft
  CHECK (
    (status IN ('draft', 'rejected', 'cancelled_draft') AND invoice_no IS NULL) OR
    (status IN ('approved', 'reversed') AND invoice_no IS NOT NULL)
  ),
  customer_id INTEGER NOT NULL,
  location_id INTEGER NOT NULL,                -- Source stock location (Shop or Warehouse)
  invoice_date TEXT NOT NULL,                  -- ISO YYYY-MM-DD
  status TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'rejected', 'cancelled_draft', 'approved', 'reversed')
  ),
  subtotal_gross_paisa INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_gross_paisa >= 0),
  line_discount_total_paisa INTEGER NOT NULL DEFAULT 0 CHECK (line_discount_total_paisa >= 0),
  invoice_discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (invoice_discount_paisa >= 0),
  net_total_paisa INTEGER NOT NULL DEFAULT 0 CHECK (net_total_paisa >= 0),
  total_packets_6 INTEGER NOT NULL DEFAULT 0 CHECK (total_packets_6 >= 0),
  total_packets_12 INTEGER NOT NULL DEFAULT 0 CHECK (total_packets_12 >= 0),
  total_pairs INTEGER NOT NULL DEFAULT 0 CHECK (total_pairs >= 0),
  has_rate_override INTEGER NOT NULL DEFAULT 0 CHECK (has_rate_override IN (0, 1)),
  notes TEXT NOT NULL DEFAULT '',
  -- Creation / edit metadata
  created_by_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_by_role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- Rejection metadata (populated ONLY when Owner rejects a draft; row & lines permanently preserved)
  rejected_by_id TEXT NULL,
  rejected_by_name TEXT NULL,
  rejected_at TEXT NULL,
  rejection_reason TEXT NULL,
  -- Posting links (populated ONLY on Owner approval)
  approved_by_id TEXT NULL,
  approved_by_name TEXT NULL,
  approved_at TEXT NULL,
  stock_transaction_id INTEGER NULL UNIQUE,
  ledger_entry_id INTEGER NULL UNIQUE,
  -- Reversal links (populated ONLY on Owner pre-handover reversal)
  reversed_by_id TEXT NULL,
  reversed_by_name TEXT NULL,
  reversed_at TEXT NULL,
  reversal_reason TEXT NULL,
  reversal_mode TEXT NULL CHECK (reversal_mode IN ('pre_handover')),
  stock_restored INTEGER NOT NULL DEFAULT 0 CHECK (stock_restored IN (0, 1)),
  reversal_stock_transaction_id INTEGER NULL UNIQUE,
  reversal_ledger_entry_id INTEGER NULL UNIQUE,
  CHECK (
    (status != 'reversed' AND reversal_mode IS NULL AND stock_restored = 0 AND reversal_stock_transaction_id IS NULL) OR
    (status = 'reversed' AND reversal_mode = 'pre_handover' AND stock_restored = 1 AND reversal_stock_transaction_id IS NOT NULL AND reversal_ledger_entry_id IS NOT NULL)
  ),
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY (location_id) REFERENCES stock_locations(id) ON DELETE RESTRICT,
  FOREIGN KEY (stock_transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT,
  FOREIGN KEY (reversal_stock_transaction_id) REFERENCES stock_transactions(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_status_date ON sales_invoices(status, invoice_date);
CREATE INDEX IF NOT EXISTS idx_sales_invoices_customer ON sales_invoices(customer_id, invoice_date);
```
*Immutability trigger:* `BEFORE UPDATE ON sales_invoices` blocks any modification once `OLD.status IN ('approved', 'reversed', 'rejected', 'cancelled_draft')`, except the single valid transition `approved → reversed` updating only reversal columns. `BEFORE DELETE ON sales_invoices` always raises `ABORT`.

### Table 4: `sales_invoice_lines`
```sql
CREATE TABLE IF NOT EXISTS sales_invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  design_id INTEGER NOT NULL,
  color_id INTEGER NOT NULL,
  packing_type TEXT NOT NULL CHECK (packing_type IN ('6-pair', '12-pair')),
  packet_count INTEGER NOT NULL CHECK (packet_count > 0),
  total_pairs INTEGER NOT NULL CHECK (
    (packing_type = '6-pair' AND total_pairs = packet_count * 6) OR
    (packing_type = '12-pair' AND total_pairs = packet_count * 12)
  ),
  catalog_rate_paisa INTEGER NOT NULL CHECK (catalog_rate_paisa > 0),
  unit_rate_paisa INTEGER NOT NULL CHECK (unit_rate_paisa > 0),
  line_gross_paisa INTEGER NOT NULL CHECK (line_gross_paisa = total_pairs * unit_rate_paisa),
  line_discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (
    line_discount_paisa >= 0 AND line_discount_paisa <= line_gross_paisa
  ),
  line_net_paisa INTEGER NOT NULL CHECK (line_net_paisa = line_gross_paisa - line_discount_paisa),
  notes TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (invoice_id) REFERENCES sales_invoices(id) ON DELETE RESTRICT,
  FOREIGN KEY (design_id) REFERENCES product_designs(id) ON DELETE RESTRICT,
  FOREIGN KEY (color_id) REFERENCES product_colors(id) ON DELETE RESTRICT,
  UNIQUE (invoice_id, line_no)
);
CREATE INDEX IF NOT EXISTS idx_sales_invoice_lines_invoice ON sales_invoice_lines(invoice_id);
```
*Strict packing invariant:* `CHECK` guarantees exact multiples of 6 or 12 pairs directly in SQLite. *No loose-pair rows possible.*

### Table 5: `sales_invoice_line_size_quantities`
```sql
CREATE TABLE IF NOT EXISTS sales_invoice_line_size_quantities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_line_id INTEGER NOT NULL,
  size INTEGER NOT NULL CHECK (size BETWEEN 36 AND 41),
  pairs_qty INTEGER NOT NULL CHECK (pairs_qty > 0),
  FOREIGN KEY (invoice_line_id) REFERENCES sales_invoice_lines(id) ON DELETE CASCADE,
  UNIQUE (invoice_line_id, size)
);
```
*Design Justification (Retained Intentionally):* Mirrors existing Phase 06 tables (`purchase_line_size_quantities` and `inward_batch_size_quantities`). It does **not** duplicate the live stock matrix (`stock_balances` / `stock_transactions` remain the sole stock source of truth). It freezes the immutable per-size dispatch breakdown at invoice approval time (protecting historical audit even if catalog packing changes later) and enables pure SQL reconciliation against `stock_transaction_lines` by `(design_id, color_id, location_id, size)`.
*Populated strictly by `expandPacketsToSizes(packing_type, packet_count)` inside the server transaction.*

### Table 6: `customer_ledger_entries` (Append-Only Immutable)
```sql
CREATE TABLE IF NOT EXISTS customer_ledger_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
  idempotency_key TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL,
  entry_date TEXT NOT NULL,                  -- ISO YYYY-MM-DD
  entry_type TEXT NOT NULL CHECK (
    entry_type IN (
      'opening_balance',
      'opening_balance_reversal',
      'sales_invoice',
      'sales_invoice_reversal',
      'historical_sale',
      'historical_receipt',
      'historical_adjustment',
      'historical_reversal'
      -- Note: 'historical_receipt' is ONLY for imported legacy history (origin_kind='historical').
      -- Live customer receipts remain OUT OF SCOPE until Phase 11 ('customer_receipt').
      -- Future Phase 11/13 will rebuild to add:
      -- 'customer_receipt', 'customer_receipt_reversal',
      -- 'sales_return', 'sales_return_reversal', 'claim_credit'
    )
  ),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  description TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (
    source_type IN (
      'customer_opening_balance',
      'sales_invoice',
      'historical_import'
    )
  ),
  source_id INTEGER NOT NULL,
  source_ref TEXT NOT NULL,
  origin_kind TEXT NOT NULL CHECK (origin_kind IN ('opening', 'historical', 'system')),
  reversal_of_entry_id INTEGER NULL UNIQUE,
  import_batch_id INTEGER NULL,
  created_by_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_by_role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY (reversal_of_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT,
  FOREIGN KEY (import_batch_id) REFERENCES customer_import_batches(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_cust_ledger_customer_date ON customer_ledger_entries(customer_id, entry_date, origin_kind, id);
-- Deterministic ordering rule (Model B): ORDER BY entry_date ASC, CASE origin_kind WHEN 'opening' THEN 0 WHEN 'historical' THEN 1 WHEN 'system' THEN 2 END ASC, id ASC
CREATE INDEX IF NOT EXISTS idx_cust_ledger_source ON customer_ledger_entries(source_type, source_id);
```
*Immutability triggers:*
- `trg_cle_no_update`: `BEFORE UPDATE ON customer_ledger_entries BEGIN SELECT RAISE(ABORT, 'customer_ledger_entries is immutable'); END;`
- `trg_cle_no_delete`: `BEFORE DELETE ON customer_ledger_entries BEGIN SELECT RAISE(ABORT, 'customer_ledger_entries is immutable'); END;`

### Table 7: `customer_import_batches`
```sql
CREATE TABLE IF NOT EXISTS customer_import_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_no TEXT NOT NULL UNIQUE COLLATE NOCASE,
  import_mode TEXT NOT NULL CHECK (import_mode IN ('opening_balance', 'historical_detail', 'combined')),
  opening_balance_effective_date TEXT NULL,  -- Model B start-boundary date (MUST = historical_start_date in combined mode; = cutoff_date in opening_balance mode)
  historical_start_date TEXT NULL,           -- Inclusive start bound: entry_date >= historical_start_date
  cutoff_date TEXT NOT NULL,                 -- Exclusive upper bound for historical rows (entry_date < cutoff_date); live ERP invoices start >= cutoff_date (inclusive)
  CHECK (
    (import_mode = 'opening_balance' AND opening_balance_effective_date = cutoff_date AND historical_start_date IS NULL) OR
    (import_mode = 'historical_detail' AND opening_balance_effective_date IS NULL AND historical_start_date IS NOT NULL AND historical_start_date < cutoff_date) OR
    (import_mode = 'combined' AND opening_balance_effective_date IS NOT NULL AND historical_start_date IS NOT NULL AND opening_balance_effective_date = historical_start_date AND historical_start_date < cutoff_date)
  ),
  source_filename TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'validated', 'approved_posted', 'rejected')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  valid_rows INTEGER NOT NULL DEFAULT 0,
  duplicate_rows INTEGER NOT NULL DEFAULT 0,
  error_rows INTEGER NOT NULL DEFAULT 0,
  total_debit_paisa INTEGER NOT NULL DEFAULT 0,
  total_credit_paisa INTEGER NOT NULL DEFAULT 0,
  reconciliation_passed INTEGER NOT NULL DEFAULT 0 CHECK (reconciliation_passed IN (0, 1)),
  reconciliation_notes TEXT NOT NULL DEFAULT '',
  created_by_id TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  approved_by_id TEXT NULL,
  approved_by_name TEXT NULL,
  approved_at TEXT NULL
);
```

### Table 8: `customer_import_rows`
```sql
CREATE TABLE IF NOT EXISTS customer_import_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL,
  row_number INTEGER NOT NULL,
  external_customer_code TEXT NOT NULL DEFAULT '',
  external_customer_name TEXT NOT NULL DEFAULT '',
  matched_customer_id INTEGER NULL,
  entry_date TEXT NOT NULL DEFAULT '',
  external_ref TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  direction TEXT NULL CHECK (direction IN ('debit', 'credit')),
  amount_paisa INTEGER NULL CHECK (amount_paisa IS NULL OR amount_paisa > 0),
  idempotency_key TEXT NOT NULL DEFAULT '',
  validation_status TEXT NOT NULL CHECK (validation_status IN ('valid', 'duplicate', 'error', 'posted')),
  validation_message TEXT NOT NULL DEFAULT '',
  posted_ledger_entry_id INTEGER NULL,
  FOREIGN KEY (batch_id) REFERENCES customer_import_batches(id) ON DELETE CASCADE,
  FOREIGN KEY (matched_customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
  FOREIGN KEY (posted_ledger_entry_id) REFERENCES customer_ledger_entries(id) ON DELETE RESTRICT,
  UNIQUE (batch_id, row_number)
);
```

---

## 3. Database Entity-Relationship Diagram

```mermaid
erDiagram
  customers ||--o| customer_opening_balances : "has opening"
  customers ||--o{ sales_invoices : "billed on"
  customers ||--o{ customer_ledger_entries : "statement entries"

  stock_locations ||--o{ sales_invoices : "dispatched from"
  stock_transactions ||--o| sales_invoices : "outward / reversal"

  sales_invoices ||--|{ sales_invoice_lines : "contains"
  sales_invoice_lines ||--|{ sales_invoice_line_size_quantities : "expands 36-41"
  product_designs ||--o{ sales_invoice_lines : "catalog design"
  product_colors ||--o{ sales_invoice_lines : "catalog color"

  sales_invoices ||--o| customer_ledger_entries : "posts debit"
  customer_ledger_entries ||--o| customer_ledger_entries : "reversed by"

  customer_import_batches ||--|{ customer_import_rows : "staging rows"
  customer_import_batches ||--o{ customer_ledger_entries : "originates"
  customer_import_batches ||--o{ customer_opening_balances : "originates"
```

*Total database tables after Migration v7:* `36 (v1–v6) + 8 (v7) = 44 tables`. Zero duplication of catalog, stock, auth, or factory ledger tables.

---

## 4. Migration v7 Technical Safety Review (`runMigrations()` in `src/main/database/db.ts`)

Verified against actual lines 1802–1837 of `src/main/database/db.ts`:
- **Foreign Keys Outside Transaction:** `db.pragma('foreign_keys = OFF')` executes **before** `applyTx = db.transaction(...)` and `db.pragma('foreign_keys = ON')` executes in `finally` **after** the transaction exits — satisfying SQLite's requirement that `PRAGMA foreign_keys` cannot be toggled inside an active transaction.
- **Required Code Change in Phase 10:** Add `|| migration.version === 7` to `rebuildsStockTx` (line 1813–1814).
- **Pre-Migration Backup:** `createDatabaseBackup(db, dbPath, 'v7')` runs automatically on any populated DB before v7 begins.
- **Row & ID Preservation:** `INSERT INTO stock_transactions_v7 (id, ...) SELECT id, ... FROM stock_transactions;` preserves every row and primary key ID verbatim; dependent `stock_transaction_lines`, `inward_batches`, and `damaged_stock_exceptions` FK references remain intact.
- **Rollback & Interruption:** If any statement throws inside `applyTx.immediate()`, SQLite rolls back the entire transaction atomically, `schema_migrations` stays at v6, and `finally` restores `PRAGMA foreign_keys = ON`.
- **Integrity Checks:** `PRAGMA foreign_key_check` already runs in `finally`. **Recommended v7 enhancement:** also execute `PRAGMA integrity_check` and assert `'ok'` after reopening/migrating.
