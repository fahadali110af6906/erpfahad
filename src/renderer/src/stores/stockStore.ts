import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  ReconciliationResult,
  StockFilter,
  StockLedgerEntry,
  StockLocationRecord,
  StockMatrixRow,
  StockOverviewSummary
} from '@shared/inventory'

export type InventorySubTab =
  | 'overview'
  | 'catalog'
  | 'opening'
  | 'ledger'
  | 'adjustment'
  | 'damaged'
  | 'clearance'
  | 'transfer'
  | 'reports'

export const useStockStore = defineStore('stock', () => {
  const activeTab = ref<InventorySubTab>('overview')
  const locations = ref<StockLocationRecord[]>([])
  const summary = ref<StockOverviewSummary>({
    totalPairs: 0,
    shopPairs: 0,
    warehousePairs: 0,
    designsInStock: 0,
    colorsInStock: 0,
    complete6PairEquiv: 0,
    complete12PairEquiv: 0,
    incompletePairsRemaining: 0,
    lowStockRows: 0,
    zeroStockRows: 0
  })
  const rows = ref<StockMatrixRow[]>([])
  const ledger = ref<StockLedgerEntry[]>([])
  const reconciliation = ref<ReconciliationResult | null>(null)
  const loading = ref<boolean>(false)
  const errorMessage = ref<string | null>(null)

  const filters = ref<StockFilter>({
    search: '',
    color: '',
    size: 0,
    packingType: 'all',
    locationId: 0,
    movementType: 'all',
    dateFrom: '',
    dateTo: ''
  })

  async function loadLocations(): Promise<void> {
    if (!window.afErp?.stock) return
    const res = await window.afErp.stock.listLocations()
    if (res.ok && res.data) {
      locations.value = res.data
    }
  }

  async function loadOverview(): Promise<void> {
    if (!window.afErp?.stock) return
    loading.value = true
    errorMessage.value = null
    try {
      const [locRes, ovRes] = await Promise.all([
        window.afErp.stock.listLocations(),
        window.afErp.stock.getOverview({ ...filters.value })
      ])
      if (locRes.ok && locRes.data) locations.value = locRes.data
      if (ovRes.ok && ovRes.data) {
        summary.value = ovRes.data.summary
        rows.value = ovRes.data.rows
      } else {
        errorMessage.value = ovRes.error ?? 'Failed to load stock overview.'
      }
    } finally {
      loading.value = false
    }
  }

  async function loadMatrix(): Promise<void> {
    if (!window.afErp?.stock) return
    loading.value = true
    errorMessage.value = null
    try {
      const [locRes, matRes] = await Promise.all([
        window.afErp.stock.listLocations(),
        window.afErp.stock.getMatrix({ ...filters.value })
      ])
      if (locRes.ok && locRes.data) locations.value = locRes.data
      if (matRes.ok && matRes.data) {
        rows.value = matRes.data
      } else {
        errorMessage.value = matRes.error ?? 'Failed to load size matrix.'
      }
    } finally {
      loading.value = false
    }
  }

  async function loadLedger(): Promise<void> {
    if (!window.afErp?.stock) return
    loading.value = true
    errorMessage.value = null
    try {
      const [locRes, ledRes] = await Promise.all([
        window.afErp.stock.listLocations(),
        window.afErp.stock.listLedger({ ...filters.value })
      ])
      if (locRes.ok && locRes.data) locations.value = locRes.data
      if (ledRes.ok && ledRes.data) {
        ledger.value = ledRes.data
      } else {
        errorMessage.value = ledRes.error ?? 'Failed to load stock ledger.'
      }
    } finally {
      loading.value = false
    }
  }

  async function runReconciliation(): Promise<void> {
    if (!window.afErp?.stock) return
    const res = await window.afErp.stock.reconcile()
    if (res.ok && res.data) {
      reconciliation.value = res.data
    }
  }

  function resetFilters(): void {
    filters.value = {
      search: '',
      color: '',
      size: 0,
      packingType: 'all',
      locationId: 0,
      movementType: 'all',
      dateFrom: '',
      dateTo: ''
    }
  }

  return {
    activeTab,
    locations,
    summary,
    rows,
    ledger,
    reconciliation,
    loading,
    errorMessage,
    filters,
    loadLocations,
    loadOverview,
    loadMatrix,
    loadLedger,
    runReconciliation,
    resetFilters
  }
})
