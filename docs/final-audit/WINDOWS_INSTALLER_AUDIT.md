# Windows Installer & Desktop Audit — AF Shoes ERP

- **Configuration (`electron-builder.yml`):** `appId: com.afshoes.erp`, `productName: AF Shoes ERP v6.0`, target `nsis` `x64`, `oneClick: false`, `allowToChangeInstallationDirectory: true`, `deleteAppDataOnUninstall: false` — **Verified PASS**.
- **Existing RC Installer Verified (Unchanged):**
  - Path: `C:\erpfahad\release\phase30-3-rc\AF Shoes ERP v6.0-Setup-0.3.0.exe`
  - Size: `133,643,891` bytes (~127.45 MB)
  - SHA-256: `F49340C3E40690B7A19E8856696CD6308B199A030915F619DC10401A9FB7DCD5` — **Verified PASS**.
  - Version / Runtime: `0.3.0` / `Electron 45.8.2` / `better-sqlite3 13.2.0` (native module rebuilt cleanly).
- **Known Limitations:**
  - **Unsigned (`AUD-006`):** No EV/OV signing certificate configured; Windows SmartScreen warning expected.
  - **Default Electron Icon (`AUD-007`):** No custom `.ico` configured in `build/` yet.
  - **RC Rebuild Note (`AUD-008`):** `release/phase30-3-rc/` was intentionally NOT overwritten per audit rules; it predates Phase 30.4/30.5 fixes (`AUD-001`–`AUD-005`). A fresh RC build should be generated after Owner approval.
  - **Clean Install / Upgrade Lifecycle (`AUD-009`):** **Not tested** (single Windows PC without VM; live installation not uninstalled).
