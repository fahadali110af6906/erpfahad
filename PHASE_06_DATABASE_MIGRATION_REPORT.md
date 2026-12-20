# PHASE 06 DATABASE MIGRATION REPORT

> **Engine:** SQLite (`better-sqlite3@13.2.0`) · WAL Mode · `foreign_keys = ON`  
> **Migration Version:** `3` — `create_factory_purchase_schema`  
> **Backwards Compatibility:** Verified on a seeded Phase 05 v2 database containing `AF-524` + `OPN-LEGACY` opening stock transaction — upgraded with **zero data loss** and **zero foreign key errors** (`PRAGMA foreign_key_check`).

## Changes Applied
1. Safely rebuilt `stock_transactions` inside transaction (`foreign_keys = OFF` strictly during swap, restored `ON` + verified with `PRAGMA foreign_key_check`) preserving all IDs and rows, solely to add `'factory_purchase_inward'` to the `movement_type` CHECK constraint.
2. Added normalized tables: `factories`, `purchases`, `purchase_lines`, `purchase_line_size_quantities`, `inward_batches`, `inward_batch_lines`, `inward_batch_size_quantities` with foreign keys, unique constraints (`code`, `purchase_no`, `batch_no`, `idempotency_key`), and indexes.
3. Zero duplicate inventory tables created — integrates directly into Phase 05 `stock_locations`, `stock_balances`, `stock_transactions`, and `stock_transaction_lines`.
4. Full post-migration & post-inward reconciliation verified: **`isBalanced: true`, `discrepancies: []`**.
