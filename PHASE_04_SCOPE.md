# PHASE 04 SCOPE — Products & Design Catalog

> **Application:** AF Shoes ERP v6.0 — Windows Desktop ERP  
> **Git Branch:** `phase-04-product-catalog` (branched from Phase 03 checkpoint `58def2d`)  
> **Locked UI Reference:** `C:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg` (`2688 × 1512`, SHA-256: `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`)

---

## 1. In-Scope Screens (Locked Reference)

1. **Screen 02 — Products & Design Catalog** (linked to Ribbon Tile 2 `Stock & Inventory`)
   - Left thumbnail gallery strip + right catalog workspace.
   - Search by article code / design name.
   - Filter by color, packing type (`6-Pair` / `12-Pair`), and record status (`Active` / `Archived` / `All`).
   - Listing shows thumbnail, article code, design name, colors, packing types, per-pair price, calculated packet prices, status, and actions (`View`, `Edit`, `Archive`/`Restore`).
   - No fake stock quantities.
2. **Screen 03 — Add New Design & Packing Configuration** (used for both Create & Edit)
   - Unique article/design code, design name, optional description, record status.
   - Multiple distinct colors per design (color name + hex swatch).
   - Dual packing configuration (`6-Pair`: 1 each of `36–41`; `12-Pair`: 2 each of `36–41`) with automatic strict validation.
   - Per-pair selling price with live calculated `6-Pair` (`× 6`) and `12-Pair` (`× 12`) packet prices.
   - Managed product image upload, preview, replace, and remove (stored in app `userData/product-images/`, validated format & size, persists across restarts).
3. **Design Details View** (accessible from `View` action / gallery click)
   - Complete read-only summary: article code, name, description, images, colors, packing size matrices (`36–41`), per-pair & calculated packet prices, timestamps, status, plus `Edit` and `Archive`/`Restore`.

## 2. Database Entities & Persistence

- SQLite database stored in `app.getPath('userData')/af-shoes-erp.db` (overridable via `AF_ERP_DATA_DIR` for isolated testing).
- Migration-managed normalized schema:
  - `schema_migrations`
  - `product_designs`
  - `product_colors`
  - `packing_configurations`
  - `packing_size_configurations`
  - `product_pricing`
  - `product_image_metadata`
- Transaction-safe writes, foreign keys enabled, unique constraints, indexes, and Zod 4 validation on every IPC boundary.

## 3. Out of Scope (Strictly Deferred)

Purchase management, factory inward, raw material inventory, production job sheets, labor settlement, stock ledger, warehouse transactions, sales invoices, owner invoice approval queue, customer/factory ledgers, payments, cash/bank, bilty/cargo dispatch, payroll, reports, remote portals, cloud sync, subscriptions, and permanent record deletion.

## 4. Phase 03 Shell Changes

- Minimal integration only: Ribbon Tile 2 (`Stock & Inventory`) now routes to the functional **Products & Design Catalog** view. All other unimplemented tiles remain honest *"Planned for a future phase"* views.
- Existing Phase 03 Dashboard (Screen 01), top menu bar, 12 horizontal ribbon tiles, brand/utility bar, and bottom status bar design remain locked and intact.
- Bottom status bar updates its database indicator honestly to reflect the real local SQLite catalog database status (`Catalog DB: Local SQLite Connected` / `Not Connected` on fallback).
