<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { ProductDesignRecord } from '../../../../shared/catalog'
import type { CustomerRecord } from '../../../../shared/customers'
import { formatPaisaAsPkr } from '../../../../shared/factoryLedger'
import type { StockLocationRecord } from '../../../../shared/inventory'
import type { SalesInvoiceRecord } from '../../../../shared/salesInvoices'
import { useAuthStore } from '../../stores/authStore'

const authStore = useAuthStore()
type Tab = 'draft' | 'queue' | 'history'
const activeTab = ref<Tab>('draft')
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const customers = ref<CustomerRecord[]>([])
const locations = ref<StockLocationRecord[]>([])
const designs = ref<ProductDesignRecord[]>([])
const invoices = ref<SalesInvoiceRecord[]>([])
const historyFilter = ref<'all' | 'approved' | 'reversed' | 'rejected'>('all')

// Draft form
const customerId = ref(0)
const locationId = ref(0)
const invoiceDate = ref(new Date().toISOString().slice(0, 10))
const designId = ref(0)
const colorId = ref(0)
const packingType = ref<'6-pair' | '12-pair'>('6-pair')
const packetCount = ref(1)
const unitRatePkr = ref(1000)
const lineDiscountPkr = ref(0)
const invoiceDiscountPkr = ref(0)

// Reject modal
const rejectTarget = ref<SalesInvoiceRecord | null>(null)
const rejectReason = ref('')

// Pre-handover reversal modal
const reverseTarget = ref<SalesInvoiceRecord | null>(null)
const chkPresent = ref(false)
const chkNotHanded = ref(false)
const reverseReason = ref('')

const allowedLocations = computed(() =>
  authStore.isOwner ? locations.value : locations.value.filter((l) => l.code === 'SHOP')
)
const activeDesign = computed(() => designs.value.find((d) => d.id === designId.value))
const drafts = computed(() => invoices.value.filter((i) => i.status === 'draft'))
const historyRows = computed(() =>
  invoices.value.filter((i) =>
    historyFilter.value === 'all'
      ? i.status !== 'draft'
      : i.status === historyFilter.value
  )
)

async function loadAll(): Promise<void> {
  const [cRes, lRes, dRes, iRes] = await Promise.all([
    window.afErp?.customer.list({ status: 'active' }),
    window.afErp?.stock.listLocations(),
    window.afErp?.catalog.listDesigns({ status: 'active' }),
    window.afErp?.sales.list()
  ])
  if (cRes?.ok && cRes.data) {
    customers.value = cRes.data
    if (!customerId.value && cRes.data[0]) customerId.value = cRes.data[0].id
  }
  if (lRes?.ok && lRes.data) {
    locations.value = lRes.data
    const def = authStore.isOwner ? lRes.data[0] : lRes.data.find((l) => l.code === 'SHOP')
    if (!locationId.value && def) locationId.value = def.id
  }
  if (dRes?.ok && dRes.data) {
    designs.value = dRes.data
    if (!designId.value && dRes.data[0]) {
      designId.value = dRes.data[0].id
      colorId.value = dRes.data[0].colors[0]?.id ?? 0
      unitRatePkr.value = dRes.data[0].perPairPrice
    }
  }
  if (iRes?.ok && iRes.data) invoices.value = iRes.data
}

function onDesignChange(): void {
  const d = activeDesign.value
  if (d) {
    colorId.value = d.colors[0]?.id ?? 0
    unitRatePkr.value = d.perPairPrice
  }
}

async function saveDraft(): Promise<void> {
  const res = await window.afErp?.sales.saveDraft({
    customerId: customerId.value,
    locationId: locationId.value,
    invoiceDate: invoiceDate.value,
    invoiceDiscountPkr: invoiceDiscountPkr.value,
    notes: '',
    lines: [
      {
        designId: designId.value,
        colorId: colorId.value,
        packingType: packingType.value,
        packetCount: packetCount.value,
        unitRatePkr: unitRatePkr.value,
        lineDiscountPkr: lineDiscountPkr.value,
        notes: ''
      }
    ]
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Could not save draft.' }
    return
  }
  notice.value = { type: 'success', text: `Draft ${res.data?.draftNo} saved (no stock/ledger impact).` }
  await loadAll()
}

async function approve(id: number): Promise<void> {
  const res = await window.afErp?.sales.approve(id)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
    return
  }
  notice.value = { type: 'success', text: `Approved ${res.data?.invoiceNo} atomically.` }
  await loadAll()
}

async function confirmReject(): Promise<void> {
  if (!rejectTarget.value) return
  const res = await window.afErp?.sales.rejectDraft({
    invoiceId: rejectTarget.value.id,
    reason: rejectReason.value
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Rejection failed.' }
    return
  }
  rejectTarget.value = null
  rejectReason.value = ''
  notice.value = { type: 'success', text: 'Draft rejected and retained in history.' }
  await loadAll()
}

async function reviseRejected(id: number): Promise<void> {
  const res = await window.afErp?.sales.reviseRejected(id)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Could not revise draft.' }
    return
  }
  notice.value = { type: 'success', text: `Created revised draft ${res.data?.draftNo}.` }
  await loadAll()
}

async function confirmReverse(): Promise<void> {
  if (!reverseTarget.value) return
  const res = await window.afErp?.sales.reverse({
    invoiceId: reverseTarget.value.id,
    physicalGoodsVerified: chkPresent.value,
    notHandedOverConfirmed: chkNotHanded.value,
    reason: reverseReason.value
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Reversal blocked.' }
    return
  }
  reverseTarget.value = null
  chkPresent.value = false
  chkNotHanded.value = false
  reverseReason.value = ''
  notice.value = { type: 'success', text: 'Pre-handover reversal completed.' }
  await loadAll()
}

async function exportPdf(id: number): Promise<void> {
  const res = await window.afErp?.sales.exportPdf(id)
  if (res?.ok && res.data?.saved) {
    notice.value = { type: 'success', text: `Invoice PDF exported: ${res.data.filePath}` }
  }
}

onMounted(() => {
  void loadAll()
})
</script>

<template>
  <div class="si-root">
    <div class="si-hdr">
      <h2>Invoices &amp; Billing — Drafts, Owner Approval &amp; History</h2>
      <div class="si-tabs">
        <button type="button" class="si-tab" :class="{ active: activeTab === 'draft' }" @click="activeTab = 'draft'">Create Draft</button>
        <button type="button" class="si-tab" :class="{ active: activeTab === 'queue' }" @click="activeTab = 'queue'">Approval Queue ({{ drafts.length }})</button>
        <button type="button" class="si-tab" :class="{ active: activeTab === 'history' }" @click="activeTab = 'history'">Approved / Reversed / Rejected</button>
      </div>
    </div>

    <div v-if="notice" class="si-notice" :class="notice.type">{{ notice.text }}</div>

    <!-- DRAFT -->
    <div v-if="activeTab === 'draft'" class="si-card">
      <div class="si-grid">
        <label class="si-field"><span>Customer</span><select v-model.number="customerId" class="si-input"><option v-for="c in customers" :key="c.id" :value="c.id">{{ c.customerCode }} — {{ c.name }}</option></select></label>
        <label class="si-field"><span>Location</span><select v-model.number="locationId" class="si-input"><option v-for="l in allowedLocations" :key="l.id" :value="l.id">{{ l.code }} — {{ l.name }}</option></select></label>
        <label class="si-field"><span>Invoice Date</span><input v-model="invoiceDate" type="date" class="si-input" /></label>
        <label class="si-field"><span>Design</span><select v-model.number="designId" class="si-input" @change="onDesignChange"><option v-for="d in designs" :key="d.id" :value="d.id">{{ d.articleCode }} — {{ d.name }}</option></select></label>
        <label class="si-field"><span>Color</span><select v-model.number="colorId" class="si-input"><option v-for="c in activeDesign?.colors ?? []" :key="c.id" :value="c.id">{{ c.colorName }}</option></select></label>
        <label class="si-field"><span>Packing (Strict 6/12 Only)</span><select v-model="packingType" class="si-input"><option value="6-pair">6-pair packet (1 each 36–41)</option><option value="12-pair">12-pair item (2 each 36–41)</option></select></label>
        <label class="si-field"><span>Packet Count</span><input v-model.number="packetCount" type="number" min="1" class="si-input" /></label>
        <label class="si-field"><span>Rate / Pair (PKR)</span><input v-model.number="unitRatePkr" type="number" min="1" class="si-input" /></label>
        <label class="si-field"><span>Line Discount (PKR)</span><input v-model.number="lineDiscountPkr" type="number" min="0" class="si-input" /></label>
        <label class="si-field"><span>Invoice Discount (PKR)</span><input v-model.number="invoiceDiscountPkr" type="number" min="0" class="si-input" /></label>
      </div>
      <div style="margin-top:10px">
        <button type="button" class="si-btn primary" @click="saveDraft">Save Draft (DRF-*)</button>
      </div>
    </div>

    <!-- QUEUE -->
    <div v-else-if="activeTab === 'queue'" class="si-card">
      <table class="si-table">
        <thead><tr><th>Draft</th><th>Date</th><th>Customer</th><th>Loc</th><th>Pairs</th><th>Net Total</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="inv in drafts" :key="inv.id">
            <td class="ltr">{{ inv.draftNo }}</td>
            <td class="ltr">{{ inv.invoiceDate }}</td>
            <td>{{ inv.customerName }}</td>
            <td>{{ inv.locationCode }}</td>
            <td>{{ inv.totalPairs }}</td>
            <td class="ltr">{{ formatPaisaAsPkr(inv.netTotalPaisa) }}</td>
            <td>
              <button v-if="authStore.isOwner" type="button" class="si-btn success sm" @click="approve(inv.id)">Approve (SINV)</button>
              <button v-if="authStore.isOwner" type="button" class="si-btn danger sm" @click="rejectTarget = inv">Reject</button>
              <button type="button" class="si-btn sm" @click="exportPdf(inv.id)">PDF</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- HISTORY -->
    <div v-else class="si-card">
      <div style="margin-bottom:8px">
        <select v-model="historyFilter" class="si-input" style="max-width:220px">
          <option value="all">All History</option>
          <option value="approved">Approved</option>
          <option value="reversed">Reversed</option>
          <option value="rejected">Rejected Drafts</option>
        </select>
      </div>
      <table class="si-table">
        <thead><tr><th>Official No</th><th>Draft</th><th>Date</th><th>Customer</th><th>Status</th><th>Net Total</th><th>Details</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="inv in historyRows" :key="inv.id">
            <td class="ltr"><strong>{{ inv.invoiceNo || '—' }}</strong></td>
            <td class="ltr">{{ inv.draftNo }}</td>
            <td class="ltr">{{ inv.invoiceDate }}</td>
            <td>{{ inv.customerName }}</td>
            <td>{{ inv.status }}</td>
            <td class="ltr">{{ formatPaisaAsPkr(inv.netTotalPaisa) }}</td>
            <td style="font-size:11px">
              <span v-if="inv.status === 'rejected'">{{ inv.rejectedByName }}: {{ inv.rejectionReason }}</span>
              <span v-else-if="inv.status === 'reversed'">Pre-handover: {{ inv.reversalReason }}</span>
            </td>
            <td>
              <button type="button" class="si-btn sm" @click="exportPdf(inv.id)">PDF</button>
              <button
                v-if="inv.status === 'rejected' && (authStore.isOwner || inv.createdById === authStore.session?.userId)"
                type="button"
                class="si-btn sm"
                @click="reviseRejected(inv.id)"
              >
                Revise Draft
              </button>
              <button v-if="inv.status === 'approved' && authStore.isOwner" type="button" class="si-btn danger sm" @click="reverseTarget = inv">Pre-Handover Reversal</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Reject Modal -->
    <div v-if="rejectTarget" class="si-backdrop">
      <div class="si-modal">
        <h3>Reject Draft {{ rejectTarget.draftNo }}</h3>
        <textarea v-model="rejectReason" class="si-input" rows="3" placeholder="Mandatory rejection reason (min 5 chars)"></textarea>
        <div class="si-actions">
          <button type="button" class="si-btn" @click="rejectTarget = null">Cancel</button>
          <button type="button" class="si-btn danger" @click="confirmReject">Confirm Reject</button>
        </div>
      </div>
    </div>

    <!-- Pre-Handover Reversal Modal -->
    <div v-if="reverseTarget" class="si-backdrop">
      <div class="si-modal">
        <h3>Pre-Handover Reversal — {{ reverseTarget.invoiceNo }}</h3>
        <label style="display:flex;gap:6px;margin:6px 0"><input v-model="chkPresent" type="checkbox" /> ALL goods remain physically present at original location.</label>
        <label style="display:flex;gap:6px;margin:6px 0"><input v-model="chkNotHanded" type="checkbox" /> Goods have NOT been handed over.</label>
        <textarea v-model="reverseReason" class="si-input" rows="2" placeholder="Mandatory reason (min 5 chars)"></textarea>
        <div class="si-actions">
          <button type="button" class="si-btn" @click="reverseTarget = null">Cancel</button>
          <button type="button" class="si-btn danger" @click="confirmReverse">Confirm Pre-Handover Reversal</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.si-hdr { display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px; }
.si-hdr h2 { margin:0; font-size:17px; color:#1e3a5f; }
.si-tabs { display:flex; gap:6px; }
.si-tab { border:1px solid #cbd5e1; background:#fff; padding:6px 12px; border-radius:6px; cursor:pointer; font-weight:600; }
.si-tab.active { background:#1e3a5f; color:#fff; border-color:#1e3a5f; }
.si-card { background:#fff; border:1px solid #d4dde8; border-radius:8px; padding:12px; }
.si-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
.si-field { display:flex; flex-direction:column; gap:3px; font-size:12px; font-weight:600; }
.si-input { border:1px solid #cbd5e1; border-radius:5px; padding:6px 8px; font-size:12px; width:100%; }
.si-btn { border:1px solid #cbd5e1; background:#fff; padding:6px 12px; border-radius:5px; cursor:pointer; font-weight:600; font-size:12px; }
.si-btn.primary { background:#2563eb; color:#fff; border-color:#2563eb; }
.si-btn.success { background:#16a34a; color:#fff; border-color:#16a34a; }
.si-btn.danger { background:#dc2626; color:#fff; border-color:#dc2626; }
.si-btn.sm { padding:3px 8px; font-size:11px; margin-right:4px; }
.si-table { width:100%; border-collapse:collapse; font-size:12px; }
.si-table th, .si-table td { border-bottom:1px solid #e2e8f0; padding:7px; text-align:left; }
.si-notice { padding:8px 10px; border-radius:6px; margin-bottom:8px; font-size:12px; }
.si-notice.success { background:#dcfce7; color:#166534; }
.si-notice.error { background:#fee2e2; color:#991b1b; }
.si-backdrop { position:fixed; inset:0; background:rgba(15,23,42,0.5); display:grid; place-items:center; z-index:90; }
.si-modal { background:#fff; padding:16px; border-radius:8px; width:min(520px,96%); }
.si-actions { display:flex; gap:8px; justify-content:flex-end; margin-top:10px; }
.ltr { direction:ltr; unicode-bidi:isolate; font-family:Consolas, monospace; }
</style>
