# PHASE 09.5 — UI DESIGN
## System Settings Integration (12-Tile Locked Shell Preserved)

> **Shell Lock:** Exactly **12 horizontal ribbon tiles**, no 13th tile, no vertical sidebar. All Backup & Restore screens live inside **`system-settings` → Backup & Restore** (Owner-only tab).  
> **Reference Prototype:** `docs/phase-09.5-backup-restore/prototype/index.html` *(synthetic demo data only)*.

---

## 1. Twelve Required Screens

| # | Screen | Location | Key Elements |
|---|---|---|---|
| 1 | **Backup Dashboard** | System Settings → Backup & Restore → Overview | Last backup timestamp, status badge (`Healthy` / `Due` / `Warning`), total backups, disk usage, primary `Backup Now` & `Restore Backup` CTAs |
| 2 | **Manual Backup** | Modal / Panel | Destination folder picker, optional AES-256-GCM encryption toggle + password/confirm + lost-password warning, include images toggle (default ON), progress bar, verified result |
| 3 | **Automatic Backup Settings** | Subtab: Settings | Enable startup daily check, daily backup target folder, pre-migration/pre-restore always-on locks |
| 4 | **Backup History** | Subtab: History | Table: Timestamp, Trigger (`manual`/`daily`/`pre-migration`/`pre-restore`), Format/Encrypted, Size, Schema v#, Integrity Status, Actions (`Details`, `Verify`, `Restore`, `Delete`) |
| 5 | **Backup Details** | Modal / Drawer | Full manifest: Backup ID, App Version, Schema Version, DB SHA-256, Image count & total bytes, Encryption cipher metadata, Verification history |
| 6 | **Restore Wizard** | Subtab: Restore (Step 1) | File picker (`.afbak` / `.afbak.enc` / legacy `.bak`) + password input if encrypted |
| 7 | **Backup Validation Results** | Restore Step 2 | Pass/fail checklist: Format, Manifest, SHA-256, Decryption Auth Tag, `integrity_check`, `foreign_key_check`, Schema Compatibility, Attachments |
| 8 | **Restore Confirmation** | Restore Step 3 | Red warning banner, backup date/version vs current date/version, Owner password re-auth, mandatory confirmation checkbox |
| 9 | **Restore Progress** | Restore Step 4 | Live stepped progress: Staging → Safety Backup → Close DB → Replace DB & Images → Reopen & Verify → Complete |
| 10 | **Restore Success / Failure** | Restore Step 5 | Success summary (forces fresh login) OR Failure rollback report with safety backup path |
| 11 | **Retention Settings** | Subtab: Retention | Daily (default 7), Weekly (default 4), Monthly (default 3), Max Storage MB (default 2048 MB), dry-run cleanup preview, invariant notice ("Last valid backup is never deleted") |
| 12 | **Recovery & Troubleshooting** | Subtab: Recovery | Interrupted restore journal (`restore-in-progress.json`) check, coordinated DB + `product-images/` status, recovery-required state banner, safety backups list, manual recovery instructions, disk space, "Run Health Check" button |

*Additional Approved UI Warnings:* Same-disk failure warning beside `Documents\AF-Shoes-ERP-Backups\`, explicit `Unencrypted` badge on daily local backups, password-loss warning for AES-256-GCM manual/USB backups, and 2,048 MB cap conflict alert.

All screens support **English LTR** and **Urdu RTL (`dir="rtl"`)**, keeping paths, checksums, timestamps, and sizes isolated LTR.
