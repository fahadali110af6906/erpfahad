<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Save } from 'lucide-vue-next'
import {
  emptySizeQuantities,
  SHOE_SIZES,
  sumSizeQuantities,
  type AdjustmentKind
} from '@shared/inventory'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'
import { useStockStore } from '../../stores/stockStore'

const appStore = useAppStore()
const catalogStore = useCatalogStore()
const stockStore = useStockStore()

const today = new Date().toISOString().slice(0, 10)
const referenceNo = ref(`ADJ-${today.replace(/-/g, '')}-001`)
const transactionDate = ref(today)
const designId = ref<number>(0)
const colorId = ref<number>(0)
const locationId = ref<number>(0)
const adjustmentKind = ref<AdjustmentKind>('damaged')
const direction = ref<'increase' | 'decrease'>('decrease')
const reason = ref('')
const notes = ref('')
const sizes = reactive(emptySizeQuantities())

const errorMsg = ref<string | null>(null)
const saving = ref(false)
const confirmOpen = ref(false)

onMounted(async () => {
  await Promise.all([catalogStore.fetchCatalog(), stockStore.loadLocations()])
  if (catalogStore.designs.length > 0 && designId.value === 0) {
    designId.value = catalogStore.designs[0].id
    colorId.value = catalogStore.designs[0].colors[0]?.id ?? 0
  }
  if (stockStore.locations.length > 0 && locationId.value === 0) {
    locationId.value = stockStore.locations[0].id
  }
})

const selectedDesign = computed(() =>
  catalogStore.designs.find((d) => d.id === designId.value) ?? null
)
const availableColors = computed(() => selectedDesign.value?.colors ?? [])
const totalPairs = computed(() => sumSizeQuantities(sizes))

function onKindChange(): void {
  if (adjustmentKind.value === 'damaged' || adjustmentKind.value === 'wastage' || adjustmentKind.value === 'decrease') {
    direction.value = 'decrease'
  } else if (adjustmentKind.value === 'increase') {
    direction.value = 'increase'
  }
}

function onDesignChange(): void {
  colorId.value = availableColors.value[0]?.id ?? 0
}

function requestConfirm(): void {
  errorMsg.value = null
  if (!referenceNo.value.trim()) {
    errorMsg.value = 'Adjustment reference is required.'
    return
  }
  if (reason.value.trim().length < 3) {
    errorMsg.value = 'A clear reason (minimum 3 characters) is required for stock adjustments.'
    return
  }
  if (totalPairs.value <= 0) {
    errorMsg.value = 'Enter at least 1 pair to adjust.'
    return
  }
  confirmOpen.value = true
}

async function submitAdjustment(): Promise<void> {
  confirmOpen.value = false
  if (!window.afErp?.stock) return
  saving.value = true
  errorMsg.value = null
  try {
    const res = await window.afErp.stock.postAdjustment({
      referenceNo: referenceNo.value.trim(),
      transactionDate: transactionDate.value,
      designId: designId.value,
      colorId: colorId.value,
      locationId: locationId.value,
      adjustmentKind: adjustmentKind.value,
      direction: direction.value,
      mode: 'sizes',
      sizes: {
        36: Number(sizes[36]) || 0,
        37: Number(sizes[37]) || 0,
        38: Number(sizes[38]) || 0,
        39: Number(sizes[39]) || 0,
        40: Number(sizes[40]) || 0,
        41: Number(sizes[41]) || 0
      },
      reason: reason.value.trim(),
      notes: notes.value.trim()
    })
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Adjustment failed.'
      return
    }
    appStore.showNotice(
      `Posted adjustment ${res.data?.referenceNo} (${res.data?.totalPairsChanged} pairs).`
    )
    Object.assign(sizes, emptySizeQuantities())
    reason.value = ''
    notes.value = ''
    await stockStore.loadOverview()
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
        <h2 class="panel-title" style="font-size: 16px">Stock Adjustment (Owner-Authorized)</h2>
        <div style="font-size: 11px; color: #64748b">
          Increase, decrease, damaged, wastage, or physical count correction. Incomplete quantities are preserved accurately as physical pairs.
        </div>
      </div>
    </div>

    <div v-if="errorMsg" class="form-alert-error" role="alert">{{ errorMsg }}</div>

    <form class="design-form-grid" @submit.prevent="requestConfirm">
      <div class="form-col">
        <div class="form-row-2">
          <label class="form-field">
            <span>Reference No. *</span>
            <input v-model="referenceNo" type="text" class="erp-input" />
          </label>
          <label class="form-field">
            <span>Date *</span>
            <input v-model="transactionDate" type="date" class="erp-input" />
          </label>
        </div>

        <label class="form-field">
          <span>Design / Article *</span>
          <select v-model="designId" class="erp-input" @change="onDesignChange">
            <option :value="0">Select Design...</option>
            <option v-for="d in catalogStore.designs" :key="d.id" :value="d.id">
              {{ d.articleCode }} — {{ d.name }}
            </option>
          </select>
        </label>

        <div class="form-row-2">
          <label class="form-field">
            <span>Color *</span>
            <select v-model="colorId" class="erp-input">
              <option v-for="c in availableColors" :key="c.id" :value="c.id">{{ c.colorName }}</option>
            </select>
          </label>
          <label class="form-field">
            <span>Location *</span>
            <select v-model="locationId" class="erp-input">
              <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">{{ loc.name }}</option>
            </select>
          </label>
        </div>
      </div>

      <div class="form-col">
        <div class="form-row-2">
          <label class="form-field">
            <span>Adjustment Type *</span>
            <select v-model="adjustmentKind" class="erp-input" @change="onKindChange">
              <option value="damaged">Damaged Stock</option>
              <option value="wastage">Wastage</option>
              <option value="physical_count_correction">Physical Count Correction</option>
              <option value="increase">Stock Increase</option>
              <option value="decrease">Stock Decrease</option>
            </select>
          </label>
          <label class="form-field">
            <span>Direction *</span>
            <select v-model="direction" class="erp-input" :disabled="adjustmentKind === 'damaged' || adjustmentKind === 'wastage'">
              <option value="decrease">Decrease (−)</option>
              <option value="increase">Increase (+)</option>
            </select>
          </label>
        </div>

        <label class="form-field">
          <span>Reason (Required) *</span>
          <input v-model="reason" type="text" class="erp-input" placeholder="e.g. Damaged heel in carton during handling" />
        </label>

        <div class="sub-box">
          <div class="sub-box-title">Size-Wise Pair Quantities (36–41)</div>
          <div class="size-matrix-inputs">
            <div v-for="s in SHOE_SIZES" :key="s" class="size-input-cell">
              <span class="size-label">{{ s }}</span>
              <input v-model.number="sizes[s]" type="number" min="0" step="1" class="erp-input size-num-input" />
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
          <Save :size="14" /> {{ saving ? 'Posting...' : 'Post Stock Adjustment' }}
        </button>
      </div>
    </form>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Stock Adjustment</h3>
        <p>
          Post <strong>{{ direction === 'increase' ? '+' : '−' }}{{ totalPairs }} pair(s)</strong>
          ({{ adjustmentKind }}) under <strong>{{ referenceNo }}</strong>?<br />
          Reason: <em>{{ reason }}</em>
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="submitAdjustment">Confirm &amp; Post</button>
        </div>
      </div>
    </div>
  </div>
</template>
