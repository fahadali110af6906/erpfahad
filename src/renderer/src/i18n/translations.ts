// Urdu translations for main UI surfaces. Key = English source string.
// Add new strings here; t() falls back to English when a key is missing.
export const URDU: Record<string, string> = {
  Dashboard: 'ڈیش بورڈ', 'Overview & KPIs': 'جائزہ اور اہم اعداد',
  'Stock & Inventory': 'اسٹاک اور انوینٹری', 'Flats, Heels, Wedges': 'فلیٹ، ہیل، ویج',
  'Carton & Size Matrix (36-41)': 'کارٹن اور سائز (36-41)', '6-Pair & 12-Pair Sets': '6 جوڑے اور 12 جوڑے سیٹ',
  'Wholesale Bookings': 'ہول سیل بکنگ', 'Orders & Drafts': 'آرڈر اور ڈرافٹ',
  'Dealers & Retailers': 'ڈیلر اور دکاندار', 'Client Ledgers': 'گاہک کھاتے',
  'Factory Purchase': 'فیکٹری خریداری', 'Inward & Labor': 'آمد اور مزدوری',
  'Cargo & Bilty Dispatch': 'کارگو اور بلٹی', Transporters: 'ٹرانسپورٹر',
  'Invoices & Billing': 'انوائس اور بلنگ', 'Owner Approval': 'مالک کی منظوری',
  'Cash & Bank Accounts': 'کیش اور بینک کھاتے', 'Registers & Receipts': 'رجسٹر اور رسیدیں',
  'Reports & BI': 'رپورٹس', Analytics: 'تجزیہ',
  'Staff & Payroll': 'عملہ اور تنخواہ', 'Attendance & Salaries': 'حاضری اور تنخواہیں',
  'System Settings': 'سسٹم سیٹنگ', 'Config & Urdu RTL': 'ترتیب اور اردو',
  File: 'فائل', Edit: 'تبدیلی', Modules: 'ماڈیول', View: 'منظر', Help: 'مدد',
  'Dashboard Home': 'ڈیش بورڈ', 'Backup & Restore': 'بیک اپ اور بحالی', 'Print Setup': 'پرنٹ سیٹنگ',
  'Toggle Direction (LTR / RTL)': 'سمت بدلیں (اردو/انگریزی)', Preferences: 'ترجیحات',
  Save: 'محفوظ کریں', Cancel: 'منسوخ', Delete: 'حذف کریں', Edit2: 'تبدیل کریں',
  Search: 'تلاش', Add: 'شامل کریں', Close: 'بند کریں', Login: 'لاگ اِن', Logout: 'لاگ آؤٹ',
  Username: 'صارف نام', Password: 'پاسورڈ', 'Sign In': 'داخل ہوں',
  'Total Stock': 'کل اسٹاک', 'Pending Dues': 'بقایا ادھار', "Today's Sales": 'آج کی فروخت',
  'Cash in Hand': 'ہاتھ میں کیش', Customers: 'گاہک', Factories: 'فیکٹریاں',
  Invoice: 'انوائس', Receipt: 'رسید', Balance: 'بیلنس', Date: 'تاریخ', Amount: 'رقم',
  'Requires Owner permission': 'مالک کی اجازت درکار ہے'
}
export function t(text: string, direction: 'ltr' | 'rtl'): string {
  return direction === 'rtl' ? (URDU[text] ?? text) : text
}
