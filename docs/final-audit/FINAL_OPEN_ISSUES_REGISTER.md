# Final Open Issues Register — AF Shoes ERP

## Open CRITICAL / HIGH / MEDIUM / LOW Issues
- **None (`0` open).** All 5 confirmed code findings (`AUD-001`–`AUD-005`) are **FIXED AND VERIFIED**.

## Remaining INFO / Accepted Limitations / Manual Actions
1. **`AUD-006` (INFO — Accepted Limitation):** Windows NSIS installer is unsigned (no code-signing certificate).
2. **`AUD-007` (INFO — Accepted Limitation):** Default Electron application icon is used until a custom `.ico` is provided.
3. **`AUD-008` (INFO — Owner Decision Required):** Existing RC installer in `release/phase30-3-rc/` predates Phase 30.4/30.5 fixes and was preserved untouched; generate a new versioned RC installer after Owner approval.
4. **`AUD-009` (INFO — Not Tested):** Owner manual desktop acceptance (`T-01`–`T-20`), physical printer hardware tests (A4/thermal), clean-install VM test, and cross-version upgrade test remain pending.
