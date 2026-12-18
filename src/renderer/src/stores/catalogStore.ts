import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  CatalogFilter,
  CatalogStats,
  DesignStatus,
  ProductDesignRecord,
  SaveDesignInput
} from '@shared/catalog'

export type CatalogSubView = 'list' | 'form' | 'detail'

export const useCatalogStore = defineStore('catalog', () => {
  const designs = ref<ProductDesignRecord[]>([])
  const distinctColors = ref<string[]>([])
  const stats = ref<CatalogStats | null>(null)
  const dbConnected = ref<boolean>(false)
  const loading = ref<boolean>(false)
  const errorMessage = ref<string | null>(null)

  const subView = ref<CatalogSubView>('list')
  const selectedDesign = ref<ProductDesignRecord | null>(null)
  const editingDesign = ref<ProductDesignRecord | null>(null)

  const filters = ref<CatalogFilter>({
    search: '',
    color: '',
    packingType: 'all',
    status: 'active'
  })

  async function refreshStats(): Promise<void> {
    if (!window.afErp?.catalog) {
      dbConnected.value = false
      return
    }
    const res = await window.afErp.catalog.getStats()
    if (res.ok && res.data) {
      stats.value = res.data
      dbConnected.value = true
    } else {
      dbConnected.value = false
    }
  }

  async function fetchCatalog(): Promise<void> {
    if (!window.afErp?.catalog) {
      errorMessage.value = 'Catalog desktop bridge unavailable.'
      return
    }
    loading.value = true
    errorMessage.value = null
    try {
      const [listRes, colorRes, statsRes] = await Promise.all([
        window.afErp.catalog.listDesigns({ ...filters.value }),
        window.afErp.catalog.listColors(),
        window.afErp.catalog.getStats()
      ])

      if (listRes.ok && listRes.data) {
        designs.value = listRes.data
      } else {
        errorMessage.value = listRes.error ?? 'Failed to load catalog.'
      }

      if (colorRes.ok && colorRes.data) {
        distinctColors.value = colorRes.data
      }

      if (statsRes.ok && statsRes.data) {
        stats.value = statsRes.data
        dbConnected.value = true
      }
    } finally {
      loading.value = false
    }
  }

  function openNewDesign(): void {
    editingDesign.value = null
    errorMessage.value = null
    subView.value = 'form'
  }

  function openEditDesign(design: ProductDesignRecord): void {
    editingDesign.value = design
    errorMessage.value = null
    subView.value = 'form'
  }

  async function openDesignDetail(id: number): Promise<void> {
    if (!window.afErp?.catalog) return
    loading.value = true
    try {
      const res = await window.afErp.catalog.getDesign(id)
      if (res.ok && res.data) {
        selectedDesign.value = res.data
        subView.value = 'detail'
      } else {
        errorMessage.value = res.error ?? 'Failed to load design details.'
      }
    } finally {
      loading.value = false
    }
  }

  function backToList(): void {
    subView.value = 'list'
    editingDesign.value = null
  }

  async function saveDesign(
    input: SaveDesignInput,
    existingId?: number
  ): Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string>; data?: ProductDesignRecord }> {
    if (!window.afErp?.catalog) {
      return { ok: false, error: 'Catalog desktop bridge unavailable.' }
    }
    const res = existingId
      ? await window.afErp.catalog.updateDesign(existingId, input)
      : await window.afErp.catalog.createDesign(input)

    if (res.ok && res.data) {
      await fetchCatalog()
      selectedDesign.value = res.data
      subView.value = 'list'
      editingDesign.value = null
      return { ok: true, data: res.data }
    }
    return { ok: false, error: res.error, fieldErrors: res.fieldErrors }
  }

  async function changeStatus(
    id: number,
    status: DesignStatus
  ): Promise<{ ok: boolean; error?: string; data?: ProductDesignRecord }> {
    if (!window.afErp?.catalog) {
      return { ok: false, error: 'Catalog desktop bridge unavailable.' }
    }
    const res = await window.afErp.catalog.setDesignStatus(id, status)
    if (res.ok && res.data) {
      await fetchCatalog()
      if (selectedDesign.value?.id === id) {
        selectedDesign.value = res.data
      }
      return { ok: true, data: res.data }
    }
    return { ok: false, error: res.error }
  }

  function resetFilters(): void {
    filters.value = {
      search: '',
      color: '',
      packingType: 'all',
      status: 'active'
    }
    void fetchCatalog()
  }

  return {
    designs,
    distinctColors,
    stats,
    dbConnected,
    loading,
    errorMessage,
    subView,
    selectedDesign,
    editingDesign,
    filters,
    refreshStats,
    fetchCatalog,
    openNewDesign,
    openEditDesign,
    openDesignDetail,
    backToList,
    saveDesign,
    changeStatus,
    resetFilters
  }
})
