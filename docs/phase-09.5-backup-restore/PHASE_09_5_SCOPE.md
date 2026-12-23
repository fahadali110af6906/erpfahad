# PHASE 09.5 — SCOPE
## Backup & Restore (Offline-First Windows Desktop ERP)

> **Status:** READY FOR OWNER REVIEW — PRODUCTION IMPLEMENTATION NOT AUTHORIZED  
> **Baseline:** `main` @ `5a7668049a974dd541458e6199dc352b201c6838`  
> **Documentation Path:** `docs/phase-09.5-backup-restore/`  
> **Prerequisite Position:** Executes **before** Phase 10 (Customer Master, Sales Invoices & Customer Ledger) production implementation.

---

## 1. Objective

Deliver a reliable, Owner-only, non-technical **Backup, Verification, Retention, Encryption & Staged Restore** system inside the existing **System Settings** ribbon tile — building directly on the hardened Phase 07 restore core in `src/main/database/db.ts`.

## 2. In Scope

- **Manual Backup** (Owner-only "Backup Now", user-selectable destination, progress, result summary, post-creation verification).
- **Automatic Backups** (startup daily check, pre-migration hook reuse, pre-restore safety backup, optional pre-destructive hook).
- **Complete Backup Package** (consistent SQLite snapshot via `better-sqlite3` online `backup()` API + `product-images/` attachments + `manifest.json` with SHA-256 checksums, app/schema version, timestamp, format version).
- **Optional AES-256-GCM Encrypted Backup Archives** (hybrid policy `OQ-02`: daily auto local backups unencrypted; manual/USB backups optionally encrypted via **async `crypto.scrypt()`** KDF, random salt & 12-byte IV, 16-byte GCM auth tag, zero hardcoded keys, zero plaintext passwords stored).
- **Configurable Retention Policy** (daily / weekly / monthly counts, max storage cap, auto-cleanup, **never deletes the last valid backup or active restore target**).
- **Staged Restore Wizard** (select → validate format/manifest/SHA-256/integrity/FK/schema compatibility → warn → password re-auth & explicit confirmation → safety backup → staged atomic swap → reopen & verify → rollback on failure → audit trail).
- **Startup Crash/Interrupted Restore Recovery** (recovery marker detection on boot).
- **UI & Standalone Prototype** hosted inside the existing **System Settings** tile (12-tile locked ribbon preserved).

## 3. Out of Scope

- Cloud backups, S3/Google Drive sync, or external servers (ERP is offline-first).
- Background Windows service or OS Task Scheduler daemon (triggers run inside Electron lifecycle).
- Stored/escrowed backup password recovery (lost password = unrecoverable encrypted archive).
- Changes to Phase 03–09 business modules or Phase 10 production implementation.
- Salesman access to any backup, restore, retention, or recovery setting.
