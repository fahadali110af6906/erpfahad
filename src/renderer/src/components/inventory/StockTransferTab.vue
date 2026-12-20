<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ArrowRightLeft } from 'lucide-vue-next'
import {
  emptySizeQuantities,
  expandPacketsToSizes,
  SHOE_SIZES,
  sumSizeQuantities
} from '@shared/inventory'
import type { PackingType } from '@shared/catalog'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'
import { useStockStore } from '../../stores/stockStore'

const appStore = useAppStore()
const catalogStore = useCatalogStore()
const stockStore = useStockStore()

const today = new Date().toISOString().slice(0, 10)
const referenceNo = ref(`TRF-${today.replace(/-/g, '')}-001`)
const transactionDate = ref(today)
const sourceLocationId = ref<number>(0)
const destinationLocationId = ref<number>(0)
const designId = ref<number>(0)
const colorId = ref<number>(0)
const mode = ref<'packets' | 'sizes'>('packets')
const packingType = ref<PackingType>('6-pair')
const packetCount = ref<number>(1)
const sizes = reactive(emptySizeQuantities())
const notes = ref('')

const errorMsg = ref<string | null>(null)
const saving = ref(false)
const confirmOpen = ref(false)

onMounted(async () => {
  await Promise.all([
    catalogStore.fetchCatalog(),
    stockStore.loadLocations(),
    stockStore.loadMatrix()
  ])
  if (stockStore.locations.length >= 2) {
    sourceLocationId.value = stockStore.locations[1].id // Main Warehouse
    destinationLocationId.value = stockStore.locations[0].id // Main Shop
  }
  if (catalogStore.designs.length > 0) {
    designId.value = catalogStore.designs[0].id
    colorId.value = catalogStore.designs[0].colors[0]?.id ?? 0
  }
})

const selectedDesign = computed(() =>
  catalogStore.designs.find((d) => d.id === designId.value) ?? null
)
const availableColors = computed(() => selectedDesign.value?.colors ?? [])

const resolvedSizes = computed(() =>
  mode.value === 'packets'
    ? expandPacketsToSizes(packingType.value, Math.max(0, Number(packetCount.value) || 0))
    : sizes
)
const totalPairs = computed(() => sumSizeQuantities(resolvedSizes.value))

const sourceBalanceRow = computed(() =>
  stockStore.rows.find(
    (r) =>
      r.designId === designId.value &&
      r.colorId === colorId.value &&
      r.locationId === sourceLocationId.value
  )
)

function onDesignChange(): void {
  colorId.value = availableColors.value[0]?.id ?? 0
}

function requestConfirm(): void {
  errorMsg.value = null
  if (sourceLocationId.value === destinationLocationId.value) {
    errorMsg.value = 'Source and destination locations must be different.'
    return
  }
  if (totalPairs.value <= 0) {
    errorMsg.value = 'Enter at least 1 pair to transfer.'
    return
  }
  confirmOpen.value = true
}

async function submitTransfer(): Promise<void> {
  confirmOpen.value = false
  if (!window.afErp?.stock) return
  saving.value = true
  errorMsg.value = null
  try {
    const res = await window.afErp.stock.postTransfer({
      referenceNo: referenceNo.value.trim(),
      transactionDate: transactionDate.value,
      sourceLocationId: sourceLocationId.value,
      destinationLocationId: destinationLocationId.value,
      designId: designId.value,
      colorId: colorId.value,
      mode: mode.value,
      packingType: mode.value === 'packets' ? packingType.value : undefined,
      packetCount: mode.value === 'packets' ? Number(packetCount.value) : undefined,
      sizes: {
        36: Number(resolvedSizes.value[36]) || 0,
        37: Number(resolvedSizes.value[37]) || 0,
        38: Number(resolvedSizes.value[38]) || 0,
        39: Number(resolvedSizes.value[39]) || 0,
        40: Number(resolvedSizes.value[40]) || 0,
        41: Number(resolvedSizes.value[41]) || 0
      },
      notes: notes.value.trim()
    })
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Transfer failed.'
      return
    }
    appStore.showNotice(
      `Transfer ${res.data?.referenceNo} posted (${res.data?.totalPairsMoved} pairs moved atomically).`
    )
    await stockStore.loadMatrix()
    stockStore.activeTab = 'ledger'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Shop &amp; Warehouse Transfer (Atomic)</h2>
        <div style="font-size: 11px; color: #64748b">
          Decreases source and increases destination under one shared reference. Rolls back completely if any size lacks stock.
        </div>
      </div>
    </div>

    <div v-if="errorMsg" class="form-alert-error" role="alert">{{ errorMsg }}</div>

    <form class="design-form-grid" @submit.prevent="requestConfirm">
      <div class="form-col">
        <div class="form-row-2">
          <label class="form-field">
            <span>Transfer Reference *</span>
            <input v-model="referenceNo" type="text" class="erp-input" />
          </label>
          <label class="form-field">
            <span>Date *</span>
            <input v-model="transactionDate" type="date" class="erp-input" />
          </label>
        </div>

        <div class="form-row-2">
          <label class="form-field">
            <span>From (Source) *</span>
            <select v-model="sourceLocationId" class="erp-input">
              <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">{{ loc.name }}</option>
            </select>
          </label>
          <label class="form-field">
            <span>To (Destination) *</span>
            <select v-model="destinationLocationId" class="erp-input">
              <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">{{ loc.name }}</option>
            </select>
          </label>
        </div>

        <div class="form-row-2">
          <label class="form-field">
            <span>Design / Article *</span>
            <select v-model="designId" class="erp-input" @change="onDesignChange">
              <option v-for="d in catalogStore.designs" :key="d.id" :value="d.id">
                {{ d.articleCode }} — {{ d.name }}
              </option>
            </select>
          </label>
          <label class="form-field">
            <span>Color *</span>
            <select v-model="colorId" class="erp-input">
              <option v-for="c in availableColors" :key="c.id" :value="c.id">{{ c.colorName }}</option>
            </select>
          </label>
        </div>

        <label class="form-field">
          <span>Notes (Optional)</span>
          <input v-model="notes" type="text" class="erp-input" placeholder="e.g. Restock Main Shop display" />
        </label>
      </div>

      <div class="form-col">
        <div class="sub-box">
          <div class="sub-box-title">Transfer Mode</div>
          <div class="form-row-3">
            <label class="form-field">
              <span>Mode</span>
              <select v-model="mode" class="erp-input">
                <option value="packets">Complete Packets</option>
                <option value="sizes">Size-Wise Pairs</option>
              </select>
            </label>
            <label v-if="mode === 'packets'" class="form-field">
              <span>Packing</span>
              <select v-model="packingType" class="erp-input">
                <option value="6-pair">6-Pair</option>
                <option value="12-pair">12-Pair</option>
              </select>
            </label>
            <label v-if="mode === 'packets'" class="form-field">
              <span>Packets</span>
              <input v-model.number="packetCount" type="number" min="1" step="1" class="erp-input num-cell" />
            </label>
          </div>
        </div>

        <div class="sub-box">
          <div class="sub-box-title">Size Breakdown (36–41)</div>
          <div class="size-matrix-inputs">
            <div v-for="s in SHOE_SIZES" :key="s" class="size-input-cell">
              <span class="size-label">{{ s }}</span>
              <input
                v-if="mode === 'sizes'"
                v-model.number="sizes[s]"
                type="number"
                min="0"
                step="1"
                class="erp-input size-num-input"
              />
              <div v-else class="erp-input size-num-input" style="display: flex; align-items: center; justify-content: center; background: #f1f5f9">
                {{ resolvedSizes[s] }}
              </div>
              <small style="font-size: 8.5px; color: #64748b">
                Avail: {{ sourceBalanceRow?.sizes[s] ?? 0 }}
              </small>
            </div>
            <div class="size-total-cell">
              <span class="size-label">Total</span>
              <strong>{{ totalPairs }}</strong>
            </div>
          </div>
        </div>
      </div>

      <div class="form-footer-bar">
        <button type="submit" class="btn-primary-blue" :disabled="saving">
          <ArrowRightLeft :size="14" /> {{ saving ? 'Transferring...' : 'Execute Transfer' }}
        </button>
      </div>
    </form>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Atomic Transfer</h3>
        <p>
          Move <strong>{{ totalPairs }} total pair(s)</strong> under reference
          <strong>{{ referenceNo }}</strong>?
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="submitTransfer">Confirm Transfer</button>
        </div>
      </div>
    </div>
  </div>
</template>
