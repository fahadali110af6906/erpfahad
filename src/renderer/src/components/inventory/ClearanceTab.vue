<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type { ClearanceRecord, ClearanceReportSummary } from '../../../../shared/clearance'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const records = ref<ClearanceRecord[]>([])
const summary = ref<ClearanceReportSummary | null>(null)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.clearance) return
  const [rRes, sRes] = await Promise.all([
    window.afErp.clearance.list(),
    window.afErp.clearance.getReportSummary()
  ])
  if (rRes.ok && rRes.data) records.value = rRes.data
  if (sRes.ok && sRes.data) summary.value = sRes.data
}

async function approve(id: number): Promise<void> {
  const res = await window.afErp?.clearance.approve(id)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
    return
  }
  notice.value = { type: 'success', text: `Approved clearance ${res.data?.clearanceNo}.` }
  await loadAll()
}

async function reverse(id: number): Promise<void> {
  const res = await window.afErp?.clearance.reverse({
    clearanceId: id,
    reason: 'Owner authorized reversal'
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Reversal failed.' }
    return
  }
  await loadAll()
}

onMounted(() => {
  void loadAll()
})
</script>

<template>
  <section class="clr-hub">
    <div v-if="summary" class="clr-kpis">
      <div class="kpi"><span>Cleared Pairs</span><strong>{{ summary.totalPairs }}</strong></div>
      <div class="kpi"><span>Original Cost</span><strong>{{ fmtPkr(summary.totalPurchaseCostPaisa) }}</strong></div>
      <div class="kpi"><span>Realized Sale</span><strong>{{ fmtPkr(summary.totalRealizedSalePaisa) }}</strong></div>
      <div class="kpi rec"><span>Factory Recovery</span><strong>{{ fmtPkr(summary.totalFactoryRecoveryPaisa) }}</strong></div>
    </div>

    <div v-if="notice" class="clr-notice" :class="notice.type">
      {{ notice.text }} <button type="button" @click="notice = null">×</button>
    </div>

    <table class="clr-table">
      <thead><tr><th>Clearance #</th><th>Factory</th><th>Design / Color</th><th>Packing</th><th>Pairs</th><th>Cost</th><th>Clearance</th><th>Recovery</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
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
            <button v-if="isOwner && r.status === 'draft'" type="button" @click="approve(r.id)">Approve</button>
            <button v-if="isOwner && r.status === 'approved'" type="button" class="danger" @click="reverse(r.id)">Reverse</button>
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
.clr-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; }
.clr-notice.success { background: #dcfce7; color: #166534; }
.clr-notice.error { background: #fee2e2; color: #991b1b; }
.clr-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.clr-table th, .clr-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.clr-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.badge.approved { background: #dcfce7; color: #166534; }
.badge.reversed { background: #fee2e2; color: #991b1b; }
.danger { color: #b91c1c; }
</style>
