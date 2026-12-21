<script setup lang="ts">
import { ref } from 'vue'
import { Lock } from 'lucide-vue-next'
import { useAuthStore } from '../../stores/authStore'

const authStore = useAuthStore()
const password = ref('')
const showPw = ref(false)
const errorMsg = ref('')

async function handleUnlock(): Promise<void> {
  errorMsg.value = ''
  if (!password.value) {
    errorMsg.value = 'Enter your password to unlock.'
    return
  }
  const res = await authStore.unlock(password.value)
  if (!res.ok) {
    errorMsg.value = res.error ?? 'Unable to unlock session.'
    return
  }
  password.value = ''
}
</script>

<template>
  <div class="lock-overlay" role="dialog" aria-modal="true" aria-label="Session locked">
    <div class="lock-card">
      <div class="lock-header">
        <span class="lock-icon-wrap" aria-hidden="true">
          <Lock :size="18" />
        </span>
        <div>
          <h2 class="lock-title">Session Locked</h2>
          <p class="lock-sub">
            {{ authStore.session?.displayName }} ({{ authStore.session?.role.toUpperCase() }}) —
            Enter your password to resume
          </p>
        </div>
      </div>
      <form class="lock-body" @submit.prevent="handleUnlock">
        <div v-if="errorMsg" class="lock-error" role="alert">{{ errorMsg }}</div>
        <div class="lock-field">
          <label for="unlock-password">Password</label>
          <div class="lock-pw-wrap">
            <input
              id="unlock-password"
              v-model="password"
              :type="showPw ? 'text' : 'password'"
              class="lock-input"
              autocomplete="current-password"
              autofocus
            />
            <button type="button" class="lock-pw-btn" @click="showPw = !showPw">
              {{ showPw ? 'Hide' : 'Show' }}
            </button>
          </div>
        </div>
        <div class="lock-actions">
          <button type="button" class="lock-btn lock-btn-danger" @click="authStore.logout()">
            Sign Out / Switch User
          </button>
          <button type="submit" class="lock-btn lock-btn-primary" :disabled="authStore.busy">
            {{ authStore.busy ? 'Unlocking...' : 'Unlock Session' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.lock-overlay {
  position: fixed;
  inset: 30px 0 0 0;
  background: rgba(235, 239, 242, 0.94);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 300;
  padding: 16px;
}
.lock-card {
  width: 100%;
  max-width: 440px;
  background: #fff;
  border: 1px solid #c8d1dc;
  border-radius: 10px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14);
  overflow: hidden;
}
.lock-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  background: #fafbff;
  border-bottom: 1px solid #dde3ea;
}
.lock-icon-wrap {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: linear-gradient(135deg, #ed5472, #e24675);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.lock-title {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  color: #111827;
}
.lock-sub {
  margin: 2px 0 0;
  font-size: 11.5px;
  color: #526071;
}
.lock-body {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.lock-error {
  padding: 8px 11px;
  border-radius: 7px;
  background: #fef2f2;
  border: 1px solid #fca5a5;
  color: #991b1b;
  font-size: 11.5px;
}
.lock-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.lock-field label {
  font-size: 12px;
  font-weight: 700;
  color: #1f2937;
}
.lock-pw-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.lock-input {
  width: 100%;
  height: 34px;
  padding: 0 58px 0 10px;
  border: 1px solid #c8d1dc;
  border-radius: 7px;
  font-family: inherit;
  font-size: 12.5px;
}
.lock-pw-btn {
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
.lock-actions {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.lock-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 7px;
  border: 1px solid #c8d1dc;
  background: #fff;
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.lock-btn-primary {
  background: #3a6cdd;
  border-color: #2c57be;
  color: #fff;
}
.lock-btn-danger {
  background: #dc2626;
  border-color: #b91c1c;
  color: #fff;
}
</style>
