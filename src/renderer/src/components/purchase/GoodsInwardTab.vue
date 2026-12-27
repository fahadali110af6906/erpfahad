<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { PackageCheck } from 'lucide-vue-next'
import { expandPacketsToSizes, SHOE_SIZES, sumSizeQuantities } from '@shared/inventory'
import type { GenericPrintDocumentInput } from '@shared/print'
import { useAppStore } from '../../stores/appStore'
import { usePurchaseStore } from '../../stores/purchaseStore'
import { useStockStore } from '../../stores/stockStore'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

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

// STRICT PACKING MODEL: Complete packet counts ONLY per line (NO editable individual sizes).
const packetInputs = reactive<Record<number, number>>({})

const receivablePurchases = computed(() =>
  purchaseStore.purchases.filter(
    (p) => p.status === 'confirmed' || p.status === 'partially_received'
  )
)

const activePurchase = computed(
  () => receivablePurchases.value.find((p) => p.id === selectedPurchaseId.value) ?? null
)

function initPacketInputs(): void {
  const p = activePurchase.value
  if (!p) return
  for (const line of p.lines) {
    if (packetInputs[line.id] === undefined) {
      packetInputs[line.id] = line.pendingPackets
    }
  }
}

watch(activePurchase, initPacketInputs)

onMounted(async () => {
  await Promise.all([purchaseStore.loadPurchases(), stockStore.loadLocations()])
  if (!locationId.value && stockStore.locations.length > 0) {
    locationId.value =
      stockStore.locations.find((l) => l.code === 'WAREHOUSE')?.id ?? stockStore.locations[0].id
  }
  if (!selectedPurchaseId.value && receivablePurchases.value.length > 0) {
    selectedPurchaseId.value = receivablePurchases.value[0].id
  }
  initPacketInputs()
})

const totalReceivingPackets = computed(() => {
  if (!activePurchase.value) return 0
  return activePurchase.value.lines.reduce(
    (sum, line) => sum + Math.max(0, Number(packetInputs[line.id]) || 0),
    0
  )
})

const totalReceivingPairs = computed(() => {
  if (!activePurchase.value) return 0
  return activePurchase.value.lines.reduce((sum, line) => {
    const pkts = Math.max(0, Number(packetInputs[line.id]) || 0)
    return sum + sumSizeQuantities(expandPacketsToSizes(line.packingType, pkts))
  }, 0)
})

function fillAllPending(): void {
  if (!activePurchase.value) return
  for (const line of activePurchase.value.lines) {
    packetInputs[line.id] = line.pendingPackets
  }
}

function buildInwardDoc(): GenericPrintDocumentInput | null {
  const p = activePurchase.value
  if (!p) return null
  const locName = stockStore.locations.find((l) => l.id === locationId.value)?.name ?? 'Warehouse'
  return {
    title: 'Goods Inward Receiving Sheet',
    docRef: batchNo.value.trim() || `INW-${today}`,
    docDate: receivingDate.value,
    statusLabel: 'COMPLETE PACKETS',
    subtitle: `PO: ${p.purchaseNo} — ${p.factoryName} | Location: ${locName}`,
    metaLines: notes.value.trim() ? [`Notes: ${notes.value.trim()}`] : [],
    headers: ['Article / Color', 'Packing', 'Pkts', '36', '37', '38', '39', '40', '41', 'Pairs'],
    numericCols: [2, 3, 4, 5, 6, 7, 8, 9],
    rows: p.lines.map((line) => {
      const pkts = Math.max(0, Number(packetInputs[line.id]) || 0)
      const sz = expandPacketsToSizes(line.packingType, pkts)
      return [
        `${line.articleCode} — ${line.colorName}`,
        line.packingType,
        pkts,
        sz[36], sz[37], sz[38], sz[39], sz[40], sz[41],
        sumSizeQuantities(sz)
      ]
    }),
    totals: [
      { label: 'Total Complete Packets/Items', value: String(totalReceivingPackets.value) },
      { label: 'Total Pairs', value: `${totalReceivingPairs.value} pairs`, emphasize: true }
    ],
    orientation: 'landscape',
    filename: `Goods-Inward-${batchNo.value.trim() || today}`
  }
}

async function handleExportInwardPdf(): Promise<void> {
  const doc = buildInwardDoc()
  if (!doc) return
  const out = await exportErpDocumentPdf(doc)
  appStore.showNotice(out.message)
}

async function handlePrintInward(): Promise<void> {
  const doc = buildInwardDoc()
  if (!doc) return
  const out = await printErpDocument(doc)
  appStore.showNotice(out.message)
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
        packetCount: Math.max(0, Number(packetInputs[line.id]) || 0)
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
        <h2 class="panel-title" style="font-size: 16px">Goods Inward — Complete Packets / Items Only</h2>
        <div style="font-size: 11px; color: #64748b">
          Partial deliveries are accepted strictly in complete 6-pair packets or 12-pair items. Size distribution is generated automatically (read-only).
        </div>
      </div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap">
        <button type="button" class="btn-secondary" :disabled="!activePurchase" @click="handleExportInwardPdf">
          Export PDF
        </button>
        <button type="button" class="btn-secondary" :disabled="!activePurchase" @click="handlePrintInward">
          Print
        </button>
        <button type="button" class="btn-secondary" :disabled="!activePurchase" @click="fillAllPending">
          Fill All Pending Packets
        </button>
      </div>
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
              <th>Packing</th>
              <th style="text-align: center">Ordered Pkts</th>
              <th style="text-align: center">Received Pkts</th>
              <th style="text-align: center">Pending Pkts</th>
              <th style="text-align: center">Receiving Pkts *</th>
              <th v-for="s in SHOE_SIZES" :key="s" style="text-align: center">{{ s }} (auto)</th>
              <th style="text-align: end">Batch Pairs</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="line in activePurchase.lines" :key="line.id">
              <td>
                <strong>{{ line.articleCode }}</strong> — {{ line.colorName }}
              </td>
              <td><span class="pack-pill">{{ line.packingType }}</span></td>
              <td class="num-cell" style="text-align: center">{{ line.packetCount }}</td>
              <td class="num-cell" style="text-align: center">{{ line.receivedPackets }}</td>
              <td class="num-cell" style="text-align: center"><strong>{{ line.pendingPackets }}</strong></td>
              <td style="text-align: center">
                <input
                  v-model.number="packetInputs[line.id]"
                  type="number"
                  min="0"
                  :max="line.pendingPackets"
                  step="1"
                  class="erp-input size-num-input"
                  style="width: 64px; margin: 0 auto"
                />
              </td>
              <td
                v-for="s in SHOE_SIZES"
                :key="s"
                class="num-cell"
                style="text-align: center; color: #475569; background: #f8fafc"
              >
                {{ expandPacketsToSizes(line.packingType, Math.max(0, Number(packetInputs[line.id]) || 0))[s] }}
              </td>
              <td class="num-cell" style="text-align: end">
                <strong>
                  {{ sumSizeQuantities(expandPacketsToSizes(line.packingType, Math.max(0, Number(packetInputs[line.id]) || 0))) }}
                </strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="form-footer-bar" style="align-items: center; margin-top: 10px">
        <div style="margin-inline-end: auto; font-size: 12.5px">
          Receiving: <strong>{{ totalReceivingPackets }} complete packets/items</strong>
          ({{ totalReceivingPairs }} pairs)
        </div>
        <button
          type="button"
          class="btn-primary-blue"
          :disabled="saving || totalReceivingPackets <= 0"
          @click="confirmOpen = true"
        >
          <PackageCheck :size="14" /> Confirm Complete-Packet Inward
        </button>
      </div>
    </template>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Inward Batch?</h3>
        <p>
          Post inward batch <strong>{{ batchNo }}</strong> with
          <strong>{{ totalReceivingPackets }} complete packets/items</strong>
          ({{ totalReceivingPairs }} pairs) into stock?
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="submitInward">Confirm &amp; Update Stock</button>
        </div>
      </div>
    </div>
  </div>
</template>
