# PHASE 09.5 — ACCEPTANCE CRITERIA

- [ ] Manual backup uses `better-sqlite3@13.2.0` async `await db.backup()` to create a verified `.afbak` (or `.afbak.enc`) containing consistent SQLite DB + `product-images/` + `manifest.json` with valid SHA-256 checksums.
- [ ] Approved default folder `Documents\AF-Shoes-ERP-Backups\` resolved via known folder API (same-disk warning displayed).
- [ ] Daily startup auto-backup runs unencrypted (clearly labeled); manual/USB backups support optional AES-256-GCM using **async `crypto.scrypt()`** (`N=32768, r=8, p=1, maxmem=64MB`) with key buffer zeroing.
- [ ] Retention enforces `7 daily / 4 weekly / 3 monthly / 2,048 MB cap`; stops & warns on cap conflict; never deletes last valid or active restore backup.
- [ ] Archive validation rejects absolute paths, `..` traversal, duplicate entries, unexpected files, and oversize bombs.
- [ ] Coordinated restore handles BOTH `af-shoes-erp.db` and `product-images/` via durable `restore-in-progress.json` journal, ordered activation, full rollback, and startup crash recovery (no mixed old/new state).
- [ ] Newer-version backups are blocked; older-version backups upgrade cleanly after warning.
- [ ] Pre-restore safety backup is always preserved; fault injection rolls back DB + images cleanly; `restore-in-progress.json` triggers startup recovery check.
- [ ] All 13 `backup:*` IPCs enforce Owner-only `db.backup_restore` (plus password re-auth on restore); Salesman denied everywhere.
- [ ] Session is invalidated after every successful restore.
- [ ] All 12 UI screens fit inside **System Settings** (exact 12 ribbon tiles, Urdu RTL + English LTR, 0 overflow at `1366×768` & `2688×1512`).
- [ ] All **84/84** Phase 03–09 regression tests + new Phase 09.5 tests pass, `typecheck` & `build` clean.
- [ ] Standalone clickable prototype at `docs/phase-09.5-backup-restore/prototype/` verified in real Chromium.
