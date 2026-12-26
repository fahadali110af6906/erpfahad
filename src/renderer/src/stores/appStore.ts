import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  GODOWN_OPTIONS,
  RIBBON_TILES,
  type BookingFilterId,
  type RibbonModuleId
} from '../data/demoData'

export const useAppStore = defineStore('app', () => {
  const activeModuleId = ref<RibbonModuleId>('dashboard')
  const pendingSettingsTab = ref<string | null>(null)
  const pendingBookingsTab = ref<string | null>(null)
  const direction = ref<'ltr' | 'rtl'>('ltr')
  const selectedGodown = ref<string>(GODOWN_OPTIONS[0])
  const searchQuery = ref<string>('')
  const activeBookingFilter = ref<BookingFilterId>('all')
  const noticeMessage = ref<string | null>(null)
  const aboutDialogOpen = ref<boolean>(false)
  const isMaximized = ref<boolean>(false)

  const activeModule = computed(() => {
    return RIBBON_TILES.find((t) => t.id === activeModuleId.value) ?? RIBBON_TILES[0]
  })

  function navigateTo(moduleId: RibbonModuleId, subTab?: string): void {
    activeModuleId.value = moduleId
    pendingSettingsTab.value = moduleId === 'system-settings' ? (subTab ?? null) : null
    pendingBookingsTab.value = moduleId === 'wholesale-bookings' ? (subTab ?? null) : null
  }

  function consumePendingSettingsTab(): string | null {
    const tab = pendingSettingsTab.value
    pendingSettingsTab.value = null
    return tab
  }

  function consumePendingBookingsTab(): string | null {
    const tab = pendingBookingsTab.value
    pendingBookingsTab.value = null
    return tab
  }

  function toggleDirection(): void {
    direction.value = direction.value === 'ltr' ? 'rtl' : 'ltr'
    document.documentElement.setAttribute('dir', direction.value)
    document.documentElement.setAttribute('lang', direction.value === 'rtl' ? 'ur' : 'en')
    showNotice(
      direction.value === 'rtl'
        ? 'Urdu RTL layout direction preview enabled (full Urdu translations planned for a future phase).'
        : 'English LTR layout direction restored.'
    )
  }

  function showNotice(message: string): void {
    noticeMessage.value = message
    window.setTimeout(() => {
      if (noticeMessage.value === message) {
        noticeMessage.value = null
      }
    }, 3600)
  }

  function setMaximized(value: boolean): void {
    isMaximized.value = value
  }

  return {
    activeModuleId,
    activeModule,
    pendingSettingsTab,
    pendingBookingsTab,
    direction,
    selectedGodown,
    searchQuery,
    activeBookingFilter,
    noticeMessage,
    aboutDialogOpen,
    isMaximized,
    navigateTo,
    consumePendingSettingsTab,
    consumePendingBookingsTab,
    toggleDirection,
    showNotice,
    setMaximized
  }
})
