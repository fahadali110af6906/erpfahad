# AF Shoes ERP v6.0 — Release Readiness & User Guide
## رہائی اور استعمال کی مختصر ہدایت نامہ (English & اردو)

**Application Version:** `0.3.0` (`AF Shoes ERP v6.0`)  
**Database Schema Version:** `15` (Migrations v1–v15)  
**Locked UI Reference SHA-256:** `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`

---

## 1. Security & Architecture Audit Summary
- **Electron Renderer Isolation:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- **Preload Bridge:** Safe `contextBridge.exposeInMainWorld('afErp', api)` — zero raw `ipcRenderer` or Node.js access in Vue renderer.
- **Database Access:** Main-process only (`better-sqlite3` with `WAL`, `foreign_keys = ON`, `busy_timeout = 5000`).
- **Input Validation:** Zod 4 schemas validate every IPC boundary.
- **Authorization (RBAC):** Strict two-role model (`owner` / `salesman`) enforced fail-closed in the main process and service layer. Non-delegable Owner-only keys are additionally blocked by SQLite triggers on `user_permissions`.
- **Authentication & Audit:** Salted `scrypt` password hashes, hashed recovery codes, fixed lockout (5 attempts / 15 minutes), inactivity auto-lock, and immutable append-only `auth_audit_logs` with recursive secret redaction.
- **Uninstall Safety:** `electron-builder.yml` sets `deleteAppDataOnUninstall: false` — uninstalling the app never deletes the database, product images, or backups.

## 2. First-Time Owner Setup (پہلی بار مالک اکاؤنٹ سیٹ اپ)
1. Launch **AF Shoes ERP v6.0** on Windows.
2. On first launch, enter Owner display name, immutable username (lowercase, 3–40 chars), and a strong password (minimum 10 characters).
3. **CRITICAL / اہم:** Save the generated **Owner Recovery Code** offline in a safe place (paper/safe). It is displayed once and stored only as a cryptographic hash.
4. Create Salesman accounts in **System Settings → Users** and grant only required permissions.

## 3. Backup & Restore (بیک اپ اور بحالی)
- **Automatic Daily Backup:** Saved locally to `Documents\AF-Shoes-ERP-Backups\` (unencrypted) with retention policy `7 daily / 4 weekly / 3 monthly` (max `2048 MB`).
- **Manual / Off-site Backup:** Available to Owner in **System Settings → Backup & Restore** with optional **AES-256-GCM** encryption (`scrypt` key derivation).
- **Pre-Migration & Pre-Restore Safety Backups:** Created automatically before applying any schema upgrade or database restore.
- **Restore Recovery:** Staged verification (`integrity_check`, `foreign_key_check`, SHA-256 manifest check) runs before replacing the live DB; interrupted restores are automatically recovered on startup via journal.

## 4. Non-Negotiable Business Rules
- Normal packing supports **ONLY** complete `6-pair` (1 each of 36–41) and `12-pair` (2 each of 36–41) packets.
- Factory & artisan share one unified entity (`factories.id`).
- Posted financial entries (customer ledger, factory ledger, cash/bank ledger, raw material ledger, repair/delivery events) are **immutable** — corrections use auditable reversals.
- Defective customer claim pairs and repaired shoes **never** enter sellable stock.
- Clearance factory recovery formula is strictly `max(0, purchase cost − clearance sale price)`.

## 5. Known Limitations & Pre-Release Notes
- Automated unit/integration coverage verifies repositories, migrations, RBAC, and E2E journeys in isolated SQLite databases; manual Windows NSIS installer clean-install/upgrade/uninstall smoke test should be performed on a clean target Windows machine before production rollout.
- Interactive Playwright visual regression across Urdu RTL / English LTR at `1366×768` and `2688×1512` should be re-run before final customer sign-off if any UI layout changes are made.
- GitHub default branch must be switched manually to `main` in repository settings (if not already updated).
