# PHASE 06 TEST REPORT — Actual Execution Results

> **Executed On:** Windows (`C:\erpfahad`) · Electron `45.8.2` · `better-sqlite3@13.2.0` · Node `v24.19.0`  
> **Isolated Test Data Dir:** `%TEMP%\af-shoes-phase06-test-*` (real seeded Phase 05 v2 database)

## 1. Build & Type Check Results
- `npm.cmd run typecheck`: **PASS** (exit code `0`, 0 errors)
- `npm.cmd run build`: **PASS** (exit code `0`, `out/main/index.js` `97.52 kB`, `out/preload/index.js` `3.00 kB`, `out/renderer/` `995ms`)
- Locked UI Reference SHA-256: **PASS** (`B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`)

## 2. Live Electron 45 E2E Tests (17/17 Test Groups Passed — 0 Failed, 0 Console Errors)
| Check | Result |
| :--- | :--- |
| Migration v3 preserved Phase 05 v2 data & FK integrity | **PASS** |
| Factory creation, editing, deactivation (blocks new purchases) | **PASS** |
| Purchase draft created without changing stock | **PASS** |
| Purchase draft edited & recalculated | **PASS** |
| `6-pair` / `12-pair`, rate, multi-product & multi-color totals (`150` pr / `PKR 123,000`) | **PASS** |
| Partial receiving (`72` of `120` → `48` pending on line 1) | **PASS** |
| Duplicate confirmation / `idempotency_key` blocked | **PASS** |
| Over-receiving rejected & rolled back cleanly | **PASS** |
| Multiple inward batches complete purchase to `fully_received` | **PASS** |
| Stock ledger recorded `factory_purchase_inward` lines (`>= 18` lines) | **PASS** |
| Stock balances reconciled to ledger (`0` discrepancies) | **PASS** |
| Phase 03 Dashboard intact (6 KPIs, 12 ribbons, no left sidebar) | **PASS** |
| Screen 06 Factory Purchase UI loads with `PUR-2026-001` (`Fully Received`) | **PASS** |
| Urdu RTL regression (`dir="rtl"`) | **PASS** |

## 3. Honest Note on Skipped / Untested Items
- Automated non-owner role denial test requires a standalone unit test runner (main-process `requireOwnerRole()` guard is active on every factory/purchase/inward handler).
- Full Urdu text translation dictionary, NSIS `.exe` installer build, and standalone ESLint/Vitest setup remain deferred.
