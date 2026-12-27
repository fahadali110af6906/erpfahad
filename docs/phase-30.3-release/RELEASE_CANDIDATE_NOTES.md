# AF Shoes ERP v6.0 — Phase 30.3 Release Candidate Notes

**Version:** `0.3.0` (Phase 30.3 RC)  
**Branch:** `phase-30.3-final-integration-release`  
**Integrated `main` Commit:** `7f480c2c9380828b4e79516c883d691706f6784f`  
**Original `main` Backup Tag:** `backup-main-pre-phase-30.3` (`2df976aa637967d96510dab8a5dde1714123d89f`)  
**Database Schema Version:** `16` (16 forward-only SQLite migrations)  
**Locked UI Reference SHA-256:** `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`  

---

## 1. Git Integration History (Fast-Forward Only)

| Step | Branch | Commit |
| --- | --- | --- |
| Original `main` | `main` (tagged `backup-main-pre-phase-30.3`) | `2df976aa637967d96510dab8a5dde1714123d89f` |
| 1 | `phase-30.1-print-setup-management` (includes `phase-29.1`, `phase-29.2`, `phase-29.3` @ `11d0e638cddfeebbe36ecd2e4fc93981656da4c5`) | `4f6f5d09f293815539b238da393eaaa5ff6fa5a4` |
| 2 | `phase-30.2-remaining-functional-completion` | `e7b62db5e33c2ec342231082ffad0bc400478797` |
| 3 | `phase-30.2.1-final-functional-gaps` | `7f480c2c9380828b4e79516c883d691706f6784f` |

All original feature branches remain preserved and untouched.

---

## 2. Complete Feature Inventory (12 / 12 Ribbon Tiles Live)

1. **Product Catalog & Designs** (immutable article codes, colors, offline images).
2. **Stock & Inventory** (strict 6-pair / 12-pair complete packets, sizes 36–41, opening stock, adjustments, transfers, damaged/wasted Owner-only exceptions, clearance sales with `max(0, cost - sale)` recovery).
3. **Factory Purchases & Goods Inward** (PO-only vs actual received goods payable posting, partial complete-packet inward).
4. **Raw Materials** (catalog, suppliers, WAC valuation, factory issues, returns, wastage).
5. **Production & Work Orders** (BOM, labor cost, finished-goods strict-packet inward).
6. **Unified Factory Ledger** (opening balance, payable/advance buckets, payments, cheques, deductions, reversals, PDF/Print statements & vouchers).
7. **Customer Master & Sales** (immutable `CUS-0001`, historical imports, wholesale orders & bookings, draft invoices, Owner approval to `SINV-000001`, PDF export).
8. **Customer Receipts & Claims** (multi-method receipts, cheque lifecycle, advances, mixed-factory defective claims, factory recovery).
9. **Repairs Management** (factory-paid repair costs, direct customer return without entering sellable stock).
10. **Delivery Management** (riders, delivery jobs from approved invoices only, proof of delivery, failed/redelivery tracking, challans).
11. **Cash & Bank Management** (cash, banks, JazzCash/Easypaisa wallets, vouchers, transfers, daily closing, bank reconciliation).
12. **Staff & Payroll Management** (Owner-only, fixed 30-day monthly divisor, half-day % block when unconfigured, weekly off-day/paid-off/incomplete-week policy, auto OT when configured, two-bucket `salary_payable` / `advance_receivable`, receipts & statements).
- **System Settings:** Users & RBAC, Security Timeout, Immutable Audit Trail, Backup & Restore (AES-256-GCM optional, WAL-consistent, rollback journal), Print Setup (A4/A5/Letter/Thermal 58mm/80mm, offline PNG logo embedding).
- **Reports & Business Analytics:** Executive KPIs, Sales Breakdown, Customer Aging (DR/CR), Factories & Recovery, Documented Margin, CSV + PDF/Print.

---

## 3. Database & Migration Summary

- Schema version: **16** (`v1`–`v16` sequential forward-only migrations).
- SQLite integrity & foreign-key checks verified across automated tests.
- Immutable triggers on financial ledgers, salary history, employee codes, and audit logs.
- Print settings (`print-settings.json`) and payroll policy (`payroll-policy.json`) persist atomically in `dataDir`.

---

## 4. Automated Verification Summary

- **Vitest (`npm.cmd run test`):** `TEST_EXIT=0` — **28 / 28 test files, 129 / 129 tests passed** (0 failed, 0 skipped).
- **TypeScript (`npm.cmd run typecheck`):** `TYPECHECK_EXIT=0`.
- **Production Build (`npm.cmd run build`):** `BUILD_EXIT=0`.
- **IPC Parity Audit:** `224 / 224` handlers matched 1:1 between `src/main/index.ts` and `src/preload/index.ts`; `0` duplicates.

---

## 5. Owner Manual Desktop Acceptance Checklist (Isolated Install Only)

> **Status:** `NOT PERFORMED` in this automated session. Complete on an isolated test folder (`AF_ERP_DATA_DIR`) before production rollout.

- [ ] 1. First Owner setup on an isolated installation.
- [ ] 2. Owner and Salesman login, logout, and lock/unlock.
- [ ] 3. Dashboard and all 12 horizontal ribbon tiles (no sidebar, no 13th tile).
- [ ] 4. Product creation and inventory matrix (6/12 packing only).
- [ ] 5. Purchase order and partial goods inward.
- [ ] 6. Wholesale order and bookings draft workflow.
- [ ] 7. Sales invoice Owner approval and stock/ledger posting.
- [ ] 8. Customer and factory ledger statements & DR/CR labels.
- [ ] 9. Customer receipts, factory payments, and cheque transitions.
- [ ] 10. Customer claims, factory recovery, and repairs (never entering sellable stock).
- [ ] 11. Delivery job creation, dispatch, POD, and challan print/PDF.
- [ ] 12. Clearance sale (complete 6/12 packets only).
- [ ] 13. Staff registration, attendance, payroll draft/policy/approval, payments, statements.
- [ ] 14. Manual backup (unencrypted & encrypted), verification, and restore on isolated data.
- [ ] 15. Print Setup, logo toggle, PDF export, and physical printer test (A4 / thermal).
- [ ] 16. System Settings tabs and clean application exit.

---

## 6. Installation, Backup & Recovery Instructions

- **Install:** Run the versioned NSIS installer (`release/phase30-3-rc/AF Shoes ERP v6.0-Setup-0.3.0.exe`). Because `deleteAppDataOnUninstall: false`, uninstalling preserves `%APPDATA%\af-shoes-erp` data.
- **Default Backup Location:** `Documents\AF-Shoes-ERP-Backups\` (created automatically).
- **Backup Best Practice:** Daily automatic unencrypted local backups run at startup. Keep periodic **AES-256-GCM encrypted** manual backups on an external USB/off-site drive.
- **Recovery:** Use **System Settings → Backup & Restore → Restore Wizard**. Restores validate checksums, SQLite integrity, foreign keys, and schema version before staging, require Owner password re-authentication, and roll back automatically on interruption or failure.

---

## 7. Release Candidate Installer Details

- **Path:** `release/phase30-3-rc/AF Shoes ERP v6.0-Setup-0.3.0.exe`
- **Size:** `133,643,891` bytes (~127.45 MB)
- **SHA-256:** `F49340C3E40690B7A19E8856696CD6308B199A030915F619DC10401A9FB7DCD5`
- **Version:** `0.3.0` (x64 NSIS, Electron `45.8.2`, `better-sqlite3` `13.2.0`)
- **Build Date:** `2026-12-27`
- **Git Commit:** `7f480c2c9380828b4e79516c883d691706f6784f`
- **Signing Status:** **Unsigned** (no code-signing certificate configured)
- **Existing Installers Preserved:** `release/AF Shoes ERP v6.0-Setup-0.3.0.exe` and `release/phase28-candidate/AF Shoes ERP v6.0-Setup-0.3.0.exe` were NOT overwritten.

---

## 8. Known Limitations

- **Unsigned Installer:** No EV/OV Windows code-signing certificate is configured; Windows SmartScreen may show an unknown publisher warning.
- **Hardware-Dependent Printing:** Physical A4/A5/Letter and 58mm/80mm thermal printers were not tested in this automated environment.
- **Packaged Electron Interactive UI Testing:** Native packaged Electron window interaction was not automated; complete Section 5 manually before production deployment.
- **No Genuine Upgrade Installer Test:** No separate prior release version exists for cross-version upgrade testing.
