<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type { RepairCaseRecord, RepairFactoryReportRow } from '../../../../shared/repairs'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const cases = ref<RepairCaseRecord[]>([])
const report = ref<RepairFactoryReportRow[]>([])
const viewMode = ref<'cases' | 'report'>('cases')
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.repairs) return
  const [cRes, rRes] = await Promise.all([
    window.afErp.repairs.list(),
    window.afErp.repairs.getFactoryReport()
  ])
  if (cRes.ok && cRes.data) cases.value = cRes.data
  if (rRes.ok && rRes.data) report.value = rRes.data
}

async function step(id: number, targetStatus: 'sent_to_factory' | 'received_by_factory' | 'in_progress' | 'repaired' | 'qc_passed' | 'returned_to_customer'): Promise<void> {
  const res = await window.afErp?.repairs.transition({
    repairId: id,
    targetStatus,
    eventDate: new Date().toISOString().slice(0, 10),
    handoverRef: '',
    notes: `Updated to ${targetStatus}`
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Status update failed.' }
    return
  }
  await loadAll()
}

onMounted(() => {
  void loadAll()
})
</script>

<template>
  <section class="rp-hub">
    <div v-if="notice" class="rp-notice" :class="notice.type">
      {{ notice.text }} <button type="button" @click="notice = null">×</button>
    </div>
    <div class="rp-tabs">
      <button type="button" :class="{ active: viewMode === 'cases' }" @click="viewMode = 'cases'">Repair Cases</button>
      <button type="button" :class="{ active: viewMode === 'report' }" @click="viewMode = 'report'">Factory Performance</button>
    </div>

    <table v-if="viewMode === 'cases'" class="rp-table">
      <thead><tr><th>Repair #</th><th>Customer</th><th>Design / Size</th><th>Factory</th><th>Status</th><th>Cost (Factory Paid)</th><th>Overdue</th><th>Actions</th></tr></thead>
      <tbody>
        <tr v-for="c in cases" :key="c.id">
          <td><code>{{ c.repairNo }}</code></td>
          <td>{{ c.customerName }}</td>
          <td>{{ c.designCode }} / {{ c.colorName }} / {{ c.size }}</td>
          <td>{{ c.factoryName }}</td>
          <td><span class="badge">{{ c.status }}</span></td>
          <td class="num">{{ c.costApproved ? fmtPkr(c.repairCostPaisa) : 'Pending' }}</td>
          <td>{{ c.isOverdue ? 'YES' : 'No' }}</td>
          <td>
            <button v-if="isOwner && c.status === 'created'" type="button" @click="step(c.id, 'sent_to_factory')">Send to Factory</button>
            <button v-if="isOwner && c.status === 'sent_to_factory'" type="button" @click="step(c.id, 'received_by_factory')">Factory Received</button>
            <button v-if="isOwner && c.status === 'received_by_factory'" type="button" @click="step(c.id, 'repaired')">Mark Repaired</button>
            <button v-if="isOwner && c.status === 'repaired'" type="button" @click="step(c.id, 'qc_passed')">QC Pass</button>
            <button v-if="isOwner && c.status === 'qc_passed'" type="button" @click="step(c.id, 'returned_to_customer')">Return to Customer</button>
          </td>
        </tr>
      </tbody>
    </table>

    <table v-else class="rp-table">
      <thead><tr><th>Factory</th><th>Total</th><th>Pending</th><th>Overdue</th><th>Completed</th><th>Failed</th><th>Approved Cost</th></tr></thead>
      <tbody>
        <tr v-for="r in report" :key="r.factoryId">
          <td>{{ r.factoryName }}</td>
          <td class="num">{{ r.totalCases }}</td>
          <td class="num">{{ r.pendingCases }}</td>
          <td class="num">{{ r.overdueCases }}</td>
          <td class="num">{{ r.completedCases }}</td>
          <td class="num">{{ r.failedCases }}</td>
          <td class="num"><strong>{{ fmtPkr(r.totalApprovedCostPaisa) }}</strong></td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.rp-hub { display: flex; flex-direction: column; gap: 10px; padding: 10px 0; }
.rp-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; }
.rp-notice.error { background: #fee2e2; color: #991b1b; }
.rp-tabs { display: flex; gap: 6px; }
.rp-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.rp-tabs button.active { background: #4f46e5; color: #fff; border-color: #4f46e5; }
.rp-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.rp-table th, .rp-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.rp-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
</style>
