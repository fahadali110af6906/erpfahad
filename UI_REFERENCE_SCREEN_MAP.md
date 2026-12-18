# UI REFERENCE SCREEN MAP — AF Shoes ERP v6.0

> **Source Image:** [`Gemini_Generated_Image_00f3d48071cf184b.jpeg`](file:///c:/erpfahad/Gemini_Generated_Image_00f3d48071cf184b.jpeg) (`2688 × 1512`)  
> **Total Visible Screens:** 16 desktop windows across 5 board sections  
> **Mapping Note:** All screen numbers and titles below are taken verbatim from the dark pill badges printed directly on the reference board.

---

## 1. Complete Screen Inventory & ERP Module Mapping

### Section A: Core Application & Product Designs (Top Left & Top Right)

| Screen ID | Board Label (Verbatim) | Board Location | Mapped ERP Module / Ribbon Tile | Visible UI Composition | Clarity Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Screen 01** *(unnumbered hero)* | `CORE APPLICATION & PRODUCT DESIGNS` (Main Window) | Left Half, Upper–Middle | **Dashboard** (Tile 1 — Coral Red) | Full desktop shell (title bar, menu bar, 12-tile ribbon, brand/quick-action bar, search, godown selector, owner/sync pills), 6 KPI cards, Recent Wholesale Bookings & Shipments table (tabs + 10 cols + 6 rows), Fast-Moving Articles (4 shoe thumbs), 12-Pair Carton Set Size Matrix chips, Dealer Credit & Ledger Summary, mini bar chart, bottom status bar. | **High clarity** (primary hero screen; small sub-labels contain minor AI text garbling). |
| **Screen 02** | `SCREEN 02  PRODUCTS & DESIGN CATALOG` | Right Half, Top-Left | **Stock & Inventory** (Tile 2) / Product Master | Desktop shell + left vertical gallery strip of 6 ladies shoe thumbnails (3×2 grid) + right data table with search bar, filter dropdowns, article code, stock pairs, pricing, and blue action buttons. | **Medium clarity** (layout & shoe thumbnails clear; table column headers partially garbled). |
| **Screen 03** | `SCREEN 03  ADD NEW DESIGN & PACKING CONFIGURATION` | Right Half, Top-Right | **Stock & Inventory** (Tile 2) / **Carton & Size Matrix (36–41)** (Tile 3) | Desktop shell + two-column form: left side has dropdowns (`Category`, `Design Name`, color/variant, `6-Pair` / `12-Pair` radio buttons, wholesale/cost price inputs); right side has godown selector, Size Matrix grid (`36–41` / numeric breakdown table), and packing/order quantity input. | **Medium clarity** (form structure clear; micro-labels partially garbled). |

---

### Section B: Inventory & Purchases (Right Half, Upper-Middle Row)

| Screen ID | Board Label (Verbatim) | Board Location | Mapped ERP Module / Ribbon Tile | Visible UI Composition | Clarity Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Screen 04** | `SCREEN 04  STOCK & INVENTORY LEDGER` | Right Half, Row 2, Col 1 | **Stock & Inventory** (Tile 2 — Orange) | Desktop shell + split ledger view: left side stock summary table; right side carton packet breakdown list (shows `6-pair carton packets`, numeric balances, summary totals). | **Low–Medium clarity** (structure clear; text small & partially garbled). |
| **Screen 05** | `SCREEN 05  SIZE & CARTON MATRIX STOCK` | Right Half, Row 2, Col 2 | **Carton & Size Matrix (36–41)** (Tile 3 — Purple) | Desktop shell + full-width dense size-matrix grid (columns for sizes plus totals/values, 8+ rows including totals row at bottom, top-right action button). | **Medium clarity** (grid layout clear; header digits distorted by AI). |
| **Screen 06** | `SCREEN 06  FACTORY PURCHASE & INWARD BATCHES` | Right Half, Row 2, Col 3 | **Factory Purchase** (Tile 6 — Terracotta/Orange-Red) | Desktop shell + inward shipment table (`Inward shipments from footwear factories`), columns for Batch #, Factory Name, Design/Article, Pairs/Cartons, Cost, Status pills (colored orange/teal/red). | **Low–Medium clarity** (table & status pills clear; fine text garbled). |

---

### Section C: Sales Workflow & Invoicing — Critical Business Rules (Bottom Left)

| Screen ID | Board Label (Verbatim) | Board Location | Mapped ERP Module / Ribbon Tile | Visible UI Composition | Clarity Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Screen 07** | `SCREEN 07  NEW SALES INVOICE` | Left Half, Bottom, Col 1 | **Wholesale Bookings** (Tile 4) / **Invoices & Billing** (Tile 8) | Desktop shell + two-column invoice entry form: dropdown selectors, `6-Pair` / `12-Pair` or rate radio options, calculated summary box, discount input, checkbox, bottom-right secondary button + blue primary submit button. | **Medium clarity** (form layout & controls clear; field labels garbled). |
| **Screen 08** | `SCREEN 08  INVOICE APPROVAL SCREEN` | Left Half, Bottom, Col 2 | **Invoices & Billing** (Tile 8 — Gold/Amber) — Owner Approval Gate | Desktop shell + `Owner's Pending Invoice Approval Queue` data table: 6 visible rows with invoice ID, dealer/party, amount, reason/note, colored status pills (`Pending Approval`, `Approved`, etc.), and colored action buttons (approve/reject/review). | **Medium clarity** (approval queue structure & color coding very clear; fine text garbled). |
| **Screen 09** | `SCREEN 09  DEALER LIST & CREDIT LEDGERS` | Left Half, Bottom, Col 3 | **Dealers & Retailers** (Tile 5 — Green) | Desktop shell + `Wholesale clients across Pakistan` master list table at top (with red/numeric credit balances and blue action buttons) + two stacked ledger summary sub-tables below. | **Low–Medium clarity** (stacked 3-table layout clear; fine text garbled). |

---

### Section D: Factory Accounts, Raw Materials & Production (Right Half, Row 3)

| Screen ID | Board Label (Verbatim) | Board Location | Mapped ERP Module / Ribbon Tile | Visible UI Composition | Clarity Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Screen 10** | `SCREEN 10  MATERIAL ISSUE TO FACTORY` | Right Half, Row 3, Col 1 | **Factory Purchase** (Tile 6) / Production Sub-module | Desktop shell + top 3-field filter/header bar (factory/inventory selector, account/batch selector, rate/date input) + issued raw materials table (with deduction row visible) + bottom-right Cancel / Submit buttons. | **Low–Medium clarity** (form + table layout clear; text heavily garbled). |
| **Screen 11** | `SCREEN 11  FACTORY SETTLEMENT & LABOR LEDGER` | Right Half, Row 3, Col 2 | **Factory Purchase** (Tile 6) / **Accounts** (Tile 9) | Desktop shell + `Factory Account Preview` two-column financial statement table (left side production/credits, right side labor/material deductions and net payable/closing balance totals). | **Low–Medium clarity** (split statement layout clear; numbers/labels garbled). |
| **Screen 12** | `SCREEN 12  PRODUCTION JOB SHEET & RECEIVING` | Right Half, Row 3, Col 3 | **Factory Purchase** (Tile 6) / Production Sub-module | Desktop shell + top tab links + 2×2 card grid: top-left `Factory job assignments` table, top-right secondary production/cargo table, bottom-left `Finished goods quality check and receiving` table, bottom-right `Material balance remaining at factory` summary card. | **Low–Medium clarity** (2×2 quadrant layout clear; fine text garbled). |

---

### Section E: Accounting, Reports & Localized / Portal Screens (Right Half, Bottom Row)

| Screen ID | Board Label (Verbatim) | Board Location | Mapped ERP Module / Ribbon Tile | Visible UI Composition | Clarity Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Screen 13** | `SCREEN 13  CASH, BANK & MOBILE ACCOUNTS` | Right Half, Row 4, Col 1 | **Cash & Bank Accounts** (Tile 9 — Teal Green) | Desktop shell + sub-tabs row + `Cash Register` table with account name, balance/numeric columns, and green/red percentage/trend figures. | **Low–Medium clarity** (layout clear; fine text garbled). |
| **Screen 14** | `SCREEN 14  SALES & FINANCIAL REPORTS` | Right Half, Row 4, Col 2 | **Reports & BI** (Tile 10 — Purple) | Desktop shell + report sub-tabs row + `Sales & Financial Reports` summary table (visible row intents: wholesale revenue, outstanding receivables, factory performance, receivables/payables). | **Low–Medium clarity** (layout clear; fine text garbled). |
| **Screen 15** | `SCREEN 15  URDU LANGUAGE RTL SCREEN` | Right Half, Row 4, Col 3 | **Localization / System Settings** (Tile 12) + cross-module RTL mode | Desktop shell with same 12-tile colorful ribbon + RTL-aligned sub-bar and right-to-left Urdu data table (status badges on far left, numeric columns in middle, Urdu text columns on right). | **Low clarity on text** (RTL layout direction clear; Urdu script is AI-garbled and must use real Urdu copy in implementation). |
| **Screen 16** | `SCREEN 16  CUSTOMER & FACTORY REMOTE PORTAL` | Right Half, Row 4, Col 4 | **External / Remote Portal Concept** *(not a visible ribbon tile)* | Desktop shell + sub-tabs + 2×2 card grid showing radio selections, quick filter buttons, and summary/detail cards. | **Low clarity** (2×2 card layout visible; exact portal workflows & text unreadable; requires owner clarification). |

---

## 2. Ribbon Modules NOT Shown as Dedicated Full Screens

The following ribbon tiles and menu items appear in the **top navigation ribbon** of Screen 01, but do **not** have their own dedicated zoomed screen mockup on the board:

| Navigation Element | Ribbon / Menu Status | Dedicated Screen Mockup on Board? | Implementation Rule |
| :--- | :--- | :--- | :--- |
| **Cargo & Bilty Dispatch** | Ribbon Tile 7 (`#4771D5` blue) + Quick Action `Issue Bilty / Cargo` | **NO** (only summarized in Screen 01 bookings table & KPI card 3) | Must follow the exact desktop shell, table, badge, and form design language of Screens 01, 06, 07, and 08. Confirm field layout with owner prior to build. |
| **Staff & Payroll** | Ribbon Tile 11 (`#4798D7` sky blue) | **NO** | Must follow the exact desktop shell, table, and summary card design language of the locked board. Confirm fields with owner prior to build. |
| **System Settings** | Ribbon Tile 12 (`#ED5472` rose pink) | **NO** (except Screen 15 demonstrates Urdu RTL mode) | Must follow the exact desktop shell and clean 2-column form style of Screens 03 & 07. Confirm settings tabs with owner prior to build. |
| **13th Module (Discrepancy)** | Banner subtitle states `Complete 13-Module ERP UI System`, while the ribbon bar shows **12 tiles** | **NOT IDENTIFIED** | Likely either Production/Raw Materials split out from Factory Purchase, or the Customer/Factory Remote Portal (Screen 16). **Owner confirmation required** — do not alter the 12-tile ribbon without approval. |
| **Print / Bilty / Invoice PDF Layouts** | Referenced conceptually by `Invoices & Billing` and `Issue Bilty / Cargo` | **NO** | No print/slip mockup is visible on the board; must be approved separately before designing. |
| **Login / Authentication Screen** | Not shown | **NO** | User pill shows `Admin - AF Shoes (Owner)`, no login screen mockup exists on the board. |
| **Dedicated Dark Mode** | Not shown | **NO** | Only light desktop theme is approved. |

---

## 3. Verification Summary

- **Screens directly visible on board:** **16** (1 Hero Dashboard + Screens 02–16).
- **Ribbon tiles visible on board:** **12**.
- **Ribbon tiles lacking dedicated full-screen mockups:** **3** (`Cargo & Bilty Dispatch`, `Staff & Payroll`, `System Settings`).
- **Discrepancy flagged for owner:** Subtitle claims 13 modules; ribbon displays 12 tiles.
- **Unreadable AI micro-text flagged:** Yes — especially in Screens 04–16 and Urdu glyphs in Screen 15. Structure is locked; exact labels must be clean, accurate English/Urdu verified by the owner.
