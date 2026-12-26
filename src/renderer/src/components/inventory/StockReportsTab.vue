<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { SHOE_SIZES } from '@shared/inventory'
import type { GenericPrintDocumentInput } from '@shared/print'
import { useAppStore } from '../../stores/appStore'
import { useStockStore } from '../../stores/stockStore'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const appStore = useAppStore()
const stockStore = useStockStore()
const reportType = ref<'by-design' | 'by-color' | 'by-location' | 'opening' | 'adjustments' | 'transfers'>('by-design')

onMounted(async () => {
  await Promise.all([stockStore.loadMatrix(), stockStore.loadLedger()])
})

const byDesign = computed(() => {
  const map = new Map<string, { articleCode: string; designName: string; pairs: number }>()
  for (const r of stockStore.rows) {
    const cur = map.get(r.articleCode) ?? { articleCode: r.articleCode, designName: r.designName, pairs: 0 }
    cur.pairs += r.totalPairs
    map.set(r.articleCode, cur)
  }
  return Array.from(map.values())
})

const byColor = computed(() => {
  const map = new Map<string, { colorName: string; hexCode: string; pairs: number }>()
  for (const r of stockStore.rows) {
    const cur = map.get(r.colorName) ?? { colorName: r.colorName, hexCode: r.hexCode, pairs: 0 }
    cur.pairs += r.totalPairs
    map.set(r.colorName, cur)
  }
  return Array.from(map.values())
})

const byLocation = computed(() => {
  const map = new Map<string, { locationName: string; pairs: number; s: Record<number, number> }>()
  for (const r of stockStore.rows) {
    const cur = map.get(r.locationName) ?? {
      locationName: r.locationName,
      pairs: 0,
      s: { 36: 0, 37: 0, 38: 0, 39: 0, 40: 0, 41: 0 }
    }
    cur.pairs += r.totalPairs
    for (const sz of SHOE_SIZES) cur.s[sz] += r.sizes[sz]
    map.set(r.locationName, cur)
  }
  return Array.from(map.values())
})

const filteredLedger = computed(() => {
  if (reportType.value === 'opening') {
    return stockStore.ledger.filter((e) => e.movementType === 'opening_stock')
  }
  if (reportType.value === 'adjustments') {
    return stockStore.ledger.filter(
      (e) => e.movementType === 'adjustment_increase' || e.movementType === 'adjustment_decrease'
    )
  }
  if (reportType.value === 'transfers') {
    return stockStore.ledger.filter(
      (e) =>
        e.movementType === 'transfer_shop_to_warehouse' ||
        e.movementType === 'transfer_warehouse_to_shop'
    )
  }
  return []
})

function buildStockReportDoc(): GenericPrintDocumentInput {
  const todayStr = new Date().toISOString().slice(0, 10)
  if (reportType.value === 'by-design') {
    return {
      title: 'Current Stock by Design',
      docRef: `STK-DSN-${todayStr}`,
      docDate: todayStr,
      headers: ['Article Code', 'Design Name', 'Total Physical Pairs'],
      numericCols: [2],
      rows: byDesign.value.map((r) => [r.articleCode, r.designName, r.pairs]),
      totals: [{ label: 'Grand Total Pairs', value: String(byDesign.value.reduce((s, r) => s + r.pairs, 0)), emphasize: true }],
      filename: `Stock-By-Design-${todayStr}`
    }
  }
  if (reportType.value === 'by-color') {
    return {
      title: 'Current Stock by Color',
      docRef: `STK-CLR-${todayStr}`,
      docDate: todayStr,
      headers: ['Color', 'Total Physical Pairs'],
      numericCols: [1],
      rows: byColor.value.map((r) => [r.colorName, r.pairs]),
      totals: [{ label: 'Grand Total Pairs', value: String(byColor.value.reduce((s, r) => s + r.pairs, 0)), emphasize: true }],
      filename: `Stock-By-Color-${todayStr}`
    }
  }
  if (reportType.value === 'by-location') {
    return {
      title: 'Stock by Location & Size Matrix',
      docRef: `STK-LOC-${todayStr}`,
      docDate: todayStr,
      headers: ['Location', '36', '37', '38', '39', '40', '41', 'Total Pairs'],
      numericCols: [1, 2, 3, 4, 5, 6, 7],
      rows: byLocation.value.map((r) => [r.locationName, r.s[36], r.s[37], r.s[38], r.s[39], r.s[40], r.s[41], r.pairs]),
      orientation: 'landscape',
      filename: `Stock-By-Location-${todayStr}`
    }
  }
  return {
    title: `Stock Ledger Report (${reportType.value})`,
    docRef: `STK-LDG-${todayStr}`,
    docDate: todayStr,
    headers: ['Reference', 'Date', 'Article', 'Color', 'Location', 'Size', 'Delta', 'Reason'],
    numericCols: [5, 6],
    rows: filteredLedger.value.map((e) => [e.referenceNo, e.transactionDate, e.articleCode, e.colorName, e.locationName, e.size, e.deltaPairs, e.reason || e.notes || '']),
    orientation: 'landscape',
    filename: `Stock-Report-${reportType.value}-${todayStr}`
  }
}

async function handleExportStockPdf(): Promise<void> {
  const out = await exportErpDocumentPdf(buildStockReportDoc())
  appStore.showNotice(out.message)
}
async function handlePrintStockReport(): Promise<void> {
  const out = await printErpDocument(buildStockReportDoc())
  appStore.showNotice(out.message)
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Stock History &amp; Summary Reports</h2>
        <div style="font-size: 11px; color: #64748b">
          Real physical stock reports derived from SQLite (financial reporting deferred to a future phase).
        </div>
      </div>

      <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap">
        <select v-model="reportType" class="erp-input catalog-filter-select">
          <option value="by-design">Current Stock by Design</option>
          <option value="by-color">Current Stock by Color</option>
          <option value="by-location">Stock by Location &amp; Size</option>
          <option value="opening">Opening Stock Report</option>
          <option value="adjustments">Stock Adjustment Report</option>
          <option value="transfers">Transfer History Report</option>
        </select>
        <button type="button" class="btn-secondary" @click="handleExportStockPdf">Export PDF</button>
        <button type="button" class="btn-secondary" @click="handlePrintStockReport">Print</button>
      </div>
    </div>

    <div class="table-scroll">
      <table v-if="reportType === 'by-design'" class="erp-table">
        <thead>
          <tr><th>Article Code</th><th>Design Name</th><th style="text-align: end">Total Physical Pairs</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in byDesign" :key="row.articleCode">
            <td><strong>{{ row.articleCode }}</strong></td>
            <td>{{ row.designName }}</td>
            <td class="num-cell" style="text-align: end"><strong>{{ row.pairs }}</strong></td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="reportType === 'by-color'" class="erp-table">
        <thead>
          <tr><th>Color</th><th style="text-align: end">Total Physical Pairs</th></tr>
        </thead>
        <tbody>
          <tr v-for="row in byColor" :key="row.colorName">
            <td>
              <span class="row-color-pill">
                <span class="color-swatch-sm" :style="{ backgroundColor: row.hexCode }"></span>
                {{ row.colorName }}
              </span>
            </td>
            <td class="num-cell" style="text-align: end"><strong>{{ row.pairs }}</strong></td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="reportType === 'by-location'" class="erp-table">
        <thead>
          <tr>
            <th>Location</th>
            <th v-for="sz in SHOE_SIZES" :key="sz" style="text-align: center">{{ sz }}</th>
            <th style="text-align: end">Total Pairs</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in byLocation" :key="row.locationName">
            <td><strong>{{ row.locationName }}</strong></td>
            <td v-for="sz in SHOE_SIZES" :key="sz" class="num-cell" style="text-align: center">{{ row.s[sz] }}</td>
            <td class="num-cell" style="text-align: end"><strong>{{ row.pairs }}</strong></td>
          </tr>
        </tbody>
      </table>

      <table v-else class="erp-table">
        <thead>
          <tr>
            <th>Reference</th><th>Date</th><th>Article</th><th>Color</th><th>Location</th>
            <th style="text-align: center">Size</th><th style="text-align: end">Delta</th><th>Reason / Notes</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filteredLedger.length === 0">
            <td colspan="8" class="table-empty-cell">No records for this report yet.</td>
          </tr>
          <tr v-for="e in filteredLedger" :key="e.lineId">
            <td class="num-cell"><strong>{{ e.referenceNo }}</strong></td>
            <td class="num-cell">{{ e.transactionDate }}</td>
            <td class="num-cell">{{ e.articleCode }}</td>
            <td>{{ e.colorName }}</td>
            <td>{{ e.locationName }}</td>
            <td class="num-cell" style="text-align: center">{{ e.size }}</td>
            <td class="num-cell" style="text-align: end; font-weight: 700" :style="{ color: e.deltaPairs > 0 ? '#15803d' : '#dc2626' }">
              {{ e.deltaPairs > 0 ? `+${e.deltaPairs}` : e.deltaPairs }}
            </td>
            <td style="font-size: 10px">{{ e.reason }}<span v-if="e.notes"> — {{ e.notes }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
