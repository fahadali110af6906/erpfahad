<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { usePurchaseStore } from '../../stores/purchaseStore'

const purchaseStore = usePurchaseStore()
const reportType = ref<'factory' | 'date' | 'article' | 'color' | 'pending' | 'batches'>('factory')

onMounted(() => void purchaseStore.loadPurchases())

const byFactory = computed(() => {
  const m = new Map<string, { name: string; ordered: number; received: number; pending: number; amount: number }>()
  for (const p of purchaseStore.purchases) {
    const cur = m.get(p.factoryName) ?? { name: p.factoryName, ordered: 0, received: 0, pending: 0, amount: 0 }
    cur.ordered += p.totalOrderedPairs
    cur.received += p.totalReceivedPairs
    cur.pending += p.totalPendingPairs
    cur.amount += p.totalAmount
    m.set(p.factoryName, cur)
  }
  return Array.from(m.values())
})

const byDate = computed(() => {
  const m = new Map<string, { date: string; count: number; ordered: number; received: number; pending: number; amount: number }>()
  for (const p of purchaseStore.purchases) {
    const cur = m.get(p.purchaseDate) ?? { date: p.purchaseDate, count: 0, ordered: 0, received: 0, pending: 0, amount: 0 }
    cur.count += 1
    cur.ordered += p.totalOrderedPairs
    cur.received += p.totalReceivedPairs
    cur.pending += p.totalPendingPairs
    cur.amount += p.totalAmount
    m.set(p.purchaseDate, cur)
  }
  return Array.from(m.values()).sort((a, b) => b.date.localeCompare(a.date))
})

const byArticle = computed(() => {
  const m = new Map<string, { code: string; name: string; ordered: number; received: number; pending: number }>()
  for (const p of purchaseStore.purchases) {
    for (const l of p.lines) {
      const cur = m.get(l.articleCode) ?? { code: l.articleCode, name: l.designName, ordered: 0, received: 0, pending: 0 }
      cur.ordered += l.orderedPairs
      cur.received += l.receivedPairs
      cur.pending += l.pendingPairs
      m.set(l.articleCode, cur)
    }
  }
  return Array.from(m.values())
})

const byColor = computed(() => {
  const m = new Map<string, { colorName: string; hexCode: string; ordered: number; received: number; pending: number; amount: number }>()
  for (const p of purchaseStore.purchases) {
    for (const l of p.lines) {
      const cur = m.get(l.colorName) ?? {
        colorName: l.colorName,
        hexCode: l.hexCode,
        ordered: 0,
        received: 0,
        pending: 0,
        amount: 0
      }
      cur.ordered += l.orderedPairs
      cur.received += l.receivedPairs
      cur.pending += l.pendingPairs
      cur.amount += l.lineAmount
      m.set(l.colorName, cur)
    }
  }
  return Array.from(m.values())
})

const pendingRows = computed(() =>
  purchaseStore.purchases.filter((p) => p.totalPendingPairs > 0)
)
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Purchase &amp; Inward Summary Reports</h2>
        <div style="font-size: 11px; color: #64748b">
          Ordered amounts are order values only — NOT paid amounts or factory ledger balances.
        </div>
      </div>
      <select v-model="reportType" class="erp-input catalog-filter-select">
        <option value="factory">Factory-Wise Purchase Report</option>
        <option value="date">Date-Wise Purchase Report</option>
        <option value="article">Article-Wise Ordered vs Received</option>
        <option value="color">Color-Wise Purchase Report</option>
        <option value="pending">Pending Delivery Report</option>
        <option value="batches">Inward Batch History</option>
      </select>
    </div>

    <div class="table-scroll">
      <table v-if="reportType === 'factory'" class="erp-table">
        <thead><tr><th>Factory</th><th style="text-align: end">Ordered</th><th style="text-align: end">Received</th><th style="text-align: end">Pending</th><th style="text-align: end">Order Value (PKR)</th></tr></thead>
        <tbody>
          <tr v-if="byFactory.length === 0"><td colspan="5" class="table-empty-cell">No purchases yet.</td></tr>
          <tr v-for="r in byFactory" :key="r.name">
            <td><strong>{{ r.name }}</strong></td>
            <td class="num-cell" style="text-align: end">{{ r.ordered }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.received }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.pending }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.amount.toLocaleString('en-US') }}</td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="reportType === 'date'" class="erp-table">
        <thead><tr><th>Date</th><th style="text-align: end">Orders</th><th style="text-align: end">Ordered</th><th style="text-align: end">Received</th><th style="text-align: end">Pending</th><th style="text-align: end">Order Value (PKR)</th></tr></thead>
        <tbody>
          <tr v-if="byDate.length === 0"><td colspan="6" class="table-empty-cell">No purchases yet.</td></tr>
          <tr v-for="r in byDate" :key="r.date">
            <td class="num-cell"><strong>{{ r.date }}</strong></td>
            <td class="num-cell" style="text-align: end">{{ r.count }}</td>
            <td class="num-cell" style="text-align: end">{{ r.ordered }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.received }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.pending }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.amount.toLocaleString('en-US') }}</td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="reportType === 'article'" class="erp-table">
        <thead><tr><th>Article</th><th>Design Name</th><th style="text-align: end">Ordered</th><th style="text-align: end">Received</th><th style="text-align: end">Pending</th></tr></thead>
        <tbody>
          <tr v-if="byArticle.length === 0"><td colspan="5" class="table-empty-cell">No purchases yet.</td></tr>
          <tr v-for="r in byArticle" :key="r.code">
            <td><strong>{{ r.code }}</strong></td>
            <td>{{ r.name }}</td>
            <td class="num-cell" style="text-align: end">{{ r.ordered }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.received }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.pending }} pr</td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="reportType === 'color'" class="erp-table">
        <thead><tr><th>Color</th><th style="text-align: end">Ordered</th><th style="text-align: end">Received</th><th style="text-align: end">Pending</th><th style="text-align: end">Order Value (PKR)</th></tr></thead>
        <tbody>
          <tr v-if="byColor.length === 0"><td colspan="5" class="table-empty-cell">No purchases yet.</td></tr>
          <tr v-for="r in byColor" :key="r.colorName">
            <td>
              <span class="row-color-pill">
                <span class="color-swatch-sm" :style="{ backgroundColor: r.hexCode }"></span>
                {{ r.colorName }}
              </span>
            </td>
            <td class="num-cell" style="text-align: end">{{ r.ordered }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.received }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.pending }} pr</td>
            <td class="num-cell" style="text-align: end">{{ r.amount.toLocaleString('en-US') }}</td>
          </tr>
        </tbody>
      </table>

      <table v-else-if="reportType === 'pending'" class="erp-table">
        <thead><tr><th>Purchase No.</th><th>Factory</th><th>Date</th><th style="text-align: end">Ordered</th><th style="text-align: end">Received</th><th style="text-align: end">Pending</th></tr></thead>
        <tbody>
          <tr v-if="pendingRows.length === 0"><td colspan="6" class="table-empty-cell">No pending deliveries.</td></tr>
          <tr v-for="p in pendingRows" :key="p.id">
            <td><strong>{{ p.purchaseNo }}</strong></td>
            <td>{{ p.factoryName }}</td>
            <td class="num-cell">{{ p.purchaseDate }}</td>
            <td class="num-cell" style="text-align: end">{{ p.totalOrderedPairs }} pr</td>
            <td class="num-cell" style="text-align: end">{{ p.totalReceivedPairs }} pr</td>
            <td class="num-cell" style="text-align: end; color: #b45309"><strong>{{ p.totalPendingPairs }} pr</strong></td>
          </tr>
        </tbody>
      </table>

      <table v-else class="erp-table">
        <thead><tr><th>Batch No.</th><th>Purchase No.</th><th>Factory</th><th>Date</th><th>Location</th><th style="text-align: end">Received Pairs</th><th>Stock Tx #</th></tr></thead>
        <tbody>
          <tr v-if="purchaseStore.batches.length === 0"><td colspan="7" class="table-empty-cell">No inward batches posted yet.</td></tr>
          <tr v-for="b in purchaseStore.batches" :key="b.id">
            <td><strong>{{ b.batchNo }}</strong></td>
            <td>{{ b.purchaseNo }}</td>
            <td>{{ b.factoryName }}</td>
            <td class="num-cell">{{ b.receivingDate }}</td>
            <td>{{ b.locationName }}</td>
            <td class="num-cell" style="text-align: end"><strong>{{ b.totalReceivedPairs }} pr</strong></td>
            <td class="num-cell">#{{ b.stockTransactionId }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
