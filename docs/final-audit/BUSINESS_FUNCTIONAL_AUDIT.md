# Business Functional Audit — AF Shoes ERP

All 16 functional domains (A through P) were audited against source code and automated test suites:

| Domain | Scope | Status |
| --- | --- | --- |
| A. Auth & RBAC | First Owner setup, login/logout, lockout, disabled generic error, fail-closed session, audit trail | **Verified PASS** (38 tests) |
| B. Product Catalog | Designs, immutable article codes, colors, offline images, status | **Verified PASS** |
| C. Stock & Inventory | Strict 6-pair/12-pair packets, sizes 36–41, opening/adjust/transfer/damaged | **Verified PASS** (5 tests) |
| D. Factory Purchase & Inward | PO-only zero payable, partial complete-packet inward, idempotency | **Verified PASS** |
| E. Unified Factory Ledger | Single `factories.id`, payable/advance buckets, cheques, deductions, reversals (in-app modal fixed) | **Verified PASS** (34 tests) |
| F. Raw Materials & Production | WAC valuation, factory issues/returns/wastage, work orders, finished goods | **Verified PASS** (2 tests) |
| G. Customer Master & Sales | Immutable `CUS-0001`, Model B historical import, draft→Owner approval `SINV-*`, receipts | **Verified PASS** (5 tests) |
| H. Wholesale Orders & Bookings | Multi-line drafts, ownership-enforced revision, stock revalidation | **Verified PASS** (5 tests) |
| I. Claims, Returns & Repairs | Mixed-factory claims, factory recovery, factory-paid repair, never enters sellable stock | **Verified PASS** (2 tests) |
| J. Delivery | Approved invoices only, rider assignment, POD, failed/redelivery, challans | **Verified PASS** (1 test) |
| K. Clearance Sales | Complete 6/12 packets, `max(0, cost − sale)` recovery floor | **Verified PASS** (1 test) |
| L. Cash & Bank | Cash/bank/wallets, vouchers, transfers, cheque clearing, daily closing | **Verified PASS** (2 tests) |
| M. Staff & Payroll | Owner-only, 30-day divisor, half-day unconfigured block, weekly off/paid/incomplete-week policy, auto OT | **Verified PASS** (15 tests) |
| N. Executive Analytics | Reconciled KPIs, aging DR/CR, factory recovery, margin, CSV + PDF/Print | **Verified PASS** (1 test) |
| O. Print Setup & Printing | A4/A5/Letter/Thermal 58/80mm, offline PNG logo, Urdu/English, HTML escaping, 12 doc types | **Verified PASS** (automated) / **Not tested** (physical printer) |
| P. Backup & Restore | WAL snapshots, AES-256-GCM, images, retention, staged restore, rollback, isolated backup root fixed | **Verified PASS** (14 tests) |
