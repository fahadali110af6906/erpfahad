# AF Shoes ERP — Phase 30.4 Safe Manual Acceptance Guide

> **CRITICAL WARNING:** NEVER open, test, migrate, reset, or restore into the production data directory `%APPDATA%\af-shoes-erp`. All manual acceptance testing MUST run strictly in isolated test mode using synthetic records only.

---

## 1. Verified Git Baseline & Release Candidate

- **Original Remote `main`:** `2df976aa637967d96510dab8a5dde1714123d89f` (untouched)
- **Integrated Local `main`:** `7f480c2c9380828b4e79516c883d691706f6784f`
- **Phase 30.3 Branch:** `phase-30.3-final-integration-release` (`1943cd7a8e9f9765fc41e612ec99dd3f75232ab4`)
- **Phase 30.4 Branch:** `phase-30.4-safe-manual-acceptance-preparation`
- **RC Installer (Phase 30.3, untouched):**
  - Path: `C:\erpfahad\release\phase30-3-rc\AF Shoes ERP v6.0-Setup-0.3.0.exe`
  - Size: `133,643,891` bytes (~127.45 MB)
  - SHA-256: `F49340C3E40690B7A19E8856696CD6308B199A030915F619DC10401A9FB7DCD5`
  - Version / Architecture: `0.3.0` / Windows x64 NSIS (`Electron 45.8.2`, `better-sqlite3 13.2.0`)
  - Code Signing: **Unsigned**

---

## 2. Production vs Isolated Data Paths

| Purpose | Path |
| --- | --- |
| **Production `userData` (PROTECTED)** | `%APPDATA%\af-shoes-erp` |
| **Production Database (PROTECTED)** | `%APPDATA%\af-shoes-erp\af-shoes-erp.sqlite` |
| **Production Backup Root (PROTECTED)** | `Documents\AF-Shoes-ERP-Backups\` |
| **Isolated Test `userData` / `dataDir`** | `C:\AFERP_PHASE30_4_TEST_DATA` |
| **Isolated Test Database** | `C:\AFERP_PHASE30_4_TEST_DATA\af-shoes-erp.sqlite` |
| **Isolated Test Backup Root** | `C:\AFERP_PHASE30_4_TEST_DATA\backup-documents` |

---

## 3. Isolation Implementation Details

Implemented in [isolationConfig.ts](file:///c:/erpfahad/src/main/services/isolationConfig.ts) and wired into [index.ts](file:///c:/erpfahad/src/main/index.ts) **before** `app.requestSingleInstanceLock()`, `initDatabase()`, or any migration:

- Supports explicit activation via `--test-data-dir=<absolute-path>` or `AF_ERP_DATA_DIR=<absolute-path>`.
- Rejects relative paths.
- Refuses to start if the target path equals, lies inside, or contains the production `userData` directory.
- Redirects Electron `app.setPath('userData', isolatedDir)`, `dataDirectory`, SQLite database path, `print-settings.json`, `payroll-policy.json`, `backup-config.json`, `product-images/`, and the daily startup backup / retention root (`isolatedDir\backup-documents`).
- Leaves production default behavior 100% unchanged when neither flag nor env var is provided.

> **Important Note about the Phase 30.3 RC Installer:**  
> The existing installer in `release/phase30-3-rc/` was built from commit `7f480c2c9380828b4e79516c883d691706f6784f`. It supports `AF_ERP_DATA_DIR` for SQLite/config/images, but does NOT yet include the Phase 30.4 `app.setPath('userData', ...)` and `--test-data-dir` startup guard. Use the Phase 30.4 launcher below (which runs from the updated build) for maximum isolation on this single Windows PC.

---

## 4. Exact Launch, Verification & Shutdown Instructions

### Start Isolated Test Mode
Open PowerShell and run:
```powershell
powershell -ExecutionPolicy Bypass -File "C:\erpfahad\scripts\launch-isolated-phase30-4.ps1"
```

### Verify Test Mode is Active
Check the PowerShell console line at startup:
```
[AF Shoes ERP] ISOLATED TEST MODE (...) | userData=C:\AFERP_PHASE30_4_TEST_DATA | db=C:\AFERP_PHASE30_4_TEST_DATA\af-shoes-erp.sqlite | backupsRoot=C:\AFERP_PHASE30_4_TEST_DATA\backup-documents
```
Confirm:
- First-run Owner Setup screen appears (blank isolated DB).
- `C:\AFERP_PHASE30_4_TEST_DATA\af-shoes-erp.sqlite` is created.
- `%APPDATA%\af-shoes-erp` timestamps do NOT change.

### Close & Preserve Test Records
- Close the ERP window normally (`X` button or `File → Exit`) so SQLite flushes cleanly.
- Do NOT delete `C:\AFERP_PHASE30_4_TEST_DATA` if you want to resume testing later.

---

## 5. Owner Manual Acceptance Checklist (Synthetic Data Only)

> Use fictional records only: `TEST-CUSTOMER-001`, `TEST-FACTORY-001`, `TEST-DESIGN-001`, `TEST-EMPLOYEE-001`.  
> All items start as `NOT TESTED`. Mark `PASS` / `FAIL` only after personally performing them.

| ID | Area | Starting Condition | Actions to Perform | Expected Result | Pass / Fail | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| T-01 | Startup & Shutdown | Blank isolated DB | Launch via Phase 30.4 script, complete Owner setup, exit, relaunch | Opens Owner setup once; relaunch asks login; clean exit | [ ] | |
| T-02 | Owner Login / Logout | Owner created | Login, lock/unlock, logout, wrong password check | Valid login succeeds; invalid password rejected safely | [ ] | |
| T-03 | Salesman Login & RBAC | Owner logged in | Create `test_salesman`, login as Salesman, inspect Staff/Factory Ledger/Settings | Owner-only modules blocked for Salesman | [ ] | |
| T-04 | Product & Design Catalog | Owner logged in | Create `TEST-DESIGN-001` with colors | Appears in catalog with immutable article code | [ ] | |
| T-05 | Stock & Inventory | Design exists | Post opening 6-pair packet, transfer, adjust, print stock report | Sizes 36–41 update strictly; loose pairs rejected | [ ] | |
| T-06 | Purchase & Goods Inward | Create `TEST-FACTORY-001` | Create PO draft, confirm, receive partial complete packet, export PO & Inward PDF | PO alone creates zero payable; inward posts stock + payable | [ ] | |
| T-07 | Unified Factory Ledger | Inward posted | Record payment draft, approve, print voucher & statement PDF | Payable/advance buckets balance accurately | [ ] | |
| T-08 | Customer Master & Opening | Owner logged in | Create `TEST-CUSTOMER-001`, review DR/CR labels | Immutable `CUS-0001` generated | [ ] | |
| T-09 | Sales Invoice & Receipts | Stock available | Create draft invoice, Owner approve (`SINV-*`), record receipt, print PDF | Draft has zero posting; approval deducts stock & posts DR | [ ] | |
| T-10 | Wholesale Orders & Bookings | Customer exists | Create booking draft, test rejection & revision | Rejected record preserved; only authorized revision allowed | [ ] | |
| T-11 | Customer Claims & Returns | Approved invoice | Register 1-pair defective claim, approve | Linked to responsible factory; deduction posted | [ ] | |
| T-12 | Repairs & Factory Recovery | Claim/defect exists | Create repair case, approve factory-paid cost, transition to returned | Repaired item does NOT enter sellable stock | [ ] | |
| T-13 | Delivery & Performance | Approved invoice | Add delivery person, create job, dispatch, deliver, print challan | Draft invoices cannot dispatch; challan PDF renders | [ ] | |
| T-14 | Clearance Sales | Stock available | Create 6-pair clearance draft, approve, print voucher | Recovery = `max(0, cost − sale)`; loose pairs rejected | [ ] | |
| T-15 | Cash & Bank | Owner logged in | Verify cash/bank account, record voucher & daily closing | Balance updates cleanly; posted entries immutable | [ ] | |
| T-16 | Staff, Attendance & Payroll | Owner logged in | Add `TEST-EMPLOYEE-001`, mark half-day, test approval block when % unset; set % & weekly policy, generate draft, pay, print receipt & statement | 30-day divisor enforced; unconfigured half-day blocked; OT/weekly policy calculated | [ ] | |
| T-17 | Executive Analytics | Transactions exist | Open Reports, switch tabs, export CSV & PDF | Values reconcile with ledgers; PDF renders cleanly | [ ] | |
| T-18 | Users, RBAC & Audit Trail | Owner logged in | Open System Settings → Audit Trail | Immutable log entries present with zero secrets | [ ] | |
| T-19 | Backup & Restore | Test data exists | Create manual backup (plain & encrypted), verify, validate restore | Checksums & integrity verified; no writes to real Documents | [ ] | |
| T-20 | Print Setup & Printing | Owner logged in | Configure A4 / Thermal 80mm, toggle logo, preview, export PDF | Saved settings & offline logo applied consistently | [ ] | |

---

## 6. Known Limitations & Recovery

- **Single Windows PC:** No clean-install VM or cross-version upgrade test was performed; existing ERP installation must NOT be uninstalled or overwritten.
- **Physical Printing:** A4/A5/Letter and 58mm/80mm thermal printers require manual testing on real hardware.
- **Recovery:** If a test run behaves unexpectedly, close the ERP window. Your real ERP data in `%APPDATA%\af-shoes-erp` and real backups in `Documents\AF-Shoes-ERP-Backups\` remain untouched.
