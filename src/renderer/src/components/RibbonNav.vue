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
import { RIBBON_TILES } from '../data/demoData'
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
  <nav class="ribbon-bar" aria-label="Primary module ribbon">
    <button
      v-for="tile in RIBBON_TILES"
      :key="tile.id"
      type="button"
      class="ribbon-tile"
      :class="{ active: store.activeModuleId === tile.id }"
      :style="{
        background: `linear-gradient(180deg, ${tile.gradientStart} 0%, ${tile.gradientEnd} 100%)`
      }"
      :title="`${tile.title} — ${tile.mappedScreen}`"
      :aria-current="store.activeModuleId === tile.id ? 'page' : undefined"
      @click="store.navigateTo(tile.id)"
    >
      <span class="ribbon-icon" aria-hidden="true">
        <component :is="iconMap[tile.iconName]" :size="20" :stroke-width="2.1" />
      </span>
      <span class="ribbon-title">{{ tile.title }}</span>
      <span class="ribbon-subtitle">{{ tile.subtitle }}</span>
    </button>
  </nav>
</template>
