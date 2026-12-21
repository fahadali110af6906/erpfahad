import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from '../src/renderer/src/stores/authStore'
import type { PublicSessionDto } from '../src/shared/auth'

const OWNER_SESSION: PublicSessionDto = {
  userId: 'u-owner',
  username: 'owner',
  displayName: 'Fahad Ali',
  role: 'owner',
  permissions: ['dashboard.view', 'catalog.view', 'stock.view'],
  locked: false,
  mustChangePassword: false
}

function mockAuthBridge(overrides: Record<string, unknown> = {}) {
  const auth = {
    getBootstrapStatus: vi.fn().mockResolvedValue({ ok: true, data: { needsOwnerSetup: false } }),
    setupOwner: vi.fn(),
    login: vi.fn().mockResolvedValue({ ok: true, data: OWNER_SESSION }),
    me: vi.fn().mockResolvedValue({ ok: true, data: null }),
    logout: vi.fn().mockResolvedValue({ ok: true, data: true }),
    lock: vi.fn(),
    unlock: vi.fn(),
    heartbeat: vi.fn().mockResolvedValue({ ok: true, data: OWNER_SESSION }),
    changeOwnPassword: vi.fn(),
    recoverOwner: vi.fn(),
    rotateRecoveryCode: vi.fn(),
    onLocked: vi.fn().mockReturnValue(() => {}),
    ...overrides
  }
  vi.stubGlobal('window', { afErp: { auth } })
  return auth
}

beforeEach(() => {
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Phase 09.3 — authStore Fail-Closed Startup & Heartbeat', () => {
  it('1. clears stale session when heartbeat returns unsuccessful and auth:me fails', async () => {
    const auth = mockAuthBridge({
      heartbeat: vi.fn().mockResolvedValue({ ok: false, error: 'SESSION_INVALID' }),
      me: vi.fn().mockResolvedValue({ ok: true, data: null })
    })
    const store = useAuthStore()
    store.session = OWNER_SESSION

    await store.sendHeartbeat(true)

    expect(auth.heartbeat).toHaveBeenCalledTimes(1)
    expect(auth.me).toHaveBeenCalledTimes(1)
    expect(store.session).toBeNull()
    expect(store.isAuthenticated).toBe(false)
    expect(store.lastAuthError).toBeTruthy()
  })

  it('2. clears stale session immediately when heartbeat IPC rejects', async () => {
    mockAuthBridge({
      heartbeat: vi.fn().mockRejectedValue(new Error('IPC channel closed'))
    })
    const store = useAuthStore()
    store.session = OWNER_SESSION

    await store.sendHeartbeat(true)

    expect(store.session).toBeNull()
    expect(store.isAuthenticated).toBe(false)
    expect(store.lastAuthError).not.toContain('IPC channel closed')
  })

  it('3. returns to auth gate when heartbeat reveals revoked/deactivated session (data: null)', async () => {
    mockAuthBridge({
      heartbeat: vi.fn().mockResolvedValue({ ok: true, data: null })
    })
    const store = useAuthStore()
    store.session = OWNER_SESSION

    await store.sendHeartbeat(true)

    expect(store.session).toBeNull()
    expect(store.isAuthenticated).toBe(false)
  })

  it('4. keeps shell inaccessible with recoverable initError when getBootstrapStatus() rejects', async () => {
    mockAuthBridge({
      getBootstrapStatus: vi.fn().mockRejectedValue(new Error('DB offline'))
    })
    const store = useAuthStore()

    await store.initialize()

    expect(store.initialized).toBe(true)
    expect(store.isAuthenticated).toBe(false)
    expect(store.session).toBeNull()
    expect(store.initError).toBeTruthy()
    expect(store.initError).not.toContain('DB offline')
  })

  it('5. keeps shell inaccessible with recoverable initError when auth:me rejects', async () => {
    mockAuthBridge({
      me: vi.fn().mockRejectedValue(new Error('Secret internal failure'))
    })
    const store = useAuthStore()
    store.session = OWNER_SESSION

    await store.initialize()

    expect(store.initialized).toBe(true)
    expect(store.session).toBeNull()
    expect(store.isAuthenticated).toBe(false)
    expect(store.initError).toBeTruthy()
    expect(store.initError).not.toContain('Secret internal failure')
  })

  it('6. handles successful startup and successful heartbeat normally', async () => {
    const auth = mockAuthBridge({
      me: vi.fn().mockResolvedValue({ ok: true, data: OWNER_SESSION })
    })
    const store = useAuthStore()

    await store.initialize()
    expect(store.initError).toBeNull()
    expect(store.session?.userId).toBe('u-owner')

    await store.sendHeartbeat(true)
    expect(auth.heartbeat).toHaveBeenCalledTimes(1)
    expect(store.isAuthenticated).toBe(true)
  })

  it('7. prevents overlapping/infinite heartbeat calls when a request is in flight', async () => {
    let resolveHb!: (v: unknown) => void
    const hbPromise = new Promise((res) => {
      resolveHb = res
    })
    const auth = mockAuthBridge({
      heartbeat: vi.fn().mockReturnValue(hbPromise)
    })
    const store = useAuthStore()
    store.session = OWNER_SESSION

    const p1 = store.sendHeartbeat(true)
    const p2 = store.sendHeartbeat(true)
    expect(auth.heartbeat).toHaveBeenCalledTimes(1)

    resolveHb({ ok: true, data: OWNER_SESSION })
    await Promise.all([p1, p2])
    expect(store.isAuthenticated).toBe(true)
  })
})
