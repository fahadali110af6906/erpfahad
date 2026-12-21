# PHASE 09 — DATABASE PLAN (PROPOSED MIGRATION v6)
## Design-Only Schema Blueprint — NOT APPLIED IN THIS PHASE

Historical migrations `v1` through `v5` remain **completely untouched**.  
Future Phase 09 implementation will append **Migration `v6`** (`version: 6, name: 'create_auth_rbac_audit_schema'`) to `MIGRATIONS` in `src/main/database/db.ts`.

---

## 1. Proposed New Tables (5 Tables)

### 1. `users`
Stores Owner and Salesman accounts. Password hashes only — never plaintext passwords.

```sql
CREATE TABLE users (
  id                     TEXT PRIMARY KEY,
  username               TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name           TEXT NOT NULL,
  role                   TEXT NOT NULL CHECK (role IN ('owner', 'salesman')),
  password_hash          TEXT NOT NULL,          -- format: scrypt$N$r$p$saltHex$derivedHex
  is_active              INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  must_change_password   INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  failed_login_attempts  INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  locked_until_utc       TEXT NULL,              -- ISO-8601 UTC timestamp
  last_login_at          TEXT NULL,
  password_changed_at    TEXT NOT NULL,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  created_by_user_id     TEXT NULL REFERENCES users(id) ON DELETE RESTRICT
);

-- Enforce strictly ONE Owner account at database level in Phase 09
CREATE UNIQUE INDEX uq_users_single_owner
  ON users(role)
  WHERE role = 'owner';

-- Prevent empty/whitespace username
CREATE INDEX idx_users_role_active ON users(role, is_active);
```

Safety Trigger (Prevent deactivating or deleting the Owner):
```sql
CREATE TRIGGER trg_users_prevent_owner_delete
BEFORE DELETE ON users
WHEN OLD.role = 'owner'
BEGIN
  SELECT RAISE(ABORT, 'Cannot delete the Owner account.');
END;

CREATE TRIGGER trg_users_prevent_owner_deactivate
BEFORE UPDATE OF is_active, role ON users
WHEN OLD.role = 'owner' AND (NEW.is_active = 0 OR NEW.role != 'owner')
BEGIN
  SELECT RAISE(ABORT, 'Cannot deactivate or demote the Owner account.');
END;
```

### 2. `user_permissions`
Explicit allowlist of delegable permissions granted to a `salesman` account. Owner inherently has all permissions; no rows needed for `owner`.

```sql
CREATE TABLE user_permissions (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  permission_key     TEXT NOT NULL,
  granted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  granted_at         TEXT NOT NULL,
  UNIQUE (user_id, permission_key)
);

CREATE INDEX idx_user_permissions_user ON user_permissions(user_id);
```

> **Defense-in-Depth:** A `BEFORE INSERT` / `BEFORE UPDATE` trigger (plus main-process Zod allowlist) ensures only explicitly delegable keys can ever be inserted into `user_permissions`. Non-delegable Owner-only keys (`users.manage`, `factory_ledger.*`, etc.) are rejected even on direct SQL insertion.

### 3. `owner_recovery_codes`
Stores hashed one-time Owner recovery code(s). Plaintext code is displayed once during First-Time Owner Setup and never persisted.

```sql
CREATE TABLE owner_recovery_codes (
  id               TEXT PRIMARY KEY,
  owner_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code_hash        TEXT NOT NULL,   -- scrypt hash of normalized recovery code
  created_at       TEXT NOT NULL,
  used_at          TEXT NULL,
  superseded_at    TEXT NULL
);

CREATE INDEX idx_recovery_codes_owner ON owner_recovery_codes(owner_user_id);
```

### 4. `security_settings`
Singleton configuration table (`id = 1`) controlling inactivity lock timeout and lockout policy.

```sql
CREATE TABLE security_settings (
  id                           INTEGER PRIMARY KEY CHECK (id = 1),
  inactivity_timeout_minutes   INTEGER NOT NULL DEFAULT 10
                               CHECK (inactivity_timeout_minutes IN (5, 10, 15, 30)),
  max_failed_login_attempts    INTEGER NOT NULL DEFAULT 5
                               CHECK (max_failed_login_attempts = 5),
  lockout_duration_minutes     INTEGER NOT NULL DEFAULT 15
                               CHECK (lockout_duration_minutes = 15),
  min_password_length          INTEGER NOT NULL DEFAULT 10
                               CHECK (min_password_length >= 10),
  updated_at                   TEXT NOT NULL,
  updated_by_user_id           TEXT NULL REFERENCES users(id) ON DELETE RESTRICT
);

INSERT INTO security_settings (id, updated_at)
VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
```

### 5. `auth_audit_logs`
Append-only security and authentication audit trail. Protected against UPDATE and DELETE.

```sql
CREATE TABLE auth_audit_logs (
  id               TEXT PRIMARY KEY,
  occurred_at      TEXT NOT NULL,
  actor_user_id    TEXT NULL REFERENCES users(id) ON DELETE RESTRICT,
  actor_username   TEXT NULL,          -- safe snapshot (never a password!)
  actor_role       TEXT NULL,
  event_type       TEXT NOT NULL,
  target_type      TEXT NULL,          -- e.g. 'user', 'security_settings', 'module'
  target_id        TEXT NULL,
  outcome          TEXT NOT NULL CHECK (outcome IN ('success', 'failure')),
  details_json     TEXT NULL           -- safe metadata JSON; no secrets allowed
);

CREATE INDEX idx_audit_occurred_at ON auth_audit_logs(occurred_at DESC);
CREATE INDEX idx_audit_actor ON auth_audit_logs(actor_user_id);
CREATE INDEX idx_audit_event_type ON auth_audit_logs(event_type);
CREATE INDEX idx_audit_outcome ON auth_audit_logs(outcome);

CREATE TRIGGER trg_audit_no_update
BEFORE UPDATE ON auth_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be updated.');
END;

CREATE TRIGGER trg_audit_no_delete
BEFORE DELETE ON auth_audit_logs
BEGIN
  SELECT RAISE(ABORT, 'Audit logs are immutable and cannot be deleted.');
END;
```

> **Retention & Pagination (Rec G):** No automatic deletion or pruning job is created. Future `audit:list` IPC will paginate results (default 50 rows/page ordered by `occurred_at DESC`) using indexed filters.

---

## 2. Compatibility with Existing Historical Records

Existing Phase 04–08 tables store `created_by` / `user_id` as plain text strings (e.g., `'owner-local'`).
- Migration `v6` MUST **not** modify historical rows or add breaking foreign keys onto Phase 04–08 tables.
- `'owner-local'` remains preserved in historical audit columns.
- After Migration `v6`, the application enters First-Time Owner Setup (no seeded default Owner password).

---

## 3. Atomic Migration & Rollback Strategy

1. Create a verified pre-migration SQLite backup using existing `createDatabaseBackup()` before running `v6`.
2. Run all `CREATE TABLE`, `CREATE INDEX`, `CREATE TRIGGER`, and seed `security_settings` statements inside the existing `runMigrations()` atomic SQLite transaction.
3. Verify `PRAGMA foreign_keys = 1`, `PRAGMA integrity_check = 'ok'`, and `PRAGMA foreign_key_check` returns 0 rows.
4. On any failure, SQLite rolls back the entire transaction; `schema_migrations` will not record version `6`, and the pre-migration backup remains intact.
