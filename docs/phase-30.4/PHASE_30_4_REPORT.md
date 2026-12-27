# Phase 30.4 — Safe Isolated Manual Acceptance Preparation Report

- **Branch:** `phase-30.4-safe-manual-acceptance-preparation`
- **Base:** `phase-30.3-final-integration-release` (`1943cd7a8e9f9765fc41e612ec99dd3f75232ab4`)
- **Integrated Local `main`:** `7f480c2c9380828b4e79516c883d691706f6784f` (untouched)
- **Original Remote `main`:** `2df976aa637967d96510dab8a5dde1714123d89f` (untouched)
- **RC Installer:** `C:\erpfahad\release\phase30-3-rc\AF Shoes ERP v6.0-Setup-0.3.0.exe` (`133,643,891` bytes, SHA-256 `F49340C3E40690B7A19E8856696CD6308B199A030915F619DC10401A9FB7DCD5`, verified unchanged)
- **Isolated Data Directory:** `C:\AFERP_PHASE30_4_TEST_DATA` (blank synthetic workspace; `backup-documents/` created inside)
- **Production Data Directory:** `%APPDATA%\af-shoes-erp` (strictly untouched)

## Changes Made

1. [src/main/services/isolationConfig.ts](file:///c:/erpfahad/src/main/services/isolationConfig.ts) *(new)* — Pure validated isolation resolver supporting explicit `--test-data-dir=<abs-path>` and `AF_ERP_DATA_DIR=<abs-path>`, rejecting relative paths and rejecting paths equal to, inside, or containing the production `userData` directory.
2. [src/main/index.ts](file:///c:/erpfahad/src/main/index.ts) — Applies `app.setPath('userData', ...)` before `requestSingleInstanceLock()`, DB init, or migrations; redirects daily startup backup & retention root to `<isolated>/backup-documents`; logs effective mode and paths clearly.
3. [scripts/launch-isolated-phase30-4.ps1](file:///c:/erpfahad/scripts/launch-isolated-phase30-4.ps1) *(new)* — Safe PowerShell launcher for Owner manual acceptance testing.
4. [tests/phase30-4-isolation.test.ts](file:///c:/erpfahad/tests/phase30-4-isolation.test.ts) *(new)* — 4 focused unit tests covering production default, env redirection, CLI switch precedence, and rejection of relative / production / nested / parent paths.
5. [docs/phase-30.4/SAFE_MANUAL_ACCEPTANCE_GUIDE.md](file:///c:/erpfahad/docs/phase-30.4/SAFE_MANUAL_ACCEPTANCE_GUIDE.md) *(new)* — Complete guide and 20-item Owner manual acceptance checklist (`T-01` through `T-20`).
