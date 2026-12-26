<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type {
  ProductionOrderRecord,
  ProductionPackingType,
  ProductionReportRow
} from '../../../../shared/production'
import type { GenericPrintDocumentInput } from '../../../../shared/print'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const orders = ref<ProductionOrderRecord[]>([])
const report = ref<ProductionReportRow[]>([])
const factories = ref<Array<{ id: number; name: string }>>([])
const designs = ref<Array<{ id: number; articleCode: string; name: string; colors: Array<{ id: number; colorName: string }> }>>([])
const locations = ref<Array<{ id: number; name: string }>>([])
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)
const viewMode = ref<'orders' | 'report'>('orders')

const form = ref<{
  factoryId: number
  designId: number
  colorId: number
  packingType: ProductionPackingType
  plannedPackets: number
  laborRatePerPairPkr: number
  orderDate: string
  notes: string
}>({
  factoryId: 0,
  designId: 0,
  colorId: 0,
  packingType: '6-pair',
  plannedPackets: 10,
  laborRatePerPairPkr: 150,
  orderDate: today(),
  notes: ''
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
  if (!window.afErp?.production) return
  const [oRes, rRes, fRes, dRes, lRes] = await Promise.all([
    window.afErp.production.listOrders(),
    window.afErp.production.getReport(),
    window.afErp.purchase.listFactories(),
    window.afErp.catalog.listDesigns(),
    window.afErp.stock.listLocations()
  ])
  if (oRes.ok && oRes.data) orders.value = oRes.data
  if (rRes.ok && rRes.data) report.value = rRes.data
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
  if (lRes.ok && lRes.data) {
    locations.value = lRes.data.map((l) => ({ id: l.id, name: l.name }))
  }
}

async function createOrder(): Promise<void> {
  const res = await window.afErp?.production.createOrder({
    factoryId: form.value.factoryId,
    designId: form.value.designId,
    colorId: form.value.colorId,
    packingType: form.value.packingType,
    plannedPackets: Number(form.value.plannedPackets),
    laborRatePerPairPkr: Number(form.value.laborRatePerPairPkr),
    orderDate: form.value.orderDate,
    notes: form.value.notes,
    bomLines: []
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Failed to create work order.' }
    return
  }
  notice.value = { type: 'success', text: `Created work order ${res.data?.orderNo}.` }
  await loadAll()
}

async function receiveAll(o: ProductionOrderRecord): Promise<void> {
  const locId = locations.value[0]?.id
  if (!locId || o.remainingPackets <= 0) return
  const res = await window.afErp?.production.receiveFinishedGoods({
    orderId: o.id,
    locationId: locId,
    receiptDate: today(),
    packetCount: o.remainingPackets,
    referenceNo: `FG-${o.orderNo}-${Date.now()}`,
    notes: `Received ${o.remainingPackets} × ${o.packingType} packets`
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Receipt failed.' }
    return
  }
  notice.value = { type: 'success', text: `Finished goods received for ${o.orderNo}.` }
  await loadAll()
}

onMounted(() => {
  void loadAll()
})

function buildProductionDoc(): GenericPrintDocumentInput {
  if (viewMode.value === 'report') {
    return {
      title: 'Production Cost Report',
      docRef: `PRD-RPT-${today()}`,
      docDate: today(),
      headers: ['Factory', 'Design', 'Color', 'Orders', 'Planned Pr', 'Received Pr', 'Material', 'Labor', 'Total Cost'],
      numericCols: [3, 4, 5, 6, 7, 8],
      rows: report.value.map((r) => [r.factoryName, r.designCode, r.colorName, r.orderCount, r.plannedPairs, r.receivedPairs, fmtPkr(r.totalMaterialCostPaisa), fmtPkr(r.totalLaborCostPaisa), fmtPkr(r.totalProductionCostPaisa)]),
      orientation: 'landscape',
      filename: `Production-Cost-Report-${today()}`
    }
  }
  return {
    title: 'Production Work Orders',
    docRef: `PRD-WO-${today()}`,
    docDate: today(),
    headers: ['Order #', 'Factory', 'Design / Color', 'Packing', 'Recv / Plan', 'Material', 'Labor', 'Total Cost', 'Status'],
    numericCols: [5, 6, 7],
    rows: orders.value.map((o) => [
      o.orderNo,
      o.factoryName,
      `${o.designCode} / ${o.colorName}`,
      o.packingType,
      `${o.receivedPackets}/${o.plannedPackets} pkt`,
      fmtPkr(o.totalMaterialCostPaisa),
      fmtPkr(o.totalLaborCostPaisa),
      fmtPkr(o.totalProductionCostPaisa),
      o.status.toUpperCase()
    ]),
    orientation: 'landscape',
    filename: `Production-Orders-${today()}`
  }
}

async function exportProdPdf(): Promise<void> {
  const out = await exportErpDocumentPdf(buildProductionDoc())
  notice.value = { type: out.ok ? 'success' : 'error', text: out.message }
}
async function printProd(): Promise<void> {
  const out = await printErpDocument(buildProductionDoc())
  if (!out.ok) notice.value = { type: 'error', text: out.message }
}
</script>

<template>
  <section class="pr-hub">
    <div v-if="notice" class="pr-notice" :class="notice.type">
      {{ notice.text }} <button type="button" @click="notice = null">×</button>
    </div>

    <div class="pr-tabs">
      <button type="button" :class="{ active: viewMode === 'orders' }" @click="viewMode = 'orders'">Work Orders</button>
      <button type="button" :class="{ active: viewMode === 'report' }" @click="viewMode = 'report'">Production Cost Report</button>
      <button type="button" @click="exportProdPdf">Export PDF</button>
      <button type="button" @click="printProd">Print</button>
    </div>

    <template v-if="viewMode === 'orders'">
      <form v-if="isOwner" class="pr-inline" @submit.prevent="createOrder">
        <select v-model.number="form.factoryId">
          <option v-for="f in factories" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
        <select v-model.number="form.designId" @change="form.colorId = selectedColors[0]?.id ?? 0">
          <option v-for="d in designs" :key="d.id" :value="d.id">{{ d.articleCode }} — {{ d.name }}</option>
        </select>
        <select v-model.number="form.colorId">
          <option v-for="c in selectedColors" :key="c.id" :value="c.id">{{ c.colorName }}</option>
        </select>
        <select v-model="form.packingType">
          <option value="6-pair">6-pair packet</option>
          <option value="12-pair">12-pair item</option>
        </select>
        <input v-model.number="form.plannedPackets" type="number" min="1" placeholder="Packets" required />
        <input v-model.number="form.laborRatePerPairPkr" type="number" min="0" step="0.01" placeholder="Labor/Pair PKR" />
        <button type="submit" class="btn-primary">Create Work Order</button>
      </form>

      <table class="pr-table">
        <thead><tr><th>Order</th><th>Factory</th><th>Design / Color</th><th>Packing</th><th>Planned / Recv</th><th>Material Cost</th><th>Labor Cost</th><th>Total Cost</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>
          <tr v-for="o in orders" :key="o.id">
            <td><code>{{ o.orderNo }}</code></td>
            <td>{{ o.factoryName }}</td>
            <td>{{ o.designCode }} / {{ o.colorName }}</td>
            <td>{{ o.packingType }}</td>
            <td>{{ o.receivedPackets }} / {{ o.plannedPackets }} pkt ({{ o.receivedPairs }}/{{ o.plannedPairs }} pr)</td>
            <td class="num">{{ fmtPkr(o.totalMaterialCostPaisa) }}</td>
            <td class="num">{{ fmtPkr(o.totalLaborCostPaisa) }}</td>
            <td class="num"><strong>{{ fmtPkr(o.totalProductionCostPaisa) }}</strong></td>
            <td><span class="badge" :class="o.status">{{ o.status }}</span></td>
            <td>
              <button v-if="isOwner && o.remainingPackets > 0 && o.status !== 'cancelled'" type="button" @click="receiveAll(o)">
                Receive Remaining ({{ o.remainingPackets }})
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </template>

    <table v-else class="pr-table">
      <thead><tr><th>Factory</th><th>Design</th><th>Color</th><th>Orders</th><th>Planned Pr</th><th>Received Pr</th><th>Material</th><th>Labor</th><th>Total Cost</th></tr></thead>
      <tbody>
        <tr v-for="r in report" :key="`${r.factoryId}-${r.designCode}-${r.colorName}`">
          <td>{{ r.factoryName }}</td>
          <td>{{ r.designCode }}</td>
          <td>{{ r.colorName }}</td>
          <td class="num">{{ r.orderCount }}</td>
          <td class="num">{{ r.plannedPairs }}</td>
          <td class="num">{{ r.receivedPairs }}</td>
          <td class="num">{{ fmtPkr(r.totalMaterialCostPaisa) }}</td>
          <td class="num">{{ fmtPkr(r.totalLaborCostPaisa) }}</td>
          <td class="num"><strong>{{ fmtPkr(r.totalProductionCostPaisa) }}</strong></td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.pr-hub { display: flex; flex-direction: column; gap: 10px; padding: 10px 0; }
.pr-notice { padding: 7px 12px; border-radius: 6px; font-size: 12px; display: flex; justify-content: space-between; }
.pr-notice.success { background: #dcfce7; color: #166534; }
.pr-notice.error { background: #fee2e2; color: #991b1b; }
.pr-tabs { display: flex; gap: 6px; }
.pr-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.pr-tabs button.active { background: #7c3aed; color: #fff; border-color: #7c3aed; }
.pr-inline { display: flex; flex-wrap: wrap; gap: 6px; background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px; }
.pr-inline input, .pr-inline select { padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #7c3aed; color: #fff; border: none; padding: 5px 10px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.pr-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.pr-table th, .pr-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.pr-table th { background: #f1f5f9; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.badge.completed { background: #dcfce7; color: #166534; }
.badge.partially_received { background: #fef3c7; color: #92400e; }
</style>
