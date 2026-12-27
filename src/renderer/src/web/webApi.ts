// WEB DEMO adapter: installs window.afErp backed by localStorage demo data.
// Used only in the web build (VITE_WEB=1) for fahad.afaideveloper.com.
// The desktop Electron build uses real SQLite via IPC and never loads this.
const KEY = 'af_erp_web_demo_v1'
interface DemoDb { user: { username: string; password: string; displayName: string } | null; session: boolean }
function load(): DemoDb {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw) } catch { /* ignore */ }
  return { user: { username: 'admin', password: 'admin', displayName: 'Fahad (Demo Owner)' }, session: false }
}
function save(db: DemoDb): void { try { localStorage.setItem(KEY, JSON.stringify(db)) } catch { /* ignore */ } }
const ok = (data: unknown) => Promise.resolve({ ok: true, data })
const sessionDto = (db: DemoDb) => db.session && db.user ? {
  userId: 'web-demo-owner', username: db.user.username, displayName: db.user.displayName,
  role: 'owner', permissions: [], locked: false, mustChangePassword: false
} : null

const analytics = {
  dateFrom: null, dateTo: null,
  sales: { netSalesPaisa: 184500000, invoiceCount: 42, totalPairs: 3120, grossSalesPaisa: 191000000, returnsPaisa: 6500000,
    byDate: [{ date: '2026-12-21', netSalesPaisa: 18200000 }, { date: '2026-12-22', netSalesPaisa: 21400000 }, { date: '2026-12-23', netSalesPaisa: 19800000 }, { date: '2026-12-24', netSalesPaisa: 24600000 }, { date: '2026-12-25', netSalesPaisa: 23100000 }, { date: '2026-12-26', netSalesPaisa: 26800000 }, { date: '2026-12-27', netSalesPaisa: 29200000 }],
    byDesign: [{ designCode: 'AF-101', designName: 'Fancy Flat', totalPairs: 864, netSalesPaisa: 43200000 }, { designCode: 'AF-205', designName: 'Block Heel', totalPairs: 720, netSalesPaisa: 50400000 }, { designCode: 'AF-318', designName: 'Wedge Sandal', totalPairs: 612, netSalesPaisa: 39780000 }] },
  customerAging: [], totalCustomerReceivablePaisa: 96500000, totalCustomerCreditPaisa: 4200000,
  totalCustomerReceiptsPostedPaisa: 142000000, factorySummary: [],
  totalFactoryPayablePaisa: 53400000, totalFactoryAdvancePaisa: 12000000,
  totalStockOnHandPairs: 8640, rawMaterialValuePaisa: 22100000,
  rawMaterialOutstandingAtFactoriesPaisa: 8700000, productionOrderCount: 14,
  productionTotalCostPaisa: 38600000, claimsCount: 5, claimsDeductedPaisa: 940000,
  repairCasesCount: 3, repairApprovedCostPaisa: 210000, clearancePairs: 216,
  clearanceRealizedPaisa: 1980000, clearanceRecoveryPaisa: 1240000,
  deliveryTotalJobs: 38, deliveryDeliveredJobs: 34,
  liquid: { grandTotalLiquidPaisa: 41200000, totalCashPaisa: 15800000, totalBankPaisa: 20100000, totalWalletPaisa: 5300000, accounts: [] },
  documentedMarginPaisa: 27400000, marginDisclaimer: 'Demo figures — web version only.'
}
const specific: Record<string, Record<string, (...a: never[]) => unknown>> = {
  auth: {
    getBootstrapStatus: () => ok({ needsOwnerSetup: false }),
    me: () => ok(sessionDto(load())),
    login: (input: { username: string; password: string }) => {
      const db = load()
      if (db.user && input.username === db.user.username && input.password === db.user.password) {
        db.session = true; save(db); return ok(sessionDto(db))
      }
      return Promise.resolve({ ok: false, error: 'Invalid username or password. Demo login: admin / admin' })
    },
    logout: () => { const db = load(); db.session = false; save(db); return ok(null) },
    lock: () => ok(sessionDto(load())),
    unlock: () => ok(sessionDto(load())),
    heartbeat: () => ok(null),
    onLocked: () => () => undefined,
    setupOwner: () => ok({ recoveryCode: 'DEMO-ONLY' })
  },
  reports: { getExecutiveAnalytics: () => ok(analytics) },
  sales: { list: () => ok([]) },
  catalog: {
    getStats: () => ok({ totalDesigns: 128, activeDesigns: 121, totalColors: 34 }),
    listDesigns: () => ok([]), listColors: () => ok([])
  },
  stock: {
    getOverview: () => ok({ summary: { totalPairs: 8640, totalCartons: 720, lowStockCount: 6 }, rows: [] }),
    listLocations: () => ok([{ id: 'godown-1', name: 'Main Godown' }])
  }
}
function generic(): unknown {
  return new Proxy({}, {
    get: (_t, prop: string) => {
      if (prop === 'then') return undefined
      return (..._args: unknown[]) => ok(prop.startsWith('list') || prop.endsWith('s') ? [] : null)
    }
  })
}
export function installWebApi(): void {
  const api = new Proxy({}, {
    get: (_t, prop: string) => {
      if (prop === 'getAppInfo') return () => ok({ name: 'AF Shoes ERP (Web Demo)', version: '1.0.0-rc.1-web' })
      if (prop === 'isMaximized') return () => ok(true)
      if (prop === 'onMaximizeChange') return () => () => undefined
      if (['minimizeWindow', 'toggleMaximizeWindow', 'closeWindow'].includes(prop)) return () => ok(null)
      const ns = specific[prop]
      if (ns) return new Proxy(ns, { get: (t, p: string) => t[p] ?? ((..._a: unknown[]) => ok(p.startsWith('list') ? [] : null)) })
      return generic()
    }
  })
  ;(window as unknown as { afErp: unknown }).afErp = api
  const banner = document.createElement('div')
  banner.textContent = 'WEB DEMO — data stays in this browser only · ڈیمو ورژن — ڈیٹا صرف اس براؤزر میں رہتا ہے · Login: admin / admin'
  banner.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:99999;background:#0d2a54;color:#fff;text-align:center;padding:6px;font-size:13px'
  document.body.appendChild(banner)
}
