# PHASE 06 DATABASE DESIGN — Migration v3

> **Engine:** SQLite (`better-sqlite3@13.2.0`) · WAL Mode · `foreign_keys = ON`  
> **Migration Version:** `3` (`create_factory_purchase_schema`) — safely upgrades existing Phase 05 v2 databases preserving all existing data and IDs.

## 1. Extending `stock_transactions.movement_type`
Migration v3 safely rebuilds `stock_transactions` (inside transaction, preserving all IDs and rows) solely to add `'factory_purchase_inward'` to the `CHECK` constraint so factory inward receipts are never mislabeled as opening stock or adjustments.

## 2. New Normalized Tables
- `factories`: `id`, `code` UNIQUE, `name`, `contact_person`, `phone`, `address`, `notes`, `status` (`'active'|'inactive'`), `created_at`, `updated_at`
- `purchases`: `id`, `purchase_no` UNIQUE, `factory_id` FK, `purchase_date`, `expected_delivery_date`, `reference`, `notes`, `status` (`'draft'|'confirmed'|'partially_received'|'fully_received'`), `total_ordered_pairs`, `total_received_pairs`, `total_amount`, `created_by`, `confirmed_by`, `confirmed_at`, `created_at`, `updated_at`
- `purchase_lines`: `id`, `purchase_id` FK, `design_id` FK, `color_id` FK, `packing_type`, `packet_count`, `per_pair_rate`, `ordered_pairs`, `received_pairs`, `line_amount`
- `purchase_line_size_quantities`: `id`, `purchase_line_id` FK, `size` (`36..41`), `ordered_pairs`, `received_pairs`, UNIQUE `(purchase_line_id, size)`
- `inward_batches`: `id`, `batch_no` UNIQUE, `idempotency_key` UNIQUE, `purchase_id` FK, `factory_id` FK, `receiving_date`, `location_id` FK → `stock_locations`, `stock_transaction_id` UNIQUE FK → `stock_transactions`, `total_received_pairs`, `notes`, `received_by`, `status` (`'confirmed'`), `created_at`
- `inward_batch_lines`: `id`, `batch_id` FK, `purchase_line_id` FK, `design_id` FK, `color_id` FK, `received_pairs`
- `inward_batch_size_quantities`: `id`, `batch_line_id` FK, `size` (`36..41`), `received_pairs`, UNIQUE `(batch_line_id, size)`

All foreign keys, unique constraints, and indexes are enforced in SQLite. Zero duplicate stock tables are created.
