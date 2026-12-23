# PHASE 09.5 — DATABASE AND FILE ARCHITECTURE

## 1. Archive Structure (`.afbak` / `.afbak.enc`)
```text
backup-AF-2026-12-23T11-00-00Z-manual.afbak
├── manifest.json              # Format v1 + schema/app version + SHA-256s
├── af-shoes-erp.db            # WAL-consistent snapshot via db.backup()
└── product-images/            # All product image attachments
    └── <uuid>.jpg
```

## 2. Archive Security & Validation Rules
Before extracting any entry from `.afbak` (or decrypted `.afbak.enc`):
- Reject **absolute paths** (`C:\...`, `/...`).
- Reject **`..` path traversal** segments (`normalize()` check must stay strictly inside staging root).
- Reject **duplicate entry names**.
- Reject **unexpected files** (only `manifest.json`, `af-shoes-erp.db`, and `product-images/<safe-filename>` permitted).
- Enforce **maximum uncompressed size limits** (prevent archive decompression bombs).
- Reject **malformed or truncated manifest metadata**.
- Legacy Phase 07 raw `.bak` files remain accepted with explicit `Legacy Raw SQLite — No Manifest/Images` badge.

## 3. Local Disk Metadata (No SQLite Schema Migration Required)
- `Documents\AF-Shoes-ERP-Backups\` — approved default managed backup folder (`app.getPath('documents')`).
- `join(dataDir, 'backup-config.json')` — folder, daily toggle, retention settings (zero passwords!).
- `join(dataDir, 'backup-catalog.json')` — cached history index (rebuilt by scanning folder).
- `join(dataDir, 'restore-in-progress.json')` — durable crash-recovery journal (fsync + atomic rename, zero secrets).
