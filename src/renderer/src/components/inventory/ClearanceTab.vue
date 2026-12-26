<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import {
  computeFactoryRecoveryPaisa,
  pairsPerClearancePacket,
  type ClearancePackingType,
  type ClearanceRecord,
  type ClearanceReportSummary
} from '../../../../shared/clearance'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const records = ref<ClearanceRecord[]>([])
const summary = ref<ClearanceReportSummary | null>(null)
const factories = ref<Array<{ id: number; name: string }>>([])
const locations = ref<Array<{ id: number; name: string }>>([])
const designs = ref<
  Array<{ id: number; articleCode: string; name: string; colors: Array<{ id: number; colorName: string }> }>
>([])

const loading = ref(false)
const submitting = ref(false)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const form = ref<{
  factoryId: number
  designId: number
  colorId: number
  locationId: number
  packingType: ClearancePackingType
  packetCount: number
  originalCostPerPairPkr: string
  clearancePricePerPairPkr: string
  clearanceDate: string
  referenceNo: string
  reason: string
  notes: string
}>({
  factoryId: 0,
  designId: 0,
  colorId: 0,
  locationId: 0,
  packingType: '6-pair',
  packetCount: 1,
  originalCostPerPairPkr: '',
  clearancePricePerPairPkr: '',
  clearanceDate: today(),
  referenceNo: '',
  reason: '',
  notes: ''
})

const selectedColors = computed(
  () => designs.value.find((d) => d.id === form.value.designId)?.colors ?? []
)

const previewTotalPairs = computed(() => {
  const pkts = Math.max(0, Math.floor(Number(form.value.packetCount) || 0))
  return pkts * pairsPerClearancePacket(form.value.packingType)
})

const previewRecoveryPaisa = computed(() => {
  const cost = Number(form.value.originalCostPerPairPkr)
  const sale = Number(form.value.clearancePricePerPairPkr)
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(sale) || sale <= 0) return 0
  const costPaisa = Math.round(cost * 100) * previewTotalPairs.value
  const salePaisa = Math.round(sale * 100) * previewTotalPairs.value
  return computeFactoryRecoveryPaisa(costPaisa, salePaisa)
})

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.clearance) return
  loading.value = true
  try {
    const [rRes, sRes, fRes, lRes, dRes] = await Promise.all([
      window.afErp.clearance.list(),
      window.afErp.clearance.getReportSummary(),
      window.afErp.purchase.listFactories(),
      window.afErp.stock.listLocations(),
      window.afErp.catalog.listDesigns()
    ])
    if (rRes.ok && rRes.data) records.value = rRes.data
    else if (!rRes.ok) notice.value = { type: 'error', text: rRes.error || 'Failed to load clearance records.' }
    if (sRes.ok && sRes.data) summary.value = sRes.data
    if (fRes.ok && fRes.data) {
      factories.value = fRes.data.map((f) => ({ id: f.id, name: f.name }))
      if (!form.value.factoryId) form.value.factoryId = fRes.data[0]?.id ?? 0
    }
    if (lRes.ok && lRes.data) {
      locations.value = lRes.data.map((l) => ({ id: l.id, name: l.name }))
      if (!form.value.locationId) form.value.locationId = lRes.data[0]?.id ?? 0
    }
    if (dRes.ok && dRes.data) {
      designs.value = dRes.data.map((d) => ({
        id: d.id,
        articleCode: d.articleCode,
        name: d.name,
        colors: d.colors.map((c) => ({ id: c.id, colorName: c.colorName }))
      }))
      if (!form.value.designId && dRes.data[0]) {
        form.value.designId = dRes.data[0].id
        form.value.colorId = dRes.data[0].colors[0]?.id ?? 0
      }
    }
  } finally {
    loading.value = false
  }
}

async function submitDraft(): Promise<void> {
  if (submitting.value || !window.afErp?.clearance) return
  const pkts = Number(form.value.packetCount)
  const orig = Number(form.value.originalCostPerPairPkr)
  const sale = Number(form.value.clearancePricePerPairPkr)
  if (!Number.isInteger(pkts) || pkts <= 0) {
    notice.value = { type: 'error', text: 'Packet count must be a positive whole number (complete 6/12 packings only).' }
    return
  }
  if (!Number.isFinite(orig) || orig <= 0 || !Number.isFinite(sale) || sale <= 0) {
    notice.value = { type: 'error', text: 'Purchase cost and clearance sale price must be positive.' }
    return
  }
  submitting.value = true
  try {
    const res = await window.afErp.clearance.createDraft({
      factoryId: form.value.factoryId,
      designId: form.value.designId,
      colorId: form.value.colorId,
      locationId: form.value.locationId,
      packingType: form.value.packingType,
      packetCount: pkts,
      originalCostPerPairPkr: orig,
      clearancePricePerPairPkr: sale,
      clearanceDate: form.value.clearanceDate,
      referenceNo: form.value.referenceNo.trim(),
      reason: form.value.reason.trim(),
      notes: form.value.notes.trim()
    })
    if (!res.ok) {
      notice.value = { type: 'error', text: res.error || 'Failed to create clearance draft.' }
      return
    }
    form.value.referenceNo = ''
    form.value.reason = ''
    form.value.notes = ''
    form.value.originalCostPerPairPkr = ''
    form.value.clearancePricePerPairPkr = ''
    form.value.packetCount = 1
    notice.value = {
      type: 'success',
      text: `Clearance draft ${res.data?.clearanceNo} saved. Owner approval is required before stock & factory ledger posting.`
    }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function approve(id: number): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await window.afErp?.clearance.approve(id)
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
      return
    }
    notice.value = { type: 'success', text: `Approved clearance ${res.data?.clearanceNo}.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function reverse(id: number): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await window.afErp?.clearance.reverse({
      clearanceId: id,
      reason: 'Owner authorized reversal'
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Reversal failed.' }
      return
    }
    notice.value = { type: 'success', text: `Reversed clearance ${res.data?.clearanceNo}.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  void loadAll()
})

function buildClearanceDoc(r: ClearanceRecord): GenericPrintDocumentInput {
  return {
    title: 'Clearance Sale & Factory Recovery Voucher',
    docRef: r.clearanceNo,
    docDate: r.clearanceDate,
    statusLabel: r.status.toUpperCase(),
    subtitle: `Factory: ${r.factoryName} | Design: ${r.designCode} / ${r.colorName}`,
    metaLines: [
      `Packing: ${r.packingType} × ${r.packetCount} (${r.totalPairs} pairs)`,
      `Reference: ${r.referenceNo || '—'} | Reason: ${r.reason || '—'}`
    ],
    headers: ['Description', 'Pairs', 'Original Cost', 'Clearance Sale', 'Factory Recovery'],
    numericCols: [1, 2, 3, 4],
    rows: [[`${r.designCode} / ${r.colorName} (${r.packingType})`, r.totalPairs, fmtPkr(r.totalPurchaseCostPaisa), fmtPkr(r.totalClearanceSalePaisa), fmtPkr(r.factoryRecoveryPaisa)]],
    totals: [
      { label: 'Factory Recovery = max(0, cost − sale)', value: fmtPkr(r.factoryRecoveryPaisa), emphasize: true }
    ],
    filename: `Clearance-${r.clearanceNo}`
  }
}

async function exportClearancePdf(r: ClearanceRecord): Promise<void> {
  const out = await exportErpDocumentPdf(buildClearanceDoc(r))
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}
async function printClearance(r: ClearanceRecord): Promise<void> {
  const out = await printErpDocument(buildClearanceDoc(r))
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
</script>

<template>
  <section class="clr-hub">
    <div v-if="summary" class="clr-kpis">
      <div class="kpi"><span>Cleared Pairs</span><strong>{{ summary.totalPairs }}</strong></div>
      <div class="kpi"><span>Original Cost</span><strong>{{ fmtPkr(summary.totalPurchaseCostPaisa) }}</strong></div>
      <div class="kpi"><span>Realized Sale</span><strong>{{ fmtPkr(summary.totalRealizedSalePaisa) }}</strong></div>
      <div class="kpi rec"><span>Factory Recovery</span><strong>{{ fmtPkr(summary.totalFactoryRecoveryPaisa) }}</strong></div>
    </div>

    <div v-if="notice" class="clr-notice" :class="notice.type" role="status">
      <span>{{ notice.text }}</span>
      <button type="button" @click="notice = null">×</button>
    </div>

    <form v-if="isOwner" class="clr-form" @submit.prevent="submitDraft">
      <div class="clr-form-title">
        Create Clearance Draft (Complete 6-pair / 12-pair packets only — Owner approval required to post)
      </div>
      <div class="clr-form-grid">
        <select v-model.number="form.factoryId" aria-label="Responsible Factory" required>
          <option :value="0" disabled>Select Factory</option>
          <option v-for="f in factories" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
        <select
          v-model.number="form.designId"
          aria-label="Design"
          required
          @change="form.colorId = selectedColors[0]?.id ?? 0"
        >
          <option :value="0" disabled>Select Design</option>
          <option v-for="d in designs" :key="d.id" :value="d.id">{{ d.articleCode }} — {{ d.name }}</option>
        </select>
        <select v-model.number="form.colorId" aria-label="Color" required>
          <option :value="0" disabled>Select Color</option>
          <option v-for="c in selectedColors" :key="c.id" :value="c.id">{{ c.colorName }}</option>
        </select>
        <select v-model.number="form.locationId" aria-label="Location" required>
          <option :value="0" disabled>Select Location</option>
          <option v-for="l in locations" :key="l.id" :value="l.id">{{ l.name }}</option>
        </select>
        <select v-model="form.packingType" aria-label="Packing Type">
          <option value="6-pair">6-pair packet (1 each 36–41)</option>
          <option value="12-pair">12-pair item (2 each 36–41)</option>
        </select>
        <input
          v-model.number="form.packetCount"
          type="number"
          min="1"
          step="1"
          placeholder="Packets"
          required
          aria-label="Packet count"
        />
        <input
          v-model="form.originalCostPerPairPkr"
          type="number"
          min="0.01"
          step="0.01"
          placeholder="Purchase Cost/Pair PKR *"
          required
          aria-label="Purchase cost per pair"
        />
        <input
          v-model="form.clearancePricePerPairPkr"
          type="number"
          min="0.01"
          step="0.01"
          placeholder="Clearance Price/Pair PKR *"
          required
          aria-label="Clearance sale price per pair"
        />
        <input v-model="form.clearanceDate" type="date" required aria-label="Clearance date" />
        <input v-model="form.referenceNo" placeholder="Reference / Invoice # *" required aria-label="Reference number" />
        <input v-model="form.reason" placeholder="Reason *" required aria-label="Clearance reason" />
        <button type="submit" class="btn-primary" :disabled="submitting">
          {{ submitting ? 'Saving...' : 'Save Clearance Draft' }}
        </button>
      </div>
      <div class="clr-preview">
        Total Pairs: <strong>{{ previewTotalPairs }}</strong> &nbsp;|&nbsp;
        Estimated Factory Recovery (<code>max(0, cost − sale) × pairs</code>):
        <strong>{{ fmtPkr(previewRecoveryPaisa) }}</strong>
      </div>
    </form>

    <table class="clr-table">
      <thead>
        <tr>
          <th>Clearance #</th>
          <th>Factory</th>
          <th>Design / Color</th>
          <th>Packing</th>
          <th>Pairs</th>
          <th>Cost</th>
          <th>Clearance</th>
          <th>Recovery</th>
          <th>Status</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="!loading && records.length === 0">
          <td colspan="10" class="empty-row">No clearance records yet.</td>
        </tr>
        <tr v-for="r in records" :key="r.id">
          <td><code>{{ r.clearanceNo }}</code></td>
          <td>{{ r.factoryName }}</td>
          <td>{{ r.designCode }} / {{ r.colorName }}</td>
          <td>{{ r.packingType }} × {{ r.packetCount }}</td>
          <td class="num">{{ r.totalPairs }}</td>
          <td class="num">{{ fmtPkr(r.totalPurchaseCostPaisa) }}</td>
          <td class="num">{{ fmtPkr(r.totalClearanceSalePaisa) }}</td>
          <td class="num"><strong>{{ fmtPkr(r.factoryRecoveryPaisa) }}</strong></td>
          <td><span class="badge" :class="r.status">{{ r.status }}</span></td>
          <td>
            <button type="button" @click="exportClearancePdf(r)">PDF</button>
            <button type="button" @click="printClearance(r)">Print</button>
            <button v-if="isOwner && r.status === 'draft'" type="button" :disabled="submitting" @click="approve(r.id)">
              Approve &amp; Post
            </button>
            <button v-if="isOwner && r.status === 'approved'" type="button" class="danger" :disabled="submitting" @click="reverse(r.id)">
              Reverse
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.clr-hub { display: flex; flex-direction: column; gap: 10px; padding: 10px 0; }
.clr-kpis { display: flex; gap: 8px; flex-wrap: wrap; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 12px; display: flex; flex-direction: column; }
.kpi span { font-size: 11px; color: #64748b; }
.kpi strong { font-size: 13px; color: #0f172a; }
.kpi.rec { border-color: #d97706; background: #fffbeb; }
.clr-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; align-items: center; }
.clr-notice.success { background: #dcfce7; color: #166534; }
.clr-notice.error { background: #fee2e2; color: #991b1b; }
.clr-form { background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.clr-form-title { font-size: 12px; font-weight: 600; color: #1e293b; }
.clr-form-grid { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.clr-form-grid input, .clr-form-grid select { padding: 5px 7px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.clr-preview { font-size: 12px; color: #334155; background: #fffbeb; border: 1px solid #fde68a; padding: 6px 10px; border-radius: 4px; }
.btn-primary { background: #d97706; color: #fff; border: none; padding: 5px 12px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
.clr-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.clr-table th, .clr-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.clr-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.badge.approved { background: #dcfce7; color: #166534; }
.badge.reversed { background: #fee2e2; color: #991b1b; }
.danger { color: #b91c1c; }
.empty-row { text-align: center; color: #64748b; padding: 14px; }
</style>
