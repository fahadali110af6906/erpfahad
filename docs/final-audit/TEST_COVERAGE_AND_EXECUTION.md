# Test Coverage & Execution Report — AF Shoes ERP

## Final Single-Run Verification (Post-Remediation)

| Check | Command | Result | Exit Code |
| --- | --- | --- | --- |
| Full Automated Test Suite | `npm.cmd run test` | **30 / 30 test files, 138 / 138 tests passed** (`0` failed, `0` skipped) | `0` |
| TypeScript Typecheck | `npm.cmd run typecheck` | Passed (`tsconfig.web.json` + `tsconfig.node.json`) | `0` |
| Production Build | `npm.cmd run build` | Passed (`out/main/index.js` `909.42 kB`, `out/preload/index.js` `20.80 kB`, `out/renderer/` `1,353.82 kB`) | `0` |

## New Regression Tests Added in Phase 30.5
- `tests/phase30-5-audit-remediation.test.ts` (`5` tests verifying `AUD-001` through `AUD-005`).

## Explicitly Untested (Environment / Hardware Constraints)
- Packaged Electron native window interactive UI acceptance (`Not tested` — manual Owner checklist prepared).
- Physical A4 / A5 / Letter / Thermal 58mm / 80mm printer hardware (`Not tested`).
- Clean-install / uninstall / cross-version upgrade on a separate Windows PC or VM (`Blocked` — single Windows PC).
