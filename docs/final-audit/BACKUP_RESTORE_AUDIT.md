# Backup & Restore Audit — AF Shoes ERP

- **WAL-Consistent Online Backup:** Uses `better-sqlite3` backup API with temporary partial files, SHA-256 checksums, manifest metadata, and optional `product-images/` bundling — **Verified PASS**.
- **Encryption:** Optional manual/off-site AES-256-GCM using async `crypto.scrypt()`, random salt, 12-byte IV, auth tag; wrong password and tampering rejected — **Verified PASS**.
- **Retention & Auto Backup:** Daily unencrypted startup backup + retention (7 daily / 4 weekly / 3 monthly, max 2048 MB, always preserves last valid backup) — **Verified PASS**.
- **Staged Restore & Rollback:** Validates archive, checksums, SQLite integrity, FK checks, and schema version before staging; requires Owner password re-auth; rolls back both DB and `product-images/` on failure; recovers interrupted restore journal on startup — **Verified PASS**.
- **Isolated Mode Protection Fix (`AUD-004`):** Fixed all 7 interactive `backup:*` IPC handlers in `src/main/index.ts` to use `isolationConfig.documentsBackupRoot` so test-mode backup/delete/retention never touches real `Documents\AF-Shoes-ERP-Backups\` — **FIXED AND VERIFIED**.
- **Real Data Protection:** Production backups and `%APPDATA%\af-shoes-erp` were never touched — **Verified PASS**.
