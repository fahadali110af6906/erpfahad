<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type {
  CustomerClaimRecord,
  FactoryRecoveryReportRow
} from '../../../../shared/customerClaims'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const claims = ref<CustomerClaimRecord[]>([])
const recovery = ref<FactoryRecoveryReportRow[]>([])
const customers = ref<Array<{ id: number; name: string }>>([])
const designs = ref<Array<{ id: number; articleCode: string; name: string; colors: Array<{ id: number; colorName: string }> }>>([])
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)
const viewMode = ref<'claims' | 'recovery'>('claims')

const form = ref({
  customerId: 0,
  claimDate: today(),
  referenceNo: '',
  evidenceNote: '',
  designId: 0,
  colorId: 0,
  size: 38,
  defectReason: ''
})

const selectedColors = computed(
  () => designs.value.find((d) => d.id === form.value.designId)?.colors ?? []
)

function today(): string {
  return new Date().toISOString().slice(0, 10)
}
function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.claims) return
  const [cRes, rRes, cuRes, dRes] = await Promise.all([
    window.afErp.claims.list(),
    window.afErp.claims.getRecoveryReport(),
    window.afErp.customer.list({}),
    window.afErp.catalog.listDesigns()
  ])
  if (cRes.ok && cRes.data) claims.value = cRes.data
  if (rRes.ok && rRes.data) recovery.value = rRes.data
  if (cuRes.ok && cuRes.data) {
    customers.value = cuRes.data.map((c) => ({ id: c.id, name: c.name }))
    if (!form.value.customerId) form.value.customerId = cuRes.data[0]?.id ?? 0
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
}

async function submitClaim(): Promise<void> {
  const res = await window.afErp?.claims.create({
    customerId: form.value.customerId,
    claimDate: form.value.claimDate,
    referenceNo: form.value.referenceNo,
    evidenceNote: form.value.evidenceNote,
    items: [
      {
        designId: form.value.designId,
        colorId: form.value.colorId,
        size: Number(form.value.size),
        defectReason: form.value.defectReason,
        routingDecision: 'return_to_factory'
      }
    ]
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Failed to register claim.' }
    return
  }
  form.value.referenceNo = ''
  form.value.defectReason = ''
  notice.value = { type: 'success', text: `Claim ${res.data?.claimNo} registered.` }
  await loadAll()
}

async function approve(id: number): Promise<void> {
  const res = await window.afErp?.claims.approve(id)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
    return
  }
  notice.value = { type: 'success', text: `Claim ${res.data?.claimNo} approved & deducted.` }
  await loadAll()
}

async function reject(id: number): Promise<void> {
  const res = await window.afErp?.claims.reject({ claimId: id, reason: 'Owner rejected after inspection' })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Rejection failed.' }
    return
  }
  await loadAll()
}

onMounted(() => {
  void loadAll()
})

function buildClaimDoc(c: CustomerClaimRecord): GenericPrintDocumentInput {
  return {
    title: 'Customer Claim / Defective Return Note',
    docRef: c.claimNo,
    docDate: c.claimDate,
    statusLabel: c.status.toUpperCase(),
    subtitle: `Customer: ${c.customerName} | Ref: ${c.referenceNo || '—'}`,
    headers: ['Design / Color', 'Size', 'Factory', 'Defect Reason', 'Routing', 'Claim'],
    numericCols: [1, 5],
    rows: (c.items ?? []).map((it) => [
      `${it.designCode || ''} ${it.colorName || ''}`.trim() || `Design #${it.designId}`,
      it.size,
      it.factoryName || (it.factoryId ? `Factory #${it.factoryId}` : 'Unassigned'),
      it.defectReason || '—',
      it.routingDecision || '—',
      fmtPkr(it.claimAmountPaisa)
    ]),
    totals: [
      { label: 'Total Defective Pairs', value: String(c.totalPairs) },
      { label: 'Total Claim Amount', value: fmtPkr(c.totalClaimPaisa), emphasize: true }
    ],
    orientation: 'landscape',
    filename: `Claim-${c.claimNo}`
  }
}

function buildRecoveryReportDoc(): GenericPrintDocumentInput {
  return {
    title: 'Factory Claim Recovery Report',
    docRef: `CLM-REC-${today()}`,
    docDate: today(),
    headers: ['Factory', 'Claims', 'Total Pairs', 'Total Deducted', 'Returned', 'Repair Routed'],
    numericCols: [1, 2, 3, 4, 5],
    rows: recovery.value.map((r) => [r.factoryName, r.claimCount, r.totalPairs, fmtPkr(r.totalDeductedPaisa), r.returnedPairs, r.repairRoutedPairs]),
    orientation: 'landscape',
    filename: `Claim-Recovery-${today()}`
  }
}

async function exportClaimPdf(c: CustomerClaimRecord): Promise<void> {
  const out = await exportErpDocumentPdf(buildClaimDoc(c))
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}
async function printClaim(c: CustomerClaimRecord): Promise<void> {
  const out = await printErpDocument(buildClaimDoc(c))
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
async function exportRecoveryPdf(): Promise<void> {
  const out = await exportErpDocumentPdf(buildRecoveryReportDoc())
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}
async function printRecovery(): Promise<void> {
  const out = await printErpDocument(buildRecoveryReportDoc())
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
</script>

<template>
  <section class="cl-hub">
    <div v-if="notice" class="cl-notice" :class="notice.type">
      {{ notice.text }} <button type="button" @click="notice = null">×</button>
    </div>

    <div class="cl-tabs">
      <button type="button" :class="{ active: viewMode === 'claims' }" @click="viewMode = 'claims'">Customer Claims</button>
      <button type="button" :class="{ active: viewMode === 'recovery' }" @click="viewMode = 'recovery'">Factory Recovery Report</button>
    </div>

    <template v-if="viewMode === 'claims'">
      <form class="cl-inline" @submit.prevent="submitClaim">
        <select v-model.number="form.customerId">
          <option v-for="c in customers" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <input v-model="form.referenceNo" placeholder="Claim Ref #" required />
        <select v-model.number="form.designId" @change="form.colorId = selectedColors[0]?.id ?? 0">
          <option v-for="d in designs" :key="d.id" :value="d.id">{{ d.articleCode }} — {{ d.name }}</option>
        </select>
        <select v-model.number="form.colorId">
          <option v-for="c in selectedColors" :key="c.id" :value="c.id">{{ c.colorName }}</option>
        </select>
        <select v-model.number="form.size">
          <option v-for="s in [36, 37, 38, 39, 40, 41]" :key="s" :value="s">Size {{ s }}</option>
        </select>
        <input v-model="form.defectReason" placeholder="Defect reason" required />
        <button type="submit" class="btn-primary">Register Claim</button>
      </form>

      <table class="cl-table">
        <thead><tr><th>Claim #</th><th>Customer</th><th>Date</th><th>Ref</th><th>Pairs</th><th>Total Claim</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="c in claims" :key="c.id">
            <td><code>{{ c.claimNo }}</code></td>
            <td>{{ c.customerName }}</td>
            <td>{{ c.claimDate }}</td>
            <td>{{ c.referenceNo }}</td>
            <td class="num">{{ c.totalPairs }}</td>
            <td class="num"><strong>{{ fmtPkr(c.totalClaimPaisa) }}</strong></td>
            <td><span class="badge" :class="c.status">{{ c.status }}</span></td>
            <td>
              <button type="button" @click="exportClaimPdf(c)">PDF</button>
              <button type="button" @click="printClaim(c)">Print</button>
              <button v-if="isOwner && c.status === 'draft'" type="button" @click="approve(c.id)">Approve &amp; Deduct</button>
              <button v-if="isOwner && c.status === 'draft'" type="button" class="danger" @click="reject(c.id)">Reject</button>
            </td>
          </tr>
        </tbody>
      </table>
    </template>

    <div v-else style="display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;gap:6px;justify-content:flex-end">
        <button type="button" @click="exportRecoveryPdf">Export PDF</button>
        <button type="button" @click="printRecovery">Print</button>
      </div>
      <table class="cl-table">
        <thead><tr><th>Factory</th><th>Claims</th><th>Total Pairs</th><th>Total Deducted</th><th>Returned</th><th>Repair Routed</th></tr></thead>
        <tbody>
          <tr v-for="r in recovery" :key="r.factoryId">
            <td>{{ r.factoryName }}</td>
            <td class="num">{{ r.claimCount }}</td>
            <td class="num">{{ r.totalPairs }}</td>
            <td class="num"><strong>{{ fmtPkr(r.totalDeductedPaisa) }}</strong></td>
            <td class="num">{{ r.returnedPairs }}</td>
            <td class="num">{{ r.repairRoutedPairs }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.cl-hub { display: flex; flex-direction: column; gap: 10px; padding: 10px 0; }
.cl-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; }
.cl-notice.success { background: #dcfce7; color: #166534; }
.cl-notice.error { background: #fee2e2; color: #991b1b; }
.cl-tabs { display: flex; gap: 6px; }
.cl-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.cl-tabs button.active { background: #b91c1c; color: #fff; border-color: #b91c1c; }
.cl-inline { display: flex; flex-wrap: wrap; gap: 6px; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; }
.cl-inline input, .cl-inline select { padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #b91c1c; color: #fff; border: none; padding: 5px 10px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.cl-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.cl-table th, .cl-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.cl-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.badge.approved, .badge.returned_to_factory { background: #dcfce7; color: #166534; }
.badge.rejected { background: #fee2e2; color: #991b1b; }
.danger { color: #b91c1c; }
</style>
