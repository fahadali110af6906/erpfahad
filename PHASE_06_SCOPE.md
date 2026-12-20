# PHASE 06 SCOPE — Factory Purchase & Inward Batches

> **Branch:** `phase-06-factory-purchase` (from `phase-05-stock-inventory` `32d22cd6c6bdbfb1d9898aad7fda4fb01b047aa6`)  
> **Locked UI Reference:** `Gemini_Generated_Image_00f3d48071cf184b.jpeg` (Screen 06 — Factory Purchase & Inward Batches)

## In-Scope Features
- **F06-001 Factory Master Records:** Add, edit, view, search (name/phone), deactivate/reactivate. No factory financial ledger.
- **F06-002 Purchase Entry:** Multi-line purchases referencing existing active products, colors, and `6-Pair`/`12-Pair` packing configurations.
- **F06-003 Purchase Quantity Rules:** Complete packets (`6-Pair`: 1 each `36–41`; `12-Pair`: 2 each `36–41`), automatic pair/amount calculations, zero double-counting.
- **F06-004 Purchase Draft & Confirmation:** Drafts never touch stock; confirmation + receiving updates stock atomically.
- **F06-005 Goods Inward / Receiving:** Unique batch number, receiving location from Phase 05 `stock_locations`, full audit chain `Factory → Purchase → Inward Batch → Stock Transaction → Stock Balance`.
- **F06-006 Partial Receiving:** Multiple inward batches per purchase tracked independently per line, color, and size; over-receiving prevented.
- **F06-007 Stock Integration:** Uses Phase 05 single inventory engine atomically with idempotency protection.
- **F06-008 Purchase History:** Search, date, factory, status filters, purchase details, and associated inward batches.
- **F06-009 Purchase & Inward Reports:** Factory-wise, date-wise, article-wise, color-wise, ordered vs received, pending delivery, purchase amount summary, and inward batch history.

## Out of Scope
Raw material issuance, production jobs, labor/wastage settlements, factory payments/ledgers, sales/invoices, customer credits, bilty/cargo, payroll, remote portals, and any Phase 07+ feature.
