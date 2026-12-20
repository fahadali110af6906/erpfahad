# PHASE 05 DATABASE MIGRATION REPORT

> **Engine:** SQLite (`better-sqlite3@13.2.0`) · WAL Mode · `foreign_keys = ON`  
> **Migration Added:** Version `2` — `create_stock_inventory_schema`  
> **Backwards Compatibility:** Verified on a pre-existing Phase 04 v1 database containing `AF-MIG` (`Legacy Phase 04 Design`) — upgraded cleanly with **zero data loss**.

## Tables Created
1. `stock_locations` — Seeded idempotently with `SHOP` (`Main Shop`) and `WAREHOUSE` (`Main Warehouse`).
2. `stock_balances` — Integer physical pair counts per `(design_id, color_id, location_id, size)` with `CHECK (quantity_pairs >= 0)`.
3. `stock_transactions` — Immutable header/audit table with unique `reference_no`, movement type check, user identity, reason, notes, and timestamps.
4. `stock_transaction_lines` — Immutable signed integer pair deltas (`delta_pairs != 0`) linked to transactions, designs, colors, locations, and sizes `36–41`.
5. `stock_transfers` — Atomic transfer metadata linking source and destination locations under a single shared reference number.

## Reconciliation Verification
- Executed `reconcileStockBalances(db)` after opening entries, dual-sided transfer, and damaged stock adjustment.
- Result: **`isBalanced: true`, `checkedRows: 24`, `discrepancies: []` (0 discrepancies)**.
