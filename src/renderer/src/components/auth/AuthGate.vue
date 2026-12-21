<script setup lang="ts">
import { computed, ref } from 'vue'
import afLogo from '../../assets/af-logo.png'
import { useAuthStore } from '../../stores/authStore'
import { AUTH_POLICY } from '../../../../shared/auth'

const authStore = useAuthStore()

type GateMode = 'login' | 'setup' | 'setup-done' | 'recover' | 'force-change'

const subMode = ref<'login' | 'recover'>('login')
const oneTimeRecoveryCode = ref<string | null>(null)
const recoveryAck = ref(false)
const copied = ref(false)

// Setup form
const setupDisplayName = ref('')
const setupUsername = ref('')
const setupPassword = ref('')
const setupConfirm = ref('')
const setupShowPw = ref(false)
const setupShowPw2 = ref(false)
const setupError = ref('')

// Login form
const loginUsername = ref('')
const loginPassword = ref('')
const loginShowPw = ref(false)

// Recover Owner form
const recoverCode = ref('')
const recoverNewPw = ref('')
const recoverConfirmPw = ref('')
const recoverShowPw = ref(false)
const recoverMessage = ref('')
const recoverError = ref('')

// Forced password change form
const forceCurrentPw = ref('')
const forceNewPw = ref('')
const forceConfirmPw = ref('')
const forceShowPw = ref(false)
const forceError = ref('')

const activeMode = computed<GateMode>(() => {
  if (authStore.isAuthenticated && authStore.mustChangePassword) return 'force-change'
  if (oneTimeRecoveryCode.value !== null) return 'setup-done'
  if (authStore.needsOwnerSetup) return 'setup'
  if (subMode.value === 'recover') return 'recover'
  return 'login'
})

const setupPwLongEnough = computed(() => setupPassword.value.length >= AUTH_POLICY.MIN_PASSWORD_LENGTH)
const setupPwMatches = computed(
  () => setupPassword.value.length > 0 && setupPassword.value === setupConfirm.value
)
const setupNamesValid = computed(
  () => setupDisplayName.value.trim().length >= 2 && setupUsername.value.trim().length >= 3
)

async function handleSetupSubmit(): Promise<void> {
  setupError.value = ''
  if (!setupNamesValid.value) {
    setupError.value = 'Enter a valid full name and username (min 3 characters).'
    return
  }
  if (!setupPwLongEnough.value) {
    setupError.value = `Password must be at least ${AUTH_POLICY.MIN_PASSWORD_LENGTH} characters.`
    return
  }
  if (!setupPwMatches.value) {
    setupError.value = 'Passwords do not match.'
    return
  }

  const res = await authStore.setupOwner({
    displayName: setupDisplayName.value.trim(),
    username: setupUsername.value.trim(),
    password: setupPassword.value,
    confirmPassword: setupConfirm.value
  })
  if (!res.ok) {
    setupError.value = res.error
    return
  }
  setupPassword.value = ''
  setupConfirm.value = ''
  recoveryAck.value = false
  copied.value = false
  oneTimeRecoveryCode.value = res.recoveryCode
}

function copyRecoveryCode(): void {
  if (!oneTimeRecoveryCode.value) return
  navigator.clipboard?.writeText(oneTimeRecoveryCode.value).catch(() => {})
  copied.value = true
}

function finishSetupAndGoLogin(): void {
  // Wipe one-time plaintext recovery code from renderer memory immediately.
  oneTimeRecoveryCode.value = null
  recoveryAck.value = false
  copied.value = false
  subMode.value = 'login'
  loginUsername.value = setupUsername.value.trim().toLowerCase()
  authStore.clearError()
}

async function handleLoginSubmit(): Promise<void> {
  if (!loginUsername.value.trim() || !loginPassword.value) {
    authStore.lastAuthError = 'Please enter both username and password.'
    return
  }
  const ok = await authStore.login({
    username: loginUsername.value.trim(),
    password: loginPassword.value
  })
  if (ok) {
    loginPassword.value = ''
  }
}

async function handleRecoverSubmit(): Promise<void> {
  recoverError.value = ''
  recoverMessage.value = ''
  if (!recoverCode.value.trim()) {
    recoverError.value = 'Enter your one-time recovery code.'
    return
  }
  if (recoverNewPw.value.length < AUTH_POLICY.MIN_PASSWORD_LENGTH) {
    recoverError.value = `New password must be at least ${AUTH_POLICY.MIN_PASSWORD_LENGTH} characters.`
    return
  }
  if (recoverNewPw.value !== recoverConfirmPw.value) {
    recoverError.value = 'Passwords do not match.'
    return
  }
  const res = await authStore.recoverOwner({
    recoveryCode: recoverCode.value.trim(),
    newPassword: recoverNewPw.value,
    confirmPassword: recoverConfirmPw.value
  })
  if (!res.ok) {
    recoverError.value = res.error ?? 'Recovery failed.'
    return
  }
  recoverCode.value = ''
  recoverNewPw.value = ''
  recoverConfirmPw.value = ''
  recoverMessage.value = 'Owner password reset successfully. You may now sign in.'
}

async function handleForceChangeSubmit(): Promise<void> {
  forceError.value = ''
  if (!forceCurrentPw.value) {
    forceError.value = 'Enter your temporary current password.'
    return
  }
  if (forceNewPw.value.length < AUTH_POLICY.MIN_PASSWORD_LENGTH) {
    forceError.value = `New password must be at least ${AUTH_POLICY.MIN_PASSWORD_LENGTH} characters.`
    return
  }
  if (forceNewPw.value !== forceConfirmPw.value) {
    forceError.value = 'Passwords do not match.'
    return
  }
  const res = await authStore.changeOwnPassword({
    currentPassword: forceCurrentPw.value,
    newPassword: forceNewPw.value,
    confirmPassword: forceConfirmPw.value
  })
  if (!res.ok) {
    forceError.value = res.error ?? 'Password change failed.'
    return
  }
  forceCurrentPw.value = ''
  forceNewPw.value = ''
  forceConfirmPw.value = ''
}
</script>

<template>
  <main class="auth-canvas" aria-label="Authentication Gate">
    <!-- Loading -->
    <section v-if="!authStore.initialized" class="auth-card">
      <div class="auth-card-body" style="text-align: center; padding: 32px">
        <p style="margin: 0; font-weight: 600; color: #526071">
          Initializing AF Shoes ERP security...
        </p>
      </div>
    </section>

    <!-- Recoverable Startup Verification Failure (Fail-Closed) -->
    <section v-else-if="authStore.initError" class="auth-card">
      <div class="auth-card-header">
        <img :src="afLogo" alt="AF Shoes Logo" class="auth-logo" />
        <div>
          <h1 class="auth-title">Authentication Unavailable</h1>
          <p class="auth-sub">Unable to confirm your sign-in status</p>
        </div>
      </div>
      <div class="auth-card-body">
        <div class="auth-alert auth-alert-danger" role="alert">
          {{ authStore.initError }}
        </div>
        <button
          type="button"
          class="auth-btn auth-btn-primary auth-btn-full"
          @click="authStore.initialize()"
        >
          Retry Connection
        </button>
      </div>
      <div class="auth-card-footer">
        <span>ERP shell locked until verified</span>
        <span>AF Shoes ERP v6.0</span>
      </div>
    </section>

    <!-- First-Time Owner Setup (Step 1 of 2) -->
    <section v-else-if="activeMode === 'setup'" class="auth-card auth-card-wide">
      <div class="auth-card-header">
        <img :src="afLogo" alt="AF Shoes Logo" class="auth-logo" />
        <div>
          <h1 class="auth-title">First-Time Owner Setup</h1>
          <p class="auth-sub">Step 1 of 2 — Create the sole Owner account for this installation</p>
        </div>
      </div>
      <form class="auth-card-body" @submit.prevent="handleSetupSubmit">
        <div class="auth-alert auth-alert-info">
          No Owner account exists yet. No default username or password is created. Credentials are
          stored locally using salted cryptographic hashing (<code>scrypt</code>).
        </div>
        <div v-if="setupError" class="auth-alert auth-alert-danger" role="alert">
          {{ setupError }}
        </div>
        <div class="auth-grid-2">
          <div class="auth-field">
            <label for="setup-name">Full Display Name</label>
            <input
              id="setup-name"
              v-model="setupDisplayName"
              type="text"
              class="auth-input"
              autocomplete="name"
              placeholder="e.g. Fahad Ali"
            />
          </div>
          <div class="auth-field">
            <label for="setup-user">Owner Username (immutable)</label>
            <input
              id="setup-user"
              v-model="setupUsername"
              type="text"
              class="auth-input"
              autocomplete="username"
              placeholder="e.g. owner"
            />
          </div>
        </div>
        <div class="auth-grid-2">
          <div class="auth-field">
            <label for="setup-pw">Password (min {{ AUTH_POLICY.MIN_PASSWORD_LENGTH }} chars)</label>
            <div class="auth-pw-wrap">
              <input
                id="setup-pw"
                v-model="setupPassword"
                :type="setupShowPw ? 'text' : 'password'"
                class="auth-input"
                autocomplete="new-password"
              />
              <button type="button" class="auth-pw-btn" @click="setupShowPw = !setupShowPw">
                {{ setupShowPw ? 'Hide' : 'Show' }}
              </button>
            </div>
          </div>
          <div class="auth-field">
            <label for="setup-pw2">Confirm Password</label>
            <div class="auth-pw-wrap">
              <input
                id="setup-pw2"
                v-model="setupConfirm"
                :type="setupShowPw2 ? 'text' : 'password'"
                class="auth-input"
                autocomplete="new-password"
              />
              <button type="button" class="auth-pw-btn" @click="setupShowPw2 = !setupShowPw2">
                {{ setupShowPw2 ? 'Hide' : 'Show' }}
              </button>
            </div>
          </div>
        </div>
        <ul class="auth-checklist">
          <li :class="setupPwLongEnough ? 'ok' : ''">
            {{ setupPwLongEnough ? '✓' : '○' }} Minimum {{ AUTH_POLICY.MIN_PASSWORD_LENGTH }} characters
          </li>
          <li :class="setupPwMatches ? 'ok' : ''">
            {{ setupPwMatches ? '✓' : '○' }} Passwords match
          </li>
          <li :class="setupNamesValid ? 'ok' : ''">
            {{ setupNamesValid ? '✓' : '○' }} Valid full name and username
          </li>
        </ul>
        <button
          type="submit"
          class="auth-btn auth-btn-primary auth-btn-full"
          :disabled="authStore.busy"
        >
          {{ authStore.busy ? 'Creating Owner Account...' : 'Create Owner Account & Continue' }}
        </button>
      </form>
      <div class="auth-card-footer">
        <span>One-time setup only · Offline Desktop</span>
        <span>AF Shoes ERP v6.0</span>
      </div>
    </section>

    <!-- Setup Complete / One-Time Recovery Code (Step 2 of 2) -->
    <section v-else-if="activeMode === 'setup-done'" class="auth-card auth-card-wide">
      <div class="auth-card-header">
        <img :src="afLogo" alt="AF Shoes Logo" class="auth-logo" />
        <div>
          <h1 class="auth-title">Owner Setup Complete</h1>
          <p class="auth-sub">Step 2 of 2 — Save your one-time Owner recovery code</p>
        </div>
      </div>
      <div class="auth-card-body">
        <div class="auth-alert auth-alert-warn">
          <strong>Important:</strong> This recovery code is shown <strong>only once</strong>. Only
          its cryptographic hash is stored in SQLite. Write it down and keep it offline in a
          secure place.
        </div>
        <div class="auth-recovery-box">{{ oneTimeRecoveryCode }}</div>
        <div style="text-align: center">
          <button type="button" class="auth-btn auth-btn-sm" @click="copyRecoveryCode">
            {{ copied ? 'Copied to Clipboard' : 'Copy Recovery Code' }}
          </button>
        </div>
        <label class="auth-ack">
          <input v-model="recoveryAck" type="checkbox" />
          I have written down and stored this recovery code securely offline.
        </label>
        <button
          type="button"
          class="auth-btn auth-btn-primary auth-btn-full"
          :disabled="!recoveryAck"
          @click="finishSetupAndGoLogin"
        >
          Proceed to Sign In
        </button>
      </div>
      <div class="auth-card-footer">
        <span>Never stored in plaintext</span>
        <span>Cleared on continue</span>
      </div>
    </section>

    <!-- Forced Password Change (after Owner reset) -->
    <section v-else-if="activeMode === 'force-change'" class="auth-card">
      <div class="auth-card-header">
        <img :src="afLogo" alt="AF Shoes Logo" class="auth-logo" />
        <div>
          <h1 class="auth-title">Password Change Required</h1>
          <p class="auth-sub">
            {{ authStore.session?.displayName }} — Set a new personal password to continue
          </p>
        </div>
      </div>
      <form class="auth-card-body" @submit.prevent="handleForceChangeSubmit">
        <div class="auth-alert auth-alert-warn">
          Your password was reset by the Owner. You must set a new password (minimum
          {{ AUTH_POLICY.MIN_PASSWORD_LENGTH }} characters) before accessing the ERP.
        </div>
        <div v-if="forceError" class="auth-alert auth-alert-danger" role="alert">
          {{ forceError }}
        </div>
        <div class="auth-field">
          <label for="force-cur">Temporary Current Password</label>
          <div class="auth-pw-wrap">
            <input
              id="force-cur"
              v-model="forceCurrentPw"
              :type="forceShowPw ? 'text' : 'password'"
              class="auth-input"
              autocomplete="current-password"
            />
            <button type="button" class="auth-pw-btn" @click="forceShowPw = !forceShowPw">
              {{ forceShowPw ? 'Hide' : 'Show' }}
            </button>
          </div>
        </div>
        <div class="auth-field">
          <label for="force-new">New Password</label>
          <input
            id="force-new"
            v-model="forceNewPw"
            :type="forceShowPw ? 'text' : 'password'"
            class="auth-input"
            autocomplete="new-password"
          />
        </div>
        <div class="auth-field">
          <label for="force-new2">Confirm New Password</label>
          <input
            id="force-new2"
            v-model="forceConfirmPw"
            :type="forceShowPw ? 'text' : 'password'"
            class="auth-input"
            autocomplete="new-password"
          />
        </div>
        <div style="display: flex; justify-content: space-between; gap: 8px">
          <button type="button" class="auth-btn" @click="authStore.logout()">Sign Out</button>
          <button type="submit" class="auth-btn auth-btn-primary" :disabled="authStore.busy">
            {{ authStore.busy ? 'Updating...' : 'Save New Password' }}
          </button>
        </div>
      </form>
    </section>

    <!-- Owner Recovery Code Reset -->
    <section v-else-if="activeMode === 'recover'" class="auth-card">
      <div class="auth-card-header">
        <img :src="afLogo" alt="AF Shoes Logo" class="auth-logo" />
        <div>
          <h1 class="auth-title">Owner Password Recovery</h1>
          <p class="auth-sub">Use your one-time offline recovery code</p>
        </div>
      </div>
      <form class="auth-card-body" @submit.prevent="handleRecoverSubmit">
        <div v-if="recoverError" class="auth-alert auth-alert-danger" role="alert">
          {{ recoverError }}
        </div>
        <div v-if="recoverMessage" class="auth-alert auth-alert-success">
          {{ recoverMessage }}
        </div>
        <div class="auth-field">
          <label for="rec-code">One-Time Recovery Code</label>
          <input
            id="rec-code"
            v-model="recoverCode"
            type="text"
            class="auth-input"
            placeholder="AFSH-XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX"
          />
        </div>
        <div class="auth-field">
          <label for="rec-pw">New Password (min {{ AUTH_POLICY.MIN_PASSWORD_LENGTH }} chars)</label>
          <div class="auth-pw-wrap">
            <input
              id="rec-pw"
              v-model="recoverNewPw"
              :type="recoverShowPw ? 'text' : 'password'"
              class="auth-input"
              autocomplete="new-password"
            />
            <button type="button" class="auth-pw-btn" @click="recoverShowPw = !recoverShowPw">
              {{ recoverShowPw ? 'Hide' : 'Show' }}
            </button>
          </div>
        </div>
        <div class="auth-field">
          <label for="rec-pw2">Confirm New Password</label>
          <input
            id="rec-pw2"
            v-model="recoverConfirmPw"
            :type="recoverShowPw ? 'text' : 'password'"
            class="auth-input"
            autocomplete="new-password"
          />
        </div>
        <div style="display: flex; justify-content: space-between; gap: 8px">
          <button type="button" class="auth-btn" @click="subMode = 'login'">Back to Sign In</button>
          <button type="submit" class="auth-btn auth-btn-primary" :disabled="authStore.busy">
            Reset Owner Password
          </button>
        </div>
      </form>
    </section>

    <!-- Standard Login Screen -->
    <section v-else class="auth-card">
      <div class="auth-card-header">
        <img :src="afLogo" alt="AF Shoes Logo" class="auth-logo" />
        <div>
          <h1 class="auth-title">Sign In — AF Shoes ERP</h1>
          <p class="auth-sub">Offline Windows Desktop · Wholesale Ladies Footwear</p>
        </div>
      </div>
      <form class="auth-card-body" @submit.prevent="handleLoginSubmit">
        <div
          v-if="authStore.lastAuthError"
          :class="[
            'auth-alert',
            authStore.lastAuthErrorCode === 'ACCOUNT_LOCKED'
              ? 'auth-alert-warn'
              : 'auth-alert-danger'
          ]"
          role="alert"
        >
          {{ authStore.lastAuthError }}
        </div>
        <div class="auth-field">
          <label for="login-username">Username</label>
          <input
            id="login-username"
            v-model="loginUsername"
            type="text"
            class="auth-input"
            autocomplete="username"
            placeholder="Enter username"
            autofocus
          />
        </div>
        <div class="auth-field">
          <label for="login-password">Password</label>
          <div class="auth-pw-wrap">
            <input
              id="login-password"
              v-model="loginPassword"
              :type="loginShowPw ? 'text' : 'password'"
              class="auth-input"
              autocomplete="current-password"
              placeholder="Enter password"
            />
            <button type="button" class="auth-pw-btn" @click="loginShowPw = !loginShowPw">
              {{ loginShowPw ? 'Hide' : 'Show' }}
            </button>
          </div>
        </div>
        <button
          type="submit"
          class="auth-btn auth-btn-primary auth-btn-full"
          :disabled="authStore.busy"
        >
          {{ authStore.busy ? 'Signing In...' : 'Sign In' }}
        </button>
        <div style="text-align: center">
          <button type="button" class="auth-link-btn" @click="subMode = 'recover'">
            Owner lost password? Use one-time recovery code
          </button>
        </div>
      </form>
      <div class="auth-card-footer">
        <span>No public signup · No Remember Me</span>
        <span>5 attempts / 15-min lockout</span>
      </div>
    </section>
  </main>
</template>

<style scoped>
.auth-canvas {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  overflow-y: auto;
  background: linear-gradient(180deg, #ebeff2 0%, #dfe6ee 100%);
}
.auth-card {
  width: 100%;
  max-width: 450px;
  background: #ffffff;
  border: 1px solid #c8d1dc;
  border-radius: 10px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.1);
  overflow: hidden;
}
.auth-card-wide {
  max-width: 540px;
}
.auth-card-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px 14px;
  background: #fafbff;
  border-bottom: 1px solid #dde3ea;
}
.auth-logo {
  height: 40px;
  width: auto;
  object-fit: contain;
  flex-shrink: 0;
}
.auth-title {
  margin: 0;
  font-size: 16.5px;
  font-weight: 800;
  color: #111827;
}
.auth-sub {
  margin: 2px 0 0;
  font-size: 11.5px;
  color: #526071;
}
.auth-card-body {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.auth-card-footer {
  display: flex;
  justify-content: space-between;
  padding: 9px 20px;
  background: #f8fafc;
  border-top: 1px solid #dde3ea;
  font-size: 11px;
  color: #6b7280;
}
.auth-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.auth-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.auth-field label {
  font-size: 12px;
  font-weight: 700;
  color: #1f2937;
}
.auth-input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 1px solid #c8d1dc;
  border-radius: 7px;
  font-family: inherit;
  font-size: 12.5px;
  color: #1f2937;
  background: #fff;
}
.auth-input:focus-visible {
  outline: 2px solid #3a6cdd;
  outline-offset: 1px;
}
.auth-pw-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.auth-pw-wrap .auth-input {
  padding-inline-end: 58px;
}
.auth-pw-btn {
  position: absolute;
  inset-inline-end: 4px;
  height: 26px;
  padding: 0 8px;
  border: none;
  border-radius: 5px;
  background: #f1f5f9;
  color: #526071;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
}
.auth-pw-btn:hover {
  background: #e2e8f0;
}
.auth-btn {
  height: 34px;
  padding: 0 14px;
  border-radius: 7px;
  border: 1px solid #c8d1dc;
  background: #fff;
  color: #1f2937;
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.auth-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.auth-btn-primary {
  background: #3a6cdd;
  border-color: #2c57be;
  color: #fff;
}
.auth-btn-primary:hover:not(:disabled) {
  background: #2f5cc7;
}
.auth-btn-full {
  width: 100%;
  height: 36px;
}
.auth-btn-sm {
  height: 28px;
  padding: 0 10px;
  font-size: 11px;
}
.auth-link-btn {
  border: none;
  background: transparent;
  color: #3a6cdd;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  padding: 2px 4px;
}
.auth-link-btn:hover {
  text-decoration: underline;
}
.auth-alert {
  padding: 9px 12px;
  border-radius: 7px;
  font-size: 11.5px;
  line-height: 1.4;
  border: 1px solid transparent;
}
.auth-alert-info {
  background: #eff6ff;
  border-color: #bfdbfe;
  color: #1e40af;
}
.auth-alert-warn {
  background: #fffbeb;
  border-color: #fcd34d;
  color: #92400e;
}
.auth-alert-danger {
  background: #fef2f2;
  border-color: #fca5a5;
  color: #991b1b;
}
.auth-alert-success {
  background: #ecfdf5;
  border-color: #6ee7b7;
  color: #065f46;
}
.auth-checklist {
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: 11.5px;
  color: #6b7280;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.auth-checklist li.ok {
  color: #065f46;
  font-weight: 600;
}
.auth-recovery-box {
  background: #0f172a;
  color: #fde68a;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 1.2px;
  padding: 13px;
  border-radius: 8px;
  text-align: center;
  border: 2px dashed #f59e0b;
  user-select: all;
}
.auth-ack {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: #1f2937;
  cursor: pointer;
}
</style>
