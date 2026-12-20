# PHASE 05 TEST REPORT — Actual Execution Results

> **Executed On:** Windows (`C:\erpfahad`) · Electron `45.8.2` · `better-sqlite3@13.2.0` · Node `v24.19.0`  
> **Isolated Test Data Dir:** `%TEMP%\af-shoes-phase05-test-*` (seeded as a real Phase 04 v1 SQLite database before launch)

---

## 1. Build & Type Check Results

| Command | Exit Code | Result |
| :--- | :--- | :--- |
| `npm.cmd run typecheck` (`vue-tsc` + `tsc`) | `0` | **PASS (0 errors)** |
| `npm.cmd run build` (`electron-vite build`) | `0` | **PASS** (`out/main/index.js`, `out/preload/index.js`, `out/renderer/`) |
| Reference Image SHA-256 check | `0` | **PASS** (`B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`) |

## 2. Live Electron 45 E2E Tests (16/16 Test Groups Passed — 0 Failed, 0 Console Errors)

| # | Verification | Result |
| :--- | :--- | :--- |
| 14 | Migration v2 ran on existing Phase 04 v1 DB & preserved `AF-MIG` | **PASS** |
| 16–17 | Phase 04 Catalog & Design creation remain functional | **PASS** |
| 1 | Opening `10 × 6-pair` creates `10` pairs in each size `36–41` | **PASS** |
| 2 | Opening `5 × 12-pair` creates `10` pairs in each size `36–41` | **PASS** |
| 3–5 | Stock separated correctly by design, color, and location | **PASS** |
| 6 | `6-pair` (`2`) and `12-pair` (`1`) equivs NOT double-counted (`12` total, `0` incomplete) | **PASS** |
| — | Duplicate opening stock reference rejected | **PASS** |
| 7 | Atomic transfer decreases source (`42`) & increases destination (`18`) | **PASS** |
| 8 & 11 | Failed transfer rolls back both locations & prevents negative stock | **PASS** |
| 9 | Stock adjustment rejects missing reason | **PASS** |
| 12 | Damaged adjustment (`-1` on size `38`) preserves `5` incomplete pairs | **PASS** |
| — | Balance-to-ledger reconciliation (`24` keys, `0` discrepancies) | **PASS** |
| 15 | Search & filters return accurate subsets | **PASS** |
| 13 | Ledger & balances persisted on SQLite disk (`5` tx headers, `>20` lines) | **PASS** |
| 18 | Phase 03 Dashboard intact (6 KPIs, 12 ribbons, no left sidebar) | **PASS** |
| 19 | Urdu RTL mirroring works on Phase 05 screens | **PASS** |

## 3. Honest Note on Authorization Test (#10) & Skipped Items
- `authSession.ts` enforces `requireOwnerRole(...)` in the main process for Opening Stock, Adjustments, and Transfers, ignoring renderer-supplied role fields. Because the Electron desktop shell runs under the single-desktop `owner` session by default, automated non-owner IPC denial requires calling `setSessionUserForTesting({ userRole: 'staff' })` inside a unit test harness (not yet added to `package.json`).
- Full Urdu text translation dictionary, NSIS `.exe` packaging, and ESLint/unit test framework remain deferred.
