# PHASE 09.5 — TEST STRATEGY

All tests run in isolated temporary directories with synthetic databases and synthetic product images (never touching real ERP data).

| # | Test Case | Expected Result |
|---|---|---|
| 1 | Async `crypto.scrypt()` encryption success & failure | Non-blocking derivation; round-trip decrypt succeeds; wrong password fails cleanly |
| 2 | Wrong password / GCM auth-tag failure | Rejects decryption cleanly; zero partial files left behind |
| 3 | Encrypted archive corruption | Tampered bytes detected by GCM tag & SHA-256 before restore staging |
| 4 | Manifest tampering | Mismatched DB/image SHA-256 or invalid schema version blocks restore |
| 5 | Path traversal & duplicate archive paths | Rejects `../`, absolute paths, duplicate entries, unexpected files, oversize bombs |
| 6 | Missing / unexpected / checksum-mismatched product images | Validation flags exact file mismatch and blocks restore swap |
| 7 | Disk full during staging | Fails cleanly before closing/touching active DB or images |
| 8 | Crash after DB activation, before image activation | Startup recovery rolls DB back so no mixed old/new state remains |
| 9 | Crash after image activation, before final validation | Startup recovery validates both; finalizes if valid or rolls back both |
| 10 | Crash after final validation, before journal cleanup | Startup recovery cleans displaced temp files & journal, forces fresh login |
| 11 | Recovery journal corruption / ambiguous state | Halts normal UI, enters Recovery-Required screen, preserves all files |
| 12 | Coordinated restore & rollback of BOTH DB + images | Both succeed together or both roll back together; zero mixed state |
| 13 | Last valid backup preservation | Retention cleanup refuses to delete the last verified valid backup |
| 14 | Retention storage-cap conflict | Stops cleanup & reports warning rather than deleting protected backups |
| 15 | Startup recovery before normal UI | App detects `restore-in-progress.json` before rendering normal workspace |
| 16 | Owner-only RBAC & Salesman denial | All 13 `backup:*` IPCs & services deny Salesman & unauthenticated callers |
| 17 | Existing Phase 03–09 regressions | All **84/84** existing Vitest tests continue passing |
