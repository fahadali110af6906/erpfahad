<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  AUTH_POLICY,
  DEFAULT_SALESMAN_PERMISSIONS,
  type SecuritySettingsDto,
  type UserWithPermissionsDto
} from '../../../../shared/auth'
import { useAppStore } from '../../stores/appStore'
import { useAuthStore } from '../../stores/authStore'
import AuditTrailTab from './AuditTrailTab.vue'
import BackupRestoreTab from './BackupRestoreTab.vue'
import PrintSetupTab from './PrintSetupTab.vue'

const appStore = useAppStore()
const authStore = useAuthStore()

type SettingsTab = 'users' | 'permissions' | 'security' | 'audit' | 'backup' | 'print' | 'my-password'

const activeTab = ref<SettingsTab>(authStore.isOwner ? 'users' : 'my-password')

function applyPendingSettingsTab(): void {
  const requested = appStore.consumePendingSettingsTab()
  if ((requested === 'backup' || requested === 'print') && authStore.isOwner) {
    activeTab.value = requested
  }
}

applyPendingSettingsTab()
watch(
  () => appStore.pendingSettingsTab,
  (tab) => {
    if (tab) applyPendingSettingsTab()
  }
)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

// Users
const users = ref<UserWithPermissionsDto[]>([])
const loadingUsers = ref(false)
const createModalOpen = ref(false)
const editTarget = ref<UserWithPermissionsDto | null>(null)
const toggleTarget = ref<UserWithPermissionsDto | null>(null)
const resetTarget = ref<UserWithPermissionsDto | null>(null)

// Create Salesman form
const cuName = ref('')
const cuUsername = ref('')
const cuPw = ref('')
const cuPw2 = ref('')
const cuError = ref('')

// Edit Display Name form
const euName = ref('')
const euError = ref('')

// Reset Password form
const rpPw = ref('')
const rpPw2 = ref('')
const rpError = ref('')

// Permissions Matrix
const selectedPermUserId = ref('')
const draftPermissions = ref<string[]>([])

const PERMISSION_ROWS = [
  {
    key: 'dashboard',
    label: 'Dashboard (Operational)',
    actions: { view: 'dashboard.view', create: null, edit: null, approve: null, reverse: null, delete: null }
  },
  {
    key: 'catalog',
    label: 'Product & Design Catalog',
    actions: { view: 'catalog.view', create: 'catalog.create', edit: 'catalog.edit', approve: null, reverse: null, delete: 'OWNER_ONLY' }
  },
  {
    key: 'stock-view',
    label: 'Stock Overview & Size Matrix',
    actions: { view: 'stock.view', create: null, edit: null, approve: null, reverse: null, delete: null }
  },
  {
    key: 'stock-ops',
    label: 'Stock Ledger / Transfer',
    actions: { view: 'stock.ledger.view', create: 'OWNER_ONLY', edit: null, approve: null, reverse: null, delete: null }
  },
  {
    key: 'stock-sens',
    label: 'Opening Stock & Adjustments',
    actions: { view: null, create: 'OWNER_ONLY', edit: null, approve: 'OWNER_ONLY', reverse: null, delete: null }
  },
  {
    key: 'damaged',
    label: 'Damaged / Wasted Stock Exceptions',
    actions: { view: 'damaged.view', create: 'OWNER_ONLY', edit: null, approve: 'OWNER_ONLY', reverse: 'OWNER_ONLY', delete: null }
  },
  {
    key: 'purchase',
    label: 'Factory Master & Purchases',
    actions: { view: 'purchase.view', create: 'purchase.draft.create', edit: 'purchase.draft.edit', approve: 'OWNER_ONLY', reverse: 'OWNER_ONLY', delete: 'OWNER_ONLY' }
  },
  {
    key: 'factory-view',
    label: 'Factory Master (Read)',
    actions: { view: 'factory.view', create: 'OWNER_ONLY', edit: 'OWNER_ONLY', approve: null, reverse: null, delete: 'OWNER_ONLY' }
  },
  {
    key: 'ledger',
    label: 'Unified Factory Ledger & Payments',
    actions: { view: 'OWNER_ONLY', create: 'OWNER_ONLY', edit: null, approve: 'OWNER_ONLY', reverse: 'OWNER_ONLY', delete: 'OWNER_ONLY' }
  },
  {
    key: 'security',
    label: 'Users, Permissions, Security & Audit',
    actions: { view: 'OWNER_ONLY', create: 'OWNER_ONLY', edit: 'OWNER_ONLY', approve: 'OWNER_ONLY', reverse: null, delete: 'OWNER_ONLY' }
  }
] as const

const ACTION_COLS = ['view', 'create', 'edit', 'approve', 'reverse', 'delete'] as const

const salesmen = computed(() => users.value.filter((u) => u.role === 'salesman'))

// Security settings
const securitySettings = ref<SecuritySettingsDto | null>(null)
const selectedTimeout = ref<5 | 10 | 15 | 30>(10)
const rotatePw = ref('')
const rotatedCode = ref<string | null>(null)
const rotateError = ref('')

// Mobile Access (optional LAN read-only server, OFF by default)
const mobileStatus = ref<{ enabled: boolean; running: boolean; urls: string[] }>({
  enabled: false,
  running: false,
  urls: []
})
const mobileBusy = ref(false)

// My Password
const myCurPw = ref('')
const myNewPw = ref('')
const myNewPw2 = ref('')
const myShowPw = ref(false)
const myPwMsg = ref<{ type: 'success' | 'error'; text: string } | null>(null)

function setNotice(type: 'success' | 'error', text: string): void {
  notice.value = { type, text }
}

async function loadUsers(): Promise<void> {
  if (!authStore.isOwner || !window.afErp?.users) return
  loadingUsers.value = true
  try {
    const res = await window.afErp.users.list()
    if (!res.ok || !res.data) {
      setNotice('error', res.error ?? 'Failed to load users.')
      return
    }
    users.value = res.data
    const firstSalesman = salesmen.value[0]
    if (firstSalesman && !salesmen.value.some((s) => s.id === selectedPermUserId.value)) {
      selectedPermUserId.value = firstSalesman.id
      draftPermissions.value = [...firstSalesman.permissions]
    }
  } finally {
    loadingUsers.value = false
  }
}

async function loadSecurity(): Promise<void> {
  if (!authStore.isOwner || !window.afErp?.security) return
  const res = await window.afErp.security.getSettings()
  if (res.ok && res.data) {
    securitySettings.value = res.data
    selectedTimeout.value = res.data.inactivityTimeoutMinutes
  }
  await loadMobileStatus()
}

async function loadMobileStatus(): Promise<void> {
  if (!authStore.isOwner || !window.afErp?.mobile) return
  try {
    const res = await window.afErp.mobile.status()
    if (res.ok && res.data) {
      mobileStatus.value = res.data
    }
  } catch {
    // Non-fatal in web demo mode
  }
}

async function toggleMobileAccess(): Promise<void> {
  if (!authStore.isOwner || !window.afErp?.mobile || mobileBusy.value) return
  mobileBusy.value = true
  try {
    const next = !mobileStatus.value.enabled
    const res = await window.afErp.mobile.setEnabled(next)
    if (!res.ok || !res.data) {
      setNotice('error', res.error ?? 'Failed to update Mobile Access server.')
      return
    }
    mobileStatus.value = res.data
    setNotice(
      'success',
      res.data.enabled
        ? 'Mobile Access enabled (read-only WiFi server started on port 8787).'
        : 'Mobile Access disabled (server stopped).'
    )
  } finally {
    mobileBusy.value = false
  }
}

watch(selectedPermUserId, (id) => {
  const target = salesmen.value.find((s) => s.id === id)
  draftPermissions.value = target ? [...target.permissions] : []
})

watch(
  () => authStore.isOwner,
  (isOwner) => {
    if (!isOwner && activeTab.value !== 'my-password') {
      activeTab.value = 'my-password'
    }
  }
)

onMounted(async () => {
  if (authStore.isOwner) {
    await Promise.all([loadUsers(), loadSecurity()])
  }
})

function openCreateModal(): void {
  cuName.value = ''
  cuUsername.value = ''
  cuPw.value = ''
  cuPw2.value = ''
  cuError.value = ''
  createModalOpen.value = true
}

async function submitCreateSalesman(): Promise<void> {
  cuError.value = ''
  if (!window.afErp?.users) return
  const res = await window.afErp.users.createSalesman({
    displayName: cuName.value.trim(),
    username: cuUsername.value.trim(),
    temporaryPassword: cuPw.value,
    confirmPassword: cuPw2.value,
    permissions: [...DEFAULT_SALESMAN_PERMISSIONS]
  })
  if (!res.ok || !res.data) {
    cuError.value = res.error ?? 'Failed to create Salesman.'
    return
  }
  createModalOpen.value = false
  setNotice('success', `Salesman "${res.data.displayName}" created (password change required on first login).`)
  await loadUsers()
}

function openEditModal(u: UserWithPermissionsDto): void {
  editTarget.value = u
  euName.value = u.displayName
  euError.value = ''
}

async function submitEditDisplayName(): Promise<void> {
  if (!editTarget.value || !window.afErp?.users) return
  euError.value = ''
  const res = await window.afErp.users.updateDisplayName({
    userId: editTarget.value.id,
    displayName: euName.value.trim()
  })
  if (!res.ok) {
    euError.value = res.error ?? 'Failed to update display name.'
    return
  }
  editTarget.value = null
  setNotice('success', 'Display name updated.')
  await loadUsers()
  await authStore.refreshSession()
}

async function confirmToggleActive(): Promise<void> {
  if (!toggleTarget.value || !window.afErp?.users) return
  const nextActive = !toggleTarget.value.isActive
  const name = toggleTarget.value.displayName
  const res = await window.afErp.users.setActiveStatus({
    userId: toggleTarget.value.id,
    isActive: nextActive
  })
  toggleTarget.value = null
  if (!res.ok) {
    setNotice('error', res.error ?? 'Failed to update user status.')
    return
  }
  setNotice('success', `"${name}" ${nextActive ? 'reactivated' : 'deactivated'}.`)
  await loadUsers()
}

function openResetModal(u: UserWithPermissionsDto): void {
  resetTarget.value = u
  rpPw.value = ''
  rpPw2.value = ''
  rpError.value = ''
}

async function submitResetPassword(): Promise<void> {
  if (!resetTarget.value || !window.afErp?.users) return
  rpError.value = ''
  const res = await window.afErp.users.resetPassword({
    userId: resetTarget.value.id,
    temporaryPassword: rpPw.value,
    confirmPassword: rpPw2.value
  })
  if (!res.ok) {
    rpError.value = res.error ?? 'Failed to reset password.'
    return
  }
  const name = resetTarget.value.displayName
  resetTarget.value = null
  setNotice('success', `Password reset for "${name}". Forced password change set for next login.`)
  await loadUsers()
}

function togglePermKey(key: string): void {
  if (draftPermissions.value.includes(key)) {
    draftPermissions.value = draftPermissions.value.filter((k) => k !== key)
  } else {
    draftPermissions.value = [...draftPermissions.value, key]
  }
}

function resetDefaultPerms(): void {
  draftPermissions.value = [...DEFAULT_SALESMAN_PERMISSIONS]
}

async function savePermissions(): Promise<void> {
  if (!selectedPermUserId.value || !window.afErp?.users) return
  const res = await window.afErp.users.setPermissions({
    userId: selectedPermUserId.value,
    permissions: draftPermissions.value
  })
  if (!res.ok || !res.data) {
    setNotice('error', res.error ?? 'Failed to save permissions.')
    return
  }
  setNotice('success', `Permissions saved (${res.data.length} granted keys).`)
  await loadUsers()
}

async function saveTimeout(): Promise<void> {
  if (!window.afErp?.security) return
  const res = await window.afErp.security.updateTimeout({
    inactivityTimeoutMinutes: selectedTimeout.value
  })
  if (!res.ok || !res.data) {
    setNotice('error', res.error ?? 'Failed to update timeout.')
    return
  }
  securitySettings.value = res.data
  setNotice('success', `Inactivity lock timeout updated to ${res.data.inactivityTimeoutMinutes} minutes.`)
}

async function submitRotateRecovery(): Promise<void> {
  rotateError.value = ''
  rotatedCode.value = null
  if (!window.afErp?.auth || !rotatePw.value) {
    rotateError.value = 'Enter your current Owner password.'
    return
  }
  const res = await window.afErp.auth.rotateRecoveryCode(rotatePw.value)
  rotatePw.value = ''
  if (!res.ok || !res.data) {
    rotateError.value = res.error ?? 'Failed to rotate recovery code.'
    return
  }
  rotatedCode.value = res.data.recoveryCode
}

async function submitMyPassword(): Promise<void> {
  myPwMsg.value = null
  const res = await authStore.changeOwnPassword({
    currentPassword: myCurPw.value,
    newPassword: myNewPw.value,
    confirmPassword: myNewPw2.value
  })
  if (!res.ok) {
    myPwMsg.value = { type: 'error', text: res.error ?? 'Password update failed.' }
    return
  }
  myCurPw.value = ''
  myNewPw.value = ''
  myNewPw2.value = ''
  myPwMsg.value = { type: 'success', text: 'Your password has been updated.' }
}

function statusBadge(u: UserWithPermissionsDto): { label: string; cls: string } {
  if (!u.isActive) return { label: 'Deactivated', cls: 'st-badge st-disabled' }
  if (u.lockedUntilUtc && Date.parse(u.lockedUntilUtc) > Date.now()) {
    return { label: 'Locked (15m)', cls: 'st-badge st-locked' }
  }
  if (u.mustChangePassword) return { label: 'Reset Pending', cls: 'st-badge st-reset' }
  return { label: 'Active', cls: 'st-badge st-active' }
}
</script>

<template>
  <section class="st-hub">
    <div class="st-header">
      <div>
        <h2 class="st-title">System Settings — Access Control &amp; Security</h2>
        <p class="st-sub">
          Inside existing System Settings ribbon tile · Role-based access, security &amp; audit trail
        </p>
      </div>
    </div>

    <div class="st-tabs" role="tablist">
      <button
        v-if="authStore.isOwner"
        type="button"
        role="tab"
        class="st-tab"
        :class="{ active: activeTab === 'users' }"
        @click="activeTab = 'users'"
      >
        Users
      </button>
      <button
        v-if="authStore.isOwner"
        type="button"
        role="tab"
        class="st-tab"
        :class="{ active: activeTab === 'permissions' }"
        @click="activeTab = 'permissions'"
      >
        Permissions Matrix
      </button>
      <button
        v-if="authStore.isOwner"
        type="button"
        role="tab"
        class="st-tab"
        :class="{ active: activeTab === 'security' }"
        @click="activeTab = 'security'"
      >
        Security Settings
      </button>
      <button
        v-if="authStore.isOwner"
        type="button"
        role="tab"
        class="st-tab"
        :class="{ active: activeTab === 'audit' }"
        @click="activeTab = 'audit'"
      >
        Audit Trail
      </button>
      <button
        v-if="authStore.isOwner"
        type="button"
        role="tab"
        class="st-tab"
        :class="{ active: activeTab === 'backup' }"
        @click="activeTab = 'backup'"
      >
        Backup &amp; Restore
      </button>
      <button
        v-if="authStore.isOwner"
        type="button"
        role="tab"
        class="st-tab"
        :class="{ active: activeTab === 'print' }"
        @click="activeTab = 'print'"
      >
        Print Setup
      </button>
      <button
        type="button"
        role="tab"
        class="st-tab"
        :class="{ active: activeTab === 'my-password' }"
        @click="activeTab = 'my-password'"
      >
        My Password
      </button>
    </div>

    <div v-if="notice" :class="['st-alert', notice.type === 'success' ? 'st-ok' : 'st-err']" role="status">
      {{ notice.text }}
    </div>

    <!-- USERS TAB -->
    <div v-if="activeTab === 'users' && authStore.isOwner" class="st-card">
      <div class="st-card-head">
        <strong>User Accounts (Passwords and hashes are never displayed)</strong>
        <button type="button" class="st-btn st-btn-primary" @click="openCreateModal">
          + Create Salesman
        </button>
      </div>
      <div class="st-table-wrap">
        <table class="st-table">
          <thead>
            <tr>
              <th>Display Name</th>
              <th>Username</th>
              <th>Role</th>
              <th>Status</th>
              <th>Permissions</th>
              <th>Last Login</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="u in users" :key="u.id">
              <td><strong>{{ u.displayName }}</strong></td>
              <td><code>{{ u.username }}</code></td>
              <td>
                <span :class="['st-role', u.role === 'owner' ? 'st-role-owner' : 'st-role-sales']">
                  {{ u.role.toUpperCase() }}
                </span>
              </td>
              <td><span :class="statusBadge(u).cls">{{ statusBadge(u).label }}</span></td>
              <td>{{ u.role === 'owner' ? 'Full Owner Access' : `${u.permissions.length} granted` }}</td>
              <td>{{ u.lastLoginAt ? u.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never' }}</td>
              <td>
                <div class="st-actions">
                  <button type="button" class="st-btn st-btn-sm" @click="openEditModal(u)">
                    Edit
                  </button>
                  <button
                    v-if="u.role === 'salesman'"
                    type="button"
                    class="st-btn st-btn-sm"
                    @click="selectedPermUserId = u.id; activeTab = 'permissions'"
                  >
                    Permissions
                  </button>
                  <button
                    v-if="u.role === 'salesman'"
                    type="button"
                    class="st-btn st-btn-sm"
                    @click="openResetModal(u)"
                  >
                    Reset Pw
                  </button>
                  <button
                    v-if="u.role === 'owner'"
                    type="button"
                    class="st-btn st-btn-sm"
                    disabled
                    title="Last active Owner cannot be deactivated"
                  >
                    Deactivate
                  </button>
                  <button
                    v-else
                    type="button"
                    :class="['st-btn st-btn-sm', u.isActive ? 'st-btn-danger' : 'st-btn-teal']"
                    @click="toggleTarget = u"
                  >
                    {{ u.isActive ? 'Deactivate' : 'Reactivate' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- PERMISSIONS MATRIX TAB -->
    <div v-else-if="activeTab === 'permissions' && authStore.isOwner" class="st-card">
      <div class="st-card-head">
        <div style="display: flex; align-items: center; gap: 8px">
          <label for="perm-user" style="font-weight: 700">Salesman:</label>
          <select id="perm-user" v-model="selectedPermUserId" class="st-select">
            <option v-for="s in salesmen" :key="s.id" :value="s.id">
              {{ s.displayName }} ({{ s.username }})
            </option>
          </select>
        </div>
        <div v-if="salesmen.length > 0" class="st-actions">
          <button type="button" class="st-btn st-btn-sm" @click="resetDefaultPerms">
            Reset to Safe Default
          </button>
          <button type="button" class="st-btn st-btn-primary st-btn-sm" @click="savePermissions">
            Save Permissions
          </button>
        </div>
      </div>

      <div v-if="salesmen.length === 0" class="st-alert st-info">
        No Salesman accounts yet. Create one in the Users tab to assign permissions.
      </div>
      <template v-else>
        <div class="st-alert st-info">
          Granted permissions (<strong>{{ draftPermissions.length }}</strong>):
          <code>{{ draftPermissions.join(', ') || 'none' }}</code>
        </div>
        <div class="st-table-wrap">
          <table class="st-table">
            <thead>
              <tr>
                <th>ERP Module</th>
                <th class="center">View</th>
                <th class="center">Create</th>
                <th class="center">Edit</th>
                <th class="center">Approve</th>
                <th class="center">Reverse</th>
                <th class="center">Delete</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in PERMISSION_ROWS" :key="row.key">
                <td><strong>{{ row.label }}</strong></td>
                <td v-for="col in ACTION_COLS" :key="col" class="center">
                  <span v-if="!row.actions[col]" style="color: #9ca3af">—</span>
                  <span v-else-if="row.actions[col] === 'OWNER_ONLY'" class="st-owner-cell">
                    🔒 Owner
                  </span>
                  <input
                    v-else
                    type="checkbox"
                    :checked="draftPermissions.includes(row.actions[col]!)"
                    @change="togglePermKey(row.actions[col]!)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>

    <!-- SECURITY SETTINGS TAB -->
    <div v-else-if="activeTab === 'security' && authStore.isOwner" class="st-grid-2">
      <div class="st-card">
        <strong>Session &amp; Inactivity Lock</strong>
        <div class="st-field">
          <label for="idle-timeout">Auto-lock after inactivity</label>
          <select id="idle-timeout" v-model.number="selectedTimeout" class="st-select">
            <option
              v-for="m in AUTH_POLICY.ALLOWED_INACTIVITY_TIMEOUTS"
              :key="m"
              :value="m"
            >
              {{ m }} minutes {{ m === 10 ? '(Default)' : '' }}
            </option>
          </select>
        </div>
        <button type="button" class="st-btn st-btn-primary st-btn-sm" style="align-self: flex-start" @click="saveTimeout">
          Save Timeout
        </button>
        <div class="st-alert st-info">
          <strong>Fixed Policies (Non-Configurable):</strong><br />
          • Max consecutive failed logins: <strong>{{ AUTH_POLICY.MAX_FAILED_LOGIN_ATTEMPTS }}</strong><br />
          • Lockout duration: <strong>{{ AUTH_POLICY.LOCKOUT_DURATION_MINUTES }} minutes</strong><br />
          • Minimum password length: <strong>{{ AUTH_POLICY.MIN_PASSWORD_LENGTH }} characters</strong><br />
          • Sessions exist in memory only (no Remember Me).
        </div>
      </div>

      <div class="st-card">
        <strong>Mobile Access (WiFi Phone View — موبائل رسائی)</strong>
        <p style="margin: 0; font-size: 11.5px; color: #475569">
          Optional read-only LAN server (OFF by default). Lets the Owner view stock, customer
          udhaar, and invoices from a phone on the same WiFi using normal ERP login credentials.
        </p>
        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap">
          <span
            class="st-badge"
            :style="{
              background: mobileStatus.running ? '#dcfce7' : '#f1f5f9',
              color: mobileStatus.running ? '#166534' : '#475569'
            }"
          >
            {{ mobileStatus.running ? 'RUNNING (ON)' : mobileStatus.enabled ? 'ENABLED (STOPPED)' : 'OFF (Default)' }}
          </span>
          <button
            type="button"
            class="st-btn st-btn-sm"
            :class="mobileStatus.enabled ? 'st-btn-danger' : 'st-btn-primary'"
            :disabled="mobileBusy"
            @click="toggleMobileAccess"
          >
            {{ mobileBusy ? 'Updating...' : mobileStatus.enabled ? 'Disable Mobile Access' : 'Enable Mobile Access' }}
          </button>
          <button type="button" class="st-btn st-btn-sm" :disabled="mobileBusy" @click="loadMobileStatus">
            Refresh Status
          </button>
        </div>
        <div v-if="mobileStatus.running && mobileStatus.urls.length > 0" class="st-alert st-info">
          <strong>Open on your phone (same WiFi):</strong><br />
          <div v-for="u in mobileStatus.urls" :key="u">
            <code>{{ u }}</code>
          </div>
        </div>
      </div>

      <div class="st-card">
        <strong>Rotate Owner Recovery Code</strong>
        <p style="margin: 0; font-size: 11.5px; color: #526071">
          Requires your current Owner password. Immediately invalidates your previous unused
          recovery code.
        </p>
        <div v-if="rotateError" class="st-alert st-err">{{ rotateError }}</div>
        <div class="st-field">
          <label for="rot-pw">Current Owner Password</label>
          <input id="rot-pw" v-model="rotatePw" type="password" class="st-input" />
        </div>
        <button type="button" class="st-btn st-btn-sm" style="align-self: flex-start" @click="submitRotateRecovery">
          Generate New Recovery Code
        </button>
        <div v-if="rotatedCode" class="st-recovery-box">
          {{ rotatedCode }}
          <div style="margin-top: 6px">
            <button type="button" class="st-btn st-btn-sm" @click="rotatedCode = null">
              I Have Saved This Code — Hide
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- AUDIT TRAIL TAB (Owner-only) -->
    <AuditTrailTab v-else-if="activeTab === 'audit' && authStore.isOwner" :users="users" />

    <!-- BACKUP & RESTORE TAB (Owner-only, Phase 09.5) -->
    <BackupRestoreTab v-else-if="activeTab === 'backup' && authStore.isOwner" />
    <!-- PRINT SETUP TAB (Owner-only, Phase 30.1) -->
    <PrintSetupTab v-else-if="activeTab === 'print' && authStore.isOwner" />

    <!-- MY PASSWORD TAB (Owner & Salesman) -->
    <div v-else class="st-card" style="max-width: 480px">
      <strong>Change Own Password — {{ authStore.session?.displayName }}</strong>
      <div v-if="myPwMsg" :class="['st-alert', myPwMsg.type === 'success' ? 'st-ok' : 'st-err']">
        {{ myPwMsg.text }}
      </div>
      <form style="display: flex; flex-direction: column; gap: 10px" @submit.prevent="submitMyPassword">
        <div class="st-field">
          <label for="my-cur">Current Password</label>
          <input id="my-cur" v-model="myCurPw" :type="myShowPw ? 'text' : 'password'" class="st-input" />
        </div>
        <div class="st-field">
          <label for="my-new">New Password (min {{ AUTH_POLICY.MIN_PASSWORD_LENGTH }} chars)</label>
          <input id="my-new" v-model="myNewPw" :type="myShowPw ? 'text' : 'password'" class="st-input" />
        </div>
        <div class="st-field">
          <label for="my-new2">Confirm New Password</label>
          <input id="my-new2" v-model="myNewPw2" :type="myShowPw ? 'text' : 'password'" class="st-input" />
        </div>
        <label style="font-size: 11.5px; display: flex; align-items: center; gap: 6px">
          <input v-model="myShowPw" type="checkbox" /> Show passwords
        </label>
        <button type="submit" class="st-btn st-btn-primary" style="align-self: flex-start">
          Update Password
        </button>
      </form>
    </div>

    <!-- CREATE SALESMAN MODAL -->
    <div v-if="createModalOpen" class="modal-backdrop" @click.self="createModalOpen = false">
      <div class="modal-card st-modal" role="dialog" aria-modal="true">
        <h3>Create Salesman Account</h3>
        <div v-if="cuError" class="st-alert st-err">{{ cuError }}</div>
        <form style="display: flex; flex-direction: column; gap: 9px" @submit.prevent="submitCreateSalesman">
          <div class="st-field"><label>Full Display Name</label><input v-model="cuName" class="st-input" /></div>
          <div class="st-field"><label>Username (immutable)</label><input v-model="cuUsername" class="st-input" /></div>
          <div class="st-field"><label>Temporary Password (min 10 chars)</label><input v-model="cuPw" type="password" class="st-input" /></div>
          <div class="st-field"><label>Confirm Temporary Password</label><input v-model="cuPw2" type="password" class="st-input" /></div>
          <p style="margin: 0; font-size: 11px; color: #526071">
            Default permissions: <code>dashboard.view, catalog.view, stock.view</code>. User must
            change password on first login.
          </p>
          <div class="st-modal-actions">
            <button type="button" class="st-btn" @click="createModalOpen = false">Cancel</button>
            <button type="submit" class="st-btn st-btn-primary">Create Salesman</button>
          </div>
        </form>
      </div>
    </div>

    <!-- EDIT DISPLAY NAME MODAL -->
    <div v-if="editTarget" class="modal-backdrop" @click.self="editTarget = null">
      <div class="modal-card st-modal" role="dialog" aria-modal="true">
        <h3>Edit User</h3>
        <div v-if="euError" class="st-alert st-err">{{ euError }}</div>
        <form style="display: flex; flex-direction: column; gap: 9px" @submit.prevent="submitEditDisplayName">
          <div class="st-field"><label>Display Name</label><input v-model="euName" class="st-input" /></div>
          <div class="st-field">
            <label>Username (immutable after creation)</label>
            <input :value="editTarget.username" class="st-input" disabled />
          </div>
          <div class="st-modal-actions">
            <button type="button" class="st-btn" @click="editTarget = null">Cancel</button>
            <button type="submit" class="st-btn st-btn-primary">Save Changes</button>
          </div>
        </form>
      </div>
    </div>

    <!-- ACTIVATE / DEACTIVATE CONFIRM MODAL -->
    <div v-if="toggleTarget" class="modal-backdrop" @click.self="toggleTarget = null">
      <div class="modal-card st-modal" role="dialog" aria-modal="true">
        <h3>{{ toggleTarget.isActive ? 'Deactivate' : 'Reactivate' }} Account</h3>
        <p style="font-size: 12px; color: #374151">
          <strong>{{ toggleTarget.displayName }}</strong> (<code>{{ toggleTarget.username }}</code>)<br />
          {{
            toggleTarget.isActive
              ? 'Deactivating immediately revokes any active session and blocks sign-in. Audit history is preserved.'
              : 'Reactivating allows this user to sign in again with assigned permissions.'
          }}
        </p>
        <div class="st-modal-actions">
          <button type="button" class="st-btn" @click="toggleTarget = null">Cancel</button>
          <button
            type="button"
            :class="['st-btn', toggleTarget.isActive ? 'st-btn-danger' : 'st-btn-primary']"
            @click="confirmToggleActive"
          >
            Confirm {{ toggleTarget.isActive ? 'Deactivate' : 'Reactivate' }}
          </button>
        </div>
      </div>
    </div>

    <!-- RESET PASSWORD MODAL -->
    <div v-if="resetTarget" class="modal-backdrop" @click.self="resetTarget = null">
      <div class="modal-card st-modal" role="dialog" aria-modal="true">
        <h3>Reset Password — {{ resetTarget.displayName }}</h3>
        <div v-if="rpError" class="st-alert st-err">{{ rpError }}</div>
        <form style="display: flex; flex-direction: column; gap: 9px" @submit.prevent="submitResetPassword">
          <div class="st-field"><label>New Temporary Password (min 10 chars)</label><input v-model="rpPw" type="password" class="st-input" /></div>
          <div class="st-field"><label>Confirm Temporary Password</label><input v-model="rpPw2" type="password" class="st-input" /></div>
          <p style="margin: 0; font-size: 11px; color: #92400e">
            User will be forced to change this password on next login.
          </p>
          <div class="st-modal-actions">
            <button type="button" class="st-btn" @click="resetTarget = null">Cancel</button>
            <button type="submit" class="st-btn st-btn-primary">Confirm Reset</button>
          </div>
        </form>
      </div>
    </div>
  </section>
</template>

<style scoped>
.st-hub { display: flex; flex-direction: column; gap: 10px; }
.st-header {
  background: #fff; border: 1px solid #dde3ea; border-radius: 10px;
  padding: 10px 14px; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}
.st-title { margin: 0; font-size: 15px; font-weight: 800; color: #111827; }
.st-sub { margin: 2px 0 0; font-size: 11px; color: #526071; }
.st-tabs { display: flex; gap: 6px; border-bottom: 2px solid #dde3ea; }
.st-tab {
  padding: 7px 14px; border: 1px solid #dde3ea; border-bottom: none;
  border-radius: 7px 7px 0 0; background: #f3f4f8; color: #526071;
  font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
}
.st-tab.active {
  background: #fff; color: #111827; border-color: #c8d1dc;
  border-top: 3px solid #ed5472; margin-bottom: -2px; padding-bottom: 8px;
}
.st-card {
  background: #fff; border: 1px solid #dde3ea; border-radius: 10px;
  padding: 14px; display: flex; flex-direction: column; gap: 10px;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}
.st-card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.st-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.st-table-wrap { overflow-x: auto; border: 1px solid #dde3ea; border-radius: 8px; }
.st-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.st-table th {
  background: #f3f4f8; color: #526071; font-weight: 700; text-align: start;
  padding: 8px 10px; border-bottom: 1px solid #c8d1dc; white-space: nowrap;
}
.st-table td { padding: 8px 10px; border-bottom: 1px solid #dde3ea; vertical-align: middle; }
.st-table tr:last-child td { border-bottom: none; }
.center { text-align: center !important; }
.st-owner-cell { font-size: 10.5px; font-weight: 700; color: #64748b; white-space: nowrap; }
.st-role { padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 800; }
.st-role-owner { background: #fce7f3; color: #be123c; border: 1px solid #f9a8d4; }
.st-role-sales { background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd; }
.st-badge { padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700; white-space: nowrap; }
.st-active { background: #d1fae5; color: #065f46; border: 1px solid #6ee7b7; }
.st-disabled { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
.st-locked { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
.st-reset { background: #e0e7ff; color: #3730a3; border: 1px solid #a5b4fc; }
.st-actions { display: flex; gap: 5px; flex-wrap: wrap; }
.st-field { display: flex; flex-direction: column; gap: 4px; }
.st-field label { font-size: 12px; font-weight: 700; color: #1f2937; }
.st-input, .st-select {
  height: 32px; padding: 0 9px; border: 1px solid #c8d1dc; border-radius: 7px;
  font-family: inherit; font-size: 12px; background: #fff;
}
.st-btn {
  height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid #c8d1dc;
  background: #fff; color: #1f2937; font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
}
.st-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.st-btn-sm { height: 26px; padding: 0 9px; font-size: 11px; }
.st-btn-primary { background: #3a6cdd; border-color: #2c57be; color: #fff; }
.st-btn-danger { background: #dc2626; border-color: #b91c1c; color: #fff; }
.st-btn-teal { background: #28a4b0; border-color: #218b96; color: #fff; }
.st-alert { padding: 8px 11px; border-radius: 7px; font-size: 11.5px; border: 1px solid transparent; }
.st-ok { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
.st-err { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
.st-info { background: #eff6ff; border-color: #bfdbfe; color: #1e40af; }
.st-recovery-box {
  background: #0f172a; color: #fde68a; font-family: Consolas, monospace;
  font-size: 13.5px; font-weight: 800; padding: 12px; border-radius: 8px; text-align: center;
}
.st-modal { width: 100%; max-width: 440px; }
.st-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
</style>
