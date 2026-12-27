# AF Shoes ERP — ایف شوز ای آر پی

Wholesale ladies' footwear ERP for AF Shoes (AFAI Developer). Windows desktop app
(Electron + Vue 3 + TypeScript + SQLite) with optional **mobile access** so the
owner can check stock, udhaar and invoices from his phone.

## Modules
Dashboard · Stock & Inventory (strict 6-pair packet / 12-pair item packing,
size matrix 36–41) · Carton & Size Matrix · Wholesale Bookings ·
Dealers & Retailers (udhaar ledgers, receipts) · Factory Purchase & Ledger
(material vs labour, claims, repairs, clearance) · Cargo & Bilty Dispatch ·
Invoices & Billing · Cash & Bank · Reports & BI · Staff & Payroll ·
System Settings (backup/restore, print setup, Urdu/English, mobile access).

## Run / Develop
```bash
npm install
npm run dev          # development
npm run typecheck    # TypeScript check
npm test             # vitest suite
npm run lint         # ESLint
npm run build        # production build
npm run build:win    # Windows installer (NSIS x64)
```

## Mobile access (موبائل سے استعمال)
Settings → Mobile Access → enable, then open the shown address on the phone
(same WiFi). For use outside the shop, follow `docs/MOBILE-ACCESS-URDU.md`
(Tailscale — shop PC must stay on; never port-forward).

## Notes
- First run creates the Owner account; there is no default password.
- Data stays in local SQLite; take regular backups (Settings → Backup).
- Urdu: switch direction/language from the menu (main surfaces translated).
