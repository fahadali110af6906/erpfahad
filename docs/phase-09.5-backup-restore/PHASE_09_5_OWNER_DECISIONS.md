# PHASE 09.5 — APPROVED OWNER DECISIONS

> **Status:** FORMALLY APPROVED — RECORDED AS FINAL BUSINESS DECISIONS  
> **Note:** Production implementation is **NOT** yet authorized.

---

## OQ-01 — Default Backup Folder (**APPROVED**)
- **Approved Path:** `Documents\AF-Shoes-ERP-Backups\` (resolved via Electron `app.getPath('documents')` known folder — **never** a hardcoded username).
- Auto-creates folder when needed; verifies availability and write permissions.
- Handles missing Documents folder, unavailable drives, permission errors, and insufficient disk space explicitly — **never** silently switches to an unrelated folder.
- Owner may select an alternate destination for manual backups (e.g., USB/external drive).
- UI explains clearly that a backup on the same physical disk does **not** protect against disk failure.

## OQ-02 — Hybrid Encryption Policy (**APPROVED**)
- **Automatic Daily Local Backups:** **Unencrypted**, stored in `Documents\AF-Shoes-ERP-Backups\`, protected by normal Windows user-folder permissions; UI clearly labels them as `Unencrypted`.
- **Manual & USB / Off-Site Backups:** **Optional AES-256-GCM encryption**. Owner chooses encrypted or unencrypted per manual backup. Password is never stored, logged, or hardcoded. Clear warning: losing the password makes the encrypted backup permanently unrecoverable. Uses CSPRNG random salt and 12-byte IV.

## OQ-03 — Backup Retention (**APPROVED**)
- **Approved Defaults:** **7 daily**, **4 weekly**, **3 monthly**, **2,048 MB maximum managed storage**.
- Keeps the newest valid backup in each retention slot (explicit priority: newest valid in monthly → weekly → daily so slot selection is deterministic; a backup can satisfy at most its highest-tier slot unless fewer unique backups exist).
- Never deletes invalid/incomplete files as though they were valid backups.
- Never deletes the last known valid backup, an active restore target, or a backup currently being created/verified.
- Calculates actual storage usage before cleanup. If the 2,048 MB cap cannot be met without violating safety rules, **cleanup stops and reports the conflict** instead of deleting critical backups.

## OQ-04 — GitHub Default Branch (**APPROVED**)
- **Approved Default Branch:** **`main`**.
- Owner will change this manually via: **GitHub Repository → Settings → General → Default branch → Change to `main`.**
- No `gh` CLI authentication or repository setting changes performed automatically. Local `main` and `origin/main` verified at `5a7668049a974dd541458e6199dc352b201c6838`. No historical branches deleted or rewritten.
