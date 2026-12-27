# Page-by-Page Functional Status — AF Shoes ERP

All **44 Vue components** (12 ribbon modules + sub-tabs, auth gate, shell, and settings) were inspected:

| # | Module / Screen | Component(s) | Status | Notes |
| --- | --- | --- | --- | --- |
| 1 | Auth Gate & Lock | `AuthGate.vue`, `LockOverlay.vue` | **Verified PASS** | First-run Owner setup, login, lockout, unlock, recovery |
| 2 | App Shell | `App.vue`, `TitleBar.vue`, `MenuBar.vue`, `RibbonNav.vue`, `BrandUtilityBar.vue`, `StatusBar.vue` | **Verified PASS** | Exact 12 tiles, no sidebar, About updated to Schema v16 (`AUD-003` fixed) |
| 3 | Dashboard | `DashboardView.vue` | **Verified PASS** | Live role-aware SQLite KPIs for Owner & Salesman |
| 4 | Stock & Inventory | `StockInventoryHub.vue`, `ProductCatalogView.vue`, `DesignFormView.vue`, `DesignDetailView.vue`, `StockOverviewTab.vue`, `OpeningStockTab.vue`, `StockAdjustmentTab.vue`, `StockTransferTab.vue`, `StockLedgerTab.vue`, `StockReportsTab.vue`, `DamagedStockTab.vue`, `ClearanceTab.vue` | **Verified PASS** | Strict 6/12 packing, PDF/Print on Stock Reports & Clearance |
| 5 | Carton & Size Matrix | `SizeMatrixView.vue` | **Verified PASS** | Sizes 36–41 matrix |
| 6 | Wholesale Bookings | `WholesaleBookingsHub.vue` | **Verified PASS** | Multi-line drafts, approval, rejection, ownership-checked revision |
| 7 | Factory & Purchase | `FactoryPurchaseHub.vue`, `FactoryMasterTab.vue`, `PurchaseEntryTab.vue`, `PurchaseHistoryTab.vue`, `GoodsInwardTab.vue`, `PurchaseReportsTab.vue`, `RawMaterialsTab.vue`, `ProductionTab.vue`, `FactoryLedgerTab.vue` | **Verified PASS** | All 6 `window.prompt()` replaced with in-app modal (`AUD-005` fixed); PDF/Print integrated |
| 8 | Dealers & Retailers | `CustomersHub.vue`, `CustomerReceiptsTab.vue`, `CustomerClaimsTab.vue`, `RepairsTab.vue` | **Verified PASS** | DR/CR ledgers, receipts, claims, repairs, PDF/Print integrated |
| 9 | Invoices & Billing | `SalesInvoicesHub.vue` | **Verified PASS** | Draft→Owner approval `SINV-*`, PDF export with logo |
| 10 | Cash & Bank | `CashBankHub.vue` | **Verified PASS** | Accounts, vouchers, transfers, cheques, daily closing, bank rec |
| 11 | Delivery & Dispatch | `DeliveryHub.vue` | **Verified PASS** | Riders, approved-invoice jobs, POD, challan PDF/Print |
| 12 | Reports & Analytics | `ReportsHub.vue` | **Verified PASS** | 5 views, CSV + centralized PDF/Print |
| 13 | Staff & Payroll | `StaffPayrollHub.vue` | **Verified PASS** | Owner-only, 30-day divisor, weekly/OT policy, PDF/Print |
| 14 | System Settings | `SystemSettingsHub.vue`, `AuditTrailTab.vue`, `BackupRestoreTab.vue`, `PrintSetupTab.vue` | **Verified PASS** | Users/RBAC, Timeout, Audit, Backup (isolated root fixed `AUD-004`), Print Setup |
| — | Fallback | `PlannedModuleView.vue` | **INFO (Unused Fallback)** | Zero ribbon tiles point here (`12/12` live) |
