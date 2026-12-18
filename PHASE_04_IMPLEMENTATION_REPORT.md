# PHASE 04 IMPLEMENTATION REPORT — Products & Design Catalog

> **Branch:** `phase-04-product-catalog` (created from Phase 03 checkpoint `58def2d`)  
> **Database:** SQLite (`better-sqlite3@13.2.0`) stored in `<userData>/af-shoes-erp.db` (`AF_ERP_DATA_DIR` supported for isolated tests)

---

## 1. Features Implemented

- **Screen 02 — Products & Design Catalog** (`ProductCatalogView.vue`):
  - Left 2-column thumbnail gallery (`Design Gallery`) matching the approved reference board.
  - Right catalog panel with `+ Add New Design`, single-row search & filter toolbar (Article code / Design name search, Color filter, Packing filter, Active/Archived/All status filter, Reset).
  - Listing columns: Image, Article Code, Design Name, Colors (swatch chips), Packing Types (`6-Pair`, `12-Pair`), Per-Pair Price, 6-Pair Packet Price, 12-Pair Packet Price, Status, Actions (`View`, `Edit`, `Archive`/`Restore`).
  - Zero fake stock quantities.
- **Screen 03 — Add / Edit Design & Packing Configuration** (`DesignFormView.vue`):
  - Two-column desktop form: Article/Design Code, Status, Design Name, Description, Per-Pair Selling Price with live calculated `6-Pair` (`× 6`) & `12-Pair` (`× 12`) packet prices, Product Image picker/replace/remove (managed app storage, max 5 MB, PNG/JPG/JPEG/WebP, original file untouched).
  - Multi-color swatch manager (custom name + hex color picker + quick preset swatches).
  - Toggleable `6-Pair` and `12-Pair` packing configurations with `36–41` size matrix inputs, live totals, and strict validation.
  - Explicit confirmation dialog when saving edits to an existing design.
- **Design Details View** (`DesignDetailView.vue`):
  - Full read-only view showing hero image, metadata, description, pricing cards, color swatches with hex codes, complete `36–41` packing matrices, created/updated timestamps, status badge, and `Edit`/`Archive`/`Restore` actions.
- **Archive Workflow (No Permanent Delete):**
  - Archive hides designs from the default `Active Designs` list while preserving them safely in SQLite under `Archived Designs` / `All Statuses`.

## 2. Database Schema & Migrations (`src/main/database/db.ts`)

Versioned migration `v1` (`create_product_catalog_schema`):
- `schema_migrations`
- `product_designs` (`article_code` UNIQUE `COLLATE NOCASE`, `status` CHECK `'active'|'archived'`)
- `product_colors` (FK `design_id`, UNIQUE `(design_id, color_name COLLATE NOCASE)`)
- `packing_configurations` (FK `design_id`, UNIQUE `(design_id, packing_type)`, CHECK `6` / `12`)
- `packing_size_configurations` (FK `packing_config_id`, CHECK `size BETWEEN 36 AND 41`, CHECK `pairs_count IN (1, 2)`)
- `product_pricing` (FK `design_id` UNIQUE, `currency`, `per_pair_price > 0` — flexible base pricing table for future customer-specific pricing)
- `product_image_metadata` (FK `design_id`, `color_id` nullable FK, `stored_filename` UNIQUE — binaries stored on disk in `<userData>/product-images/`, NOT in SQLite)

## 3. Files Created / Modified

### Created
- `src/shared/catalog.ts`
- `src/main/database/db.ts`
- `src/main/database/catalogRepository.ts`
- `src/main/services/imageStorage.ts`
- `src/renderer/src/stores/catalogStore.ts`
- `src/renderer/src/components/catalog/ProductCatalogView.vue`
- `src/renderer/src/components/catalog/DesignFormView.vue`
- `src/renderer/src/components/catalog/DesignDetailView.vue`
- `PHASE_04_SCOPE.md`, `PHASE_04_IMPLEMENTATION_REPORT.md`, `PHASE_04_TEST_REPORT.md`, `PHASE_04_UI_COMPARISON_REPORT.md`, `PHASE_04_COMPLETION_REPORT.md`
- `phase-04-screenshots/` (6 PNG captures)

### Modified (Minimal Integration Only)
- `package.json` & `package-lock.json` (added `better-sqlite3`, `@types/better-sqlite3`)
- `electron.vite.config.ts` (externalized `better-sqlite3`, added `@shared` alias)
- `tsconfig.node.json` & `tsconfig.web.json` (included `src/shared/**/*`)
- `src/main/index.ts` (SQLite init/close + validated `catalog:*` IPC handlers)
- `src/preload/index.ts` & `src/preload/index.d.ts` (typed `window.afErp.catalog.*` bridge)
- `src/renderer/src/App.vue` (routed Ribbon Tile 2 `stock-inventory` to `ProductCatalogView`)
- `src/renderer/src/components/StatusBar.vue` (honest live SQLite catalog count status)
- `src/renderer/src/data/demoData.ts` (updated Tile 2 note)
- `src/renderer/src/styles/main.css` (appended Phase 04 catalog/form/detail CSS)
