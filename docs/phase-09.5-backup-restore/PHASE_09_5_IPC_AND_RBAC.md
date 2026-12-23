# PHASE 09.5 — IPC AND RBAC DESIGN

> **Reuses Existing Permission Key:** `db.backup_restore` already exists in `OWNER_ONLY_PERMISSION_KEYS` (`src/shared/auth.ts:58`). **Non-delegable — strictly Owner-only.**

| # | IPC Channel | Purpose | Auth Guard | Audit Event |
|---|---|---|---|---|
| 1 | `backup:get-dashboard` | Summary, last backup, disk free space, recovery marker status | Owner (`db.backup_restore`) | — |
| 2 | `backup:list` | List discovered/catalogued backups | Owner (`db.backup_restore`) | — |
| 3 | `backup:select-folder` | Native Electron folder picker | Owner (`db.backup_restore`) | — |
| 4 | `backup:select-file` | Native file picker (`.afbak`, `.afbak.enc`, `.bak`) | Owner (`db.backup_restore`) | — |
| 5 | `backup:create-manual` | Create verified backup (optional encryption password) | Owner (`db.backup_restore`) | `backup.created` / `backup.failed` |
| 6 | `backup:verify` | Re-verify checksum, manifest, integrity & FK checks | Owner (`db.backup_restore`) | `backup.verified` |
| 7 | `backup:delete` | Delete selected backup (refuses last valid or active restore) | Owner (`db.backup_restore`) | `backup.deleted` |
| 8 | `backup:update-settings` | Update daily auto-backup & retention config (`backup-config.json`) | Owner (`db.backup_restore`) | `backup.settings_updated` |
| 9 | `backup:preview-retention` | Dry-run list of expired backups to prune | Owner (`db.backup_restore`) | — |
| 10 | `backup:run-retention` | Execute safe retention cleanup | Owner (`db.backup_restore`) | `backup.retention_cleaned` |
| 11 | `backup:validate-restore` | Stage, decrypt & validate backup before confirmation | Owner (`db.backup_restore`) | `backup.restore_validated` |
| 12 | `backup:execute-restore` | Requires Owner password re-auth + explicit confirmation; atomic staged swap | Owner (`db.backup_restore`) + **password re-auth** | `backup.restored` / `backup.restore_failed` |
| 13 | `backup:run-health-check` | Inspect live DB integrity, FK, recovery marker, safety backups | Owner (`db.backup_restore`) | — |

Salesman calling any `backup:*` IPC or underlying service function fails closed immediately with `FORBIDDEN`. Zero passwords are ever logged or returned.
