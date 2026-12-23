<script setup lang="ts">
import { usePurchaseStore, type PurchaseSubTab } from '../../stores/purchaseStore'
import FactoryMasterTab from './FactoryMasterTab.vue'
import GoodsInwardTab from './GoodsInwardTab.vue'
import PurchaseEntryTab from './PurchaseEntryTab.vue'
import PurchaseHistoryTab from './PurchaseHistoryTab.vue'
import PurchaseReportsTab from './PurchaseReportsTab.vue'
import FactoryLedgerTab from '../factoryLedger/FactoryLedgerTab.vue'
import RawMaterialsTab from './RawMaterialsTab.vue'
import ProductionTab from './ProductionTab.vue'

const purchaseStore = usePurchaseStore()

const TABS: Array<{ id: PurchaseSubTab; label: string; color: string }> = [
  { id: 'history', label: 'Purchase History & Batches', color: '#DF6941' },
  { id: 'new-purchase', label: 'New Purchase', color: '#3A6CDD' },
  { id: 'inward', label: 'Goods Inward', color: '#20A168' },
  { id: 'factories', label: 'Factory Master', color: '#8651BB' },
  { id: 'reports', label: 'Purchase Reports', color: '#28A4B0' },
  { id: 'ledger', label: 'Factory Ledger', color: '#54BE8E' },
  { id: 'raw-materials', label: 'Raw Materials', color: '#0F766E' },
  { id: 'production', label: 'Production', color: '#7C3AED' }
]
</script>

<template>
  <div class="inventory-hub">
    <nav class="subtab-strip" aria-label="Factory Purchase sections">
      <button
        v-for="tab in TABS"
        :key="tab.id"
        type="button"
        class="subtab-pill"
        :class="{ active: purchaseStore.activeTab === tab.id }"
        :style="
          purchaseStore.activeTab === tab.id
            ? { backgroundColor: tab.color, borderColor: tab.color, color: '#ffffff' }
            : undefined
        "
        @click="purchaseStore.activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </nav>

    <PurchaseHistoryTab v-if="purchaseStore.activeTab === 'history'" />
    <PurchaseEntryTab v-else-if="purchaseStore.activeTab === 'new-purchase'" />
    <GoodsInwardTab v-else-if="purchaseStore.activeTab === 'inward'" />
    <FactoryMasterTab v-else-if="purchaseStore.activeTab === 'factories'" />
    <PurchaseReportsTab v-else-if="purchaseStore.activeTab === 'reports'" />
    <FactoryLedgerTab v-else-if="purchaseStore.activeTab === 'ledger'" />
    <RawMaterialsTab v-else-if="purchaseStore.activeTab === 'raw-materials'" />
    <ProductionTab v-else-if="purchaseStore.activeTab === 'production'" />
  </div>
</template>
