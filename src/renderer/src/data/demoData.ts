import { z } from 'zod'
import shoe1 from '../assets/shoe-1.png'
import shoe2 from '../assets/shoe-2.png'
import shoe3 from '../assets/shoe-3.png'
import shoe4 from '../assets/shoe-4.png'

export const SHOE_SIZES = [36, 37, 38, 39, 40, 41] as const

export const RibbonModuleIdSchema = z.enum([
  'dashboard',
  'stock-inventory',
  'carton-matrix',
  'wholesale-bookings',
  'dealers-retailers',
  'factory-purchase',
  'cargo-bilty',
  'invoices-billing',
  'cash-bank',
  'reports-bi',
  'staff-payroll',
  'system-settings'
])

export type RibbonModuleId = z.infer<typeof RibbonModuleIdSchema>

export interface RibbonTileDef {
  id: RibbonModuleId
  title: string
  subtitle: string
  iconName: string
  gradientStart: string
  gradientEnd: string
  mappedScreen: string
  phaseNote: string
}

export interface MenuItemDef {
  label: string
  shortcut?: string
  action?: 'navigate' | 'toggle-rtl' | 'about' | 'minimize' | 'maximize' | 'disabled'
  targetModule?: RibbonModuleId
  disabledReason?: string
}

export interface MenuGroupDef {
  id: string
  label: string
  items: MenuItemDef[]
}

export const KpiCardSchema = z.object({
  id: z.string(),
  title: z.string(),
  value: z.string(),
  subtext: z.string(),
  gradientStart: z.string(),
  gradientEnd: z.string()
})
export type KpiCard = z.infer<typeof KpiCardSchema>

export const BookingStatusSchema = z.enum([
  'Draft Invoice',
  'Pending Approval',
  'Ready to Dispatch',
  'In Transit',
  'Pending Bilty'
])
export type BookingStatus = z.infer<typeof BookingStatusSchema>

export const BookingRowSchema = z.object({
  orderId: z.string(),
  dateLabel: z.string(),
  dealerAndCity: z.string(),
  articleStyle: z.string(),
  packing: z.enum(['6-Pair', '12-Pair']),
  cartons: z.number().int().positive(),
  pairs: z.number().int().positive(),
  totalAmountPkr: z.number().int().nonnegative(),
  cargoTransporter: z.string(),
  status: BookingStatusSchema
})
export type BookingRow = z.infer<typeof BookingRowSchema>

export const FastMovingArticleSchema = z.object({
  code: z.string(),
  name: z.string(),
  detail: z.string(),
  stockSummary: z.string(),
  image: z.string()
})
export type FastMovingArticle = z.infer<typeof FastMovingArticleSchema>

export const SizeMatrixChipSchema = z.object({
  size: z.number().int().min(36).max(41),
  pairsIn12Set: z.number().int().positive(),
  pairsIn6Set: z.number().int().positive(),
  gradientStart: z.string(),
  gradientEnd: z.string()
})
export type SizeMatrixChip = z.infer<typeof SizeMatrixChipSchema>

export const ChartBarSchema = z.object({
  label: z.string(),
  value: z.number().nonnegative(),
  heightPct: z.number().min(8).max(100),
  color: z.string()
})
export type ChartBar = z.infer<typeof ChartBarSchema>

export const RIBBON_TILES: RibbonTileDef[] = [
  {
    id: 'dashboard',
    title: 'Dashboard',
    subtitle: 'Overview & KPIs',
    iconName: 'Home',
    gradientStart: '#FB6969',
    gradientEnd: '#F05C6C',
    mappedScreen: 'Screen 01 — Core Dashboard',
    phaseNote: 'Active in Phase 03 (Synthetic Demo Data)'
  },
  {
    id: 'stock-inventory',
    title: 'Stock & Inventory',
    subtitle: 'Flats, Heels, Wedges',
    iconName: 'Sparkles',
    gradientStart: '#F39A40',
    gradientEnd: '#EB8833',
    mappedScreen: 'Screens 02 & 03 — Products & Design Catalog',
    phaseNote: 'Active in Phase 04 — design master data, colors, packing matrix (36–41), pricing & images (SQLite).'
  },
  {
    id: 'carton-matrix',
    title: 'Carton & Size Matrix (36-41)',
    subtitle: '6-Pair & 12-Pair Sets',
    iconName: 'Boxes',
    gradientStart: '#9C60D1',
    gradientEnd: '#8146BC',
    mappedScreen: 'Screen 05 — Size & Carton Matrix Stock',
    phaseNote: 'Planned for a future phase — complete packet sales only (6-pair or 12-pair sets).'
  },
  {
    id: 'wholesale-bookings',
    title: 'Wholesale Bookings',
    subtitle: 'Orders & Drafts',
    iconName: 'ShoppingCart',
    gradientStart: '#32AEB8',
    gradientEnd: '#27A3BB',
    mappedScreen: 'Screen 07 — New Sales Invoice / Order Entry',
    phaseNote: 'Planned for a future phase — orders initially create draft invoices pending owner approval.'
  },
  {
    id: 'dealers-retailers',
    title: 'Dealers & Retailers',
    subtitle: 'Client Ledgers',
    iconName: 'ContactRound',
    gradientStart: '#4CBA7B',
    gradientEnd: '#37A671',
    mappedScreen: 'Screen 09 — Dealer List & Credit Ledgers',
    phaseNote: 'Planned for a future phase — customer ledgers remain strictly separate from factory ledgers.'
  },
  {
    id: 'factory-purchase',
    title: 'Factory Purchase',
    subtitle: 'Inward & Labor',
    iconName: 'Factory',
    gradientStart: '#DF6941',
    gradientEnd: '#CA4D2F',
    mappedScreen: 'Screens 06, 10, 11 & 12 — Factory & Production',
    phaseNote: 'Planned for a future phase — factory labor, raw material deductions, and inward batches.'
  },
  {
    id: 'cargo-bilty',
    title: 'Cargo & Bilty Dispatch',
    subtitle: 'Transporters',
    iconName: 'Truck',
    gradientStart: '#4771D5',
    gradientEnd: '#365CC2',
    mappedScreen: 'No dedicated mockup on board (follow locked shell)',
    phaseNote: 'Planned for a future phase — bilty and cargo dispatch records.'
  },
  {
    id: 'invoices-billing',
    title: 'Invoices & Billing',
    subtitle: 'Owner Approval',
    iconName: 'FileText',
    gradientStart: '#E8B341',
    gradientEnd: '#DC9C30',
    mappedScreen: 'Screen 08 — Owner Pending Invoice Approval Queue',
    phaseNote: 'Planned for a future phase — only owner approval finalizes a draft invoice.'
  },
  {
    id: 'cash-bank',
    title: 'Cash & Bank Accounts',
    subtitle: 'Registers & Receipts',
    iconName: 'Wallet',
    gradientStart: '#54BE8E',
    gradientEnd: '#48B58C',
    mappedScreen: 'Screen 13 — Cash, Bank & Mobile Accounts',
    phaseNote: 'Planned for a future phase — payments, bank, and cash register accounting.'
  },
  {
    id: 'reports-bi',
    title: 'Reports & BI',
    subtitle: 'Analytics',
    iconName: 'BarChart3',
    gradientStart: '#A15AD4',
    gradientEnd: '#8848C3',
    mappedScreen: 'Screen 14 — Sales & Financial Reports',
    phaseNote: 'Planned for a future phase — wholesale, stock, dealer, and factory summaries.'
  },
  {
    id: 'staff-payroll',
    title: 'Staff & Payroll',
    subtitle: 'Attendance & Salaries',
    iconName: 'Users',
    gradientStart: '#4798D7',
    gradientEnd: '#4187CF',
    mappedScreen: 'No dedicated mockup on board (follow locked shell)',
    phaseNote: 'Planned for a future phase — staff management and payroll.'
  },
  {
    id: 'system-settings',
    title: 'System Settings',
    subtitle: 'Config & Urdu RTL',
    iconName: 'Settings',
    gradientStart: '#ED5472',
    gradientEnd: '#E24675',
    mappedScreen: 'Screen 15 — Urdu RTL Mode & System Configuration',
    phaseNote: 'Planned for a future phase — full settings, roles, and Urdu translations.'
  }
]

// Exact 12 top menu bar categories visible in Screen 01 of the reference image
export const TOP_MENU_GROUPS: MenuGroupDef[] = [
  {
    id: 'file',
    label: 'File',
    items: [
      { label: 'Dashboard Home', action: 'navigate', targetModule: 'dashboard' },
      { label: 'Database Backup (Future Phase)', action: 'disabled', disabledReason: 'No database in Phase 03' },
      { label: 'Print Setup (Future Phase)', action: 'disabled', disabledReason: 'Print layouts planned later' }
    ]
  },
  {
    id: 'edit',
    label: 'Edit',
    items: [
      { label: 'Toggle Direction (LTR / RTL)', action: 'toggle-rtl' },
      { label: 'Preferences (Future Phase)', action: 'navigate', targetModule: 'system-settings' }
    ]
  },
  {
    id: 'modules',
    label: 'Modules',
    items: [
      { label: 'Stock & Inventory', action: 'navigate', targetModule: 'stock-inventory' },
      { label: 'Carton & Size Matrix (36-41)', action: 'navigate', targetModule: 'carton-matrix' },
      { label: 'Wholesale Bookings', action: 'navigate', targetModule: 'wholesale-bookings' },
      { label: 'Dealers & Retailers', action: 'navigate', targetModule: 'dealers-retailers' },
      { label: 'Factory Purchase', action: 'navigate', targetModule: 'factory-purchase' }
    ]
  },
  {
    id: 'sales',
    label: 'Sales',
    items: [
      { label: 'New Wholesale Booking (Planned)', action: 'navigate', targetModule: 'wholesale-bookings' },
      { label: 'Invoice Approval Queue (Planned)', action: 'navigate', targetModule: 'invoices-billing' }
    ]
  },
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      { label: 'Products & Design Catalog (Planned)', action: 'navigate', targetModule: 'stock-inventory' },
      { label: 'Size & Carton Matrix (36-41) (Planned)', action: 'navigate', targetModule: 'carton-matrix' }
    ]
  },
  {
    id: 'purchases',
    label: 'Purchases',
    items: [
      { label: 'Factory Purchase & Inward (Planned)', action: 'navigate', targetModule: 'factory-purchase' },
      { label: 'Material Issue & Labor (Planned)', action: 'navigate', targetModule: 'factory-purchase' }
    ]
  },
  {
    id: 'accounts',
    label: 'Accounts',
    items: [
      { label: 'Dealer Credit Ledgers (Planned)', action: 'navigate', targetModule: 'dealers-retailers' },
      { label: 'Cash & Bank Accounts (Planned)', action: 'navigate', targetModule: 'cash-bank' }
    ]
  },
  {
    id: 'cargo',
    label: 'Cargo & Bilty',
    items: [
      { label: 'Cargo & Bilty Dispatch (Planned)', action: 'navigate', targetModule: 'cargo-bilty' }
    ]
  },
  {
    id: 'reports',
    label: 'Reports',
    items: [
      { label: 'Sales & Financial Reports (Planned)', action: 'navigate', targetModule: 'reports-bi' }
    ]
  },
  {
    id: 'tools',
    label: 'Tools',
    items: [
      { label: 'Switch LTR / Urdu RTL Layout', action: 'toggle-rtl' },
      { label: 'Staff & Payroll (Planned)', action: 'navigate', targetModule: 'staff-payroll' },
      { label: 'System Settings (Planned)', action: 'navigate', targetModule: 'system-settings' }
    ]
  },
  {
    id: 'window',
    label: 'Window',
    items: [
      { label: 'Minimize Window', action: 'minimize' },
      { label: 'Maximize / Restore Window', action: 'maximize' }
    ]
  },
  {
    id: 'help',
    label: 'Help',
    items: [
      { label: 'About AF Shoes ERP v6.0', action: 'about' }
    ]
  }
]

export const GODOWN_OPTIONS = [
  'Lahore Main Godown (Shah Alam Market)',
  'Warehouse B — Azam Market (Demo)',
  'Factory Receiving Store (Demo)'
]

// All dashboard figures below are SYNTHETIC DEMO DATA for Phase 03 visual verification only.
export const DEMO_KPI_CARDS: KpiCard[] = z.array(KpiCardSchema).parse([
  {
    id: 'sales',
    title: "Today's Approved Sales",
    value: 'PKR 784,500',
    subtext: 'DEMO • Excludes unapproved drafts',
    gradientStart: '#DF5457',
    gradientEnd: '#E74D67'
  },
  {
    id: 'stock',
    title: 'Total Pairs Stock',
    value: '42,600 Pairs',
    subtext: 'DEMO • 6-pair & 12-pair packets',
    gradientStart: '#D69143',
    gradientEnd: '#E58B33'
  },
  {
    id: 'cargo',
    title: 'Pending Cargo Shipments',
    value: '24 Shipments',
    subtext: 'DEMO • Bilty awaiting dispatch',
    gradientStart: '#3E6FBE',
    gradientEnd: '#456BCC'
  },
  {
    id: 'receivables',
    title: 'Dealer Receivables',
    value: 'PKR 2,180,000',
    subtext: 'DEMO • Customer ledger only',
    gradientStart: '#DA5572',
    gradientEnd: '#E94371'
  },
  {
    id: 'bookings',
    title: 'Draft Bookings Today',
    value: '540 Pairs',
    subtext: 'DEMO • Pending owner approval',
    gradientStart: '#8651BB',
    gradientEnd: '#864CC5'
  },
  {
    id: 'cash',
    title: 'Cash & Bank',
    value: 'PKR 1,450,000',
    subtext: 'DEMO • Synthetic preview balance',
    gradientStart: '#44A677',
    gradientEnd: '#35A16D'
  }
])

export const BOOKING_FILTER_TABS = [
  { id: 'all', label: 'All Orders (6)', color: '#3A6CDD' },
  { id: 'draft', label: 'Draft Invoices (2)', color: '#E88B33' },
  { id: 'ready', label: 'Ready / Dispatch (2)', color: '#28A4B0' },
  { id: 'transit', label: 'In Transit (2)', color: '#35A16D' }
] as const

export type BookingFilterId = (typeof BOOKING_FILTER_TABS)[number]['id']

export const DEMO_BOOKINGS: BookingRow[] = z.array(BookingRowSchema).parse([
  {
    orderId: 'DRF-2026-011',
    dateLabel: 'Today 11:40 AM',
    dealerAndCity: 'Al-Rehman Footwear, Multan',
    articleStyle: 'AF-524 • Block Heel (Black)',
    packing: '12-Pair',
    cartons: 16,
    pairs: 192,
    totalAmountPkr: 200000,
    cargoTransporter: 'New Ravi Cargo',
    status: 'Draft Invoice'
  },
  {
    orderId: 'DRF-2026-012',
    dateLabel: 'Today 09:50 AM',
    dealerAndCity: 'Androon Shoe House, Peshawar',
    articleStyle: 'AF-312 • Velvet Khussa (Red)',
    packing: '12-Pair',
    cartons: 20,
    pairs: 240,
    totalAmountPkr: 250000,
    cargoTransporter: 'Prime Movers',
    status: 'Pending Approval'
  },
  {
    orderId: 'ORD-2026-050',
    dateLabel: 'Today 08:15 AM',
    dealerAndCity: 'New City Shoes, Faisalabad',
    articleStyle: 'AF-402 • Party Wedge (Nude)',
    packing: '6-Pair',
    cartons: 18,
    pairs: 108,
    totalAmountPkr: 150000,
    cargoTransporter: 'Al-Noor Transport',
    status: 'Pending Bilty'
  },
  {
    orderId: 'ORD-2026-049',
    dateLabel: 'Yesterday',
    dealerAndCity: 'Makkah Chappal, Gujranwala',
    articleStyle: 'AF-312 • Flat Pump (Pink)',
    packing: '12-Pair',
    cartons: 25,
    pairs: 300,
    totalAmountPkr: 190000,
    cargoTransporter: 'Saidpur Cargo',
    status: 'Ready to Dispatch'
  },
  {
    orderId: 'ORD-2026-048',
    dateLabel: 'Yesterday',
    dealerAndCity: 'Capital Footwear, Rawalpindi',
    articleStyle: 'AF-302 • Comfort Flat (Blue)',
    packing: '6-Pair',
    cartons: 24,
    pairs: 144,
    totalAmountPkr: 180000,
    cargoTransporter: 'Local Pickup',
    status: 'In Transit'
  },
  {
    orderId: 'ORD-2026-047',
    dateLabel: 'Yesterday',
    dealerAndCity: 'Karachi Plaza Mart, Karachi',
    articleStyle: 'AF-342 • Casual Loafer (Rose)',
    packing: '12-Pair',
    cartons: 29,
    pairs: 348,
    totalAmountPkr: 260000,
    cargoTransporter: 'Pakistan Express',
    status: 'In Transit'
  }
])

export const DEMO_FAST_MOVING_ARTICLES: FastMovingArticle[] = z.array(FastMovingArticleSchema).parse([
  {
    code: 'AF-524',
    name: 'Red Cap Stiletto Heel',
    detail: 'Nude/Red • 6 & 12-pair',
    stockSummary: 'DEMO • 184 pkts',
    image: shoe1
  },
  {
    code: 'AF-112',
    name: 'Navy Classic Flat Pump',
    detail: 'Royal Blue • 6 & 12-pair',
    stockSummary: 'DEMO • 210 pkts',
    image: shoe2
  },
  {
    code: 'AF-302',
    name: 'Blush Ankle Wedge',
    detail: 'Soft Pink • 6 & 12-pair',
    stockSummary: 'DEMO • 142 pkts',
    image: shoe3
  },
  {
    code: 'AF-342',
    name: 'Rose Comfort Loafer',
    detail: 'Berry Rose • 6 & 12-pair',
    stockSummary: 'DEMO • 168 pkts',
    image: shoe4
  }
])

export const SIZE_MATRIX_CHIPS: SizeMatrixChip[] = z.array(SizeMatrixChipSchema).parse([
  { size: 36, pairsIn12Set: 2, pairsIn6Set: 1, gradientStart: '#4A82DC', gradientEnd: '#3566C4' },
  { size: 37, pairsIn12Set: 2, pairsIn6Set: 1, gradientStart: '#31B0BC', gradientEnd: '#2494A8' },
  { size: 38, pairsIn12Set: 2, pairsIn6Set: 1, gradientStart: '#4BB880', gradientEnd: '#369F6A' },
  { size: 39, pairsIn12Set: 2, pairsIn6Set: 1, gradientStart: '#965BD0', gradientEnd: '#7C45B8' },
  { size: 40, pairsIn12Set: 2, pairsIn6Set: 1, gradientStart: '#F29840', gradientEnd: '#E07F2B' },
  { size: 41, pairsIn12Set: 2, pairsIn6Set: 1, gradientStart: '#EA5274', gradientEnd: '#D63D63' }
])

export const DEMO_SALES_CHART: ChartBar[] = z.array(ChartBarSchema).parse([
  { label: 'Mon', value: 420, heightPct: 48, color: '#4A7BD5' },
  { label: 'Tue', value: 580, heightPct: 64, color: '#2CA7B3' },
  { label: 'Wed', value: 890, heightPct: 92, color: '#8B52C4' },
  { label: 'Thu', value: 760, heightPct: 78, color: '#EB5974' },
  { label: 'Fri', value: 510, heightPct: 56, color: '#F09138' },
  { label: 'Sat', value: 940, heightPct: 98, color: '#39A773' }
])
