<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type {
  DeliveryJobRecord,
  DeliveryPersonRecord,
  DeliveryPersonReportRow
} from '../../../../shared/delivery'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const tab = ref<'jobs' | 'persons' | 'report'>('jobs')
const jobs = ref<DeliveryJobRecord[]>([])
const persons = ref<DeliveryPersonRecord[]>([])
const approvedInvoices = ref<Array<{ id: number; invoiceNo: string; customerName: string }>>([])
const report = ref<DeliveryPersonReportRow[]>([])
const loading = ref(false)
const submitting = ref(false)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const personForm = ref({ code: '', name: '', phone: '', vehicleInfo: '' })
const jobForm = ref({
  invoiceId: 0,
  deliveryPersonId: 0,
  address: '',
  contactPhone: '',
  instructions: '',
  promisedDate: today(),
  deliveryChargePkr: '0'
})

const assignSelection = ref<Record<number, number>>({})
const failTarget = ref<DeliveryJobRecord | null>(null)
const failReason = ref('')

const activePersons = computed(() => persons.value.filter((p) => p.isActive))
const eligibleInvoices = computed(() => {
  const usedIds = new Set(jobs.value.map((j) => j.invoiceId))
  return approvedInvoices.value.filter((inv) => !usedIds.has(inv.id))
})

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.delivery) return
  loading.value = true
  try {
    const [jRes, pRes, rRes, invRes] = await Promise.all([
      window.afErp.delivery.listJobs(),
      window.afErp.delivery.listPersons(),
      window.afErp.delivery.getPersonReport(),
      window.afErp.sales.list({ status: 'approved' })
    ])
    if (jRes.ok && jRes.data) jobs.value = jRes.data
    else if (!jRes.ok) notice.value = { type: 'error', text: jRes.error || 'Failed to load delivery jobs.' }

    if (pRes.ok && pRes.data) persons.value = pRes.data
    if (rRes.ok && rRes.data) report.value = rRes.data
    if (invRes.ok && invRes.data) {
      approvedInvoices.value = invRes.data
        .filter((inv) => inv.status === 'approved' && inv.invoiceNo)
        .map((inv) => ({
          id: inv.id,
          invoiceNo: inv.invoiceNo!,
          customerName: inv.customerName
        }))
    }
  } finally {
    loading.value = false
  }
}

async function addPerson(): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await window.afErp?.delivery.createPerson(personForm.value)
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Failed to add delivery person.' }
      return
    }
    personForm.value = { code: '', name: '', phone: '', vehicleInfo: '' }
    notice.value = { type: 'success', text: `Added ${res.data?.name}.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function createJob(): Promise<void> {
  if (submitting.value || !window.afErp?.delivery) return
  if (!jobForm.value.invoiceId) {
    notice.value = { type: 'error', text: 'Select an approved sales invoice.' }
    return
  }
  const charge = Number(jobForm.value.deliveryChargePkr || 0)
  if (!Number.isFinite(charge) || charge < 0) {
    notice.value = { type: 'error', text: 'Delivery charge cannot be negative.' }
    return
  }
  submitting.value = true
  try {
    const res = await window.afErp.delivery.createJob({
      invoiceId: jobForm.value.invoiceId,
      deliveryPersonId: jobForm.value.deliveryPersonId || null,
      address: jobForm.value.address.trim(),
      contactPhone: jobForm.value.contactPhone.trim(),
      instructions: jobForm.value.instructions.trim(),
      promisedDate: jobForm.value.promisedDate,
      deliveryChargePkr: charge
    })
    if (!res.ok) {
      notice.value = { type: 'error', text: res.error || 'Failed to create delivery job.' }
      return
    }
    jobForm.value = {
      invoiceId: 0,
      deliveryPersonId: 0,
      address: '',
      contactPhone: '',
      instructions: '',
      promisedDate: today(),
      deliveryChargePkr: '0'
    }
    notice.value = { type: 'success', text: `Delivery job ${res.data?.jobNo} created.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function assignRider(job: DeliveryJobRecord): Promise<void> {
  const riderId = assignSelection.value[job.id] || activePersons.value[0]?.id
  if (!riderId || submitting.value) return
  submitting.value = true
  try {
    const res = await window.afErp?.delivery.assignPerson({
      jobId: job.id,
      deliveryPersonId: riderId,
      promisedDate: today(),
      notes: job.status === 'failed' ? 'Redelivery scheduled' : 'Assigned rider'
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Rider assignment failed.' }
      return
    }
    notice.value = { type: 'success', text: `Assigned rider to ${job.jobNo}.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function dispatch(jobId: number): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await window.afErp?.delivery.transitionStatus({
      jobId,
      targetStatus: 'dispatched',
      eventDate: today(),
      handoverRef: `DSP-${Date.now()}`,
      receiverName: '',
      evidenceNote: '',
      reason: ''
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Dispatch failed.' }
      return
    }
    notice.value = { type: 'success', text: 'Job dispatched.' }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function markDelivered(job: DeliveryJobRecord): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await window.afErp?.delivery.transitionStatus({
      jobId: job.id,
      targetStatus: 'delivered',
      eventDate: today(),
      handoverRef: '',
      receiverName: job.customerName,
      evidenceNote: 'Confirmed delivered',
      reason: ''
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Confirmation failed.' }
      return
    }
    notice.value = { type: 'success', text: `${job.jobNo} confirmed delivered.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function submitFailedDelivery(): Promise<void> {
  const target = failTarget.value
  if (!target || submitting.value) return
  if (failReason.value.trim().length < 3) {
    notice.value = { type: 'error', text: 'Enter a clear failure reason before saving.' }
    return
  }
  submitting.value = true
  try {
    const res = await window.afErp?.delivery.transitionStatus({
      jobId: target.id,
      targetStatus: 'failed',
      eventDate: today(),
      handoverRef: '',
      receiverName: '',
      evidenceNote: '',
      reason: failReason.value.trim()
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Failed status update rejected.' }
      return
    }
    failTarget.value = null
    failReason.value = ''
    notice.value = { type: 'success', text: `${target.jobNo} marked failed. Assign a rider to schedule redelivery.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  void loadAll()
})

function buildChallanDoc(j: DeliveryJobRecord): GenericPrintDocumentInput {
  return {
    title: 'Delivery Challan / Dispatch Note',
    docRef: j.jobNo,
    docDate: j.promisedDate,
    statusLabel: j.status.toUpperCase(),
    subtitle: `Invoice: ${j.invoiceNo} — ${j.customerName}`,
    metaLines: [
      `Delivery Person: ${j.deliveryPersonName || 'Unassigned'}`,
      `Address: ${j.address}`,
      `Contact Phone: ${j.contactPhone}`,
      j.instructions ? `Instructions: ${j.instructions}` : '',
      j.failureReason ? `Failure Reason: ${j.failureReason}` : ''
    ].filter(Boolean),
    headers: ['Job #', 'Invoice #', 'Customer', 'Promised Date', 'Status', 'Charges'],
    numericCols: [5],
    rows: [[j.jobNo, j.invoiceNo, j.customerName, j.promisedDate, j.status.toUpperCase(), fmtPkr(j.deliveryChargePaisa)]],
    totals: [{ label: 'Delivery Charges', value: fmtPkr(j.deliveryChargePaisa), emphasize: true }],
    footerNote: 'Receiver Name / Signature: ___________________   Rider Signature: ___________________',
    filename: `Challan-${j.jobNo}`
  }
}

function buildDeliveryReportDoc(): GenericPrintDocumentInput {
  return {
    title: 'Delivery Performance Report',
    docRef: `DLV-RPT-${today()}`,
    docDate: today(),
    headers: ['Code', 'Name', 'Total Jobs', 'Active', 'Delivered', 'Failed', 'Total Charges'],
    numericCols: [2, 3, 4, 5, 6],
    rows: report.value.map((r) => [r.code, r.name, r.totalJobs, r.activeJobs, r.deliveredJobs, r.failedJobs, fmtPkr(r.totalChargesPaisa)]),
    orientation: 'landscape',
    filename: `Delivery-Report-${today()}`
  }
}

async function handleExportChallan(j: DeliveryJobRecord): Promise<void> {
  const out = await exportErpDocumentPdf(buildChallanDoc(j))
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}

async function handlePrintChallan(j: DeliveryJobRecord): Promise<void> {
  const out = await printErpDocument(buildChallanDoc(j))
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}

async function handleExportReportPdf(): Promise<void> {
  const out = await exportErpDocumentPdf(buildDeliveryReportDoc())
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}

async function handlePrintReport(): Promise<void> {
  const out = await printErpDocument(buildDeliveryReportDoc())
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
</script>

<template>
  <section class="dlv-hub">
    <header class="dlv-header">
      <div>
        <h2>Delivery &amp; Dispatch Management — ڈلیوری</h2>
        <p class="muted">Approved sales invoice deliveries, proof of delivery, failed redeliveries &amp; rider performance</p>
      </div>
      <div class="dlv-tabs">
        <button type="button" :class="{ active: tab === 'jobs' }" @click="tab = 'jobs'">Delivery Jobs</button>
        <button type="button" :class="{ active: tab === 'persons' }" @click="tab = 'persons'">Delivery Persons</button>
        <button type="button" :class="{ active: tab === 'report' }" @click="tab = 'report'">Performance</button>
      </div>
    </header>

    <div v-if="notice" class="dlv-notice" :class="notice.type" role="status">
      <span>{{ notice.text }}</span>
      <button type="button" @click="notice = null">×</button>
    </div>

    <template v-if="tab === 'jobs'">
      <form v-if="isOwner" class="dlv-form" @submit.prevent="createJob">
        <div class="dlv-form-title">Create Delivery Job (Approved sales invoices only — one job per invoice)</div>
        <div class="dlv-inline">
          <select v-model.number="jobForm.invoiceId" aria-label="Approved Sales Invoice" required>
            <option :value="0" disabled>Select Approved Invoice ({{ eligibleInvoices.length }} available)</option>
            <option v-for="inv in eligibleInvoices" :key="inv.id" :value="inv.id">
              {{ inv.invoiceNo }} — {{ inv.customerName }}
            </option>
          </select>
          <select v-model.number="jobForm.deliveryPersonId" aria-label="Rider">
            <option :value="0">Unassigned (assign later)</option>
            <option v-for="p in activePersons" :key="p.id" :value="p.id">{{ p.name }} ({{ p.code }})</option>
          </select>
          <input v-model="jobForm.address" placeholder="Delivery Address *" required aria-label="Delivery address" />
          <input v-model="jobForm.contactPhone" placeholder="Contact Phone *" required aria-label="Contact phone" />
          <input v-model="jobForm.promisedDate" type="date" required aria-label="Promised date" />
          <input
            v-model="jobForm.deliveryChargePkr"
            type="number"
            min="0"
            step="0.01"
            placeholder="Charge PKR"
            aria-label="Delivery charge"
          />
          <input v-model="jobForm.instructions" placeholder="Instructions" aria-label="Instructions" />
          <button type="submit" class="btn-primary" :disabled="submitting || eligibleInvoices.length === 0">
            {{ submitting ? 'Saving...' : 'Create Job' }}
          </button>
        </div>
      </form>

      <form v-if="isOwner && failTarget" class="dlv-form dlv-fail-form" @submit.prevent="submitFailedDelivery">
        <div class="dlv-form-title">Mark Delivery Failed — <code>{{ failTarget.jobNo }}</code></div>
        <div class="dlv-inline">
          <input v-model="failReason" placeholder="Failure reason *" required aria-label="Failure reason" />
          <button type="submit" class="btn-danger" :disabled="submitting">Confirm Failed</button>
          <button type="button" @click="failTarget = null">Cancel</button>
        </div>
      </form>

      <table class="dlv-table">
        <thead>
          <tr>
            <th>Job #</th>
            <th>Invoice</th>
            <th>Customer</th>
            <th>Rider</th>
            <th>Promised</th>
            <th>Charges</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!loading && jobs.length === 0">
            <td colspan="8" class="empty-row">No delivery jobs created yet.</td>
          </tr>
          <tr v-for="j in jobs" :key="j.id">
            <td><code>{{ j.jobNo }}</code></td>
            <td><code>{{ j.invoiceNo }}</code></td>
            <td>{{ j.customerName }}</td>
            <td>{{ j.deliveryPersonName || 'Unassigned' }}</td>
            <td>{{ j.promisedDate }}</td>
            <td class="num">{{ fmtPkr(j.deliveryChargePaisa) }}</td>
            <td>
              <span class="badge" :class="j.status">{{ j.status }}</span>
              <div v-if="j.failureReason" class="fail-note">{{ j.failureReason }}</div>
            </td>
            <td class="actions-cell">
              <button type="button" @click="handleExportChallan(j)">PDF</button>
              <button type="button" @click="handlePrintChallan(j)">Print</button>
              <template v-if="isOwner && (j.status === 'pending' || j.status === 'failed')">
                <select v-model.number="assignSelection[j.id]" aria-label="Select rider">
                  <option v-for="p in activePersons" :key="p.id" :value="p.id">{{ p.name }}</option>
                </select>
                <button type="button" :disabled="submitting || activePersons.length === 0" @click="assignRider(j)">
                  {{ j.status === 'failed' ? 'Redeliver' : 'Assign' }}
                </button>
              </template>
              <button v-if="isOwner && j.status === 'assigned'" type="button" :disabled="submitting" @click="dispatch(j.id)">
                Dispatch
              </button>
              <button v-if="isOwner && j.status === 'dispatched'" type="button" :disabled="submitting" @click="markDelivered(j)">
                Confirm Delivered
              </button>
              <button
                v-if="isOwner && (j.status === 'assigned' || j.status === 'dispatched')"
                type="button"
                class="danger"
                :disabled="submitting"
                @click="failTarget = j; failReason = ''"
              >
                Mark Failed
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </template>

    <div v-else-if="tab === 'persons'" class="dlv-panel">
      <form v-if="isOwner" class="dlv-inline" @submit.prevent="addPerson">
        <input v-model="personForm.code" placeholder="Code (DRV-01)" required />
        <input v-model="personForm.name" placeholder="Name" required />
        <input v-model="personForm.phone" placeholder="Phone" required />
        <input v-model="personForm.vehicleInfo" placeholder="Vehicle" />
        <button type="submit" class="btn-primary" :disabled="submitting">Add Delivery Person</button>
      </form>
      <table class="dlv-table">
        <thead><tr><th>Code</th><th>Name</th><th>Phone</th><th>Vehicle</th><th>Status</th></tr></thead>
        <tbody>
          <tr v-if="!loading && persons.length === 0">
            <td colspan="5" class="empty-row">No delivery persons added yet.</td>
          </tr>
          <tr v-for="p in persons" :key="p.id">
            <td><code>{{ p.code }}</code></td><td>{{ p.name }}</td><td>{{ p.phone }}</td><td>{{ p.vehicleInfo || '—' }}</td>
            <td>{{ p.isActive ? 'Active' : 'Inactive' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else class="dlv-panel">
      <div class="dlv-inline" style="justify-content: flex-end">
        <button type="button" @click="handleExportReportPdf">Export PDF</button>
        <button type="button" @click="handlePrintReport">Print</button>
      </div>
      <table class="dlv-table">
        <thead><tr><th>Code</th><th>Name</th><th>Total Jobs</th><th>Active</th><th>Delivered</th><th>Failed</th><th>Total Charges</th></tr></thead>
        <tbody>
          <tr v-if="!loading && report.length === 0">
            <td colspan="7" class="empty-row">No delivery performance data yet.</td>
          </tr>
          <tr v-for="r in report" :key="r.deliveryPersonId">
            <td><code>{{ r.code }}</code></td><td>{{ r.name }}</td>
            <td class="num">{{ r.totalJobs }}</td><td class="num">{{ r.activeJobs }}</td>
            <td class="num">{{ r.deliveredJobs }}</td><td class="num">{{ r.failedJobs }}</td>
            <td class="num">{{ fmtPkr(r.totalChargesPaisa) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.dlv-hub { padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; height: 100%; overflow: auto; }
.dlv-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.dlv-header h2 { margin: 0; font-size: 17px; color: #1e293b; }
.muted { margin: 2px 0 0; font-size: 12px; color: #64748b; }
.dlv-tabs { display: flex; gap: 6px; }
.dlv-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.dlv-tabs button.active { background: #0284c7; color: #fff; border-color: #0284c7; }
.dlv-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; align-items: center; }
.dlv-notice.success { background: #dcfce7; color: #166534; }
.dlv-notice.error { background: #fee2e2; color: #991b1b; }
.dlv-panel { display: flex; flex-direction: column; gap: 8px; }
.dlv-form { background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.dlv-fail-form { border-color: #dc2626; background: #fef2f2; }
.dlv-form-title { font-size: 12px; font-weight: 600; color: #1e293b; }
.dlv-inline { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dlv-inline input, .dlv-inline select { padding: 5px 7px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #0284c7; color: #fff; border: none; padding: 5px 12px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.btn-danger { background: #dc2626; color: #fff; border: none; padding: 5px 12px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.btn-primary:disabled, .btn-danger:disabled { opacity: 0.6; cursor: not-allowed; }
.dlv-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.dlv-table th, .dlv-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.dlv-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.badge.delivered { background: #dcfce7; color: #166534; }
.badge.failed { background: #fee2e2; color: #991b1b; }
.fail-note { font-size: 10px; color: #b91c1c; margin-top: 2px; }
.actions-cell { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.danger { color: #b91c1c; }
.empty-row { text-align: center; color: #64748b; padding: 14px; }
</style>
