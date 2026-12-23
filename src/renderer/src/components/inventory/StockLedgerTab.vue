<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { CheckCircle2, RefreshCw, Search } from 'lucide-vue-next'
import { useStockStore } from '../../stores/stockStore'
import type { MovementType } from '@shared/inventory'

const stockStore = useStockStore()

onMounted(async () => {
  await stockStore.loadLedger()
  await stockStore.runReconciliation()
})

watch(
  () => [
    stockStore.filters.movementType,
    stockStore.filters.locationId,
    stockStore.filters.dateFrom,
    stockStore.filters.dateTo
  ],
  () => void stockStore.loadLedger()
)

let timer: number | undefined
watch(
  () => stockStore.filters.search,
  () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void stockStore.loadLedger(), 180)
  }
)

function formatMovement(type: MovementType): string {
  switch (type) {
    case 'opening_stock':
      return 'Opening Stock'
    case 'adjustment_increase':
      return 'Adj. Increase'
    case 'adjustment_decrease':
      return 'Adj. Decrease'
    case 'transfer_shop_to_warehouse':
      return 'Shop → Warehouse'
    case 'transfer_warehouse_to_shop':
      return 'Warehouse → Shop'
    case 'factory_purchase_inward':
      return 'Purchase Inward'
    case 'factory_purchase_inward_reversal':
      return 'Inward Reversal'
    case 'damaged_stock_loss':
      return 'Damaged / Wasted Loss'
    case 'damaged_stock_reversal':
      return 'Damage Reversal'
    case 'sales_invoice_outward':
      return 'Sales Invoice Outward'
    case 'sales_invoice_reversal':
      return 'Sales Invoice Reversal'
  }
}

function movementBadgeClass(type: MovementType): string {
  if (type === 'opening_stock') return 'status-transit'
  if (type === 'factory_purchase_inward') return 'status-transit'
  if (type === 'damaged_stock_loss') return 'status-pending'
  if (type === 'damaged_stock_reversal') return 'status-ready'
  if (type === 'adjustment_increase') return 'status-ready'
  if (type === 'adjustment_decrease') return 'status-pending'
  return 'status-draft'
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Stock &amp; Inventory Ledger (Immutable Audit Trail)</h2>
        <div style="font-size: 11px; color: #64748b">
          Screen 04 — Posted ledger lines are permanent and auditable. Never deleted or silently modified.
        </div>
      </div>

      <div style="display: flex; align-items: center; gap: 8px">
        <span
          v-if="stockStore.reconciliation"
          class="status-pill-shell"
          :style="!stockStore.reconciliation.isBalanced ? { background: '#fef2f2', color: '#991b1b', borderColor: '#fecaca' } : undefined"
        >
          <CheckCircle2 :size="12" />
          {{
            stockStore.reconciliation.isBalanced
              ? `Reconciled (${stockStore.reconciliation.checkedRows} keys)`
              : `${stockStore.reconciliation.discrepancies.length} Discrepancy`
          }}
        </span>
        <button type="button" class="btn-secondary" @click="stockStore.loadLedger(); stockStore.runReconciliation()">
          <RefreshCw :size="13" /> Refresh
        </button>
      </div>
    </div>

    <div class="catalog-toolbar">
      <div class="catalog-search-wrap">
        <Search :size="13" class="search-icon" />
        <input
          v-model="stockStore.filters.search"
          type="search"
          class="erp-input"
          style="padding-inline-start: 28px"
          placeholder="Search ref, article, color, reason..."
        />
      </div>

      <select v-model="stockStore.filters.movementType" class="erp-input catalog-filter-select">
        <option value="all">All Movements</option>
        <option value="opening_stock">Opening Stock</option>
        <option value="factory_purchase_inward">Purchase Inward</option>
        <option value="adjustment_increase">Adj. Increase</option>
        <option value="adjustment_decrease">Adj. Decrease</option>
        <option value="damaged_stock_loss">Damaged / Wasted Loss</option>
        <option value="damaged_stock_reversal">Damage Reversal</option>
        <option value="transfer_shop_to_warehouse">Shop → Warehouse</option>
        <option value="transfer_warehouse_to_shop">Warehouse → Shop</option>
      </select>

      <select v-model="stockStore.filters.locationId" class="erp-input catalog-filter-select">
        <option :value="0">All Locations</option>
        <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">
          {{ loc.name }}
        </option>
      </select>

      <input v-model="stockStore.filters.dateFrom" type="date" class="erp-input catalog-filter-select" title="From date" />
      <input v-model="stockStore.filters.dateTo" type="date" class="erp-input catalog-filter-select" title="To date" />
    </div>

    <div class="table-scroll">
      <table class="erp-table">
        <thead>
          <tr>
            <th>Reference</th>
            <th>Date</th>
            <th>Movement</th>
            <th>Article</th>
            <th>Color</th>
            <th>Location</th>
            <th style="text-align: center">Size</th>
            <th style="text-align: end">Change</th>
            <th style="text-align: end">Running Bal</th>
            <th>User</th>
            <th>Reason / Notes</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="stockStore.loading">
            <td colspan="11" class="table-empty-cell">Loading ledger...</td>
          </tr>
          <tr v-else-if="stockStore.ledger.length === 0">
            <td colspan="11" class="table-empty-cell">No stock movements posted yet.</td>
          </tr>
          <tr v-for="entry in stockStore.ledger" :key="entry.lineId">
            <td class="num-cell"><strong>{{ entry.referenceNo }}</strong></td>
            <td class="num-cell">{{ entry.transactionDate }}</td>
            <td>
              <span class="status-badge" :class="movementBadgeClass(entry.movementType)">
                {{ formatMovement(entry.movementType) }}
              </span>
            </td>
            <td class="num-cell">{{ entry.articleCode }}</td>
            <td>
              <span class="row-color-pill">
                <span class="color-swatch-sm" :style="{ backgroundColor: entry.hexCode }"></span>
                {{ entry.colorName }}
              </span>
            </td>
            <td>{{ entry.locationName }}</td>
            <td class="num-cell" style="text-align: center">{{ entry.size }}</td>
            <td
              class="num-cell"
              style="text-align: end; font-weight: 700"
              :style="{ color: entry.deltaPairs > 0 ? '#15803d' : '#dc2626' }"
            >
              {{ entry.deltaPairs > 0 ? `+${entry.deltaPairs}` : entry.deltaPairs }}
            </td>
            <td class="num-cell" style="text-align: end"><strong>{{ entry.runningBalance }}</strong></td>
            <td style="font-size: 10px">{{ entry.userName }}</td>
            <td style="font-size: 10px; max-width: 190px">
              {{ entry.reason }}<span v-if="entry.notes"> — {{ entry.notes }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
