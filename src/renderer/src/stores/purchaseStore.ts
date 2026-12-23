import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  FactoryRecord,
  InwardBatchRecord,
  PurchaseFilter,
  PurchaseRecord
} from '@shared/purchase'

export type PurchaseSubTab =
  | 'history'
  | 'new-purchase'
  | 'inward'
  | 'factories'
  | 'reports'
  | 'ledger'
  | 'raw-materials'
  | 'production'

export const usePurchaseStore = defineStore('purchase', () => {
  const activeTab = ref<PurchaseSubTab>('history')
  const factories = ref<FactoryRecord[]>([])
  const purchases = ref<PurchaseRecord[]>([])
  const batches = ref<InwardBatchRecord[]>([])
  const selectedPurchase = ref<PurchaseRecord | null>(null)
  const editingPurchase = ref<PurchaseRecord | null>(null)
  const loading = ref(false)
  const errorMessage = ref<string | null>(null)

  const filters = ref<PurchaseFilter>({
    search: '',
    factoryId: 0,
    status: 'all',
    dateFrom: '',
    dateTo: ''
  })

  async function loadFactories(search = '', status: 'all' | 'active' | 'inactive' = 'all'): Promise<void> {
    if (!window.afErp?.purchase) return
    const res = await window.afErp.purchase.listFactories(search, status)
    if (res.ok && res.data) factories.value = res.data
  }

  async function loadPurchases(): Promise<void> {
    if (!window.afErp?.purchase) return
    loading.value = true
    errorMessage.value = null
    try {
      const [facRes, purRes, batRes] = await Promise.all([
        window.afErp.purchase.listFactories('', 'all'),
        window.afErp.purchase.listPurchases({ ...filters.value }),
        window.afErp.purchase.listBatches()
      ])
      if (facRes.ok && facRes.data) factories.value = facRes.data
      if (purRes.ok && purRes.data) purchases.value = purRes.data
      else errorMessage.value = purRes.error ?? 'Failed to load purchases.'
      if (batRes.ok && batRes.data) batches.value = batRes.data
    } finally {
      loading.value = false
    }
  }

  async function openPurchaseDetail(id: number): Promise<void> {
    if (!window.afErp?.purchase) return
    const res = await window.afErp.purchase.getPurchase(id)
    if (res.ok && res.data) {
      selectedPurchase.value = res.data
    }
  }

  function startNewPurchase(): void {
    editingPurchase.value = null
    activeTab.value = 'new-purchase'
  }

  function startEditDraft(purchase: PurchaseRecord): void {
    editingPurchase.value = purchase
    activeTab.value = 'new-purchase'
  }

  function startInwardFor(purchase: PurchaseRecord): void {
    selectedPurchase.value = purchase
    activeTab.value = 'inward'
  }

  function resetFilters(): void {
    filters.value = {
      search: '',
      factoryId: 0,
      status: 'all',
      dateFrom: '',
      dateTo: ''
    }
  }

  return {
    activeTab,
    factories,
    purchases,
    batches,
    selectedPurchase,
    editingPurchase,
    loading,
    errorMessage,
    filters,
    loadFactories,
    loadPurchases,
    openPurchaseDetail,
    startNewPurchase,
    startEditDraft,
    startInwardFor,
    resetFilters
  }
})
