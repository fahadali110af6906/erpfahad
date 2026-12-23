<script setup lang="ts">
import { useStockStore, type InventorySubTab } from '../../stores/stockStore'
import ProductCatalogView from '../catalog/ProductCatalogView.vue'
import DamagedStockTab from './DamagedStockTab.vue'
import ClearanceTab from './ClearanceTab.vue'
import OpeningStockTab from './OpeningStockTab.vue'
import StockAdjustmentTab from './StockAdjustmentTab.vue'
import StockLedgerTab from './StockLedgerTab.vue'
import StockOverviewTab from './StockOverviewTab.vue'
import StockReportsTab from './StockReportsTab.vue'
import StockTransferTab from './StockTransferTab.vue'

const stockStore = useStockStore()

const TABS: Array<{ id: InventorySubTab; label: string; color: string }> = [
  { id: 'overview', label: 'Stock Overview', color: '#E88B33' },
  { id: 'catalog', label: 'Products & Catalog', color: '#3A6CDD' },
  { id: 'opening', label: 'Opening Stock', color: '#20A168' },
  { id: 'ledger', label: 'Stock Ledger', color: '#8651BB' },
  { id: 'adjustment', label: 'Stock Adjustment', color: '#E07F2B' },
  { id: 'damaged', label: 'Damaged / Wasted Stock', color: '#DC2626' },
  { id: 'clearance', label: 'Clearance Sales', color: '#D97706' },
  { id: 'transfer', label: 'Shop / Warehouse Transfer', color: '#28A4B0' },
  { id: 'reports', label: 'Stock Reports', color: '#4771D5' }
]
</script>

<template>
  <div class="inventory-hub">
    <nav class="subtab-strip" aria-label="Stock and Inventory sections">
      <button
        v-for="tab in TABS"
        :key="tab.id"
        type="button"
        class="subtab-pill"
        :class="{ active: stockStore.activeTab === tab.id }"
        :style="
          stockStore.activeTab === tab.id
            ? { backgroundColor: tab.color, borderColor: tab.color, color: '#ffffff' }
            : undefined
        "
        @click="stockStore.activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </nav>

    <StockOverviewTab v-if="stockStore.activeTab === 'overview'" />
    <ProductCatalogView v-else-if="stockStore.activeTab === 'catalog'" />
    <OpeningStockTab v-else-if="stockStore.activeTab === 'opening'" />
    <StockLedgerTab v-else-if="stockStore.activeTab === 'ledger'" />
    <StockAdjustmentTab v-else-if="stockStore.activeTab === 'adjustment'" />
    <DamagedStockTab v-else-if="stockStore.activeTab === 'damaged'" />
    <ClearanceTab v-else-if="stockStore.activeTab === 'clearance'" />
    <StockTransferTab v-else-if="stockStore.activeTab === 'transfer'" />
    <StockReportsTab v-else-if="stockStore.activeTab === 'reports'" />
  </div>
</template>
