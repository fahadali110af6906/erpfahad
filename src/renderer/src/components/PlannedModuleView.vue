<script setup lang="ts">
import type { Component } from 'vue'
import {
  Home,
  Sparkles,
  Boxes,
  ShoppingCart,
  ContactRound,
  Factory,
  Truck,
  FileText,
  Wallet,
  BarChart3,
  Users,
  Settings,
  ArrowLeft
} from 'lucide-vue-next'
import { useAppStore } from '../stores/appStore'

const store = useAppStore()

const iconMap: Record<string, Component> = {
  Home,
  Sparkles,
  Boxes,
  ShoppingCart,
  ContactRound,
  Factory,
  Truck,
  FileText,
  Wallet,
  BarChart3,
  Users,
  Settings
}
</script>

<template>
  <section class="planned-view" aria-label="Planned module placeholder">
    <div class="planned-header">
      <div
        class="planned-icon-box"
        :style="{
          background: `linear-gradient(180deg, ${store.activeModule.gradientStart} 0%, ${store.activeModule.gradientEnd} 100%)`
        }"
      >
        <component :is="iconMap[store.activeModule.iconName]" :size="26" />
      </div>
      <div>
        <span class="planned-badge">Planned for a future phase</span>
        <h2 style="margin: 0; font-size: 20px; color: #111827">
          {{ store.activeModule.title }}
        </h2>
        <div style="font-size: 12px; color: #64748b; margin-top: 2px">
          Reference Mapping: {{ store.activeModule.mappedScreen }}
        </div>
      </div>
    </div>

    <p style="font-size: 13px; color: #334155; line-height: 1.6; margin: 0 0 8px">
      {{ store.activeModule.phaseNote }}
    </p>

    <ul class="planned-rules-list">
      <li>10 of 12 ERP ribbon modules are active; this module is reserved for a future phase.</li>
      <li>No fake CRUD, invoices, payments, stock movements, or accounting ledgers are created.</li>
      <li>Locked business rules (6-pair / 12-pair complete packets, sizes 36–41, separate customer &amp; factory ledgers, owner invoice approval gate) will be enforced when this module is implemented.</li>
    </ul>

    <button
      type="button"
      class="btn-back-dashboard"
      @click="store.navigateTo('dashboard')"
    >
      <ArrowLeft :size="14" style="vertical-align: -2px; margin-inline-end: 4px" />
      Back to Dashboard (Screen 01)
    </button>
  </section>
</template>
