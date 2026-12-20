# PHASE 05 SCOPE — Stock & Inventory Management

> **Project:** AF Shoes ERP v6.0 — Wholesale Ladies Footwear Management System  
> **Branch:** `phase-05-stock-inventory` (branched from Phase 04 checkpoint `7bd0919370595c25e34f2a83c4a78f9513e23c0a`)  
> **Locked UI Reference:** `C:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg` (`2688 × 1512`, SHA-256: `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`)

---

## 1. Dependencies on Phase 04
Phase 05 builds directly on top of Phase 04's normalized SQLite catalog tables (zero duplication):
- `product_designs` (article code, name, status)
- `product_colors` (design-scoped color records)
- `packing_configurations` & `packing_size_configurations` (`6-Pair` and `12-Pair` sets, sizes `36–41`)
- `product_pricing` (per-pair price reference)
- `product_image_metadata` (managed images)

No conflicts exist between Phase 04 rules and Phase 05 stock rules.

## 2. In-Scope Features (F05-001 through F05-007)

| ID | Feature | Screen / Route |
| :--- | :--- | :--- |
| **F05-001** | Stock Overview (KPIs, search, filters, real DB data) | Ribbon Tile 2 → `Stock Overview` tab |
| **F05-002** | Size & Carton Matrix (`36–41`, alternative pack equivs, incomplete pairs) | Ribbon Tile 3 (`Carton & Size Matrix (36-41)`) |
| **F05-003** | Opening Stock Entry (owner-controlled, duplicate ref protection) | Ribbon Tile 2 → `Opening Stock` tab |
| **F05-004** | Stock Ledger (immutable, searchable, running balance, audit trail) | Ribbon Tile 2 → `Stock Ledger` tab |
| **F05-005** | Stock Adjustment (increase/decrease/damage/wastage/count correction, owner auth) | Ribbon Tile 2 → `Stock Adjustment` tab |
| **F05-006** | Shop & Warehouse Transfer (atomic dual-sided ledger transfer) | Ribbon Tile 2 → `Transfer` tab |
| **F05-007** | Stock History & Reports (by design/color/location/size/movements/opening/adj/transfers) | Ribbon Tile 2 → `Reports` tab |

*(Existing Phase 04 `ProductCatalogView` remains fully accessible under Ribbon Tile 2 → `Catalog` tab, and Phase 03 Dashboard remains untouched.)*

## 3. Out of Scope (Strictly Deferred)
Factory purchase/inward, production job sheets, raw material issue/returns, sales invoices, invoice approval, customer orders, customer/factory ledgers, payments, cash/bank, delivery/bilty, staff/payroll, remote portals, cloud sync, automatic sales/purchase stock deductions.
