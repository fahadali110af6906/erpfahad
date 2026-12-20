# PHASE 05 UI COMPARISON REPORT — Stock & Inventory vs. Locked Reference

> **Locked Reference:** `C:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg` (`2688 × 1512`)  
> **Phase 05 Screenshots (`C:\erpfahad\phase-05-screenshots\`):**
> - `stock-overview-1366x768.png`
> - `stock-overview-1920x1080.png`
> - `stock-ledger-1366x768.png`
> - `opening-stock-1366x768.png`
> - `stock-adjustment-1366x768.png`
> - `stock-transfer-1366x768.png`
> - `stock-reports-1366x768.png`
> - `size-matrix-1366x768.png`
> - `size-matrix-rtl-1366x768.png`

| Screen / Element | Alignment Against Locked Design |
| :--- | :--- |
| **Global Shell & Ribbon** | Unchanged Phase 03/04 Windows frame, 12-item menu bar, 12 horizontal colorful ribbon tiles, brand bar, bottom status bar, **NO left vertical sidebar**. |
| **Stock Overview (F05-001)** | Reuses locked 6-KPI gradient row + clean single-row filter toolbar + compact ERP table with zero hardcoded stock. |
| **Stock & Inventory Ledger (Screen 04)** | Shows immutable movement rows, running balance, color/movement badges, date-range filters, and green `Reconciled` pill. |
| **Size & Carton Matrix (Screen 05)** | Wired directly to Ribbon Tile 3 (`Carton & Size Matrix (36-41)`); displays `36–41` integer pair counts, Total Pairs, alternative `6-Pr`/`12-Pr` equivalents, and Incomplete Pairs highlight. |
| **Opening / Adjustment / Transfer / Reports** | Reuse Screen 03's two-column desktop form card, size matrix inputs, confirmation modals, and locked button/table styles. |
| **Urdu RTL (`size-matrix-rtl-1366x768.png`)** | Verified native `dir="rtl"` mirroring cleanly across all Phase 05 elements. |

*(Visual approval is strictly pending owner review of the screenshots.)*
