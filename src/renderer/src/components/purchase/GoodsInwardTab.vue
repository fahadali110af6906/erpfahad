<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { PackageCheck } from 'lucide-vue-next'
import { emptySizeQuantities, SHOE_SIZES, sumSizeQuantities, type SizeQuantities } from '@shared/inventory'
import { useAppStore } from '../../stores/appStore'
import { usePurchaseStore } from '../../stores/purchaseStore'
import { useStockStore } from '../../stores/stockStore'

const appStore = useAppStore()
const purchaseStore = usePurchaseStore()
const stockStore = useStockStore()

const today = new Date().toISOString().slice(0, 10)
const selectedPurchaseId = ref<number>(purchaseStore.selectedPurchase?.id ?? 0)
const batchNo = ref(`INW-${today.replace(/-/g, '')}-${String(Math.floor(Math.random() * 900) + 100)}`)
const receivingDate = ref(today)
const locationId = ref<number>(0)
const notes = ref('')
const errorMsg = ref<string | null>(null)
const saving = ref(false)
const confirmOpen = ref(false)

const lineInputs = reactive<Record<number, SizeQuantities>>({})

const receivablePurchases = computed(() =>
  purchaseStore.purchases.filter(
    (p) => p.status === 'confirmed' || p.status === 'partially_received'
  )
)

const activePurchase = computed(
  () => receivablePurchases.value.find((p) => p.id === selectedPurchaseId.value) ?? null
)

function initLineInputs(): void {
  const p = activePurchase.value
  if (!p) return
  for (const line of p.lines) {
    if (!lineInputs[line.id]) {
      lineInputs[line.id] = { ...line.pendingSizes }
    }
  }
}

watch(activePurchase, initLineInputs)

onMounted(async () => {
  await Promise.all([purchaseStore.loadPurchases(), stockStore.loadLocations()])
  if (!locationId.value && stockStore.locations.length > 0) {
    locationId.value = stockStore.locations.find((l) => l.code === 'WAREHOUSE')?.id ?? stockStore.locations[0].id
  }
  if (!selectedPurchaseId.value && receivablePurchases.value.length > 0) {
    selectedPurchaseId.value = receivablePurchases.value[0].id
  }
  initLineInputs()
})

const totalReceivingPairs = computed(() => {
  if (!activePurchase.value) return 0
  return activePurchase.value.lines.reduce(
    (sum, line) => sum + sumSizeQuantities(lineInputs[line.id] ?? emptySizeQuantities()),
    0
  )
})

function fillRemaining(): void {
  if (!activePurchase.value) return
  for (const line of activePurchase.value.lines) {
    lineInputs[line.id] = { ...line.pendingSizes }
  }
}

async function submitInward(): Promise<void> {
  confirmOpen.value = false
  if (!activePurchase.value || !window.afErp?.purchase) return
  saving.value = true
  errorMsg.value = null
  try {
    const idempotencyKey = `inw-${activePurchase.value.id}-${batchNo.value.trim()}`
    const res = await window.afErp.purchase.receiveInward({
      batchNo: batchNo.value.trim(),
      idempotencyKey,
      purchaseId: activePurchase.value.id,
      receivingDate: receivingDate.value,
      locationId: locationId.value,
      notes: notes.value.trim(),
      lines: activePurchase.value.lines.map((line) => ({
        purchaseLineId: line.id,
        sizes: {
          36: Number(lineInputs[line.id]?.[36]) || 0,
          37: Number(lineInputs[line.id]?.[37]) || 0,
          38: Number(lineInputs[line.id]?.[38]) || 0,
          39: Number(lineInputs[line.id]?.[39]) || 0,
          40: Number(lineInputs[line.id]?.[40]) || 0,
          41: Number(lineInputs[line.id]?.[41]) || 0
        }
      }))
    })
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Goods inward confirmation failed.'
      return
    }
    appStore.showNotice(
      `Inward batch ${res.data?.batchNo} posted (${res.data?.totalReceivedPairs} pairs added to stock).`
    )
    await purchaseStore.loadPurchases()
    await stockStore.loadOverview()
    purchaseStore.activeTab = 'history'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Goods Inward &amp; Partial / Full Receiving</h2>
        <div style="font-size: 11px; color: #64748b">
          Posts an immutable inward batch and updates Phase 05 stock ledger &amp; balances atomically.
        </div>
      </div>
      <button type="button" class="btn-secondary" :disabled="!activePurchase" @click="fillRemaining">
        Fill All Remaining
      </button>
    </div>

    <div v-if="errorMsg" class="form-alert-error" role="alert">{{ errorMsg }}</div>

    <div v-if="receivablePurchases.length === 0" class="table-empty-cell">
      No confirmed or partially received purchases are pending delivery.
    </div>

    <template v-else>
      <div class="form-row-3" style="margin-bottom: 10px">
        <label class="form-field">
          <span>Confirmed Purchase *</span>
          <select v-model="selectedPurchaseId" class="erp-input">
            <option v-for="p in receivablePurchases" :key="p.id" :value="p.id">
              {{ p.purchaseNo }} — {{ p.factoryName }} (Pending: {{ p.totalPendingPairs }} pr)
            </option>
          </select>
        </label>
        <label class="form-field"><span>Inward Batch No. *</span><input v-model="batchNo" class="erp-input" /></label>
        <label class="form-field">
          <span>Receiving Location *</span>
          <select v-model="locationId" class="erp-input">
            <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">{{ loc.name }}</option>
          </select>
        </label>
      </div>

      <div class="form-row-2" style="margin-bottom: 10px">
        <label class="form-field"><span>Receiving Date *</span><input v-model="receivingDate" type="date" class="erp-input" /></label>
        <label class="form-field"><span>Notes (Optional)</span><input v-model="notes" class="erp-input" placeholder="Driver/carton receipt notes" /></label>
      </div>

      <div v-if="activePurchase" class="table-scroll">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Article &amp; Color</th>
              <th v-for="s in SHOE_SIZES" :key="s" style="text-align: center">{{ s }} (Recv / Pend)</th>
              <th style="text-align: end">Batch Total</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="line in activePurchase.lines" :key="line.id">
              <td>
                <strong>{{ line.articleCode }}</strong> — {{ line.colorName }}
                <div style="font-size: 9.5px; color: #64748b">
                  Pending: {{ line.pendingPairs }} / {{ line.orderedPairs }} Pairs
                </div>
              </td>
              <td v-for="s in SHOE_SIZES" :key="s" style="text-align: center">
                <input
                  v-if="lineInputs[line.id]"
                  v-model.number="lineInputs[line.id][s]"
                  type="number"
                  min="0"
                  :max="line.pendingSizes[s]"
                  class="erp-input size-num-input"
                  style="width: 52px; margin: 0 auto"
                />
                <div style="font-size: 9px; color: #64748b">/ {{ line.pendingSizes[s] }}</div>
              </td>
              <td class="num-cell" style="text-align: end">
                <strong>{{ sumSizeQuantities(lineInputs[line.id] ?? emptySizeQuantities()) }}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="form-footer-bar" style="align-items: center; margin-top: 10px">
        <div style="margin-inline-end: auto; font-size: 12.5px">
          Total Receiving This Batch: <strong>{{ totalReceivingPairs }} Pairs</strong>
        </div>
        <button
          type="button"
          class="btn-primary-blue"
          :disabled="saving || totalReceivingPairs <= 0"
          @click="confirmOpen = true"
        >
          <PackageCheck :size="14" /> Confirm Goods Inward
        </button>
      </div>
    </template>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Inward Batch?</h3>
        <p>
          Post inward batch <strong>{{ batchNo }}</strong> with
          <strong>{{ totalReceivingPairs }} pairs</strong> directly into stock?
          This action is atomic and immutable.
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="submitInward">Confirm &amp; Update Stock</button>
        </div>
      </div>
    </div>
  </div>
</template>
