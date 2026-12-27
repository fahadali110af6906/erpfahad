# Broken & Incomplete Features Register — AF Shoes ERP

## Issues Discovered & Remediated in Phase 30.5
1. **Factory Ledger Reversal / Cheque-Bounce Prompts (`AUD-005`):** 6 actions in `FactoryLedgerTab.vue` relied on `window.prompt()`, which fails in Electron desktop runtime. **Status: FIXED AND VERIFIED** (replaced with in-app `reasonModal`).
2. **Isolated Test-Mode Interactive Backup Root (`AUD-004`):** 7 `backup:*` IPC handlers still targeted real `app.getPath('documents')` instead of `isolationConfig.documentsBackupRoot`. **Status: FIXED AND VERIFIED**.
3. **Hidden Print Window JS Flag (`AUD-001`):** `printHtmlDocument()` lacked `javascript: false`. **Status: FIXED AND VERIFIED**.
4. **Offline Window Navigation Guard (`AUD-002`):** Removed `shell.openExternal` and added `will-navigate` local-origin guard. **Status: FIXED AND VERIFIED**.
5. **About Dialog Schema Label (`AUD-003`):** Updated `Schema v15` → `Schema v16`. **Status: FIXED AND VERIFIED**.

## Remaining Broken / Incomplete In-Scope Features
- **None.** All 12 ribbon tiles and all approved operational modules are implemented and passing automated verification.
