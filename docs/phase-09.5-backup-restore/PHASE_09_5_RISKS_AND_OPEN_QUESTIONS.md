# PHASE 09.5 — RISKS AND OPEN QUESTIONS

## 1. Risks & Mitigations
| ID | Severity | Risk | Mitigation |
|---|---|---|---|
| **BR-01** | High | Raw copy of live SQLite file misses uncommitted WAL frames | Verified `better-sqlite3@13.2.0` async `await db.backup()` into `.partial` temp file |
| **BR-02** | High | Power loss mid-restore leaves mixed DB + `product-images/` | Durable `restore-in-progress.json` journal + safety backups + ordered swap + startup recovery matrix |
| **BR-03** | High | Synchronous `scryptSync` blocks Electron Main Process | Async `crypto.scrypt()` (`N=32768, r=8, p=1, maxmem=64MB`) + key buffer zeroing |
| **BR-04** | High | Lost encryption password makes archive unrecoverable | Clear bilingual warning; zero escrow/backdoor; daily local auto-backups unencrypted (`OQ-02`) |
| **BR-05** | High | Malicious/crafted backup archive path traversal or zip bomb | Strict entry whitelist, no absolute/`..`/duplicates, max uncompressed size guard |
| **BR-06** | Medium | Same-disk backups do not survive physical disk failure | Prominent UI warning + easy alternate destination for USB/off-site manual backups |
| **BR-07** | Medium | Storage cap conflict deletes critical backups | Stop cleanup & report warning if cap cannot be met without violating last-valid protection |

## 2. Resolved Owner Decisions
- `OQ-01` through `OQ-04` are **FORMALLY APPROVED** — see [PHASE_09_5_OWNER_DECISIONS.md](PHASE_09_5_OWNER_DECISIONS.md).

## 3. Remaining Open Decisions
- **None pending** from the initial 4 decisions. *(Owner manually changes GitHub default branch to `main` via GitHub Settings → General → Default branch.)*
