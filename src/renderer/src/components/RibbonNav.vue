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
  Settings
} from 'lucide-vue-next'
import { RIBBON_TILES, type RibbonTileDef } from '../config/appConfig'
import { t } from '../i18n/translations'
import { useAppStore } from '../stores/appStore'
import { useAuthStore } from '../stores/authStore'

const store = useAppStore()
const authStore = useAuthStore()

function onTileClick(tile: RibbonTileDef): void {
  if (!authStore.canAccessModule(tile.id)) {
    store.showNotice(`Access Restricted: "${tile.title}" requires Owner permission.`)
    return
  }
  store.navigateTo(tile.id)
}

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
  <nav class="ribbon-bar" aria-label="Primary module ribbon">
    <button
      v-for="tile in RIBBON_TILES"
      :key="tile.id"
      type="button"
      class="ribbon-tile"
      :class="{ active: store.activeModuleId === tile.id }"
      :style="{
        background: `linear-gradient(180deg, ${tile.gradientStart} 0%, ${tile.gradientEnd} 100%)`,
        opacity: authStore.canAccessModule(tile.id) ? 1 : 0.6
      }"
      :title="authStore.canAccessModule(tile.id) ? `${tile.title} — ${tile.mappedScreen}` : `${tile.title} — Requires Owner permission`"
      :aria-current="store.activeModuleId === tile.id ? 'page' : undefined"
      @click="onTileClick(tile)"
    >
      <span class="ribbon-icon" aria-hidden="true">
        <component :is="iconMap[tile.iconName]" :size="20" :stroke-width="2.1" />
      </span>
      <span class="ribbon-title">{{ t(tile.title, store.direction) }}</span>
      <span class="ribbon-subtitle">{{ t(tile.subtitle, store.direction) }}</span>
    </button>
  </nav>
</template>
