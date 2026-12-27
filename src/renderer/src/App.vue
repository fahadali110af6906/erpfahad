<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TitleBar from './components/TitleBar.vue'
import MenuBar from './components/MenuBar.vue'
import RibbonNav from './components/RibbonNav.vue'
import BrandUtilityBar from './components/BrandUtilityBar.vue'
import DashboardView from './components/DashboardView.vue'
import PlannedModuleView from './components/PlannedModuleView.vue'
import StockInventoryHub from './components/inventory/StockInventoryHub.vue'
import SizeMatrixView from './components/inventory/SizeMatrixView.vue'
import FactoryPurchaseHub from './components/purchase/FactoryPurchaseHub.vue'
import SystemSettingsHub from './components/settings/SystemSettingsHub.vue'
import CustomersHub from './components/customers/CustomersHub.vue'
import SalesInvoicesHub from './components/sales/SalesInvoicesHub.vue'
import WholesaleBookingsHub from './components/sales/WholesaleBookingsHub.vue'
import StaffPayrollHub from './components/staff/StaffPayrollHub.vue'
import CashBankHub from './components/cashBank/CashBankHub.vue'
import DeliveryHub from './components/delivery/DeliveryHub.vue'
import ReportsHub from './components/reports/ReportsHub.vue'
import AuthGate from './components/auth/AuthGate.vue'
import LockOverlay from './components/auth/LockOverlay.vue'
import StatusBar from './components/StatusBar.vue'
import { useAppStore } from './stores/appStore'
import { useAuthStore } from './stores/authStore'
import { useCatalogStore } from './stores/catalogStore'
import type { AppInfo } from '../../preload/index.d'

const store = useAppStore()
const authStore = useAuthStore()
const catalogStore = useCatalogStore()
const appInfo = ref<AppInfo | null>(null)
let cleanupMaximize: (() => void) | undefined

function onUserActivity(): void {
  authStore.sendHeartbeat()
}

watch(
  () => [authStore.isAuthenticated, authStore.mustChangePassword, authStore.isLocked] as const,
  async ([isAuth, mustChange, locked]) => {
    if (isAuth && !mustChange && !locked && authStore.hasPermission('catalog.view')) {
      await catalogStore.refreshStats()
    }
  }
)

onMounted(async () => {
  if (window.afErp) {
    store.setMaximized(await window.afErp.isMaximized())
    cleanupMaximize = window.afErp.onMaximizeChange((max) => {
      store.setMaximized(max)
    })
    appInfo.value = await window.afErp.getAppInfo()
    await authStore.initialize()
    if (
      authStore.isAuthenticated &&
      !authStore.mustChangePassword &&
      !authStore.isLocked &&
      authStore.hasPermission('catalog.view')
    ) {
      await catalogStore.refreshStats()
    }
  } else {
    authStore.initialized = true
  }
  window.addEventListener('pointerdown', onUserActivity, { passive: true })
  window.addEventListener('keydown', onUserActivity, { passive: true })
})

onBeforeUnmount(() => {
  cleanupMaximize?.()
  authStore.dispose()
  window.removeEventListener('pointerdown', onUserActivity)
  window.removeEventListener('keydown', onUserActivity)
})
</script>

<template>
  <div class="erp-shell" :dir="store.direction">
    <TitleBar />

    <!-- Pre-shell Auth Gate: ERP shell is NOT accessible before authentication -->
    <template v-if="!authStore.isAuthenticated || authStore.mustChangePassword">
      <AuthGate />
      <StatusBar />
    </template>

    <!-- Authenticated ERP Shell (exact 12-tile horizontal ribbon preserved) -->
    <template v-else>
      <MenuBar />
      <RibbonNav />
      <BrandUtilityBar />

      <main class="workspace">
        <DashboardView v-if="store.activeModuleId === 'dashboard'" />
        <StockInventoryHub v-else-if="store.activeModuleId === 'stock-inventory'" />
        <SizeMatrixView v-else-if="store.activeModuleId === 'carton-matrix'" />
        <WholesaleBookingsHub v-else-if="store.activeModuleId === 'wholesale-bookings'" />
        <FactoryPurchaseHub v-else-if="store.activeModuleId === 'factory-purchase'" />
        <CustomersHub v-else-if="store.activeModuleId === 'dealers-retailers'" />
        <SalesInvoicesHub v-else-if="store.activeModuleId === 'invoices-billing'" />
        <CashBankHub v-else-if="store.activeModuleId === 'cash-bank'" />
        <DeliveryHub v-else-if="store.activeModuleId === 'cargo-bilty'" />
        <ReportsHub v-else-if="store.activeModuleId === 'reports-bi'" />
        <StaffPayrollHub v-else-if="store.activeModuleId === 'staff-payroll'" />
        <SystemSettingsHub v-else-if="store.activeModuleId === 'system-settings'" />
        <PlannedModuleView v-else />
      </main>

      <StatusBar />

      <LockOverlay v-if="authStore.isLocked" />
    </template>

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
          <strong>Ladies Shoes Wholesale Desktop ERP</strong><br />
          Approved UI Reference: <code>Gemini_Generated_Image_00f3d48071cf184b.jpeg</code>
        </p>
        <p v-if="appInfo">
          Application Version: {{ appInfo.version }}<br />
          Electron: {{ appInfo.electronVersion }} &nbsp;|&nbsp;
          Chrome: {{ appInfo.chromeVersion }} &nbsp;|&nbsp;
          Node: {{ appInfo.nodeVersion }}
        </p>
        <p style="font-size: 11px; color: #64748b">
          Offline-first SQLite desktop ERP (Schema v16) with Role-Based Access Control, Unified
          Factory &amp; Customer Ledgers, Stock, Sales, Wholesale Bookings, Payments, Claims,
          Repairs, Clearance, Delivery, Staff &amp; Payroll, Print Setup, Reports, and Backup &amp;
          Restore.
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
