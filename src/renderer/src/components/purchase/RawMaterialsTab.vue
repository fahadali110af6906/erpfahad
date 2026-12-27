<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type {
  FactoryMaterialStatementRow,
  MaterialCategoryRecord,
  MaterialFactoryIssueRecord,
  MaterialLedgerRow,
  MaterialSupplierRecord,
  MaterialUnit,
  MaterialValuationSummary,
  RawMaterialRecord
} from '../../../../shared/rawMaterials'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

type SubTab = 'catalog' | 'purchase' | 'issues' | 'statement' | 'ledger'
const subTab = ref<SubTab>('catalog')
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const categories = ref<MaterialCategoryRecord[]>([])
const materials = ref<RawMaterialRecord[]>([])
const suppliers = ref<MaterialSupplierRecord[]>([])
const issues = ref<MaterialFactoryIssueRecord[]>([])
const ledger = ref<MaterialLedgerRow[]>([])
const statement = ref<FactoryMaterialStatementRow[]>([])
const summary = ref<MaterialValuationSummary | null>(null)
const factories = ref<Array<{ id: number; name: string }>>([])
const locations = ref<Array<{ id: number; name: string }>>([])

const matForm = ref<{
  code: string
  categoryId: number
  name: string
  baseUnit: MaterialUnit
  specification: string
  variant: string
  reorderThreshold: number
}>({
  code: '',
  categoryId: 0,
  name: '',
  baseUnit: 'pair',
  specification: '',
  variant: '',
  reorderThreshold: 0
})

const supForm = ref({ code: '', name: '', phone: '', city: '' })
const recvForm = ref({
  supplierId: 0,
  locationId: 0,
  purchaseDate: today(),
  referenceNo: '',
  materialId: 0,
  quantity: 1,
  unitCostPkr: 0,
  notes: ''
})
const issueForm = ref({
  materialId: 0,
  locationId: 0,
  factoryId: 0,
  workOrderRef: '',
  issueDate: today(),
  quantity: 1,
  referenceNo: '',
  notes: ''
})

function today(): string {
  return new Date().toISOString().slice(0, 10)
}
function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
function fmtQty(milli: number, unit: string): string {
  return `${(milli / 1000).toFixed(3)} ${unit}`
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.rawMaterials) return
  const [catRes, mRes, sRes, iRes, lRes, stRes, vRes, fRes, locRes] = await Promise.all([
    window.afErp.rawMaterials.listCategories(),
    window.afErp.rawMaterials.listMaterials(),
    window.afErp.rawMaterials.listSuppliers(),
    window.afErp.rawMaterials.listIssues(),
    window.afErp.rawMaterials.listLedger(),
    window.afErp.rawMaterials.getFactoryStatement(),
    window.afErp.rawMaterials.getValuationSummary(),
    window.afErp.purchase.listFactories(),
    window.afErp.stock.listLocations()
  ])
  if (catRes.ok && catRes.data) {
    categories.value = catRes.data
    if (!matForm.value.categoryId) matForm.value.categoryId = catRes.data[0]?.id ?? 0
  }
  if (mRes.ok && mRes.data) {
    materials.value = mRes.data
    if (!recvForm.value.materialId) recvForm.value.materialId = mRes.data[0]?.id ?? 0
    if (!issueForm.value.materialId) issueForm.value.materialId = mRes.data[0]?.id ?? 0
  }
  if (sRes.ok && sRes.data) {
    suppliers.value = sRes.data
    if (!recvForm.value.supplierId) recvForm.value.supplierId = sRes.data[0]?.id ?? 0
  }
  if (iRes.ok && iRes.data) issues.value = iRes.data
  if (lRes.ok && lRes.data) ledger.value = lRes.data
  if (stRes.ok && stRes.data) statement.value = stRes.data
  if (vRes.ok && vRes.data) summary.value = vRes.data
  if (fRes.ok && fRes.data) {
    factories.value = fRes.data.map((f) => ({ id: f.id, name: f.name }))
    if (!issueForm.value.factoryId) issueForm.value.factoryId = fRes.data[0]?.id ?? 0
  }
  if (locRes.ok && locRes.data) {
    locations.value = locRes.data.map((l) => ({ id: l.id, name: l.name }))
    if (!recvForm.value.locationId) recvForm.value.locationId = locRes.data[0]?.id ?? 0
    if (!issueForm.value.locationId) issueForm.value.locationId = locRes.data[0]?.id ?? 0
  }
}

async function submitMaterial(): Promise<void> {
  const res = await window.afErp?.rawMaterials.createMaterial(matForm.value)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Failed to add material.' }
    return
  }
  matForm.value.code = ''
  matForm.value.name = ''
  notice.value = { type: 'success', text: `Added material ${res.data?.code}.` }
  await loadAll()
}

async function submitSupplier(): Promise<void> {
  const res = await window.afErp?.rawMaterials.createSupplier({ ...supForm.value, address: '' })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Failed to add supplier.' }
    return
  }
  supForm.value.code = ''
  supForm.value.name = ''
  notice.value = { type: 'success', text: `Added supplier ${res.data?.code}.` }
  await loadAll()
}

async function submitReceive(): Promise<void> {
  const res = await window.afErp?.rawMaterials.receivePurchase({
    supplierId: recvForm.value.supplierId,
    locationId: recvForm.value.locationId,
    purchaseDate: recvForm.value.purchaseDate,
    referenceNo: recvForm.value.referenceNo,
    notes: recvForm.value.notes,
    lines: [
      {
        materialId: recvForm.value.materialId,
        quantity: Number(recvForm.value.quantity),
        unitCostPkr: Number(recvForm.value.unitCostPkr)
      }
    ]
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Receive failed.' }
    return
  }
  recvForm.value.referenceNo = ''
  notice.value = { type: 'success', text: `Received ${res.data?.purchaseNo}.` }
  await loadAll()
}

async function submitIssue(): Promise<void> {
  const res = await window.afErp?.rawMaterials.issueToFactory({
    materialId: issueForm.value.materialId,
    locationId: issueForm.value.locationId,
    factoryId: issueForm.value.factoryId,
    workOrderRef: issueForm.value.workOrderRef,
    issueDate: issueForm.value.issueDate,
    quantity: Number(issueForm.value.quantity),
    referenceNo: issueForm.value.referenceNo,
    notes: issueForm.value.notes
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Issue failed.' }
    return
  }
  issueForm.value.referenceNo = ''
  notice.value = { type: 'success', text: `Issued ${res.data?.issueNo} to factory.` }
  await loadAll()
}

async function reconcileQuick(
  issueId: number,
  action: 'return_from_factory' | 'consumption' | 'wastage',
  outstandingMilli: number
): Promise<void> {
  const res = await window.afErp?.rawMaterials.reconcileIssue({
    issueId,
    action,
    actionDate: today(),
    quantity: outstandingMilli / 1000,
    referenceNo: `${action.slice(0, 3).toUpperCase()}-${Date.now()}`,
    notes: `Recorded via Raw Materials UI (${action})`
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Action failed.' }
    return
  }
  await loadAll()
}

onMounted(() => {
  void loadAll()
})

function buildRawMaterialDoc(): GenericPrintDocumentInput {
  if (subTab.value === 'statement') {
    return {
      title: 'Raw Material Factory Statement',
      docRef: `RM-STMT-${today()}`,
      docDate: today(),
      headers: ['Factory', 'Material', 'Issued', 'Returned', 'Consumed', 'Wastage', 'Outstanding'],
      numericCols: [2, 3, 4, 5, 6],
      rows: statement.value.map((r) => [
        r.factoryName,
        `${r.materialCode} ${r.materialName}`,
        fmtQty(r.issuedMilli, r.baseUnit),
        fmtQty(r.returnedMilli, r.baseUnit),
        fmtQty(r.consumedMilli, r.baseUnit),
        fmtQty(r.wastageMilli, r.baseUnit),
        fmtQty(r.outstandingMilli, r.baseUnit)
      ]),
      orientation: 'landscape',
      filename: `Raw-Material-Factory-Statement-${today()}`
    }
  }
  return {
    title: 'Raw Material Stock & Valuation Report',
    docRef: `RM-VAL-${today()}`,
    docDate: today(),
    metaLines: summary.value
      ? [
          `Total Materials: ${summary.value.totalMaterials} | Low Stock: ${summary.value.lowStockCount}`,
          `Warehouse Value (WAC): ${fmtPkr(summary.value.totalInventoryValuePaisa)} | At Factories: ${fmtPkr(summary.value.totalOutstandingAtFactoriesPaisa)}`
        ]
      : [],
    headers: ['Code', 'Category', 'Name', 'Stock', 'WAC / Unit', 'Valuation'],
    numericCols: [3, 4, 5],
    rows: materials.value.map((m) => [
      m.code,
      m.categoryName,
      m.name,
      fmtQty(m.totalStockMilli, m.baseUnit),
      fmtPkr(m.avgCostPaisa),
      fmtPkr(m.valuationPaisa)
    ]),
    totals: summary.value
      ? [{ label: 'Total Warehouse Value (WAC)', value: fmtPkr(summary.value.totalInventoryValuePaisa), emphasize: true }]
      : [],
    orientation: 'landscape',
    filename: `Raw-Material-Valuation-${today()}`
  }
}

async function exportRmPdf(): Promise<void> {
  const out = await exportErpDocumentPdf(buildRawMaterialDoc())
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}
async function printRm(): Promise<void> {
  const out = await printErpDocument(buildRawMaterialDoc())
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
</script>

<template>
  <section class="rm-hub">
    <div v-if="summary" class="rm-kpis">
      <div class="kpi"><span>Materials</span><strong>{{ summary.totalMaterials }}</strong></div>
      <div class="kpi warn"><span>Low Stock</span><strong>{{ summary.lowStockCount }}</strong></div>
      <div class="kpi"><span>Warehouse Value (WAC)</span><strong>{{ fmtPkr(summary.totalInventoryValuePaisa) }}</strong></div>
      <div class="kpi"><span>At Factories</span><strong>{{ fmtPkr(summary.totalOutstandingAtFactoriesPaisa) }}</strong></div>
    </div>

    <div v-if="notice" class="rm-notice" :class="notice.type">
      {{ notice.text }} <button type="button" @click="notice = null">×</button>
    </div>

    <div class="rm-tabs">
      <button
        v-for="t in ([
          ['catalog', 'Catalog & Low Stock'],
          ['purchase', 'Suppliers & Receiving'],
          ['issues', 'Issue to Factory'],
          ['statement', 'Factory Statement'],
          ['ledger', 'Material Ledger']
        ] as Array<[SubTab, string]>)" :key="t[0]" type="button" :class="{ active: subTab === t[0] }" @click="subTab = t[0]"
      >
        {{ t[1] }}
      </button>
      <button type="button" @click="exportRmPdf">Export PDF</button>
      <button type="button" @click="printRm">Print</button>
    </div>

    <div v-if="subTab === 'catalog'" class="rm-panel">
      <form v-if="isOwner" class="rm-inline" @submit.prevent="submitMaterial">
        <input v-model="matForm.code" placeholder="Code (SOLE-01)" required />
        <select v-model.number="matForm.categoryId">
          <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <input v-model="matForm.name" placeholder="Material Name" required />
        <select v-model="matForm.baseUnit">
          <option value="pair">pair</option><option value="pcs">pcs</option><option value="dozen">dozen</option>
          <option value="meter">meter</option><option value="yard">yard</option><option value="kg">kg</option>
          <option value="sheet">sheet</option><option value="roll">roll</option><option value="liter">liter</option>
        </select>
        <input v-model="matForm.specification" placeholder="Spec" />
        <input v-model="matForm.variant" placeholder="Variant" />
        <input v-model.number="matForm.reorderThreshold" type="number" step="0.001" min="0" placeholder="Reorder Min" />
        <button type="submit" class="btn-primary">Add Material</button>
      </form>
      <table class="rm-table">
        <thead><tr><th>Code</th><th>Category</th><th>Name</th><th>Variant / Spec</th><th>Stock</th><th>WAC / Unit</th><th>Valuation</th><th>Status</th></tr></thead>
        <tbody>
          <tr v-for="m in materials" :key="m.id">
            <td><code>{{ m.code }}</code></td>
            <td>{{ m.categoryName }}</td>
            <td>{{ m.name }}</td>
            <td>{{ [m.variant, m.specification].filter(Boolean).join(' / ') || '—' }}</td>
            <td class="num">{{ fmtQty(m.totalStockMilli, m.baseUnit) }}</td>
            <td class="num">{{ fmtPkr(m.avgCostPaisa) }}</td>
            <td class="num"><strong>{{ fmtPkr(m.valuationPaisa) }}</strong></td>
            <td><span class="badge" :class="m.isLowStock ? 'low' : 'ok'">{{ m.isLowStock ? 'LOW STOCK' : 'OK' }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="subTab === 'purchase'" class="rm-panel">
      <form v-if="isOwner" class="rm-inline" @submit.prevent="submitSupplier">
        <input v-model="supForm.code" placeholder="Supplier Code" required />
        <input v-model="supForm.name" placeholder="Supplier Name" required />
        <input v-model="supForm.phone" placeholder="Phone" />
        <input v-model="supForm.city" placeholder="City" />
        <button type="submit" class="btn-primary">Add Supplier</button>
      </form>
      <form v-if="isOwner" class="rm-inline" @submit.prevent="submitReceive">
        <select v-model.number="recvForm.supplierId">
          <option v-for="s in suppliers" :key="s.id" :value="s.id">{{ s.name }}</option>
        </select>
        <select v-model.number="recvForm.locationId">
          <option v-for="l in locations" :key="l.id" :value="l.id">{{ l.name }}</option>
        </select>
        <select v-model.number="recvForm.materialId">
          <option v-for="m in materials" :key="m.id" :value="m.id">{{ m.code }} — {{ m.name }}</option>
        </select>
        <input v-model="recvForm.referenceNo" placeholder="GRN / Bill Ref #" required />
        <input v-model.number="recvForm.quantity" type="number" step="0.001" min="0.001" placeholder="Qty" required />
        <input v-model.number="recvForm.unitCostPkr" type="number" step="0.01" min="0" placeholder="Unit Cost PKR" required />
        <button type="submit" class="btn-primary">Receive Material</button>
      </form>
      <table class="rm-table">
        <thead><tr><th>Code</th><th>Supplier</th><th>Phone</th><th>City</th></tr></thead>
        <tbody>
          <tr v-for="s in suppliers" :key="s.id">
            <td><code>{{ s.code }}</code></td><td>{{ s.name }}</td><td>{{ s.phone || '—' }}</td><td>{{ s.city || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="subTab === 'issues'" class="rm-panel">
      <p class="muted">Issued strictly against unified <code>factories.id</code> entities (no separate artisan account).</p>
      <form v-if="isOwner" class="rm-inline" @submit.prevent="submitIssue">
        <select v-model.number="issueForm.materialId">
          <option v-for="m in materials" :key="m.id" :value="m.id">{{ m.code }} ({{ (m.totalStockMilli / 1000).toFixed(2) }} {{ m.baseUnit }})</option>
        </select>
        <select v-model.number="issueForm.locationId">
          <option v-for="l in locations" :key="l.id" :value="l.id">{{ l.name }}</option>
        </select>
        <select v-model.number="issueForm.factoryId">
          <option v-for="f in factories" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
        <input v-model="issueForm.referenceNo" placeholder="Challan / Ref #" required />
        <input v-model="issueForm.workOrderRef" placeholder="Work Order / Design" />
        <input v-model.number="issueForm.quantity" type="number" step="0.001" min="0.001" placeholder="Qty" required />
        <button type="submit" class="btn-primary">Issue Material</button>
      </form>
      <table class="rm-table">
        <thead><tr><th>Issue #</th><th>Factory</th><th>Material</th><th>Issued</th><th>Returned</th><th>Consumed</th><th>Wastage</th><th>Outstanding</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="i in issues" :key="i.id">
            <td><code>{{ i.issueNo }}</code></td>
            <td>{{ i.factoryName }}</td>
            <td>{{ i.materialCode }}</td>
            <td class="num">{{ fmtQty(i.issuedQtyMilli, i.baseUnit) }}</td>
            <td class="num">{{ fmtQty(i.returnedQtyMilli, i.baseUnit) }}</td>
            <td class="num">{{ fmtQty(i.consumedQtyMilli, i.baseUnit) }}</td>
            <td class="num">{{ fmtQty(i.wastageQtyMilli, i.baseUnit) }}</td>
            <td class="num"><strong>{{ fmtQty(i.outstandingQtyMilli, i.baseUnit) }}</strong></td>
            <td>
              <template v-if="isOwner && i.outstandingQtyMilli > 0">
                <button type="button" @click="reconcileQuick(i.id, 'consumption', i.outstandingQtyMilli)">Mark Consumed</button>
                <button type="button" @click="reconcileQuick(i.id, 'return_from_factory', i.outstandingQtyMilli)">Return All</button>
              </template>
              <span v-else class="badge ok">{{ i.status }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="subTab === 'statement'" class="rm-panel">
      <table class="rm-table">
        <thead><tr><th>Factory</th><th>Material</th><th>Issued</th><th>Returned</th><th>Consumed</th><th>Wastage</th><th>Outstanding</th><th>Value</th></tr></thead>
        <tbody>
          <tr v-for="r in statement" :key="`${r.factoryId}-${r.materialId}`">
            <td>{{ r.factoryName }}</td>
            <td><code>{{ r.materialCode }}</code> {{ r.materialName }}</td>
            <td class="num">{{ fmtQty(r.issuedMilli, r.baseUnit) }}</td>
            <td class="num">{{ fmtQty(r.returnedMilli, r.baseUnit) }}</td>
            <td class="num">{{ fmtQty(r.consumedMilli, r.baseUnit) }}</td>
            <td class="num">{{ fmtQty(r.wastageMilli, r.baseUnit) }}</td>
            <td class="num"><strong>{{ fmtQty(r.outstandingMilli, r.baseUnit) }}</strong></td>
            <td class="num">{{ fmtPkr(r.outstandingValuePaisa) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="subTab === 'ledger'" class="rm-panel">
      <table class="rm-table">
        <thead><tr><th>Date</th><th>Material</th><th>Location</th><th>Factory</th><th>Type</th><th>Qty Delta</th><th>Unit Cost</th><th>Ref</th></tr></thead>
        <tbody>
          <tr v-for="row in ledger" :key="row.id">
            <td>{{ row.movementDate }}</td>
            <td><code>{{ row.materialCode }}</code></td>
            <td>{{ row.locationName }}</td>
            <td>{{ row.factoryName || '—' }}</td>
            <td>{{ row.movementType }}</td>
            <td class="num">{{ fmtQty(row.qtyDeltaMilli, row.baseUnit) }}</td>
            <td class="num">{{ fmtPkr(row.unitCostPaisa) }}</td>
            <td><code>{{ row.referenceNo }}</code></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.rm-hub { display: flex; flex-direction: column; gap: 10px; padding: 10px 0; }
.rm-kpis { display: flex; gap: 8px; flex-wrap: wrap; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 12px; display: flex; flex-direction: column; }
.kpi span { font-size: 11px; color: #64748b; }
.kpi strong { font-size: 13px; color: #0f172a; }
.kpi.warn strong { color: #b45309; }
.rm-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; }
.rm-notice.success { background: #dcfce7; color: #166534; }
.rm-notice.error { background: #fee2e2; color: #991b1b; }
.rm-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.rm-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.rm-tabs button.active { background: #0f766e; color: #fff; border-color: #0f766e; }
.rm-panel { display: flex; flex-direction: column; gap: 8px; }
.rm-inline { display: flex; flex-wrap: wrap; gap: 6px; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; }
.rm-inline input, .rm-inline select { padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #0f766e; color: #fff; border: none; padding: 5px 10px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.rm-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.rm-table th, .rm-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.rm-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; }
.badge.ok { background: #dcfce7; color: #166534; }
.badge.low { background: #fef3c7; color: #92400e; }
.muted { margin: 0; font-size: 12px; color: #64748b; }
</style>
