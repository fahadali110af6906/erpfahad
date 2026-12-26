<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type { RepairCaseRecord, RepairFactoryReportRow } from '../../../../shared/repairs'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const cases = ref<RepairCaseRecord[]>([])
const report = ref<RepairFactoryReportRow[]>([])
const customers = ref<Array<{ id: number; name: string }>>([])
const factories = ref<Array<{ id: number; name: string }>>([])
const designs = ref<
  Array<{ id: number; articleCode: string; name: string; colors: Array<{ id: number; colorName: string }> }>
>([])

const viewMode = ref<'cases' | 'report'>('cases')
const loading = ref(false)
const submitting = ref(false)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const form = ref({
  customerId: 0,
  factoryId: 0,
  designId: 0,
  colorId: 0,
  size: 38,
  defectDescription: '',
  repairInstructions: '',
  evidenceNote: '',
  dueDate: ''
})

const costApprovalTarget = ref<RepairCaseRecord | null>(null)
const costForm = ref({ costPkr: '', effectiveDate: today(), notes: '' })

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
  if (!window.afErp?.repairs) return
  loading.value = true
  try {
    const [cRes, rRes, cuRes, fRes, dRes] = await Promise.all([
      window.afErp.repairs.list(),
      window.afErp.repairs.getFactoryReport(),
      window.afErp.customer.list({}),
      window.afErp.purchase.listFactories(),
      window.afErp.catalog.listDesigns()
    ])
    if (cRes.ok && cRes.data) cases.value = cRes.data
    else if (!cRes.ok) notice.value = { type: 'error', text: cRes.error || 'Failed to load repair cases.' }

    if (rRes.ok && rRes.data) report.value = rRes.data
    if (cuRes.ok && cuRes.data) {
      customers.value = cuRes.data.map((c) => ({ id: c.id, name: c.name }))
      if (!form.value.customerId) form.value.customerId = cuRes.data[0]?.id ?? 0
    }
    if (fRes.ok && fRes.data) {
      factories.value = fRes.data.map((f) => ({ id: f.id, name: f.name }))
      if (!form.value.factoryId) form.value.factoryId = fRes.data[0]?.id ?? 0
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

async function submitRepairCase(): Promise<void> {
  if (submitting.value || !window.afErp?.repairs) return
  if (!form.value.customerId || !form.value.factoryId || !form.value.designId || !form.value.colorId) {
    notice.value = { type: 'error', text: 'Select customer, responsible factory, design, and color.' }
    return
  }
  if (form.value.defectDescription.trim().length < 2) {
    notice.value = { type: 'error', text: 'Enter a clear defect description.' }
    return
  }
  submitting.value = true
  try {
    const res = await window.afErp.repairs.create({
      customerId: form.value.customerId,
      factoryId: form.value.factoryId,
      designId: form.value.designId,
      colorId: form.value.colorId,
      size: Number(form.value.size),
      defectDescription: form.value.defectDescription.trim(),
      repairInstructions: form.value.repairInstructions.trim(),
      evidenceNote: form.value.evidenceNote.trim(),
      dueDate: form.value.dueDate || undefined
    })
    if (!res.ok) {
      notice.value = { type: 'error', text: res.error || 'Failed to create repair case.' }
      return
    }
    form.value.defectDescription = ''
    form.value.repairInstructions = ''
    form.value.evidenceNote = ''
    form.value.dueDate = ''
    notice.value = { type: 'success', text: `Repair case ${res.data?.repairNo} created.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

function openCostApproval(c: RepairCaseRecord): void {
  costApprovalTarget.value = c
  costForm.value = { costPkr: '', effectiveDate: today(), notes: '' }
}

async function submitCostApproval(): Promise<void> {
  const target = costApprovalTarget.value
  if (!target || submitting.value || !window.afErp?.repairs) return
  const parsed = Number(costForm.value.costPkr)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    notice.value = { type: 'error', text: 'Enter a valid positive repair cost in PKR.' }
    return
  }
  submitting.value = true
  try {
    const res = await window.afErp.repairs.approveCost({
      repairId: target.id,
      costPkr: parsed,
      effectiveDate: costForm.value.effectiveDate,
      notes: costForm.value.notes.trim()
    })
    if (!res.ok) {
      notice.value = { type: 'error', text: res.error || 'Repair cost approval failed.' }
      return
    }
    costApprovalTarget.value = null
    notice.value = {
      type: 'success',
      text: `Approved factory-paid repair cost ${fmtPkr(res.data?.repairCostPaisa ?? 0)} for ${target.repairNo}.`
    }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

async function step(
  id: number,
  targetStatus:
    | 'sent_to_factory'
    | 'received_by_factory'
    | 'in_progress'
    | 'repaired'
    | 'qc_passed'
    | 'returned_to_customer'
    | 'failed'
    | 'resolved_via_claim'
): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  try {
    const res = await window.afErp?.repairs.transition({
      repairId: id,
      targetStatus,
      eventDate: today(),
      handoverRef: '',
      notes: `Updated to ${targetStatus}`
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Status update failed.' }
      return
    }
    notice.value = { type: 'success', text: `Repair status updated to ${targetStatus}.` }
    await loadAll()
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  void loadAll()
})

function buildRepairSlipDoc(c: RepairCaseRecord): GenericPrintDocumentInput {
  return {
    title: 'Defective Shoe Repair Slip',
    docRef: c.repairNo,
    docDate: today(),
    statusLabel: c.status.toUpperCase(),
    subtitle: `Customer: ${c.customerName} | Responsible Factory: ${c.factoryName}`,
    metaLines: [
      `Item: ${c.designCode} / ${c.colorName} / Size ${c.size}`,
      `Defect: ${c.defectDescription}`,
      c.repairInstructions ? `Instructions: ${c.repairInstructions}` : '',
      `Note: Repaired shoes return directly to the customer (never enter sellable stock).`
    ].filter(Boolean),
    headers: ['Repair #', 'Design/Color/Size', 'Factory', 'Cost Approved', 'Repair Cost'],
    numericCols: [4],
    rows: [[c.repairNo, `${c.designCode} / ${c.colorName} / ${c.size}`, c.factoryName, c.costApproved ? 'YES' : 'Pending', fmtPkr(c.repairCostPaisa)]],
    totals: [{ label: 'Factory-Paid Repair Cost', value: fmtPkr(c.repairCostPaisa), emphasize: true }],
    filename: `Repair-${c.repairNo}`
  }
}

function buildRepairReportDoc(): GenericPrintDocumentInput {
  return {
    title: 'Repair Factory Performance Report',
    docRef: `RPR-RPT-${today()}`,
    docDate: today(),
    headers: ['Factory', 'Total', 'Pending', 'Overdue', 'Completed', 'Failed', 'Approved Cost'],
    numericCols: [1, 2, 3, 4, 5, 6],
    rows: report.value.map((r) => [r.factoryName, r.totalCases, r.pendingCases, r.overdueCases, r.completedCases, r.failedCases, fmtPkr(r.totalApprovedCostPaisa)]),
    orientation: 'landscape',
    filename: `Repair-Report-${today()}`
  }
}

async function exportRepairPdf(c: RepairCaseRecord): Promise<void> {
  const out = await exportErpDocumentPdf(buildRepairSlipDoc(c))
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}
async function printRepair(c: RepairCaseRecord): Promise<void> {
  const out = await printErpDocument(buildRepairSlipDoc(c))
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
async function exportRepairReportPdf(): Promise<void> {
  const out = await exportErpDocumentPdf(buildRepairReportDoc())
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}
async function printRepairReport(): Promise<void> {
  const out = await printErpDocument(buildRepairReportDoc())
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
</script>

<template>
  <section class="rp-hub">
    <div v-if="notice" class="rp-notice" :class="notice.type" role="status">
      <span>{{ notice.text }}</span>
      <button type="button" @click="notice = null">×</button>
    </div>

    <div class="rp-tabs">
      <button type="button" :class="{ active: viewMode === 'cases' }" @click="viewMode = 'cases'">
        Repair Cases
      </button>
      <button type="button" :class="{ active: viewMode === 'report' }" @click="viewMode = 'report'">
        Factory Performance
      </button>
      <button type="button" class="refresh-btn" :disabled="loading" @click="loadAll">
        {{ loading ? 'Loading...' : 'Refresh' }}
      </button>
      <button v-if="viewMode === 'report'" type="button" @click="exportRepairReportPdf">Export PDF</button>
      <button v-if="viewMode === 'report'" type="button" @click="printRepairReport">Print</button>
    </div>

    <template v-if="viewMode === 'cases'">
      <form v-if="isOwner" class="rp-form" @submit.prevent="submitRepairCase">
        <div class="rp-form-title">
          Create Repair Case (Factory-paid only — never enters sellable stock)
        </div>
        <div class="rp-form-grid">
          <select v-model.number="form.customerId" aria-label="Customer" required>
            <option :value="0" disabled>Select Customer</option>
            <option v-for="c in customers" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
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
            <option v-for="d in designs" :key="d.id" :value="d.id">
              {{ d.articleCode }} — {{ d.name }}
            </option>
          </select>
          <select v-model.number="form.colorId" aria-label="Color" required>
            <option :value="0" disabled>Select Color</option>
            <option v-for="c in selectedColors" :key="c.id" :value="c.id">{{ c.colorName }}</option>
          </select>
          <select v-model.number="form.size" aria-label="Size">
            <option v-for="s in [36, 37, 38, 39, 40, 41]" :key="s" :value="s">Size {{ s }}</option>
          </select>
          <input v-model="form.dueDate" type="date" aria-label="Due Date" title="Expected return date" />
          <input
            v-model="form.defectDescription"
            placeholder="Defect description *"
            required
            aria-label="Defect description"
          />
          <input
            v-model="form.repairInstructions"
            placeholder="Repair instructions"
            aria-label="Repair instructions"
          />
          <input v-model="form.evidenceNote" placeholder="Evidence / ref note" aria-label="Evidence note" />
          <button type="submit" class="btn-primary" :disabled="submitting">
            {{ submitting ? 'Saving...' : 'Create Repair Case' }}
          </button>
        </div>
      </form>

      <form
        v-if="isOwner && costApprovalTarget"
        class="rp-form rp-cost-form"
        @submit.prevent="submitCostApproval"
      >
        <div class="rp-form-title">
          Approve Factory-Paid Repair Cost — <code>{{ costApprovalTarget.repairNo }}</code> ({{
            costApprovalTarget.factoryName
          }})
        </div>
        <div class="rp-form-grid">
          <input
            v-model="costForm.costPkr"
            type="number"
            min="0.01"
            step="0.01"
            placeholder="Cost PKR *"
            required
            aria-label="Repair cost in PKR"
          />
          <input v-model="costForm.effectiveDate" type="date" required aria-label="Effective date" />
          <input v-model="costForm.notes" placeholder="Reason / note" aria-label="Cost approval note" />
          <button type="submit" class="btn-primary" :disabled="submitting">
            Approve &amp; Deduct Factory
          </button>
          <button type="button" @click="costApprovalTarget = null">Cancel</button>
        </div>
      </form>

      <table class="rp-table">
        <thead>
          <tr>
            <th>Repair #</th>
            <th>Customer</th>
            <th>Design / Color / Size</th>
            <th>Factory</th>
            <th>Defect</th>
            <th>Status</th>
            <th>Cost (Factory Paid)</th>
            <th>Overdue</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!loading && cases.length === 0">
            <td colspan="9" class="empty-row">No repair cases recorded yet.</td>
          </tr>
          <tr v-for="c in cases" :key="c.id">
            <td><code>{{ c.repairNo }}</code></td>
            <td>{{ c.customerName }}</td>
            <td>{{ c.designCode }} / {{ c.colorName }} / {{ c.size }}</td>
            <td>{{ c.factoryName }}</td>
            <td>{{ c.defectDescription }}</td>
            <td><span class="badge">{{ c.status }}</span></td>
            <td class="num">
              <span v-if="c.costApproved">{{ fmtPkr(c.repairCostPaisa) }}</span>
              <button v-else-if="isOwner" type="button" @click="openCostApproval(c)">
                Approve Cost
              </button>
              <span v-else>Pending</span>
            </td>
            <td>{{ c.isOverdue ? 'YES' : 'No' }}</td>
            <td class="actions-cell">
              <button type="button" @click="exportRepairPdf(c)">PDF</button>
              <button type="button" @click="printRepair(c)">Print</button>
              <button v-if="isOwner && c.status === 'created'" type="button" @click="step(c.id, 'sent_to_factory')">
                Send to Factory
              </button>
              <button
                v-if="isOwner && c.status === 'sent_to_factory'"
                type="button"
                @click="step(c.id, 'received_by_factory')"
              >
                Factory Received
              </button>
              <button
                v-if="isOwner && c.status === 'received_by_factory'"
                type="button"
                @click="step(c.id, 'in_progress')"
              >
                In Progress
              </button>
              <button
                v-if="isOwner && (c.status === 'received_by_factory' || c.status === 'in_progress')"
                type="button"
                @click="step(c.id, 'repaired')"
              >
                Mark Repaired
              </button>
              <button v-if="isOwner && c.status === 'repaired'" type="button" @click="step(c.id, 'qc_passed')">
                QC Pass
              </button>
              <button
                v-if="isOwner && c.status === 'qc_passed'"
                type="button"
                @click="step(c.id, 'returned_to_customer')"
              >
                Return to Customer
              </button>
              <button
                v-if="isOwner && ['created', 'sent_to_factory', 'received_by_factory', 'in_progress', 'repaired', 'qc_passed'].includes(c.status)"
                type="button"
                class="danger"
                @click="step(c.id, 'failed')"
              >
                Mark Failed
              </button>
              <button
                v-if="isOwner && c.status === 'failed'"
                type="button"
                @click="step(c.id, 'resolved_via_claim')"
              >
                Resolve via Claim
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </template>

    <table v-else class="rp-table">
      <thead>
        <tr>
          <th>Factory</th>
          <th>Total</th>
          <th>Pending</th>
          <th>Overdue</th>
          <th>Completed</th>
          <th>Failed</th>
          <th>Approved Cost</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="!loading && report.length === 0">
          <td colspan="7" class="empty-row">No factory repair performance data yet.</td>
        </tr>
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
.rp-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; align-items: center; }
.rp-notice.success { background: #dcfce7; color: #166534; }
.rp-notice.error { background: #fee2e2; color: #991b1b; }
.rp-tabs { display: flex; gap: 6px; align-items: center; }
.rp-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.rp-tabs button.active { background: #4f46e5; color: #fff; border-color: #4f46e5; }
.refresh-btn { margin-inline-start: auto; }
.rp-form { background: #fff; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.rp-cost-form { border-color: #4f46e5; background: #eef2ff; }
.rp-form-title { font-size: 12px; font-weight: 600; color: #1e293b; }
.rp-form-grid { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.rp-form-grid input, .rp-form-grid select { padding: 5px 7px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #4f46e5; color: #fff; border: none; padding: 5px 12px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
.rp-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.rp-table th, .rp-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.rp-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.actions-cell { display: flex; flex-wrap: wrap; gap: 4px; }
.danger { color: #b91c1c; }
.empty-row { text-align: center; color: #64748b; padding: 14px; }
</style>
