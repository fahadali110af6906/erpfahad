# PHASE 09.5 — IMPLEMENTATION SEQUENCE (Proposal Only)

Execute on a new branch `phase-09.5-backup-restore` off `main` (`5a7668049a974dd541458e6199dc352b201c6838`) **after Owner approval**:

1. **09.5.1 — Core Backup Engine & Async Encryption:** `backupService.ts`, `backupCrypto.ts` (AES-256-GCM + **async `crypto.scrypt()`** + key zeroing), `await db.backup()` WAL-consistent snapshot, `manifest.json`, `product-images/` packaging, atomic `.partial` rename, path-traversal-safe archive validation, SHA-256 verification.
2. **09.5.2 — Config, Retention & Daily Auto-Backup:** `Documents\AF-Shoes-ERP-Backups\` known-folder resolution, `backup-config.json`, `backup-catalog.json`, unencrypted daily startup check, safe retention pruner (`7/4/3/2048 MB`, cap-conflict warning, last-valid lock).
3. **09.5.3 — Coordinated Restore & Journaled Crash Recovery:** Extend `db.ts` `restoreDatabaseFromBackup()` with durable `restore-in-progress.json` journal, coordinated DB + `product-images/` ordered activation, full rollback, and startup crash/power-loss recovery matrix.
4. **09.5.4 — IPC, Preload & Owner-Only RBAC:** Wire 13 `backup:*` IPC handlers (`db.backup_restore` + password re-auth on restore) + audit events.
5. **09.5.5 — System Settings UI & E2E:** Vue components inside `system-settings` (12 screens, English LTR / Urdu RTL), Vitest suite + Electron 45 E2E, full regression pass (84/84 + new tests).

**Gate:** Each subphase requires passing `npm.cmd run test`, `typecheck`, and `build` before advancing. Merge into `main` before starting Phase 10.
