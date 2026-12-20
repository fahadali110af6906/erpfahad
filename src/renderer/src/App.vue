<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import TitleBar from './components/TitleBar.vue'
import MenuBar from './components/MenuBar.vue'
import RibbonNav from './components/RibbonNav.vue'
import BrandUtilityBar from './components/BrandUtilityBar.vue'
import DashboardView from './components/DashboardView.vue'
import PlannedModuleView from './components/PlannedModuleView.vue'
import StockInventoryHub from './components/inventory/StockInventoryHub.vue'
import SizeMatrixView from './components/inventory/SizeMatrixView.vue'
import FactoryPurchaseHub from './components/purchase/FactoryPurchaseHub.vue'
import StatusBar from './components/StatusBar.vue'
import { useAppStore } from './stores/appStore'
import { useCatalogStore } from './stores/catalogStore'
import type { AppInfo } from '../../preload/index.d'

const store = useAppStore()
const catalogStore = useCatalogStore()
const appInfo = ref<AppInfo | null>(null)
let cleanupMaximize: (() => void) | undefined

onMounted(async () => {
  if (window.afErp) {
    store.setMaximized(await window.afErp.isMaximized())
    cleanupMaximize = window.afErp.onMaximizeChange((max) => {
      store.setMaximized(max)
    })
    appInfo.value = await window.afErp.getAppInfo()
    await catalogStore.refreshStats()
  }
})

onBeforeUnmount(() => {
  cleanupMaximize?.()
})
</script>

<template>
  <div class="erp-shell" :dir="store.direction">
    <TitleBar />
    <MenuBar />
    <RibbonNav />
    <BrandUtilityBar />

    <main class="workspace">
      <DashboardView v-if="store.activeModuleId === 'dashboard'" />
      <StockInventoryHub v-else-if="store.activeModuleId === 'stock-inventory'" />
      <SizeMatrixView v-else-if="store.activeModuleId === 'carton-matrix'" />
      <FactoryPurchaseHub v-else-if="store.activeModuleId === 'factory-purchase'" />
      <PlannedModuleView v-else />
    </main>

    <StatusBar />

    <div v-if="store.noticeMessage" class="notice-toast" role="status">
      {{ store.noticeMessage }}
    </div>

    <div
      v-if="store.aboutDialogOpen"
      class="modal-backdrop"
      @click.self="store.aboutDialogOpen = false"
    >
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="about-title">
        <h3 id="about-title">About AF Shoes ERP v6.0</h3>
        <p>
          <strong>Phase 03 — Windows Desktop Application Shell</strong><br />
          Approved UI Reference: <code>Gemini_Generated_Image_00f3d48071cf184b.jpeg</code>
        </p>
        <p v-if="appInfo">
          Shell Version: {{ appInfo.version }}<br />
          Electron: {{ appInfo.electronVersion }} &nbsp;|&nbsp;
          Chrome: {{ appInfo.chromeVersion }} &nbsp;|&nbsp;
          Node: {{ appInfo.nodeVersion }}
        </p>
        <p style="font-size: 11px; color: #64748b">
          This build uses synthetic demo data only. Database, accounting, inventory transactions,
          and remote portals are reserved for future phases.
        </p>
        <div style="text-align: end; margin-top: 12px">
          <button
            type="button"
            class="btn-back-dashboard"
            @click="store.aboutDialogOpen = false"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
