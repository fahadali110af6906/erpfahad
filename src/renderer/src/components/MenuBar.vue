<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { TOP_MENU_GROUPS, type MenuItemDef } from '../config/appConfig'
import { useAppStore } from '../stores/appStore'
import { t } from '../i18n/translations'
import { useAuthStore } from '../stores/authStore'

const store = useAppStore()
const authStore = useAuthStore()
const openMenuId = ref<string | null>(null)
const menuRoot = ref<HTMLElement | null>(null)

function toggleMenu(id: string): void {
  openMenuId.value = openMenuId.value === id ? null : id
}

function handleHover(id: string): void {
  if (openMenuId.value !== null) {
    openMenuId.value = id
  }
}

async function triggerItem(item: MenuItemDef): Promise<void> {
  openMenuId.value = null
  if (item.action === 'navigate' && item.targetModule) {
    if (item.targetModule === 'system-settings' && item.targetSubTab === 'backup' && !authStore.isOwner) {
      store.showNotice('Access Restricted: Backup & Restore requires Owner permission.')
      return
    }
    if (item.targetModule === 'system-settings' && item.targetSubTab === 'print' && !authStore.isOwner) {
      store.showNotice('Access Restricted: Print Setup requires Owner permission.')
      return
    }
    store.navigateTo(item.targetModule, item.targetSubTab)
  } else if (item.action === 'toggle-rtl') {
    store.toggleDirection()
  } else if (item.action === 'about') {
    store.aboutDialogOpen = true
  } else if (item.action === 'minimize') {
    await window.afErp?.minimizeWindow()
  } else if (item.action === 'maximize') {
    const maximized = await window.afErp?.toggleMaximizeWindow()
    if (typeof maximized === 'boolean') store.setMaximized(maximized)
  }
}

function handleOutsideClick(event: MouseEvent): void {
  if (menuRoot.value && !menuRoot.value.contains(event.target as Node)) {
    openMenuId.value = null
  }
}

onMounted(() => {
  document.addEventListener('mousedown', handleOutsideClick)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', handleOutsideClick)
})
</script>

<template>
  <nav ref="menuRoot" class="menubar" aria-label="Application menu bar">
    <div v-for="group in TOP_MENU_GROUPS" :key="group.id" class="menu-group">
      <button
        type="button"
        class="menu-trigger"
        :class="{ open: openMenuId === group.id }"
        @click="toggleMenu(group.id)"
        @mouseenter="handleHover(group.id)"
      >
        {{ t(group.label, store.direction) }}
      </button>

      <div v-if="openMenuId === group.id" class="menu-dropdown" role="menu">
        <button
          v-for="item in group.items"
          :key="item.label"
          type="button"
          class="menu-item"
          role="menuitem"
          :disabled="item.action === 'disabled'"
          :title="item.disabledReason"
          @click="triggerItem(item)"
        >
          <span>{{ t(item.label, store.direction) }}</span>
        </button>
      </div>
    </div>
  </nav>
</template>
