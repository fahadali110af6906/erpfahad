# Complete Findings Register — AF Shoes ERP

| ID | Severity | Module | Location | Evidence / Issue | Repro / Confirmed | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `AUD-004` | **HIGH** | Isolation / Backup | `src/main/index.ts:708,717,776,812,821,834,844` | Interactive `backup:*` IPC handlers passed `app.getPath('documents')` instead of `isolationConfig.documentsBackupRoot`, risking writes/deletes in real `Documents\AF-Shoes-ERP-Backups\` during test mode. | Confirmed by static inspection | **FIXED AND VERIFIED** |
| `AUD-005` | **HIGH** | Factory Ledger UI | `src/renderer/src/components/factoryLedger/FactoryLedgerTab.vue` (6 lines) | Used `window.prompt()` for 6 reversal/cheque-bounce actions; Electron does not support `window.prompt()`, breaking those actions in desktop runtime. | Confirmed by static inspection | **FIXED AND VERIFIED** |
| `AUD-001` | **MEDIUM** | Printing Security | `src/main/services/printService.ts:252` | Hidden print `BrowserWindow` omitted `javascript: false` (unlike PDF windows). | Confirmed by static inspection | **FIXED AND VERIFIED** |
| `AUD-002` | **LOW** | Electron Security | `src/main/index.ts:459-464` | `setWindowOpenHandler` called `shell.openExternal` on `http/https` URLs and lacked `will-navigate` local-origin guard. | Confirmed by static inspection | **FIXED AND VERIFIED** |
| `AUD-003` | **LOW** | UI / Docs | `src/renderer/src/App.vue:137` | About dialog listed outdated `Schema v15` instead of `Schema v16`. | Confirmed by static inspection | **FIXED AND VERIFIED** |
| `AUD-006` | **INFO** | Installer | `electron-builder.yml` | Installer is unsigned (Windows SmartScreen warning expected). | Verified in build log | **ACCEPTED LIMITATION** |
| `AUD-007` | **INFO** | Installer | `electron-builder.yml` | Default Electron icon used (`application icon is not set`). | Verified in build log | **ACCEPTED LIMITATION** |
| `AUD-008` | **INFO** | Release Artifact | `release/phase30-3-rc/` | Existing RC installer predates Phase 30.4/30.5 fixes (`AUD-001`–`AUD-005`); not overwritten per audit rules. | Verified by commit SHA | **OWNER DECISION REQUIRED** (rebuild RC when ready) |
| `AUD-009` | **INFO** | Acceptance Testing | Single Windows PC | Manual desktop UI acceptance, physical printer tests, clean-install VM, and cross-version upgrade tests not yet executed. | Verified environment constraint | **NOT TESTED** |
