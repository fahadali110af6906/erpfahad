<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type {
  DeliveryJobRecord,
  DeliveryPersonRecord,
  DeliveryPersonReportRow
} from '../../../../shared/delivery'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const tab = ref<'jobs' | 'persons' | 'report'>('jobs')
const jobs = ref<DeliveryJobRecord[]>([])
const persons = ref<DeliveryPersonRecord[]>([])
const report = ref<DeliveryPersonReportRow[]>([])
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const personForm = ref({ code: '', name: '', phone: '', vehicleInfo: '' })

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.delivery) return
  const [jRes, pRes, rRes] = await Promise.all([
    window.afErp.delivery.listJobs(),
    window.afErp.delivery.listPersons(),
    window.afErp.delivery.getPersonReport()
  ])
  if (jRes.ok && jRes.data) jobs.value = jRes.data
  if (pRes.ok && pRes.data) persons.value = pRes.data
  if (rRes.ok && rRes.data) report.value = rRes.data
}

async function addPerson(): Promise<void> {
  const res = await window.afErp?.delivery.createPerson(personForm.value)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Failed to add delivery person.' }
    return
  }
  personForm.value = { code: '', name: '', phone: '', vehicleInfo: '' }
  notice.value = { type: 'success', text: `Added ${res.data?.name}.` }
  await loadAll()
}

async function dispatch(jobId: number): Promise<void> {
  const res = await window.afErp?.delivery.transitionStatus({
    jobId,
    targetStatus: 'dispatched',
    eventDate: new Date().toISOString().slice(0, 10),
    handoverRef: `DSP-${Date.now()}`,
    receiverName: '',
    evidenceNote: '',
    reason: ''
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Dispatch failed.' }
    return
  }
  await loadAll()
}

async function markDelivered(job: DeliveryJobRecord): Promise<void> {
  const res = await window.afErp?.delivery.transitionStatus({
    jobId: job.id,
    targetStatus: 'delivered',
    eventDate: new Date().toISOString().slice(0, 10),
    handoverRef: '',
    receiverName: job.customerName,
    evidenceNote: 'Confirmed delivered',
    reason: ''
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Confirmation failed.' }
    return
  }
  await loadAll()
}

onMounted(() => {
  void loadAll()
})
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

    <div v-if="notice" class="dlv-notice" :class="notice.type">
      {{ notice.text }} <button type="button" @click="notice = null">×</button>
    </div>

    <table v-if="tab === 'jobs'" class="dlv-table">
      <thead><tr><th>Job #</th><th>Invoice</th><th>Customer</th><th>Rider</th><th>Promised</th><th>Charges</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        <tr v-for="j in jobs" :key="j.id">
          <td><code>{{ j.jobNo }}</code></td>
          <td><code>{{ j.invoiceNo }}</code></td>
          <td>{{ j.customerName }}</td>
          <td>{{ j.deliveryPersonName || 'Unassigned' }}</td>
          <td>{{ j.promisedDate }}</td>
          <td class="num">{{ fmtPkr(j.deliveryChargePaisa) }}</td>
          <td><span class="badge" :class="j.status">{{ j.status }}</span></td>
          <td>
            <button v-if="isOwner && j.status === 'assigned'" type="button" @click="dispatch(j.id)">Dispatch</button>
            <button v-if="isOwner && j.status === 'dispatched'" type="button" @click="markDelivered(j)">Confirm Delivered</button>
          </td>
        </tr>
      </tbody>
    </table>

    <div v-else-if="tab === 'persons'" class="dlv-panel">
      <form v-if="isOwner" class="dlv-inline" @submit.prevent="addPerson">
        <input v-model="personForm.code" placeholder="Code (DRV-01)" required />
        <input v-model="personForm.name" placeholder="Name" required />
        <input v-model="personForm.phone" placeholder="Phone" required />
        <input v-model="personForm.vehicleInfo" placeholder="Vehicle" />
        <button type="submit" class="btn-primary">Add Delivery Person</button>
      </form>
      <table class="dlv-table">
        <thead><tr><th>Code</th><th>Name</th><th>Phone</th><th>Vehicle</th><th>Status</th></tr></thead>
        <tbody>
          <tr v-for="p in persons" :key="p.id">
            <td><code>{{ p.code }}</code></td><td>{{ p.name }}</td><td>{{ p.phone }}</td><td>{{ p.vehicleInfo || '—' }}</td>
            <td>{{ p.isActive ? 'Active' : 'Inactive' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <table v-else class="dlv-table">
      <thead><tr><th>Code</th><th>Name</th><th>Total Jobs</th><th>Active</th><th>Delivered</th><th>Failed</th><th>Total Charges</th></tr></thead>
      <tbody>
        <tr v-for="r in report" :key="r.deliveryPersonId">
          <td><code>{{ r.code }}</code></td><td>{{ r.name }}</td>
          <td class="num">{{ r.totalJobs }}</td><td class="num">{{ r.activeJobs }}</td>
          <td class="num">{{ r.deliveredJobs }}</td><td class="num">{{ r.failedJobs }}</td>
          <td class="num">{{ fmtPkr(r.totalChargesPaisa) }}</td>
        </tr>
      </tbody>
    </table>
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
.dlv-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; }
.dlv-notice.success { background: #dcfce7; color: #166534; }
.dlv-notice.error { background: #fee2e2; color: #991b1b; }
.dlv-panel { display: flex; flex-direction: column; gap: 8px; }
.dlv-inline { display: flex; flex-wrap: wrap; gap: 6px; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; }
.dlv-inline input { padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #0284c7; color: #fff; border: none; padding: 5px 10px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.dlv-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.dlv-table th, .dlv-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.dlv-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.badge.delivered { background: #dcfce7; color: #166534; }
.badge.failed { background: #fee2e2; color: #991b1b; }
</style>
