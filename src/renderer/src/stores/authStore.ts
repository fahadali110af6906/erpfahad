import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  ChangeOwnPasswordInput,
  LoginCredentialsInput,
  OwnerBootstrapInput,
  PermissionKey,
  PublicSessionDto,
  RecoverOwnerInput
} from '../../../shared/auth'
import type { RibbonModuleId } from '../config/appConfig'

export const useAuthStore = defineStore('auth', () => {
  const initialized = ref(false)
  const initError = ref<string | null>(null)
  const needsOwnerSetup = ref(false)
  const session = ref<PublicSessionDto | null>(null)
  const lastAuthError = ref<string | null>(null)
  const lastAuthErrorCode = ref<string | null>(null)
  const busy = ref(false)

  let cleanupLockedListener: (() => void) | null = null
  let lastHeartbeatSentMs = 0
  let heartbeatInFlight = false

  const isAuthenticated = computed(() => session.value !== null)
  const isOwner = computed(() => session.value?.role === 'owner')
  const isSalesman = computed(() => session.value?.role === 'salesman')
  const isLocked = computed(() => Boolean(session.value?.locked))
  const mustChangePassword = computed(() => Boolean(session.value?.mustChangePassword))

  function clearError(): void {
    lastAuthError.value = null
    lastAuthErrorCode.value = null
  }

  function hasPermission(key: PermissionKey): boolean {
    if (!session.value) return false
    if (session.value.role === 'owner') return true
    return session.value.permissions.includes(key)
  }

  function canAccessModule(moduleId: RibbonModuleId): boolean {
    if (!session.value) return false
    if (session.value.role === 'owner') return true
    switch (moduleId) {
      case 'dashboard':
        return hasPermission('dashboard.view')
      case 'stock-inventory':
        return hasPermission('catalog.view') || hasPermission('stock.view')
      case 'carton-matrix':
        return hasPermission('stock.view')
      case 'factory-purchase':
        return hasPermission('factory.view') || hasPermission('purchase.view')
      case 'dealers-retailers':
        return hasPermission('customer.view') || hasPermission('customer_ledger.view')
      case 'invoices-billing':
        return (
          hasPermission('sales.invoice.view') ||
          hasPermission('sales.invoice.draft.create') ||
          hasPermission('sales.invoice.approve')
        )
      case 'cash-bank':
        return isOwner.value || hasPermission('cash_bank.view')
      case 'cargo-bilty':
        return isOwner.value || hasPermission('delivery.view')
      case 'reports-bi':
      case 'staff-payroll':
        return isOwner.value
      case 'system-settings':
        return true // Salesman always has access to My Password tab
      default:
        return false
    }
  }

  async function initialize(): Promise<void> {
    clearError()
    initError.value = null
    if (!window.afErp?.auth) {
      session.value = null
      needsOwnerSetup.value = false
      initError.value = 'Desktop authentication bridge is unavailable.'
      initialized.value = true
      return
    }

    if (!cleanupLockedListener) {
      cleanupLockedListener = window.afErp.auth.onLocked(() => {
        if (session.value) {
          session.value = { ...session.value, locked: true }
        }
      })
    }

    try {
      const [bootRes, meRes] = await Promise.all([
        window.afErp.auth.getBootstrapStatus(),
        window.afErp.auth.me()
      ])

      if (!bootRes.ok || !bootRes.data || !meRes.ok) {
        session.value = null
        initError.value = 'Unable to verify authentication state. Please retry.'
        return
      }

      needsOwnerSetup.value = bootRes.data.needsOwnerSetup
      session.value = meRes.data ?? null
    } catch {
      session.value = null
      initError.value = 'Unable to verify authentication state. Please retry.'
    } finally {
      initialized.value = true
    }
  }

  async function refreshSession(): Promise<void> {
    if (!window.afErp?.auth) {
      session.value = null
      return
    }
    try {
      const meRes = await window.afErp.auth.me()
      if (!meRes.ok) {
        session.value = null
        return
      }
      session.value = meRes.data ?? null
    } catch {
      session.value = null
    }
  }

  async function setupOwner(
    input: OwnerBootstrapInput
  ): Promise<{ ok: true; recoveryCode: string } | { ok: false; error: string }> {
    if (!window.afErp?.auth) return { ok: false, error: 'Desktop bridge unavailable.' }
    busy.value = true
    clearError()
    try {
      const res = await window.afErp.auth.setupOwner(input)
      if (!res.ok || !res.data) {
        const msg = res.error ?? 'Owner setup failed.'
        lastAuthError.value = msg
        return { ok: false, error: msg }
      }
      needsOwnerSetup.value = false
      return { ok: true, recoveryCode: res.data.recoveryCode }
    } finally {
      busy.value = false
    }
  }

  async function login(input: LoginCredentialsInput): Promise<boolean> {
    if (!window.afErp?.auth) {
      lastAuthError.value = 'Desktop bridge unavailable.'
      return false
    }
    busy.value = true
    clearError()
    try {
      const res = await window.afErp.auth.login(input)
      if (!res.ok || !res.data) {
        lastAuthError.value = res.error ?? 'Invalid username or password. Please try again.'
        lastAuthErrorCode.value = (res as { code?: string }).code ?? null
        return false
      }
      session.value = res.data
      needsOwnerSetup.value = false
      return true
    } finally {
      busy.value = false
    }
  }

  async function logout(): Promise<void> {
    clearError()
    try {
      if (window.afErp?.auth) {
        await window.afErp.auth.logout()
      }
    } finally {
      session.value = null
      if (window.afErp?.auth) {
        const bootRes = await window.afErp.auth.getBootstrapStatus()
        if (bootRes.ok && bootRes.data) needsOwnerSetup.value = bootRes.data.needsOwnerSetup
      }
    }
  }

  async function lock(): Promise<void> {
    if (!window.afErp?.auth || !session.value) return
    const res = await window.afErp.auth.lock()
    if (res.ok && res.data) {
      session.value = res.data
    }
  }

  async function unlock(password: string): Promise<{ ok: boolean; error?: string }> {
    if (!window.afErp?.auth) return { ok: false, error: 'Desktop bridge unavailable.' }
    busy.value = true
    try {
      const res = await window.afErp.auth.unlock(password)
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error ?? 'Unable to unlock session.' }
      }
      session.value = res.data
      return { ok: true }
    } finally {
      busy.value = false
    }
  }

  async function sendHeartbeat(force = false): Promise<void> {
    if (!window.afErp?.auth || !session.value || session.value.locked) return
    if (heartbeatInFlight) return
    const now = Date.now()
    if (!force && now - lastHeartbeatSentMs < 30_000) return

    lastHeartbeatSentMs = now
    heartbeatInFlight = true
    try {
      const res = await window.afErp.auth.heartbeat()
      if (res.ok) {
        session.value = res.data ?? null
        if (!session.value) {
          lastAuthError.value = 'Your session is no longer active. Please sign in again.'
        }
        return
      }
      // Unsuccessful response -> verify authoritatively via auth:me, fail closed if missing/invalid
      await refreshSession()
      if (!session.value) {
        lastAuthError.value = 'Your session could not be verified. Please sign in again.'
      }
    } catch {
      // Rejected IPC -> fail closed immediately; never keep a stale authenticated session
      session.value = null
      lastAuthError.value = 'Connection lost while verifying session. Please sign in again.'
    } finally {
      heartbeatInFlight = false
    }
  }

  async function changeOwnPassword(
    input: ChangeOwnPasswordInput
  ): Promise<{ ok: boolean; error?: string }> {
    if (!window.afErp?.auth) return { ok: false, error: 'Desktop bridge unavailable.' }
    busy.value = true
    try {
      const res = await window.afErp.auth.changeOwnPassword(input)
      if (!res.ok) {
        return { ok: false, error: res.error }
      }
      await refreshSession()
      return { ok: true }
    } finally {
      busy.value = false
    }
  }

  async function recoverOwner(
    input: RecoverOwnerInput
  ): Promise<{ ok: boolean; error?: string }> {
    if (!window.afErp?.auth) return { ok: false, error: 'Desktop bridge unavailable.' }
    busy.value = true
    try {
      const res = await window.afErp.auth.recoverOwner(input)
      if (!res.ok) {
        return { ok: false, error: res.error }
      }
      return { ok: true }
    } finally {
      busy.value = false
    }
  }

  function dispose(): void {
    cleanupLockedListener?.()
    cleanupLockedListener = null
  }

  return {
    initialized,
    initError,
    needsOwnerSetup,
    session,
    lastAuthError,
    lastAuthErrorCode,
    busy,
    isAuthenticated,
    isOwner,
    isSalesman,
    isLocked,
    mustChangePassword,
    clearError,
    hasPermission,
    canAccessModule,
    initialize,
    refreshSession,
    setupOwner,
    login,
    logout,
    lock,
    unlock,
    sendHeartbeat,
    changeOwnPassword,
    recoverOwner,
    dispose
  }
})
