# OFFICIAL UI REFERENCE — AF Shoes ERP v6.0

> **Status:** LOCKED — SINGLE SOURCE OF TRUTH  
> **Phase:** Phase 02 — Official UI Design Reference Lock & Verification  
> **Application Type:** Installable Windows Desktop ERP (NOT browser-first, website, or PWA)  
> **Approved Design Title (as shown in image):** `AF SHOES ERP v6.0 — COMPLETE LADIES FOOTWEAR WHOLESALE ERP UI/UX DESIGN BOARD`

---

## 1. Exact Reference Image Metadata

| Property | Exact Value |
| :--- | :--- |
| **Filename** | `Gemini_Generated_Image_00f3d48071cf184b.jpeg` |
| **Full Path** | `c:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg` |
| **Dimensions** | `2688 × 1512` pixels (16:9 widescreen) |
| **Resolution / DPI** | `300 × 300` DPI |
| **Color / Pixel Format** | JPEG (`Format24bppRgb`, 24-bit RGB) |
| **File Size** | `2,776,458` bytes (~2.65 MB) |
| **SHA-256 Hash** | `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF` |
| **Last Modified** | `2026-12-19 00:39:49` |

---

## 2. Board Overview & Key Subtitle Callouts

The reference board presents a complete Windows desktop UI/UX board labeled:
- **Main Title:** `AF SHOES ERP v6.0 — COMPLETE LADIES FOOTWEAR WHOLESALE ERP UI/UX DESIGN BOARD`
- **Subtitle:** `Enterprise Desktop Software | Wholesale Ladies Footwear Management System | Lahore Main Wholesale Hub (Shah Alam Market) • Complete 13-Module ERP UI System for Windows Desktop`
- **Feature Pill Strip (5 pills):**
  1. `6-Pair & 12-Pair Carton Packaging`
  2. `Size Matrix 36–41`
  3. `Factory Labor & Material Deductions`
  4. `Owner Invoice Approval`
  5. `Bilty & Cargo Dispatch`

Total distinct window mockups visible on the board: **16 screens** (1 large hero dashboard labeled under `CORE APPLICATION & PRODUCT DESIGNS`, plus numbered `SCREEN 02` through `SCREEN 16`).

---

## 3. Overall Desktop Application Layout (Main Shell)

**Critical Observation:** This application does **NOT** use a vertical left sidebar. It uses a **classic top horizontal colorful icon-tile ribbon navigation** inside a native-style Windows desktop window frame.

Top-to-bottom shell anatomy (measured from the main dashboard window):

1. **Native Desktop Title Bar**
   - Left: small app icon + window title text: `AF Shoes ERP v6.0 - Enterprise Desktop Software [Wholesale Ladies Footwear Management System] | Lahore Main Wholesale Hub`
   - Right: standard Windows controls (`Minimize`, `Maximize/Restore`, `Close`).
   - Background: `#FAFBFF` (near-white light neutral).

2. **Top Menu Bar**
   - Background: `#E9EBEF` (light cool gray).
   - Visible menu items (left-to-right):
     `File` · `Edit` · `Modules` · `Sales` · `Inventory` · `Purchases` · `Accounts` · `Cargo & Bilty` · `Reports` · `Tools` · `Window` · `Help`

3. **Horizontal Colorful Ribbon Navigation Bar (12 Equal Rounded Tiles)**
   - **NO vertical left sidebar.**
   - Twelve (12) square-ish rounded gradient icon tiles arranged horizontally across the full window width with thin gaps between tiles.
   - Each tile contains a centered white flat vector icon above a short bold white title and a tiny subtitle line below.
   - The active/current module tile appears full width and height in the same row (no drastic layout shift).
   - Notice: The board subtitle mentions "Complete 13-Module ERP UI System", while the visual ribbon displays **12 tiles**. This discrepancy is documented explicitly in Section 9 and `UI_REFERENCE_SCREEN_MAP.md`.

4. **Brand & Quick Action Utility Bar** (prominent on Main Dashboard)
   - **Left:** `AF` monogram with red/pink ladies stiletto heel logo graphic + bold wordmark `AF SHOES` + subtitle `WHOLESALE LADIES FOOTWEAR ERP`.
   - **Center (stacked 2 rows):**
     - Row 1 (4 solid rounded pill action buttons):
       - `+ New Wholesale Order` (Rose/Coral Red)
       - `+ Add Carton Stock` (Teal/Cyan)
       - `Receive Payment` (Emerald Green)
       - `Issue Bilty / Cargo` (Royal Blue)
     - Row 2: Full-width rounded search input with magnifying glass icon and placeholder `Search articles, orders, dealers, cargo bilty...` (subtle warm orange/peach border glow visible on Screen 01).
   - **Right (stacked 2 rows):**
     - Row 1: Warehouse/location dropdown (`Lahore Main Godown (Shah Alam Market)`) + date/time pill with clock icon (`Dec 18, 2026 - 02:45 PM`).
     - Row 2: Notification bell icon with red count badge + user profile pill (`Admin - AF Shoes (Owner)`) + connection status pill with green dot (`Live Server Synced`).

5. **Main Content Workspace**
   - Background: `#EBEFF2` / soft light cool gray-white canvas.
   - Rounded white cards (`#FFFFFF` / `#F7FBFA`) with subtle soft drop shadows and thin borders.

6. **Bottom Desktop Status Bar**
   - Background: `#F3F4F8`.
   - Left: `Server: af_shoes_local_db | Connected Terminals: 4 | Daily Register: Open`
   - Right: `Dec 18, 2026 | AF Shoes Enterprise ERP v6.0 | Support: +92-42-XXXXXXXX`

---

## 4. Exact Sampled Color Palette

Colors below were sampled directly from pixel regions of `Gemini_Generated_Image_00f3d48071cf184b.jpeg` (Screen 01). Because JPEG compression and gradients introduce minor pixel variance, these represent the true visual stops of the approved reference.

### 4.1 Shell & Surface Neutrals
| Role | Sampled Hex |
| :--- | :--- |
| Board Outer Background | `#FFFFFF` |
| Desktop Title Bar | `#FAFBFF` |
| Menu Bar Surface | `#E9EBEF` |
| Workspace Canvas Background | `#EBEFF2` |
| Card Surface | `#FFFFFF` / `#F7FBFA` |
| Inactive Tab / Subtle Pill Surface | `#ECECF0` |
| Status Bar Background | `#F3F4F8` |
| Primary Text | Dark charcoal / near-black (not pure `#000000` in body copy) |
| Ribbon / KPI / Primary Button Text | `#FFFFFF` (crisp white on saturated fills) |

### 4.2 Ribbon Navigation Tiles (Left to Right — 12 Tiles)
| # | Label (from Screen 01) | Top Stop Hex | Bottom Stop Hex |
| :--- | :--- | :--- | :--- |
| 1 | `Dashboard` | `#FB6969` | `#F05C6C` |
| 2 | `Stock & Inventory` | `#F39A40` | `#EB8833` |
| 3 | `Carton & Size Matrix (36-41)` | `#9C60D1` | `#8146BC` |
| 4 | `Wholesale Bookings` | `#32AEB8` | `#27A3BB` |
| 5 | `Dealers & Retailers` | `#4CBA7B` | `#37A671` |
| 6 | `Factory Purchase` | `#DF6941` | `#CA4D2F` |
| 7 | `Cargo & Bilty Dispatch` | `#4771D5` | *Deeper royal blue gradient (exact bottom pixel hit white text; visually approx `#385EC4`)* |
| 8 | `Invoices & Billing` | `#E8B341` | `#DC9C30` |
| 9 | `Cash & Bank Accounts` | `#54BE8E` | `#48B58C` |
| 10 | `Reports & BI` | `#A15AD4` | `#8848C3` |
| 11 | `Staff & Payroll` | `#4798D7` | `#4187CF` |
| 12 | `System Settings` | `#ED5472` | `#E24675` |

### 4.3 Quick Action Buttons
| Button Label | Sampled Hex |
| :--- | :--- |
| `+ New Wholesale Order` | `#EB4C72` |
| `+ Add Carton Stock` | `#28A4B0` |
| `Receive Payment` | `#20A168` |
| `Issue Bilty / Cargo` | `#3A6CDD` |

### 4.4 KPI Summary Cards (Dashboard — 6 Cards in One Row)
| # | Title | Example Metric Shown | Top Stop Hex | Bottom Stop Hex |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `Today's Wholesale Sales` | `PKR 784,500` | `#DF5457` | `#E74D67` |
| 2 | `Total Pairs Stock` *(subtext partially garbled)* | `42,600 Pairs` | `#D69143` | `#E58B33` |
| 3 | `Pending Cargo Shipments` | `24 Shipments` | `#3E6FBE` | `#456BCC` |
| 4 | `Dealer Receivables` | `PKR 2,180,000` | `#DA5572` | `#E94371` |
| 5 | `New Bookings Today` | `540 Pairs` | `#8651BB` | `#864CC5` |
| 6 | `Cash & Bank` | `PKR 1,450,000` | `#44A677` | `#35A16D` |

---

## 5. Dashboard Layout (Screen 01 — Proportions & Sections)

Below the Brand & Quick Action bar, Screen 01 is arranged in two horizontal bands:

1. **Band 1 — 6 Equal KPI Cards** (~100% width, equal columns, horizontal gap, rounded corners, white bold title + large bold KPI figure + subtle muted sub-line).
2. **Band 2 — 3-Column Asymmetric Content Grid**:
   - **Left Column (~63% width):** `Recent Wholesale Bookings & Shipments` card
     - Filter tab pills bar across the top (4 colored rounded tab pills: blue active + orange, teal, green — AI text inside pills is partially garbled; conceptually order/shipment status filters).
     - Full-width data table with alternating subtle row shading, light gray header row, 10 visible columns (`Order ID`, `Date` [rendered "Rate"], `Dealers & City`, `Article / Wedge`, `Cartons`, `Pairs`, `Total Amount`, `Cargo / Transporter`, `Status` [colored rounded badge pill], `Actions` [small blue rounded button]).
     - 6 visible sample rows.
   - **Middle Column (~18% width):** `Fast-Moving Articles` card
     - Vertical stack of 4 white/subtle item cards.
     - Each item shows a square product thumbnail photograph of ladies footwear on the left + article code, style name, and brief stock/detail lines on the right.
   - **Right Column (~19% width):** 3 stacked compact widget cards:
     1. `Standard 12-Pair Carton Set Size Matrix` — small grid of colored rounded size chips (`36`, `37`, `38`, `39`, `40`, `41` across 2 rows of colorful gradient chips: blue, teal, green, purple, orange, pink).
     2. `Dealer Credit & Ledger Summary` — compact text summary block with red/green/gray accent figures.
     3. Mini bar chart card (`Wholesale Sales Volume`) — 6 vertical colorful rounded bars matching the dashboard's multi-color palette (blue, teal, green, orange, pink/red, purple).

---

## 6. Typography, Icons, Cards, Tables & Forms

- **Typography:**
  - Clean geometric/humanist **sans-serif** typeface (visually closest to Windows `Segoe UI` / `Inter`).
  - Clear weight hierarchy: Bold headings and KPI values, SemiBold button/ribbon/table header labels, Regular body/table cell text.
  - Numbers in tables and KPIs are crisp, tabular-friendly, and formatted with commas and `PKR` currency prefix.
  - **Urdu RTL (Screen 15):** Uses an Urdu/Arabic script in Right-to-Left (RTL) orientation with a matching top ribbon bar (text itself is AI-rendered/garbled in the image; production must use a clean, legible Urdu font such as `Noto Nastaliq Urdu` or `Jameel Noori Nastaleeq` / readable UI Urdu font verified by owner).
- **Icons:**
  - Simple **flat white filled/solid vector icons** centered above text in the 12 ribbon tiles (home, high-heel shoe, stacked boxes/carton, shopping cart, ID card/contacts, factory silhouette, delivery truck, invoice document, cash/wallet/card, bar chart, group/staff silhouettes, gear).
  - Small line/solid icons for search, clock/date, bell notification, user profile, dropdown chevrons, and quick actions.
- **Buttons:**
  - Rounded rectangle/pill style (`~6px–8px` border radius for standard action buttons, slightly softer for table status pills).
  - Solid vibrant colors matching the module palette with crisp white text.
  - Secondary/cancel/neutral buttons use white background with thin gray border and dark text (seen in Screen 03, Screen 07, Screen 10, Screen 11).
- **Cards:**
  - Crisp white surface, rounded corners (`~8px–12px`), very light 1px neutral border (`#E2E8F0`-like), subtle diffused drop shadow.
  - Hero KPI cards and Ribbon tiles use vibrant smooth vertical/diagonal gradients.
- **Tables:**
  - Light gray/neutral header strip with semi-bold dark text.
  - Thin horizontal row dividers, subtle alternating tint, generous compact desktop row density.
  - Inline colored status badges (teal/green, amber/orange, red/coral, purple/blue) and compact solid action buttons at the far right column.
- **Forms & Input Fields (visible on Screens 03, 07, 10):**
  - Clean two-column or multi-column desktop form layout inside a single white card container.
  - Labels stacked directly above inputs.
  - Rectangular lightly-rounded inputs (`~4px–6px` radius) with subtle light-gray border and white fill.
  - Select dropdowns with right-aligned chevrons, radio buttons (e.g., `6-Pair` vs `12-Pair` carton option), checkboxes, and bottom-right primary/secondary action button pairs.

---

## 7. Urdu & English Layout

- **English LTR:** Screens 01 through 14 and Screen 16 are English Left-to-Right (LTR).
- **Urdu RTL:** `SCREEN 15 — URDU LANGUAGE RTL SCREEN` explicitly demonstrates the same desktop shell (title bar + 12 colorful horizontal ribbon tiles) paired with an **RTL data table** (Urdu headers/labels aligned right-to-left, numeric columns left of text columns).
- **Language Toggle:** While no specific language switcher control is clearly readable in the header of Screen 01, Screen 15 confirms Urdu RTL support is part of the approved design scope.

---

## 8. Visible Domain-Specific UI Elements

- **Ladies Footwear Product Photography:** Real-style shoe thumbnails (heels, flats, pumps, wedges, sandals) in Screen 01 (`Fast-Moving Articles`) and Screen 02 (`Products & Design Catalog`).
- **Size Matrix (36–41):** Color-coded size chips in Screen 01, size breakdown grid inputs in Screen 03, and a full matrix ledger table in Screen 05.
- **Carton Packaging:** References to `6-Pair` and `12-Pair` carton sets (radio option on Screen 03/07 and breakdown rows on Screen 04).
- **Godown / Location Selector:** `Lahore Main Godown (Shah Alam Market)` dropdown in the header.
- **Owner Invoice Approval Queue:** Status badges and approve/reject style buttons in Screen 08.
- **Factory Material Deduction & Labor Ledger:** Dual-column financial summary and deduction tables in Screens 10–12.
- **Live Sync / Multi-Terminal Footer:** `Server: af_shoes_local_db | Connected Terminals: 4 | Daily Register: Open`.

---

## 9. Visual Quality Caveats & Unclear Text (Honest Audit)

Because the approved reference is an AI-generated composite UI board (`Gemini_Generated_Image_*.jpeg`), **some small rendered text strings contain AI-generated gibberish/typos**, especially in the smaller secondary screens (Screens 02–16):
- Micro-text under ribbon icons and KPI cards contains garbled words (e.g., "Total Pairs Aotiock", "New Bookings Cikay", "Recent Wholesaie Boskings").
- Table cell names, button labels, and Urdu glyphs in Screens 04–16 are visually illustrative rather than exact readable copy.
- **Rule:** Preserve the **exact visual design, layout, colors, proportions, and component structure**, while replacing garbled AI placeholder text with accurate, grammatically correct English and proper Urdu text during implementation (verified with the owner).
- **12 vs 13 Modules Note:** The banner subtitle says "Complete 13-Module ERP UI System", whereas the visible top ribbon bar contains **12 tiles**. This must be clarified with the owner before modifying the navigation bar.

---

## 10. Core Design Rules Summary

1. **Top Horizontal Colorful Ribbon Only** — Never replace with a left vertical sidebar.
2. **Exact Multi-Color Module Palette** — Preserve the distinct gradient hue assigned to each of the 12 module tiles, 6 KPI cards, and 4 quick-action buttons.
3. **Desktop Window Framing** — Maintain Windows desktop title bar, top menu bar, workspace area, and bottom status bar with terminal/DB status.
4. **High-Information-Density Wholesale ERP Layout** — Retain the compact table rows, multi-card dashboard, and side widgets suitable for desktop monitors (`1280×720` / `1366×768` / `1920×1080`).
5. **Single Source of Truth** — All future phases must reference `c:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg` directly alongside these three documentation files.
