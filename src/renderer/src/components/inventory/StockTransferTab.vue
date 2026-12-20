<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ArrowRightLeft } from 'lucide-vue-next'
import type { PackingType } from '@shared/catalog'
import { expandPacketsToSizes, SHOE_SIZES, sumSizeQuantities } from '@shared/inventory'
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
const packingType = ref<PackingType>('6-pair')
const packetCount = ref<number>(1)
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
    sourceLocationId.value = stockStore.locations[1].id
    destinationLocationId.value = stockStore.locations[0].id
  }
  if (catalogStore.designs.length > 0) {
    designId.value = catalogStore.designs[0].id
    colorId.value = catalogStore.designs[0].colors[0]?.id ?? 0
    const enabled = catalogStore.designs[0].packings.find((p) => p.isEnabled)
    if (enabled) packingType.value = enabled.packingType
  }
})

const selectedDesign = computed(
  () => catalogStore.designs.find((d) => d.id === designId.value) ?? null
)
const availableColors = computed(() => selectedDesign.value?.colors ?? [])
const enabledPackings = computed(() =>
  (selectedDesign.value?.packings ?? []).filter((p) => p.isEnabled)
)

const resolvedSizes = computed(() =>
  expandPacketsToSizes(packingType.value, Math.max(0, Number(packetCount.value) || 0))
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
  if (enabledPackings.value.length > 0) {
    packingType.value = enabledPackings.value[0].packingType
  }
}

function requestConfirm(): void {
  errorMsg.value = null
  if (sourceLocationId.value === destinationLocationId.value) {
    errorMsg.value = 'Source and destination locations must be different.'
    return
  }
  if (!Number.isInteger(Number(packetCount.value)) || Number(packetCount.value) <= 0) {
    errorMsg.value = 'Packet count must be a positive whole integer.'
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
      packingType: packingType.value,
      packetCount: Number(packetCount.value),
      notes: notes.value.trim()
    })
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Transfer failed.'
      return
    }
    appStore.showNotice(
      `Transfer ${res.data?.referenceNo} posted (${packetCount.value} × ${packingType.value} = ${res.data?.totalPairsMoved} pairs).`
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
        <h2 class="panel-title" style="font-size: 16px">Shop &amp; Warehouse Transfer — Complete Packets Only</h2>
        <div style="font-size: 11px; color: #64748b">
          Transfers complete 6-pair packets or 12-pair items atomically. Arbitrary size-wise transfers are prohibited.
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
          <div class="sub-box-title">Complete Packet / Item Quantity</div>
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
        </div>

        <div class="sub-box">
          <div class="sub-box-title">Auto-Generated Size Breakdown (Read-Only Preview)</div>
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
                  {{ resolvedSizes[s] }}
                  <div style="font-size: 8.5px; color: #64748b; font-weight: 400">
                    Avail: {{ sourceBalanceRow?.sizes[s] ?? 0 }}
                  </div>
                </td>
                <td style="text-align: center; color: #0f766e"><strong>{{ totalPairs }}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="form-footer-bar">
        <button type="submit" class="btn-primary-blue" :disabled="saving || enabledPackings.length === 0">
          <ArrowRightLeft :size="14" /> {{ saving ? 'Transferring...' : 'Execute Complete-Packet Transfer' }}
        </button>
      </div>
    </form>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Atomic Transfer</h3>
        <p>
          Move <strong>{{ packetCount }} × {{ packingType }}</strong> ({{ totalPairs }} pairs)
          under reference <strong>{{ referenceNo }}</strong>?
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="submitTransfer">Confirm Transfer</button>
        </div>
      </div>
    </div>
  </div>
</template>
