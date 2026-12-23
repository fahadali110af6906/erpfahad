# PHASE 09.5 — EXISTING SYSTEM AUDIT
## Verified Repository Capabilities vs Gaps

> **Inspected Commit:** `main` @ `5a7668049a974dd541458e6199dc352b201c6838`

---

## 1. Existing Capabilities Discovered in Source Code

| Component | Exact Location | Status | Notes |
|---|---|---|---|
| Database path | `src/main/database/db.ts:1844` | Verified | `join(dataDir, 'af-shoes-erp.db')` (SQLite via `better-sqlite3`, WAL mode). |
| `createDatabaseBackup(db, dbPath, tag)` | `src/main/database/db.ts:1578–1590` | **Partial** | Runs `db.pragma('wal_checkpoint(FULL)')` + `copyFileSync` to `.pre-<tag>-<stamp>.bak`. **Missing:** online backup API, temp-then-rename atomicity, `product-images/`, manifest, SHA-256, encryption, retention. |
| `verifyBackupDatabase(backupPath)` | `src/main/database/db.ts:1592–1608` | **Partial** | Readonly `integrity_check` + table count. **Missing:** `foreign_key_check`, manifest check, SHA-256 checksum verification. |
| `restoreDatabaseFromBackup(backupPath, targetDataDir, hooks)` | `src/main/database/db.ts:1637–1782` | **Solid Core** | Validates source → copies to `.tmp` staging → validates staging `integrity_check` + `foreign_key_check` → closes connection → creates pre-restore safety backup → removes `-wal`/`-shm` → Windows rename-aside swap → reopens via `initDatabase()` → re-validates → preserves safety backup → `invalidateSession('database_restored')` → rolls back on failure. **Missing:** manifest/checksum/schema-version checks, attachment restore, recovery marker file, audit logging. |
| Pre-migration backup hook | `src/main/database/db.ts:1803–1806` | Active | Automatically calls `createDatabaseBackup(db, dbPath, 'vN')` before applying pending migrations on populated DBs. |
| Product image attachments | `src/main/services/imageStorage.ts:17–21` | **Not Backed Up** | Stored under `join(dataDir, 'product-images')` (`.png`, `.jpg`, `.webp`, max 5 MB each). Referenced by `product_image_metadata.stored_filename`. |
| Owner-only RBAC key | `src/shared/auth.ts:58` | **Reserved** | `db.backup_restore` already exists in `OWNER_ONLY_PERMISSION_KEYS`! |
| Phase 07 backup/restore tests | `tests/backup-restore-migration.test.ts` | Passing | 7 tests covering populated restore drill, rollback on fault hooks, and migration safety. |
| IPC handlers / Preload / UI | `src/main/index.ts`, `src/preload/index.ts` | **Missing** | **Zero** `backup:*` IPC handlers, **zero** preload bindings, **zero** System Settings UI. |
| Scheduled / daily backup / retention | Repository-wide | **Missing** | None implemented. |
| Encryption | Repository-wide | **Missing** | None implemented. |
| Audit trail | `src/main/database/auditRepository.ts` | Ready | Append-only `auth_audit_logs` ready to record backup/restore/retention events. |

## 2. GitHub Default Branch Admin Check

- `gh auth status` returned: `You are not logged into any GitHub hosts. To log in, run: gh auth login`.
- Per instructions, **no GitHub setting was changed**. Owner must either run `gh auth login` or switch the default branch from `phase-03-desktop-shell` to `main` in GitHub Settings → General → Default branch.
