# PHASE 10 — UI DESIGN
## Locked Desktop Shell Integration & Screen Specifications

> **Status:** DESIGN COMPLETE — IMPLEMENTATION NOT STARTED  
> **Locked UI Reference:** `C:\erpfahad\Gemini_Generated_Image_00f3d48071cf184b.jpeg`  
> **SHA-256:** `B94600C502E8AF3AC204C8FABB8D2F8639E35C2858CC8C5F8C5DB1278FB05CEF`

---

## 1. Shell Preservation Rules (Strict Lock)

- **Exactly 12 horizontal ribbon tiles.** No 13th tile.
- **No left vertical sidebar.**
- Preserve existing top menu bar, brand/utility header, main workspace container, bottom status bar, typography, color palette, spacing, and RTL/Urdu toggle support.
- All Phase 10 screens render **inside the main workspace** of two existing ribbon tiles:
  1. **`dealers-retailers`** (*Dealers & Retailers — Client Ledgers*):
     - Tab 1: **Customers** (List, Add, Edit, Details, Account Summary)
     - Tab 2: **Customer Ledger** (Unified Ledger, Date Filter, Running Balance)
     - Tab 3: **Statements** (Preview & Print/Export PDF Statement)
     - Tab 4: **Historical Import** (Owner-only 4-step Wizard: Upload → Map → Validate & Reconcile → Complete Report)
  2. **`invoices-billing`** (*Invoices & Billing — Owner Approval*):
     - Tab 1: **Sales Invoices** (All invoices with status filter, search, Create Draft)
     - Tab 2: **Approval Queue** (Owner-only badge counter showing pending `draft` invoices awaiting approval)
     - Tab 3: **Draft / Review Workspace** (Create/Edit Draft, Preview, Approval Review, Approved Details, Reversal modal)

*Note: `wholesale-bookings` remains a planned/inactive tile in Phase 10 because bookings are separate from direct wholesale draft invoices.*

---

## 2. Required Screens Inventory (19 Screens)

| # | Screen | Ribbon Tile | Tab / Modal | Primary Role | Key UI Elements |
|---|---|---|---|---|---|
| 1 | **Customer List** | `dealers-retailers` | Customers | Salesman / Owner | Search, filter (type, status, city), columns: Code, Name, Type, Phone, City, Current Balance (PKR), Status, Actions |
| 2 | **Add Customer** | `dealers-retailers` | Modal / Drawer | Owner (or delegated) | Code (auto-suggested, editable before save, immutable after), Name, Type (`wholesaler`/`retailer`/`other`), Contact, Phone, City, Address, Opening Balance (PKR + Dr/Cr + date), Notes |
| 3 | **Edit Customer** | `dealers-retailers` | Modal / Drawer | Owner (or delegated) | Same fields with `customer_code` read-only locked badge + Activate/Deactivate toggle (Owner-only) |
| 4 | **Customer Details** | `dealers-retailers` | Sub-view | Salesman / Owner | Identity header, status badge, total invoices count, current outstanding balance, quick links to New Draft Invoice / Ledger / Statement |
| 5 | **Customer Account Summary** | `dealers-retailers` | Sub-view card strip | Salesman / Owner | Opening Balance, Total Posted Sales, Total Reversals, Net Receivable Balance (no credit limit bar — owner discretion) |
| 6 | **Customer Ledger** | `dealers-retailers` | Customer Ledger | Owner (or delegated) | Customer picker, date range (`From`/`To`), entry type filter, table: Date, Entry No, Type, Ref/Invoice, Description, Debit (+), Credit (−), Running Balance |
| 7 | **Customer Statement** | `dealers-retailers` | Statements | Owner (or delegated) | Branded printable statement preview with opening balance, period rows, closing balance, "Export PDF" & "Print" actions |
| 8 | **Create Draft Sales Invoice** | `invoices-billing` | Editor | Salesman / Owner | Customer selector (shows current balance & projected balance after invoice), Location selector (`Shop`/`Warehouse`), Invoice Date, Line grid (Design, Color, `6-pair`/`12-pair`, Packet Count, auto Pairs, Catalog Rate, Applied Rate, Line Discount), Invoice Discount, Live Totals |
| 9 | **Edit Draft Sales Invoice** | `invoices-billing` | Editor | Creator / Owner | Same editor loaded with existing `draft` invoice; shows audit badge "Draft — No Stock/Ledger Impact" |
| 10 | **Invoice Preview** | `invoices-billing` | Drawer / Modal | Salesman / Owner | Print-ready layout showing packet breakdown, size run (36–41), rates, discounts, net total, and watermark `DRAFT — NOT POSTED` if unapproved |
| 11 | **Owner Approval Queue** | `invoices-billing` | Approval Queue | **Owner ONLY** | Filtered list of all `draft` invoices ordered oldest-first; shows Creator, Customer, Current Balance, Invoice Total, Discount/Rate Variance Flag, Stock Availability indicator |
| 12 | **Invoice Approval Review** | `invoices-billing` | Review View | **Owner ONLY** | Side-by-side summary: Customer Balance Impact, Live Stock Check per `(design, color, location, sizes 36–41)`, Rate Variance highlights (`catalog_rate_paisa` vs `unit_rate_paisa`), big primary "Approve & Post Invoice" button + "Cancel Draft" |
| 13 | **Approved Invoice Details** | `invoices-billing` | Detail View | Salesman / Owner | Read-only immutable invoice view with Posted Timestamp, Approved By, Stock Txn Ref, Ledger Entry No, Print/Export PDF, and Owner-only "Reverse Invoice" button |
| 14 | **Invoice Reversal / Correction** | `invoices-billing` | Modal | **Owner ONLY** | **Pre-Handover Reversal ONLY:** mandatory confirmation checkboxes (*"All goods remain physically present at original location"* AND *"Goods have NOT been handed over"*), mandatory Reversal Reason (min 5 chars). Displays stock to be restored to original `location_id` and credit reversal to be posted. For handed-over invoices, button is disabled with clear notice: *"Post-handover reversal is blocked in Phase 10; requires future Customer Return workflow."* |
| 15 | **Historical Customer Import** | `dealers-retailers` | Import Step 1 | **Owner ONLY** | Mode selector (`Opening Balance Only` \| `Historical Detail Only` \| `Combined: Opening + Detail`), dates (`opening_balance_effective_date`, `historical_start_date`, `cutoff_date`), CSV/JSON file picker, template download |
| 16 | **Historical Import Mapping** | `dealers-retailers` | Import Step 2 | **Owner ONLY** | Column mapper (External Code/Name → ERP `customer_id`, Date, Ref, Description, Debit/Credit, Type); create-missing-customer option |
| 17 | **Import Validation Results** | `dealers-retailers` | Import Step 3 | **Owner ONLY** | Summary pills (Valid, Duplicate/Skipped, Error, Unmatched Customer), row-level error table with exact line numbers & reasons |
| 18 | **Import Reconciliation** | `dealers-retailers` | Import Step 3b | **Owner ONLY** | Per-customer check: Expected Statement Balance vs `(Opening + Imported Dr - Imported Cr)`; highlights any mismatch (blocks silent auto-balancing) |
| 19 | **Import Completion Report** | `dealers-retailers` | Import Step 4 | **Owner ONLY** | Batch ID, Posted Rows, Skipped Duplicates, Failed Rows, Total Dr/Cr Posted, link to Customer Ledger & Audit Log |

---

## 3. Mandatory UI States & Ergonomics

Every Phase 10 screen must implement:
- **Empty State:** Clear icon + message + primary CTA (e.g., "No pending drafts awaiting Owner approval").
- **Loading State:** Non-blocking table skeletons / disabled submit button with spinner.
- **Validation Errors:** Field-level inline messages directly from Zod validation codes.
- **Permission-Denied State:** Clear banner stating the required Owner permission (UI hiding is supplemented by real main-process rejection).
- **Insufficient-Stock State:** Exact per-size shortfall table inside Approval Review & soft live indicator during Draft creation (`Available: 4 pairs of size 38 | Required: 6 pairs`).
- **Duplicate Submission State:** Button disabled while IPC in flight + idempotency key on backend; clear toast if already approved/imported.
- **Confirmation Dialogs:** Mandatory for Customer Deactivation, Draft Cancellation, Invoice Approval, Invoice Reversal, and Historical Import Commit.
- **Responsive Desktop Layout:** Verified at `1366×768` and `1920×1080` with zero horizontal overflow.
- **Keyboard-Friendly Workflows:** Tab order across invoice line grid, `Enter` to add line, `Esc` to close modals, `Ctrl+S` to save draft.
- **Urdu / English Compatibility:** All labels use semantic layout compatible with existing `dir="rtl"` toggle; numeric PKR amounts, invoice numbers, and customer codes maintain `dir="ltr"` / `unicode-bidi: isolate`.

---

## 4. Standalone Clickable UI Prototype (Created — Synthetic Data Only)

- **Location:** `docs/phase-10-customer-sales/prototype/`
  - `docs/phase-10-customer-sales/prototype/index.html` *(open directly in any browser; zero build/backend required)*
  - `docs/phase-10-customer-sales/prototype/styles.css`
  - `docs/phase-10-customer-sales/prototype/app.js`
- **Important Disclaimer:** This prototype uses **100% synthetic in-memory data**. It does **not** connect to SQLite, Electron Main/Preload, or Vue production components. All interactions are **simulated design demonstrations**, not production business logic.
- **Included Clickable Workflows:**
  - **A. Customer Master** (`dealers-retailers` → Customer Master): list, search, type filter, detail panel, create/edit modal, immutable `CUS-0001` display.
  - **B. Customer Ledger** (`dealers-retailers` → Customer Ledger): Model B start-boundary snapshot (`opening = 0` < `historical = 1` < `system = 2`), debit/credit, running balance, date-range filter, and Urdu/English DR/CR legend (**DR — قابلِ وصول رقم (Customer owes the business)** / **CR — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)**).
  - **C. Draft Sales Invoice** (`invoices-billing` → Create Draft Invoice): customer, location (`SHOP` default for Salesman), design/color, strict `6-pair`/`12-pair` packing, auto size 36–41 matrix, rate/discount entry, live totals, internal `DRF-*` ID, save draft demo.
  - **D. Owner Approval & Rejection History** (`invoices-billing` → Owner Approval Queue / Approved / Reversed / Rejected): pending drafts, role switcher (`Owner`/`Salesman`), approve demo assigning `SINV-*` ONLY on approval with simulated stock & ledger effects; **reject modal** requires reason (min 5 chars), retains draft & all lines permanently with status `Rejected` (`rejectedBy`, `rejectedAt`, `rejectionReason`), consumes NO `SINV-*`, blocks direct approval, and offers traceable `Create Revised Draft` cloning without overwriting the rejected record.
  - **E. Pre-Handover Reversal** (`invoices-billing` → Approved / Reversed): Owner-only modal with both mandatory physical-presence confirmations, mandatory reason, clear block warning for handed-over invoices (no fake return/credit note).
  - **F. Historical Import** (`dealers-retailers` → Historical Import): `opening_balance` / `historical_detail` / `combined` modes, Model B boundary rules, preview, duplicate-detection simulation, and live reconciliation result.
- **Shell & Language:** Preserves the exact **12 horizontal ribbon tiles** (no 13th tile, no vertical sidebar) and includes an **English LTR / Urdu RTL** toggle.
