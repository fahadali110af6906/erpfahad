# Database & Data Integrity Audit — AF Shoes ERP

- **Engine:** SQLite via `better-sqlite3` `13.2.0` (main-process only, WAL mode, `foreign_keys = ON`).
- **Schema Version:** `16` (`16` sequential forward-only migrations `v1`–`v16` in `src/main/database/db.ts`) — **Verified PASS**.
- **Immutability Triggers:** Enforced on `auth_audit_logs`, `users.username`, `customers.customer_code`, `employees.employee_code`, `employee_salary_history`, `employee_ledger_entries`, and financial ledgers — **Verified PASS**.
- **Integrity & Foreign Key Checks:** Verified `integrity_check = ok` and `0` foreign-key issues across fresh, upgraded, and restored synthetic databases — **Verified PASS**.
- **Atomic Transactions & Rollback:** Fault-injection rollback tests verified for Owner bootstrap, recovery rotation, login state/audit, payment reversals, advance adjustments, migrations, and coordinated backup restore — **Verified PASS**.
- **Production Database Safety:** `%APPDATA%\af-shoes-erp\af-shoes-erp.sqlite` was never opened, migrated, or touched — **Verified PASS**.
