<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Save } from 'lucide-vue-next'
import { expandPacketsToSizes, SHOE_SIZES, sumSizeQuantities } from '@shared/inventory'
import type { PackingType } from '@shared/catalog'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'
import { useStockStore } from '../../stores/stockStore'

const appStore = useAppStore()
const catalogStore = useCatalogStore()
const stockStore = useStockStore()

const today = new Date().toISOString().slice(0, 10)
const referenceNo = ref(`OPN-${today.replace(/-/g, '')}-001`)
const transactionDate = ref(today)
const designId = ref<number>(0)
const colorId = ref<number>(0)
const locationId = ref<number>(0)
const packingType = ref<PackingType>('6-pair')
const packetCount = ref<number>(1)
const notes = ref('')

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
const enabledPackings = computed(() =>
  (selectedDesign.value?.packings ?? []).filter((p) => p.isEnabled)
)

function onDesignChange(): void {
  colorId.value = availableColors.value[0]?.id ?? 0
  if (enabledPackings.value.length > 0) {
    packingType.value = enabledPackings.value[0].packingType
  }
}

const expandedSizes = computed(() =>
  expandPacketsToSizes(packingType.value, Math.max(0, Number(packetCount.value) || 0))
)
const totalPairs = computed(() => sumSizeQuantities(expandedSizes.value))

function requestConfirm(): void {
  errorMsg.value = null
  if (!referenceNo.value.trim()) {
    errorMsg.value = 'Opening stock reference is required.'
    return
  }
  if (!designId.value || !colorId.value || !locationId.value) {
    errorMsg.value = 'Select design, color, and storage location.'
    return
  }
  if (!Number.isInteger(Number(packetCount.value)) || Number(packetCount.value) <= 0) {
    errorMsg.value = 'Packet count must be a positive whole integer.'
    return
  }
  confirmOpen.value = true
}

async function submitOpening(): Promise<void> {
  confirmOpen.value = false
  if (!window.afErp?.stock) return
  saving.value = true
  errorMsg.value = null
  try {
    const res = await window.afErp.stock.postOpeningStock({
      referenceNo: referenceNo.value.trim(),
      transactionDate: transactionDate.value,
      designId: designId.value,
      colorId: colorId.value,
      locationId: locationId.value,
      packingType: packingType.value,
      packetCount: Number(packetCount.value),
      notes: notes.value.trim()
    })
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Failed to post opening stock.'
      return
    }
    appStore.showNotice(
      `Posted opening stock ${res.data?.referenceNo} (${res.data?.totalPairs} pairs).`
    )
    notes.value = ''
    await stockStore.loadOverview()
    stockStore.activeTab = 'overview'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Opening Stock Entry (Owner-Controlled)</h2>
        <div style="font-size: 11px; color: #64748b">
          Expands complete 6-pair or 12-pair packets into size-wise physical pairs (36–41) and posts an immutable ledger entry.
        </div>
      </div>
    </div>

    <div v-if="errorMsg" class="form-alert-error" role="alert">{{ errorMsg }}</div>

    <form class="design-form-grid" @submit.prevent="requestConfirm">
      <div class="form-col">
        <div class="form-row-2">
          <label class="form-field">
            <span>Opening Reference No. *</span>
            <input v-model="referenceNo" type="text" class="erp-input" placeholder="OPN-20261220-001" />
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
              <option :value="0">Select Color...</option>
              <option v-for="c in availableColors" :key="c.id" :value="c.id">
                {{ c.colorName }}
              </option>
            </select>
          </label>
          <label class="form-field">
            <span>Storage Location *</span>
            <select v-model="locationId" class="erp-input">
              <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">
                {{ loc.name }}
              </option>
            </select>
          </label>
        </div>

        <label class="form-field">
          <span>Notes (Optional)</span>
          <textarea v-model="notes" rows="2" class="erp-input" placeholder="Initial physical opening count notes..."></textarea>
        </label>
      </div>

      <div class="form-col">
        <div class="sub-box">
          <div class="sub-box-title">Complete Packet Entry</div>
          <div class="form-row-2">
            <label class="form-field">
              <span>Packing Configuration *</span>
              <select v-model="packingType" class="erp-input">
                <option v-for="p in enabledPackings" :key="p.packingType" :value="p.packingType">
                  {{ p.packingType === '6-pair' ? '6-Pair Packet (1 each)' : '12-Pair Packet (2 each)' }}
                </option>
              </select>
            </label>
            <label class="form-field">
              <span>Complete Packets *</span>
              <input v-model.number="packetCount" type="number" min="1" step="1" class="erp-input num-cell" />
            </label>
          </div>
        </div>

        <div class="sub-box">
          <div class="sub-box-title">Expanded Size-Wise Pairs Preview (36–41)</div>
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
        <button type="submit" class="btn-primary-blue" :disabled="saving || catalogStore.designs.length === 0">
          <Save :size="14" /> {{ saving ? 'Posting...' : 'Post Opening Stock' }}
        </button>
      </div>
    </form>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Opening Stock Entry</h3>
        <p>
          Post <strong>{{ packetCount }} × {{ packingType }}</strong> ({{ totalPairs }} total pairs)
          under reference <strong>{{ referenceNo }}</strong>? Posted ledger entries cannot be deleted.
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="submitOpening">Confirm &amp; Post</button>
        </div>
      </div>
    </div>
  </div>
</template>
