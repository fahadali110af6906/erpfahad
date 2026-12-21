# PHASE 09 — APPROVED OWNER DECISIONS (FINAL)

All seven Phase 09 decisions (A–G) have been **formally approved by the project owner** and locked for the future Phase 09 production implementation phase.

| # | Area | Approved Decision | Verdict | Status |
| :--- | :--- | :--- | :--- | :--- |
| **A** | Username Policy | Username is **immutable** after account creation (only Display Name can be edited). | ACCEPT | **APPROVED** |
| **B** | Disabled Account Login Message | Disabled accounts receive the **generic** login failure message (*"Invalid username or password. Please try again."*). Never disclose account existence or disabled status. True reason is logged internally in `auth_audit_logs`. | ACCEPT | **APPROVED** |
| **C** | Salesman Factory/Purchase Access | Default access to `factory.view`, `purchase.view`, and `purchase.draft.create` is **denied**. | ACCEPT | **APPROVED** |
| **D** | Stock Transfer (`stock.transfer.create`) | **`stock.transfer.create` is Owner-only and non-delegable.** | ACCEPT | **APPROVED** |
| **E** | Lockout Policy | Fixed at **5 consecutive failed attempts → 15-minute lockout**. Owner cannot weaken this policy. | ACCEPT | **APPROVED** |
| **F** | Recovery Code Regeneration | Requires **recent Owner password re-authentication**, immediately invalidates the previous code, creates an audit event (`auth.recovery.regenerated`), and never stores/redisplays recovery codes in plaintext. | ACCEPT | **APPROVED** |
| **G** | Audit Log Retention | **No automatic deletion** of security audit records. Keep records searchable and paginated (e.g., 50 rows/page). Future export may be implemented separately. | ACCEPT | **APPROVED** |

## Alignment Confirmation
- `docs/phase-09-auth-access/prototype/index.html`: Edit User username disabled (A); disabled account returns generic error (B); `stock.transfer.create` locked as `OWNER_ONLY` with no checkbox (D); Salesman default perms exclude factory/purchase (C).
- `PHASE_09_PERMISSION_MATRIX.md`: `stock.transfer.create` moved to Owner-only non-delegable (D).
- `PHASE_09_DATABASE_PLAN.md`: Fixed lockout `CHECK (= 5)` / `CHECK (= 15)` (E); indefinite audit retention + pagination note (G).
- `PHASE_09_SCOPE.md` & `PHASE_09_UI_DESIGN.md`: Aligned with approved decisions A–G.

