# PHASE 05 TEST PLAN

All 20 acceptance criteria will be executed against real Electron `45.8.2` + `better-sqlite3` on an isolated temporary database directory:

1. Opening `10 × 6-pair` packets creates `10` pairs in each size `36–41`.
2. Opening `5 × 12-pair` packets creates `10` pairs in each size `36–41`.
3. Stock is correctly separated by design.
4. Stock is correctly separated by color.
5. Stock is correctly separated by location (`Main Shop` vs `Main Warehouse`).
6. `6-pair` and `12-pair` pack availability are NOT double-counted.
7. Transfer decreases source and increases destination atomically under one reference.
8. Failed transfer (insufficient stock) leaves both locations unchanged.
9. Stock adjustment rejects missing/blank reason.
10. Unauthorized adjustment / opening stock attempt is rejected by main-process authorization guard.
11. Negative stock is prevented on decreases and transfers.
12. Incomplete size quantities remain visible and are not counted as complete packets.
13. Ledger history & balances remain intact after DB close & reopen (simulated restart).
14. Migration v2 runs safely on an existing Phase 04 v1 database without losing Phase 04 catalog records.
15. Search & filters work correctly across Overview, Matrix, Ledger, and Reports.
16. Existing Phase 04 Product Catalog remains functional.
17. Existing Phase 04 Design Form remains functional.
18. Existing Phase 03 Dashboard remains functional (no left sidebar, 6 KPIs, 12 ribbons).
19. Urdu RTL layout mirroring remains functional.
20. Zero new console errors or unhandled IPC errors.

Plus full balance-to-ledger reconciliation check (`reconcileStockBalances`) confirming **0 discrepancies**, and visual screenshot captures at `1366×768` and `1920×1080` for every Phase 05 screen.
