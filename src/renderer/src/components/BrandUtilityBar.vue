<script setup lang="ts">
import {
  Plus,
  Search,
  Clock,
  Bell,
  UserRound,
  Truck,
  Banknote,
  Languages,
  Lock,
  LogOut
} from 'lucide-vue-next'
import afLogo from '../assets/af-logo.png'
import { GODOWN_OPTIONS } from '../data/demoData'
import { useAppStore } from '../stores/appStore'
import { useAuthStore } from '../stores/authStore'

const store = useAppStore()
const authStore = useAuthStore()

const formattedDate = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
}).format(new Date())

function onQuickAction(label: string, target: Parameters<typeof store.navigateTo>[0]): void {
  store.navigateTo(target)
  store.showNotice(`${label}: Planned for a future phase (no records created).`)
}
</script>

<template>
  <section class="brand-utility-bar" aria-label="Brand and quick actions">
    <div class="brand-block">
      <img :src="afLogo" alt="AF Shoes Logo" class="brand-logo-img" />
      <div class="brand-wordmark">
        <span class="brand-name">AF SHOES</span>
        <span class="brand-sub">WHOLESALE LADIES FOOTWEAR ERP</span>
      </div>
    </div>

    <div class="utility-center">
      <div class="quick-actions-row">
        <button
          type="button"
          class="qa-btn"
          style="background: #eb4c72"
          @click="onQuickAction('New Wholesale Order', 'wholesale-bookings')"
        >
          <Plus :size="13" />
          New Wholesale Order
        </button>
        <button
          type="button"
          class="qa-btn"
          style="background: #28a4b0"
          @click="onQuickAction('Add Carton Stock', 'stock-inventory')"
        >
          <Plus :size="13" />
          Add Carton Stock
        </button>
        <button
          type="button"
          class="qa-btn"
          style="background: #20a168"
          @click="onQuickAction('Receive Payment', 'cash-bank')"
        >
          <Banknote :size="13" />
          Receive Payment
        </button>
        <button
          type="button"
          class="qa-btn"
          style="background: #3a6cdd"
          @click="onQuickAction('Issue Bilty / Cargo', 'cargo-bilty')"
        >
          <Truck :size="13" />
          Issue Bilty / Cargo
        </button>
      </div>

      <div class="search-wrap">
        <Search :size="14" class="search-icon" />
        <input
          v-model="store.searchQuery"
          type="search"
          class="search-input"
          placeholder="Search demo articles, orders, dealers, cargo bilty..."
          aria-label="Search demo dashboard orders"
        />
      </div>
    </div>

    <div class="utility-right">
      <div class="utility-right-row">
        <select
          v-model="store.selectedGodown"
          class="godown-select"
          aria-label="Select godown location"
        >
          <option v-for="loc in GODOWN_OPTIONS" :key="loc" :value="loc">
            {{ loc }}
          </option>
        </select>

        <span class="pill-meta">
          <Clock :size="12" />
          {{ formattedDate }}
        </span>
      </div>

      <div class="utility-right-row">
        <button
          type="button"
          class="pill-btn"
          :title="store.direction === 'ltr' ? 'Preview Urdu RTL layout direction' : 'Switch back to English LTR'"
          @click="store.toggleDirection()"
        >
          <Languages :size="13" />
          {{ store.direction === 'ltr' ? 'LTR' : 'RTL' }}
        </button>

        <button
          type="button"
          class="notif-btn"
          title="Demo notifications (placeholder)"
          aria-label="Notifications"
          @click="store.showNotice('2 synthetic draft invoices are awaiting owner approval in Demo Mode.')"
        >
          <Bell :size="13" />
          <span class="notif-badge">2</span>
        </button>

        <span class="pill-meta">
          <UserRound :size="12" />
          {{ authStore.session?.displayName ?? 'User' }}
          ({{ authStore.session?.role === 'owner' ? 'Owner' : 'Salesman' }})
        </span>

        <button
          type="button"
          class="pill-btn"
          title="Lock session"
          aria-label="Lock session"
          @click="authStore.lock()"
        >
          <Lock :size="12" />
          Lock
        </button>

        <button
          type="button"
          class="pill-btn"
          title="Sign out"
          aria-label="Sign out"
          @click="authStore.logout()"
        >
          <LogOut :size="12" />
          Logout
        </button>
      </div>
    </div>
  </section>
</template>
