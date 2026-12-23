# PHASE 09.5 — BUSINESS RULES

| Rule ID | Rule |
|---|---|
| **BK-01** | **Owner-Only Access:** Backup creation, verification, retention settings, restore, and recovery troubleshooting require authenticated Owner holding `db.backup_restore`. Salesman is strictly denied at UI, IPC, and service layers. |
| **BK-02** | **Complete Business Package:** Every standard backup includes the SQLite database snapshot AND `product-images/` attachments plus `manifest.json` metadata. Logs, temp files, `.env`, secrets, and unrelated user files are excluded. |
| **BK-03** | **Never Delete Last Valid Backup:** Automatic retention cleanup MUST retain at least **1 verified valid backup** even if older than all retention thresholds. |
| **BK-04** | **Never Delete Active Restore Source:** A backup currently being validated or restored is locked from retention cleanup. |
| **BK-05** | **Safety Backup Mandatory Before Restore:** No restore may overwrite the live DB without first creating a preserved pre-restore safety backup (even if live DB is corrupted, raw copy fallback applies). |
| **BK-06** | **Never Replace Live DB With Unvalidated Backup:** Format, manifest, SHA-256, `integrity_check`, `foreign_key_check`, and schema compatibility MUST pass in staging **before** closing/replacing live DB. |
| **BK-07** | **Newer-Version Backup Blocked:** A backup with `schemaVersion > currentAppMaxSchemaVersion` MUST be **blocked** from restore (downgrade could corrupt data). |
| **BK-08** | **Older-Version Backup Safe Upgrade:** A backup with `schemaVersion < currentAppMaxSchemaVersion` MAY be restored after warning the Owner that pending additive migrations will run automatically on reopen. |
| **BK-09** | **Hybrid Encryption & No Stored Password (`OQ-02`):** Automatic daily local backups in `Documents\AF-Shoes-ERP-Backups\` are unencrypted (clearly labeled). Manual/USB backups offer optional AES-256-GCM using async `crypto.scrypt()`. Password is never stored; lost password = permanently unrecoverable. |
| **BK-10** | **Session Invalidation Post-Restore:** Consistent with Phase 07/09 security, every successful restore invalidates the in-memory authenticated session (`invalidateSession('database_restored')`) and forces fresh login. |
| **BK-11** | **Disk-Space Pre-Check:** Backup and restore check free disk space (`>= 2 × estimatedPackageSize + 50 MB` buffer) before writing. |
| **BK-12** | **Audit Recording:** Backup created/failed, verification run, retention cleanup, settings change, and restore attempted/succeeded/rolled-back are recorded in `auth_audit_logs` (with zero passwords/keys). |
