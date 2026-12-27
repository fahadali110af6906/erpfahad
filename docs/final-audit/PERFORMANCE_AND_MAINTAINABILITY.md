# Performance & Maintainability Audit — AF Shoes ERP

- **SQLite & Query Hygiene:** Indexes created across primary lookup columns (`status`, `name`, `design_id`, `employee_code`, `period_year/month`, `customer_code`). Audit queries use paginated `LIMIT`/`OFFSET` (default 50 rows). — **Verified PASS**.
- **Memory & Footprint (8 GB RAM Target):** Renderer bundle `1,353.82 kB` JS + `90.58 kB` CSS; main bundle `909.42 kB`. Hidden print/PDF `BrowserWindow` instances are deterministically destroyed in `finally` blocks to prevent memory leaks. — **Verified PASS**.
- **Async Crypto Hygiene:** AES-256-GCM backup key derivation uses asynchronous `crypto.scrypt()` so the main process stays responsive. — **Verified PASS**.
- **Maintainability Observation (INFO):** `src/main/index.ts` (~2,820 lines) and `src/main/database/db.ts` (~3,859 lines) are large monolithic files. They are well-structured and pass strict TypeScript checks, but splitting IPC registration into per-domain modules is a recommended post-release refactor.
