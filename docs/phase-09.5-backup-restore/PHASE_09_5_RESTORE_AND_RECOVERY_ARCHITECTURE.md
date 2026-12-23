# PHASE 09.5 — RESTORE AND RECOVERY ARCHITECTURE
## Coordinated Application-Level Recovery (SQLite DB + `product-images/`)

> **Architectural Honesty:** SQLite does **not** provide a single transaction spanning both the database file and the filesystem (`product-images/`). Phase 09.5 therefore implements a **coordinated, journaled, application-level recovery workflow** reusing `restoreDatabaseFromBackup()` from `src/main/database/db.ts`.

---

## 1. Six-Stage Coordinated Restore Pipeline

1. **Preflight (Zero Production Changes):** Verify Owner `db.backup_restore` + password re-auth, check disk space (`>= 2× package + 50 MB`), validate archive format, path safety (no absolute paths / `..` / duplicates / unexpected entries / size bombs), decrypt async (if `.afbak.enc`), validate `manifest.json`, verify DB & image SHA-256 checksums, readonly `integrity_check` + `foreign_key_check`, and schema compatibility (block newer schema; warn & upgrade older).
2. **Staging:** Extract replacement `af-shoes-erp.db` and `product-images/` into `<dataDir>/.restore-stage-<opId>/`. Live files remain untouched.
3. **Durable Recovery Journal (`restore-in-progress.json`):** Written via write-to-temp + `fsyncSync()` + atomic `renameSync()`. Contains **only** non-sensitive metadata:
   - `operationId`, `backupId`, `stage`, `startedAtUtc`
   - `originalDbPath`, `stagedDbPath`, `safetyDbPath`, `displacedDbPath`
   - `originalImagesDir`, `stagedImagesDir`, `safetyImagesDir`, `displacedImagesDir`
   - Boolean flags: `oldMovedAside`, `newDbActivated`, `newImagesActivated`, `finalValidationPassed`
   - **NEVER** contains passwords, encryption keys, or customer data.
4. **Ordered Activation:**
   - Close active DB connection; create safety backups of BOTH live DB and live `product-images/`.
   - Remove stale `-wal`/`-shm` sidecars; move live DB → `displacedDbPath`; update journal.
   - Move `stagedDbPath` → `originalDbPath`; set `newDbActivated = true`; flush journal.
   - Move live `product-images/` → `displacedImagesDir`; move `stagedImagesDir` → `originalImagesDir`; set `newImagesActivated = true`; flush journal.
   - Reopen DB via `initDatabase()`, run `integrity_check` + `foreign_key_check`, verify expected image inventory exists; set `finalValidationPassed = true`; flush journal.
5. **Finalize:** Delete displaced temp copies (keep safety backups!), delete `restore-in-progress.json`, invalidate in-memory session (`invalidateSession('database_restored')`), write `backup.restored` audit event.
6. **Rollback on Any Error:** Close DB → remove `-wal`/`-shm` → restore displaced DB **AND** displaced `product-images/` (falling back to safety backups) → verify both previous resources → preserve safety backups → record outcome → never silently leave a mixed old/new state.

## 2. Crash & Power-Loss Startup Recovery Matrix

On startup (before normal UI loads), if `restore-in-progress.json` exists:

| Crash Point (Journal Flags) | Recovery Action |
|---|---|
| `newDbActivated=false, newImagesActivated=false` | Roll back cleanly (ensure original DB + images remain active); delete staging & journal. |
| `newDbActivated=true, newImagesActivated=false` | Roll back DB to `displacedDbPath` (or safety backup) so DB and images stay matched; do NOT leave mixed state. |
| `newDbActivated=true, newImagesActivated=true, finalValidationPassed=false` | Run full validation on active DB + images. If valid → finalize & clean journal; if invalid → roll back **both** to displaced/safety copies. |
| `finalValidationPassed=true` (crash before journal cleanup) | Verify active DB + images once, remove displaced copies, delete journal, force fresh login. |
| Corrupt journal or ambiguous state | **Never guess.** Halt normal business UI, enter Recovery-Required screen, preserve all files & safety backups, display clear Owner instructions. |
