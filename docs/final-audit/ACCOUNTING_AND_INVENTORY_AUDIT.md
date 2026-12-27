# Accounting & Inventory Audit — AF Shoes ERP

## Core Invariants Verified
- **Integer Paisa:** All monetary balances, ledgers, invoices, receipts, factory payables/advances, payroll, and cash/bank vouchers are stored and computed in integer paisa (`1 PKR = 100 paisa`) — **Verified PASS**.
- **Strict Packing Model:** 6-pair packet (`1` each sizes 36–41) and 12-pair item (`2` each sizes 36–41) strictly enforced across stock adjustments, transfers, goods inward, sales, wholesale bookings, production, and clearance. Damaged/wasted stock remains a separate Owner-only exception — **Verified PASS**.
- **PO vs Goods Inward:** Purchase Orders alone post zero factory payable; payable posts strictly from actual received goods — **Verified PASS**.
- **Unified Factory Ledger:** Single `factories.id` identity; payable and advance buckets reconciled with 22 corruption/ownership detection tests + 5 acceptance tests — **Verified PASS**.
- **Sales & Customer Ledger:** Draft invoices post zero stock/ledger; Owner approval atomically assigns `SINV-*`, revalidates stock, deducts stock, and debits customer ledger — **Verified PASS**.
- **Repairs & Claims:** Repaired shoes return directly to customers and never enter sellable stock — **Verified PASS**.
- **Cheques:** Cheques never post as cleared funds before explicit clearance transition — **Verified PASS**.
- **Payroll:** Fixed 30-day monthly divisor, separate `salary_payable` / `advance_receivable` buckets, unconfigured half-day percentage blocks approval, weekly off/paid/incomplete-week/overtime policies actively applied — **Verified PASS**.
- **End-to-End Scenarios:** All 14 business accounting journeys verified via `phase20-e2e-integration.test.ts` and module suites — **Verified PASS**.
