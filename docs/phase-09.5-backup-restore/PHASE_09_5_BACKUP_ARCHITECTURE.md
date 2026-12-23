# PHASE 09.5 — BACKUP ARCHITECTURE

## 1. Verified `better-sqlite3` Online Backup API
Verified directly against installed **`better-sqlite3@13.2.0`** (`node_modules/better-sqlite3/lib/methods/backup.js`):
- **Signature:** `await db.backup(filename, options)` (returns a `Promise`).
- Uses `setImmediate` stepping internally (`backup.transfer(rate)`), keeping Electron's Main Process responsive.
- Supports `{ attached?: string, progress?: ({ totalPages, remainingPages }) => number }`.
- **Why raw `copyFileSync` is insufficient in WAL mode:** Active uncommitted or uncheckpointed WAL frames can be missed or torn during a raw file copy, yielding a corrupt or stale backup. Online `db.backup()` guarantees a transactionally consistent snapshot.

## 2. Atomic Creation Pipeline
1. Verify Owner `db.backup_restore`, target folder writability (`Documents\AF-Shoes-ERP-Backups\` or alternate), and free disk space (`>= 2× estimated size + 50 MB`).
2. Create temp workspace `<dest>/.tmp-<uuid>/`.
3. Run `await db.backup(tempDbPath)` → validate readonly `integrity_check === 'ok'` & `foreign_key_check === 0` → compute SHA-256.
4. Copy `product-images/` (when included) → compute SHA-256 for every file.
5. Build `manifest.json` (v1) + package into `.afbak.partial` (if manual encrypted, encrypt asynchronously via `crypto.scrypt()` + AES-256-GCM into `.afbak.enc.partial`).
6. Re-verify archive structure/checksum (and GCM header/tag if encrypted).
7. Atomically `renameSync()` `.partial` → final `.afbak` / `.afbak.enc`.
8. Update `backup-catalog.json` & append `backup.created` audit event.
9. Remove temp files without touching any existing valid backup; run safe retention cleanup.

## 3. Retention Rules (Approved `OQ-03`)
- **Defaults:** **7 daily**, **4 weekly**, **3 monthly**, **2,048 MB cap**.
- **Deterministic Slot Selection:** Each verified backup is evaluated top-down (monthly → weekly → daily) keeping the newest valid backup per distinct period bucket without double-counting slots ambiguously.
- **Hard Protections:** Never deletes invalid/incomplete `.partial` files as valid backups; never deletes the last valid backup; never deletes active restore targets or in-flight backups.
- **Storage-Cap Conflict:** If total size still exceeds 2,048 MB after pruning all eligible expired backups, **stop cleanup and report the conflict** to the Owner instead of deleting protected backups.
