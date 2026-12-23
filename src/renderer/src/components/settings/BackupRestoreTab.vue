<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type {
  BackupConfig,
  BackupDashboardDto,
  RestoreValidationReport,
  RetentionPreviewResult
} from '../../../../shared/backup'

type BkSubtab = 'overview' | 'history' | 'restore' | 'settings' | 'recovery'

const activeSubtab = ref<BkSubtab>('overview')
const dashboard = ref<BackupDashboardDto | null>(null)
const loading = ref(false)
const busy = ref(false)
const notice = ref<{ type: 'success' | 'error' | 'warn'; text: string } | null>(null)

// Manual Backup form
const destDir = ref('')
const includeImages = ref(true)
const encryptManual = ref(false)
const backupPwd = ref('')
const backupPwd2 = ref('')

// Restore Wizard
const restorePath = ref('')
const restorePwd = ref('')
const validationReport = ref<RestoreValidationReport | null>(null)
const ownerReauthPwd = ref('')
const confirmedReplace = ref(false)

// Settings / Retention
const formConfig = ref<BackupConfig>({
  dailyAutoBackupEnabled: true,
  keepDaily: 7,
  keepWeekly: 4,
  keepMonthly: 3,
  maxStorageMb: 2048
})
const retentionPreview = ref<RetentionPreviewResult | null>(null)

// Health Check
const healthResult = ref<{
  status: string
  message: string | null
  integrity: string
  fkIssues: number
} | null>(null)

function fmtMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

async function loadDashboard(): Promise<void> {
  if (!window.afErp?.backup) return
  loading.value = true
  try {
    const res = await window.afErp.backup.getDashboard()
    if (!res.ok || !res.data) {
      notice.value = { type: 'error', text: res.error || 'Could not load backup dashboard.' }
      return
    }
    dashboard.value = res.data
    if (!destDir.value) destDir.value = res.data.configuredBackupDir
    formConfig.value = { ...res.data.config }
  } finally {
    loading.value = false
  }
}

async function pickFolder(): Promise<void> {
  const res = await window.afErp?.backup.selectFolder()
  if (res?.ok && res.data) {
    destDir.value = res.data
  }
}

async function pickBackupFile(): Promise<void> {
  const res = await window.afErp?.backup.selectFile()
  if (res?.ok && res.data) {
    restorePath.value = res.data
    validationReport.value = null
  }
}

async function createManualBackup(): Promise<void> {
  notice.value = null
  if (encryptManual.value && (backupPwd.value.length < 8 || backupPwd.value !== backupPwd2.value)) {
    notice.value = { type: 'error', text: 'Encrypted backup requires matching password (minimum 8 characters).' }
    return
  }
  busy.value = true
  try {
    const res = await window.afErp?.backup.createManual({
      destinationDir: destDir.value || undefined,
      includeImages: includeImages.value,
      encrypt: encryptManual.value,
      password: encryptManual.value ? backupPwd.value : undefined
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Backup failed.' }
      return
    }
    backupPwd.value = ''
    backupPwd2.value = ''
    notice.value = { type: 'success', text: `Backup created & verified: ${res.data.filename}` }
    await loadDashboard()
  } finally {
    busy.value = false
  }
}

async function verifyItem(filePath: string): Promise<void> {
  busy.value = true
  try {
    const res = await window.afErp?.backup.verify(filePath)
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Verification failed.' }
      return
    }
    notice.value = {
      type: res.data.ok ? 'success' : 'error',
      text: res.data.ok ? 'Backup verified OK (integrity, checksums & FK checks passed).' : res.data.error || 'Verification failed.'
    }
  } finally {
    busy.value = false
  }
}

async function deleteItem(filePath: string): Promise<void> {
  busy.value = true
  try {
    const res = await window.afErp?.backup.deleteBackup(filePath)
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Could not delete backup.' }
      return
    }
    notice.value = { type: 'success', text: 'Backup removed.' }
    await loadDashboard()
  } finally {
    busy.value = false
  }
}

async function runValidateRestore(): Promise<void> {
  if (!restorePath.value) {
    notice.value = { type: 'error', text: 'Select a backup file first.' }
    return
  }
  busy.value = true
  try {
    const res = await window.afErp?.backup.validateRestore({
      backupPath: restorePath.value,
      password: restorePwd.value || undefined
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Validation failed.' }
      return
    }
    validationReport.value = res.data
    confirmedReplace.value = false
  } finally {
    busy.value = false
  }
}

async function runExecuteRestore(): Promise<void> {
  if (!confirmedReplace.value || !ownerReauthPwd.value) {
    notice.value = { type: 'error', text: 'Confirm replacement and enter Owner password.' }
    return
  }
  busy.value = true
  try {
    const res = await window.afErp?.backup.executeRestore({
      backupPath: restorePath.value,
      password: restorePwd.value || undefined,
      ownerCurrentPassword: ownerReauthPwd.value,
      confirmedReplace: true
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Restore failed and rolled back.' }
      return
    }
    ownerReauthPwd.value = ''
    restorePwd.value = ''
    notice.value = { type: 'success', text: 'Restore completed safely. Please log in again.' }
  } finally {
    busy.value = false
  }
}

async function saveSettings(): Promise<void> {
  busy.value = true
  try {
    const res = await window.afErp?.backup.updateSettings({
      ...formConfig.value,
      backupDir: destDir.value || formConfig.value.backupDir
    })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Could not save settings.' }
      return
    }
    notice.value = { type: 'success', text: 'Backup & retention settings saved.' }
    await loadDashboard()
  } finally {
    busy.value = false
  }
}

async function runPreviewRetention(): Promise<void> {
  const res = await window.afErp?.backup.previewRetention(formConfig.value)
  if (res?.ok && res.data) retentionPreview.value = res.data
}

async function executeHealthCheck(): Promise<void> {
  const res = await window.afErp?.backup.runHealthCheck()
  if (res?.ok && res.data) healthResult.value = res.data
}

onMounted(() => {
  void loadDashboard()
})
</script>

<template>
  <div class="bk-root">
    <div v-if="notice" class="st-notice" :class="notice.type">
      {{ notice.text }}
    </div>

    <div v-if="dashboard?.recoveryRequired" class="st-notice warn">
      {{ dashboard.recoveryMessage }}
    </div>

    <div class="bk-subtabs" role="tablist">
      <button type="button" class="bk-tab" :class="{ active: activeSubtab === 'overview' }" @click="activeSubtab = 'overview'">Overview &amp; Backup</button>
      <button type="button" class="bk-tab" :class="{ active: activeSubtab === 'history' }" @click="activeSubtab = 'history'">History ({{ dashboard?.totalBackups ?? 0 }})</button>
      <button type="button" class="bk-tab" :class="{ active: activeSubtab === 'restore' }" @click="activeSubtab = 'restore'">Restore Wizard</button>
      <button type="button" class="bk-tab" :class="{ active: activeSubtab === 'settings' }" @click="activeSubtab = 'settings'">Auto &amp; Retention</button>
      <button type="button" class="bk-tab" :class="{ active: activeSubtab === 'recovery' }" @click="activeSubtab = 'recovery'">Recovery</button>
    </div>

    <div v-if="activeSubtab === 'overview'" class="st-card">
      <h3>Backup &amp; Restore — Manual Backup (Owner Only)</h3>
      <div class="bk-stats">
        <div class="bk-stat"><div class="lbl">Default Folder</div><div class="val ltr">{{ dashboard?.configuredBackupDir || 'Documents\\AF-Shoes-ERP-Backups' }}</div></div>
        <div class="bk-stat"><div class="lbl">Latest Valid</div><div class="val">{{ dashboard?.latestBackup?.createdAtUtc.slice(0, 16).replace('T', ' ') || 'None' }}</div></div>
        <div class="bk-stat"><div class="lbl">Total Stored</div><div class="val">{{ fmtMb(dashboard?.totalBytes ?? 0) }}</div></div>
        <div class="bk-stat"><div class="lbl">Free Disk</div><div class="val">{{ dashboard?.freeDiskBytes != null ? fmtMb(dashboard.freeDiskBytes) : '—' }}</div></div>
      </div>

      <p v-if="dashboard?.sameDiskWarning" class="bk-warn">
        Same-disk warning: Backups on the same physical disk do not protect against disk failure. Keep periodic encrypted copies on a USB/external drive.
      </p>

      <div class="bk-grid">
        <label class="bk-field">
          <span>Destination Folder</span>
          <div class="bk-row">
            <input v-model="destDir" type="text" class="bk-input ltr" />
            <button type="button" class="bk-btn" @click="pickFolder">Browse</button>
          </div>
        </label>
        <label class="bk-field">
          <span>Product Images</span>
          <select v-model="includeImages" class="bk-input">
            <option :value="true">Include product-images/ (Recommended)</option>
            <option :value="false">Database Only</option>
          </select>
        </label>
        <label class="bk-field">
          <span>Encryption (Manual / Off-site)</span>
          <select v-model="encryptManual" class="bk-input">
            <option :value="false">Unencrypted (.afbak)</option>
            <option :value="true">AES-256-GCM Encrypted (.afbak.enc)</option>
          </select>
        </label>
      </div>

      <div v-if="encryptManual" class="bk-grid" style="margin-top: 8px">
        <label class="bk-field">
          <span>Backup Password (min 8 chars, never stored)</span>
          <input v-model="backupPwd" type="password" class="bk-input" />
        </label>
        <label class="bk-field">
          <span>Confirm Password</span>
          <input v-model="backupPwd2" type="password" class="bk-input" />
        </label>
        <div class="bk-warn">Lost password = permanently unrecoverable encrypted backup.</div>
      </div>

      <div style="margin-top: 10px">
        <button type="button" class="bk-btn primary" :disabled="busy || loading" @click="createManualBackup">
          {{ busy ? 'Working...' : 'Backup Now' }}
        </button>
      </div>
    </div>

    <div v-else-if="activeSubtab === 'history'" class="st-card">
      <h3>Backup History</h3>
      <table class="bk-table">
        <thead>
          <tr><th>File</th><th>Date (UTC)</th><th>Trigger</th><th>Format</th><th>Size</th><th>Schema</th><th>Actions</th></tr>
        </thead>
        <tbody>
          <tr v-for="b in dashboard?.backups ?? []" :key="b.filePath">
            <td class="ltr">{{ b.filename }}</td>
            <td class="ltr">{{ b.createdAtUtc.slice(0, 16).replace('T', ' ') }}</td>
            <td>{{ b.trigger }}</td>
            <td>{{ b.encrypted ? 'AES-256-GCM' : b.isLegacyRaw ? 'Legacy .bak' : 'Unencrypted' }}</td>
            <td class="ltr">{{ fmtMb(b.byteSize) }}</td>
            <td>v{{ b.schemaVersion }}</td>
            <td>
              <button type="button" class="bk-btn sm" @click="verifyItem(b.filePath)">Verify</button>
              <button type="button" class="bk-btn sm danger" @click="deleteItem(b.filePath)">Delete</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else-if="activeSubtab === 'restore'" class="st-card">
      <h3>Coordinated Restore Wizard (Database + product-images/)</h3>
      <div class="bk-grid">
        <label class="bk-field">
          <span>Backup Archive (.afbak / .afbak.enc / .bak)</span>
          <div class="bk-row">
            <input v-model="restorePath" type="text" class="bk-input ltr" />
            <button type="button" class="bk-btn" @click="pickBackupFile">Browse</button>
          </div>
        </label>
        <label class="bk-field">
          <span>Archive Password (if encrypted)</span>
          <input v-model="restorePwd" type="password" class="bk-input" />
        </label>
      </div>
      <div style="margin-top: 8px">
        <button type="button" class="bk-btn primary" :disabled="busy" @click="runValidateRestore">Step 1: Validate Backup</button>
      </div>

      <div v-if="validationReport" style="margin-top: 12px">
        <div v-for="c in validationReport.checks" :key="c.key" class="bk-check" :class="c.ok ? 'ok' : 'fail'">
          {{ c.ok ? '✓' : '✗' }} <strong>{{ c.label }}:</strong> {{ c.detail }}
        </div>

        <div v-if="validationReport.canProceed" style="margin-top: 10px">
          <p class="bk-warn">Restoring replaces active DB &amp; images after creating a safety backup, and logs out your session.</p>
          <label class="bk-field" style="max-width: 320px">
            <span>Owner Password Re-Authentication</span>
            <input v-model="ownerReauthPwd" type="password" class="bk-input" />
          </label>
          <label style="display: flex; gap: 6px; margin: 8px 0">
            <input v-model="confirmedReplace" type="checkbox" />
            <span>I confirm replacing current ERP data with this verified backup.</span>
          </label>
          <button type="button" class="bk-btn danger" :disabled="busy" @click="runExecuteRestore">Step 2: Execute Restore</button>
        </div>
      </div>
    </div>

    <div v-else-if="activeSubtab === 'settings'" class="st-card">
      <h3>Automatic Daily Backup &amp; Retention Policy</h3>
      <div class="bk-grid">
        <label class="bk-field">
          <span>Daily Startup Auto-Backup (Unencrypted Local)</span>
          <select v-model="formConfig.dailyAutoBackupEnabled" class="bk-input">
            <option :value="true">Enabled</option>
            <option :value="false">Disabled</option>
          </select>
        </label>
        <label class="bk-field"><span>Keep Daily</span><input v-model.number="formConfig.keepDaily" type="number" class="bk-input" min="1" /></label>
        <label class="bk-field"><span>Keep Weekly</span><input v-model.number="formConfig.keepWeekly" type="number" class="bk-input" min="0" /></label>
        <label class="bk-field"><span>Keep Monthly</span><input v-model.number="formConfig.keepMonthly" type="number" class="bk-input" min="0" /></label>
        <label class="bk-field"><span>Max Storage Cap (MB)</span><input v-model.number="formConfig.maxStorageMb" type="number" class="bk-input" min="100" /></label>
      </div>
      <div class="bk-row" style="margin-top: 10px">
        <button type="button" class="bk-btn primary" @click="saveSettings">Save Settings</button>
        <button type="button" class="bk-btn" @click="runPreviewRetention">Preview Cleanup</button>
      </div>
      <p v-if="retentionPreview" style="margin-top: 8px; font-size: 12px">
        Keep: {{ retentionPreview.toKeep.length }} | Eligible to prune: {{ retentionPreview.toDelete.length }}
        <span v-if="retentionPreview.capConflict" class="bk-warn"> — {{ retentionPreview.capConflictMessage }}</span>
      </p>
    </div>

    <div v-else class="st-card">
      <h3>Recovery &amp; Health Check</h3>
      <p style="font-size: 12px">Checks live SQLite integrity, foreign keys, and any unfinished <code>restore-in-progress.json</code> journal.</p>
      <button type="button" class="bk-btn primary" @click="executeHealthCheck">Run Health Check</button>
      <div v-if="healthResult" class="bk-check ok" style="margin-top: 10px">
        Status: <strong>{{ healthResult.status }}</strong> | Integrity: {{ healthResult.integrity }} | FK Issues: {{ healthResult.fkIssues }}
        <div v-if="healthResult.message">{{ healthResult.message }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.bk-subtabs { display: flex; gap: 6px; margin-bottom: 10px; flex-wrap: wrap; }
.bk-tab { border: 1px solid #cbd5e1; background: #fff; padding: 6px 12px; border-radius: 6px; cursor: pointer; font-weight: 600; }
.bk-tab.active { background: #1e3a5f; color: #fff; border-color: #1e3a5f; }
.bk-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 8px 0; }
.bk-stat { border: 1px solid #d4dde8; border-radius: 6px; padding: 8px; background: #f8fafc; }
.bk-stat .lbl { font-size: 10px; color: #64748b; text-transform: uppercase; font-weight: 700; }
.bk-stat .val { font-size: 12.5px; font-weight: 700; margin-top: 2px; word-break: break-all; }
.bk-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.bk-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; }
.bk-row { display: flex; gap: 6px; }
.bk-input { border: 1px solid #cbd5e1; border-radius: 5px; padding: 6px 8px; font-size: 12px; width: 100%; }
.bk-btn { border: 1px solid #cbd5e1; background: #fff; padding: 6px 12px; border-radius: 5px; cursor: pointer; font-weight: 600; font-size: 12px; }
.bk-btn.primary { background: #2563eb; color: #fff; border-color: #2563eb; }
.bk-btn.danger { background: #dc2626; color: #fff; border-color: #dc2626; }
.bk-btn.sm { padding: 3px 8px; font-size: 11px; margin-right: 4px; }
.bk-warn { background: #fef3c7; border: 1px solid #f59e0b; color: #78350f; padding: 7px 10px; border-radius: 6px; font-size: 12px; }
.bk-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.bk-table th, .bk-table td { border-bottom: 1px solid #e2e8f0; padding: 7px; text-align: left; }
.bk-check { padding: 5px 8px; border-radius: 4px; margin: 4px 0; font-size: 12px; }
.bk-check.ok { background: #f0fdf4; color: #166534; }
.bk-check.fail { background: #fef2f2; color: #991b1b; }
.ltr { direction: ltr; unicode-bidi: isolate; font-family: Consolas, monospace; }
</style>
