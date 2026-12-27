# Security Audit — AF Shoes ERP

## Controls Verified
- **Electron BrowserWindow:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, strict CSP in `src/renderer/index.html` (`default-src 'self'; script-src 'self'`). — **Verified PASS**.
- **Hidden Print/PDF Windows:** All hidden `BrowserWindow` instances now set `javascript: false`, `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` (fixed `printHtmlDocument` in `printService.ts:252`, `AUD-001` — **FIXED AND VERIFIED**).
- **Navigation / Popup Lock:** `setWindowOpenHandler` denies all popups without `shell.openExternal`; `will-navigate` blocks non-local origins (`AUD-002` — **FIXED AND VERIFIED**).
- **SQL Injection:** Audited all `src/main/database/*.ts` dynamic SQL templates; all user inputs are strictly bound via `?` parameters with Zod input validation — **Verified PASS**.
- **Authentication & RBAC:** Scrypt password hashing, 5-attempt / 15-minute lockout, generic disabled-account error, immutable audit logs with secret redaction, Owner-only non-delegable enforcement at IPC and repository/service boundaries, fail-closed `AUTH_DB_UNAVAILABLE` — **Verified PASS**.
- **Isolated Test-Mode Backup Protection:** All 7 interactive `backup:*` IPC handlers updated to use `isolationConfig.documentsBackupRoot` instead of `app.getPath('documents')` (`AUD-004` — **FIXED AND VERIFIED**).
- **Code Signing:** Installer is unsigned (`AUD-006` — **Accepted Limitation**, Windows SmartScreen warning expected).
