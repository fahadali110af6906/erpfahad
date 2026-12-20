# PHASE 06 PURCHASE BUSINESS RULES

1. **Active Factory Required:** New purchases may only select `active` factories. Historical purchases remain accessible if a factory is later deactivated.
2. **Active Product & Color Only:** Purchase lines may only reference existing active Phase 04 designs, their colors, and enabled packing types (`6-pair` / `12-pair`).
3. **Complete Packet Rule:** `6-pair` = 1 pair each `36–41`; `12-pair` = 2 pairs each `36–41`. Line `ordered_pairs` = packet count × (6 or 12). Line amount = `ordered_pairs × per_pair_rate`.
4. **Draft vs. Confirmed:** Draft purchases never modify stock or create stock ledger rows.
5. **Partial & Full Receiving:** Only received pairs enter stock at the chosen Phase 05 `stock_locations` record. Pending quantities are tracked independently per `(purchase_line, size)`. Over-receiving is strictly rejected.
6. **Atomic Idempotent Integration:** Every inward confirmation writes the inward batch, `stock_transactions` (`'factory_purchase_inward'`), `stock_transaction_lines`, updates `stock_balances`, and updates purchase received quantities/status inside **one** SQLite transaction guarded by a unique `idempotency_key` and `batch_no`.
7. **Authorization:** Main-process `requireOwnerRole()` enforces owner authorization for creating/editing/confirming purchases, deactivating factories, and confirming inward batches. Renderer-provided user IDs/roles are ignored.
8. **No Financial Ledger Claims:** Purchase amount totals represent ordered value only — NOT paid amounts or factory account balances.
