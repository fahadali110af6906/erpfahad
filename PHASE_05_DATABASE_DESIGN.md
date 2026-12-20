# PHASE 05 DATABASE DESIGN — Stock & Inventory Schema (Migration v2)

> **Engine:** SQLite (`better-sqlite3@13.2.0`), WAL mode, `foreign_keys = ON`  
> **Migration Version:** `2` (`create_stock_inventory_schema`) — safely upgrades existing Phase 04 v1 databases with zero data loss.

---

## 1. Tables Added in Migration v2

### `stock_locations`
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `code` TEXT NOT NULL UNIQUE (`'SHOP'`, `'WAREHOUSE'`)
- `name` TEXT NOT NULL (`'Main Shop'`, `'Main Warehouse'`)
- `location_type` TEXT NOT NULL CHECK (`location_type IN ('shop', 'warehouse')`)
- `is_active` INTEGER NOT NULL DEFAULT 1
- `created_at` TEXT NOT NULL

Seeded idempotently with `'SHOP'` (`Main Shop`) and `'WAREHOUSE'` (`Main Warehouse`).

### `stock_balances` (Cached Integer Physical Stock — Reconcilable to Ledger)
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `design_id` INTEGER NOT NULL FK → `product_designs(id)`
- `color_id` INTEGER NOT NULL FK → `product_colors(id)`
- `location_id` INTEGER NOT NULL FK → `stock_locations(id)`
- `size` INTEGER NOT NULL CHECK (`size BETWEEN 36 AND 41`)
- `quantity_pairs` INTEGER NOT NULL DEFAULT 0 CHECK (`quantity_pairs >= 0`)
- `updated_at` TEXT NOT NULL
- UNIQUE `(design_id, color_id, location_id, size)`

### `stock_transactions` (Immutable Header / Audit Record)
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `reference_no` TEXT NOT NULL UNIQUE COLLATE NOCASE
- `movement_type` TEXT NOT NULL CHECK (`movement_type IN ('opening_stock', 'adjustment_increase', 'adjustment_decrease', 'transfer_shop_to_warehouse', 'transfer_warehouse_to_shop')`)
- `transaction_date` TEXT NOT NULL (`YYYY-MM-DD`)
- `source_location_id` INTEGER NULL FK → `stock_locations(id)`
- `destination_location_id` INTEGER NULL FK → `stock_locations(id)`
- `reason` TEXT NOT NULL DEFAULT ''
- `notes` TEXT NOT NULL DEFAULT ''
- `user_id` TEXT NOT NULL
- `user_name` TEXT NOT NULL
- `user_role` TEXT NOT NULL
- `created_at` TEXT NOT NULL

### `stock_transaction_lines` (Immutable Signed Integer Pair Deltas)
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `transaction_id` INTEGER NOT NULL FK → `stock_transactions(id)` ON DELETE RESTRICT
- `design_id` INTEGER NOT NULL FK → `product_designs(id)`
- `color_id` INTEGER NOT NULL FK → `product_colors(id)`
- `location_id` INTEGER NOT NULL FK → `stock_locations(id)`
- `size` INTEGER NOT NULL CHECK (`size BETWEEN 36 AND 41`)
- `delta_pairs` INTEGER NOT NULL CHECK (`delta_pairs != 0`)
- `packing_type_ref` TEXT NULL CHECK (`packing_type_ref IN ('6-pair', '12-pair') OR packing_type_ref IS NULL`)
- `packet_count_ref` INTEGER NULL
- `created_at` TEXT NOT NULL

### `stock_transfers` (Transfer Pair Metadata Linked to `stock_transactions`)
- `id` INTEGER PRIMARY KEY AUTOINCREMENT
- `transaction_id` INTEGER NOT NULL UNIQUE FK → `stock_transactions(id)`
- `reference_no` TEXT NOT NULL UNIQUE
- `source_location_id` INTEGER NOT NULL FK → `stock_locations(id)`
- `destination_location_id` INTEGER NOT NULL FK → `stock_locations(id)`
- `design_id` INTEGER NOT NULL FK → `product_designs(id)`
- `color_id` INTEGER NOT NULL FK → `product_colors(id)`
- `total_pairs_moved` INTEGER NOT NULL CHECK (`total_pairs_moved > 0`)
- `created_at` TEXT NOT NULL

## 2. Indexes & Integrity Guarantees
- Indexes on `stock_balances(design_id, color_id, location_id)`, `stock_transactions(transaction_date, movement_type)`, `stock_transaction_lines(design_id, color_id, location_id, size)`, `stock_transaction_lines(transaction_id)`.
- Every multi-row write executes inside `db.transaction(...)` (all-or-nothing atomic commit).
- `quantity_pairs >= 0` enforced both in application validation and SQL CHECK constraint.
- `reconcileStockBalances(db)` compares `stock_balances.quantity_pairs` against `SUM(stock_transaction_lines.delta_pairs)` per `(design_id, color_id, location_id, size)`.
