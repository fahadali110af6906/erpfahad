# AF Shoes ERP v6.0 — Windows Desktop Application Shell

> **Phase 03 Status:** Desktop Application Shell & Screen 01 Dashboard (Synthetic Demo Data Only)  
> **Official Locked UI Reference:** [`Gemini_Generated_Image_00f3d48071cf184b.jpeg`](file:///c:/erpfahad/Gemini_Generated_Image_00f3d48071cf184b.jpeg) (`2688 × 1512`, SHA-256: `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`)

## Overview

AF Shoes ERP v6.0 is an installable **Windows desktop ERP application** for wholesale ladies footwear management (Lahore Main Wholesale Hub). It strictly implements the approved top horizontal **12-tile colorful ribbon navigation** — with **no left vertical sidebar**.

### Technology Stack
- **Electron** `45.8.2` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
- **Vue 3** (`3.5.48`, Composition API) + **TypeScript**
- **Vite 8** (`8.4.4`) + **electron-vite 6** (`6.0.0`)
- **Pinia** (application shell state)
- **Lucide Icons** (`lucide-vue-next`)
- **Zod 4** (`4.6.7`, demo data schema validation)
- **electron-builder** (NSIS Windows x64 installer configuration in `electron-builder.yml`)

## Project Commands

```bash
# Install dependencies
npm install

# Run TypeScript checks
npm run typecheck

# Start desktop app in development mode
npm run dev

# Build production bundles (main, preload, renderer)
npm run build

# Build Windows NSIS installer (when ready for packaging)
npm run build:win
```

## Phase Documentation
- [`OFFICIAL_UI_REFERENCE.md`](OFFICIAL_UI_REFERENCE.md) — Locked design analysis & color palette
- [`UI_DESIGN_LOCK_RULES.md`](UI_DESIGN_LOCK_RULES.md) — Strictly prohibited modifications & approval process
- [`UI_REFERENCE_SCREEN_MAP.md`](UI_REFERENCE_SCREEN_MAP.md) — All 16 visible screens mapped to modules
- [`PHASE_03_COMPLETION_REPORT.md`](PHASE_03_COMPLETION_REPORT.md) — Phase 03 implementation summary
- [`PHASE_03_UI_COMPARISON_REPORT.md`](PHASE_03_UI_COMPARISON_REPORT.md) — Visual comparison against Screen 01
- [`PHASE_03_TEST_REPORT.md`](PHASE_03_TEST_REPORT.md) — Actual verification & test execution results

## Phase 03 Scope Notice
This phase delivers the desktop window shell, top menu bar, 12 horizontal ribbon tiles, brand/utility bar, Screen 01 dashboard (with **synthetic demo data only**), bottom status bar, LTR/RTL direction foundation, and "Planned for a future phase" placeholders. No database, accounting, payment processing, stock transactions, or remote portals are implemented yet.
