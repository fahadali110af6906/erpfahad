<script setup lang="ts">
import { Minus, Square, Copy, X } from 'lucide-vue-next'
import { useAppStore } from '../stores/appStore'

const store = useAppStore()

async function handleMinimize(): Promise<void> {
  if (window.afErp) {
    await window.afErp.minimizeWindow()
  }
}

async function handleToggleMaximize(): Promise<void> {
  if (window.afErp) {
    const maximized = await window.afErp.toggleMaximizeWindow()
    store.setMaximized(maximized)
  }
}

async function handleClose(): Promise<void> {
  if (window.afErp) {
    await window.afErp.closeWindow()
  }
}
</script>

<template>
  <header class="titlebar" @dblclick="handleToggleMaximize">
    <div class="titlebar-left">
      <span class="titlebar-app-dot" aria-hidden="true">AF</span>
      <span class="titlebar-text">
        AF Shoes ERP v6.0 - Enterprise Desktop Software [Wholesale Ladies Footwear Management System] | Lahore Main Wholesale Hub
      </span>
    </div>

    <div class="titlebar-controls">
      <button
        type="button"
        class="win-btn"
        title="Minimize"
        aria-label="Minimize window"
        @click="handleMinimize"
      >
        <Minus :size="14" />
      </button>
      <button
        type="button"
        class="win-btn"
        :title="store.isMaximized ? 'Restore' : 'Maximize'"
        :aria-label="store.isMaximized ? 'Restore window' : 'Maximize window'"
        @click="handleToggleMaximize"
      >
        <Copy v-if="store.isMaximized" :size="11" />
        <Square v-else :size="11" />
      </button>
      <button
        type="button"
        class="win-btn close"
        title="Close"
        aria-label="Close window"
        @click="handleClose"
      >
        <X :size="14" />
      </button>
    </div>
  </header>
</template>
