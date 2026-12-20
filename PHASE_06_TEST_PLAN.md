# PHASE 06 TEST PLAN

All 27 minimum acceptance checks will execute against a real temporary SQLite database (upgraded from a seeded Phase 05 v2 DB) inside live Electron `45.8.2`:

1. Factory creation.
2. Factory editing.
3. Factory deactivation (blocks new purchases, keeps history).
4. Purchase draft creation (does NOT touch stock).
5. Purchase draft editing.
6. Correct `6-pair` calculations.
7. Correct `12-pair` calculations.
8. Per-pair price & purchase total calculations.
9. Multiple products in one purchase.
10. Multiple colors.
11. Size-wise quantities (`36–41`).
12. Full receiving.
13. Partial receiving (e.g. `72` of `120` → `48` pending).
14. Multiple inward batches.
15. Pending quantity calculation per line/color/size.
16. Prevent over-receiving.
17. Duplicate confirmation / idempotency prevention.
18. Correct stock location update (`Main Shop` vs `Main Warehouse`).
19. Stock ledger integration (`movement_type = 'factory_purchase_inward'`).
20. Stock balance reconciliation (`0` discrepancies).
21. Database rollback on failure.
22. Phase 03 Dashboard regression.
23. Phase 04 Product Catalog regression.
24. Phase 05 Stock & Inventory regression.
25. Urdu RTL regression.
26. Authorization guard checks.
27. Concurrent / repeat confirmation safety (unique `idempotency_key` + `batch_no`).
