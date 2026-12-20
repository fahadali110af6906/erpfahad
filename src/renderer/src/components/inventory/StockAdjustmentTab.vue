<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Save } from 'lucide-vue-next'
import type { PackingType } from '@shared/catalog'
import {
  expandPacketsToSizes,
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
const adjustmentKind = ref<AdjustmentKind>('physical_count_correction')
const direction = ref<'increase' | 'decrease'>('decrease')
const packingType = ref<PackingType>('6-pair')
const packetCount = ref<number>(1)
const reason = ref('')
const notes = ref('')

const errorMsg = ref<string | null>(null)
const saving = ref(false)
const confirmOpen = ref(false)

onMounted(async () => {
  await Promise.all([catalogStore.fetchCatalog(), stockStore.loadLocations()])
  if (catalogStore.designs.length > 0 && designId.value === 0) {
    designId.value = catalogStore.designs[0].id
    colorId.value = catalogStore.designs[0].colors[0]?.id ?? 0
    const enabled = catalogStore.designs[0].packings.find((p) => p.isEnabled)
    if (enabled) packingType.value = enabled.packingType
  }
  if (stockStore.locations.length > 0 && locationId.value === 0) {
    locationId.value = stockStore.locations[0].id
  }
})

const selectedDesign = computed(
  () => catalogStore.designs.find((d) => d.id === designId.value) ?? null
)
const availableColors = computed(() => selectedDesign.value?.colors ?? [])
const enabledPackings = computed(() =>
  (selectedDesign.value?.packings ?? []).filter((p) => p.isEnabled)
)

const expandedSizes = computed(() =>
  expandPacketsToSizes(packingType.value, Math.max(0, Number(packetCount.value) || 0))
)
const totalPairs = computed(() => sumSizeQuantities(expandedSizes.value))

function onKindChange(): void {
  if (adjustmentKind.value === 'decrease') direction.value = 'decrease'
  else if (adjustmentKind.value === 'increase') direction.value = 'increase'
}

function onDesignChange(): void {
  colorId.value = availableColors.value[0]?.id ?? 0
  if (enabledPackings.value.length > 0) {
    packingType.value = enabledPackings.value[0].packingType
  }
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
  if (!Number.isInteger(Number(packetCount.value)) || Number(packetCount.value) <= 0) {
    errorMsg.value = 'Packet count must be a positive whole integer.'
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
      packingType: packingType.value,
      packetCount: Number(packetCount.value),
      reason: reason.value.trim(),
      notes: notes.value.trim()
    })
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Adjustment failed.'
      return
    }
    appStore.showNotice(
      `Posted adjustment ${res.data?.referenceNo} (${packetCount.value} × ${packingType.value} = ${res.data?.totalPairsChanged} pairs).`
    )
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
        <h2 class="panel-title" style="font-size: 16px">Stock Adjustment — Complete Packets Only</h2>
        <div style="font-size: 11px; color: #64748b">
          Normal adjustments accept only complete 6-pair packets or 12-pair items. For individual damaged/wasted pairs, use the separate <strong>Damaged / Wasted Stock</strong> tab.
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

        <label class="form-field">
          <span>Notes (Optional)</span>
          <input v-model="notes" type="text" class="erp-input" />
        </label>
      </div>

      <div class="form-col">
        <div class="form-row-2">
          <label class="form-field">
            <span>Adjustment Type *</span>
            <select v-model="adjustmentKind" class="erp-input" @change="onKindChange">
              <option value="physical_count_correction">Physical Count Correction</option>
              <option value="increase">Stock Increase</option>
              <option value="decrease">Stock Decrease</option>
            </select>
          </label>
          <label class="form-field">
            <span>Direction *</span>
            <select v-model="direction" class="erp-input">
              <option value="decrease">Decrease (−)</option>
              <option value="increase">Increase (+)</option>
            </select>
          </label>
        </div>

        <div class="form-row-2">
          <label class="form-field">
            <span>Packing Type *</span>
            <select v-model="packingType" class="erp-input">
              <option v-for="p in enabledPackings" :key="p.packingType" :value="p.packingType">
                {{ p.packingType === '6-pair' ? '6-Pair Packet (1 each)' : '12-Pair Item (2 each)' }}
              </option>
            </select>
          </label>
          <label class="form-field">
            <span>Complete Packets / Items *</span>
            <input v-model.number="packetCount" type="number" min="1" step="1" class="erp-input num-cell" />
          </label>
        </div>

        <label class="form-field">
          <span>Reason (Required) *</span>
          <input v-model="reason" type="text" class="erp-input" placeholder="e.g. Physical count correction at Main Warehouse" />
        </label>

        <div class="sub-box">
          <div class="sub-box-title">Auto-Generated Size Distribution (Read-Only Preview)</div>
          <table class="erp-table" style="font-size: 11px">
            <thead>
              <tr>
                <th v-for="s in SHOE_SIZES" :key="s" style="text-align: center">{{ s }}</th>
                <th style="text-align: center">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td v-for="s in SHOE_SIZES" :key="s" style="text-align: center; font-weight: 700">
                  {{ expandedSizes[s] }}
                </td>
                <td style="text-align: center; color: #0f766e"><strong>{{ totalPairs }}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="form-footer-bar">
        <button type="submit" class="btn-primary-blue" :disabled="saving || enabledPackings.length === 0">
          <Save :size="14" /> {{ saving ? 'Posting...' : 'Post Packet Adjustment' }}
        </button>
      </div>
    </form>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Complete-Packet Adjustment</h3>
        <p>
          Post <strong>{{ direction === 'increase' ? '+' : '−' }}{{ packetCount }} × {{ packingType }}</strong>
          ({{ totalPairs }} pairs) under <strong>{{ referenceNo }}</strong>?<br />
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
