<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { PaperSize, PrintColorMode, PrinterInfoDto, PrintOrientation, PrintSettingsInput } from '../../../../shared/print'

const busy = ref(false)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)
const printers = ref<PrinterInfoDto[]>([])
const previewHtml = ref('')

const form = ref<PrintSettingsInput>({
  defaultPrinterName: '',
  paperSize: 'A4',
  orientation: 'portrait',
  marginMm: 12,
  scalePct: 100,
  copies: 1,
  colorMode: 'color',
  showPageNumbers: true,
  showDate: true,
  showLogo: true,
  businessName: 'AF Shoes Wholesale',
  businessPhone: '',
  businessAddress: '',
  headerText: '',
  footerText: 'Thank you for your business — شکریہ!'
})

async function refreshPrinters(): Promise<void> {
  const res = await window.afErp?.print.listPrinters()
  if (res?.ok && res.data) {
    printers.value = res.data
  }
}

async function refreshPreview(): Promise<void> {
  const res = await window.afErp?.print.getPreviewHtml({ ...form.value })
  if (res?.ok && res.data) {
    previewHtml.value = res.data
  }
}

async function loadAll(): Promise<void> {
  if (!window.afErp?.print) return
  const res = await window.afErp.print.getSettings()
  if (res?.ok && res.data) {
    const { updatedByName: _u, updatedAt: _a, ...rest } = res.data
    form.value = rest
  }
  await Promise.all([refreshPrinters(), refreshPreview()])
}

async function saveSettings(): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.print.saveSettings({ ...form.value })
    if (!res?.ok) {
      notice.value = { type: 'error', text: res?.error || 'Could not save print settings.' }
      return
    }
    notice.value = { type: 'success', text: 'Print settings saved locally (persists across restarts).' }
    await refreshPreview()
  } finally {
    busy.value = false
  }
}

async function resetDefaults(): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.print.resetSettings()
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Could not reset settings.' }
      return
    }
    const { updatedByName: _u, updatedAt: _a, ...rest } = res.data
    form.value = rest
    notice.value = { type: 'success', text: 'Print settings reset to defaults.' }
    await refreshPreview()
  } finally {
    busy.value = false
  }
}

async function printTest(silent: boolean): Promise<void> {
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.print.printTestPage(silent)
    if (res?.ok) {
      notice.value = { type: 'success', text: 'Test page sent to printer.' }
    } else if (res?.data?.cancelled) {
      notice.value = { type: 'error', text: 'Print cancelled by user.' }
    } else {
      notice.value = { type: 'error', text: res?.error || 'Printing failed.' }
    }
  } finally {
    busy.value = false
  }
}

onMounted(loadAll)
</script>

<template>
  <div class="ps-wrap">
    <div v-if="notice" class="ps-alert" :class="notice.type === 'success' ? 'ps-ok' : 'ps-err'">{{ notice.text }}</div>

    <div class="ps-grid">
      <div class="ps-panel">
        <h3 style="margin:0 0 8px;font-size:14px">Printer &amp; Page Setup (Owner-only)</h3>

        <div class="ps-field">
          <label>Default Printer</label>
          <div style="display:flex;gap:6px">
            <select v-model="form.defaultPrinterName" class="ps-select" style="flex:1">
              <option value="">System Default / Print Dialog</option>
              <option v-for="p in printers" :key="p.name" :value="p.name">
                {{ p.displayName }}{{ p.isDefault ? ' (Default)' : '' }}
              </option>
            </select>
            <button type="button" class="ps-btn" @click="refreshPrinters">Refresh</button>
          </div>
          <span class="ps-muted">{{ printers.length }} installed Windows printer(s) detected.</span>
        </div>

        <div class="ps-row-2">
          <div class="ps-field">
            <label>Paper Size</label>
            <select v-model="form.paperSize as PaperSize" class="ps-select" @change="refreshPreview">
              <option value="A4">A4</option>
              <option value="A5">A5</option>
              <option value="Letter">Letter</option>
              <option value="Thermal80mm">Thermal 80mm</option>
              <option value="Thermal58mm">Thermal 58mm</option>
            </select>
          </div>
          <div class="ps-field">
            <label>Orientation</label>
            <select v-model="form.orientation as PrintOrientation" class="ps-select" @change="refreshPreview">
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </div>
        </div>

        <div class="ps-row-3">
          <div class="ps-field">
            <label>Margin (mm)</label>
            <input v-model.number="form.marginMm" type="number" min="0" max="40" class="ps-input" @change="refreshPreview" />
          </div>
          <div class="ps-field">
            <label>Scale (%)</label>
            <input v-model.number="form.scalePct" type="number" min="50" max="150" class="ps-input" @change="refreshPreview" />
          </div>
          <div class="ps-field">
            <label>Copies</label>
            <input v-model.number="form.copies" type="number" min="1" max="20" class="ps-input" />
          </div>
        </div>

        <div class="ps-row-2">
          <div class="ps-field">
            <label>Color Mode</label>
            <select v-model="form.colorMode as PrintColorMode" class="ps-select" @change="refreshPreview">
              <option value="color">Color</option>
              <option value="grayscale">Black &amp; White (Grayscale)</option>
            </select>
          </div>
          <div class="ps-checks">
            <label><input v-model="form.showPageNumbers" type="checkbox" @change="refreshPreview" /> Page numbers</label>
            <label><input v-model="form.showDate" type="checkbox" @change="refreshPreview" /> Show date</label>
            <label><input v-model="form.showLogo" type="checkbox" @change="refreshPreview" /> Business logo</label>
          </div>
        </div>

        <h4 style="margin:10px 0 4px;font-size:12.5px">Business Branding &amp; Header/Footer</h4>
        <div class="ps-field"><label>Business Name *</label><input v-model="form.businessName" class="ps-input" @change="refreshPreview" /></div>
        <div class="ps-row-2">
          <div class="ps-field"><label>Phone</label><input v-model="form.businessPhone" class="ps-input" @change="refreshPreview" /></div>
          <div class="ps-field"><label>Address</label><input v-model="form.businessAddress" class="ps-input" @change="refreshPreview" /></div>
        </div>
        <div class="ps-field"><label>Header Text</label><input v-model="form.headerText" class="ps-input" placeholder="Optional header note..." @change="refreshPreview" /></div>
        <div class="ps-field"><label>Footer Text</label><input v-model="form.footerText" class="ps-input" @change="refreshPreview" /></div>

        <div class="ps-actions">
          <button type="button" class="ps-btn ps-btn-primary" :disabled="busy" @click="saveSettings">Save Defaults</button>
          <button type="button" class="ps-btn" :disabled="busy" @click="resetDefaults">Reset Defaults</button>
          <button type="button" class="ps-btn" :disabled="busy" @click="printTest(false)">Print Dialog Test</button>
          <button type="button" class="ps-btn" :disabled="busy || !form.defaultPrinterName" @click="printTest(true)">Silent Test</button>
        </div>
      </div>

      <div class="ps-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <h3 style="margin:0;font-size:14px">Live Print Preview</h3>
          <button type="button" class="ps-btn" @click="refreshPreview">Refresh Preview</button>
        </div>
        <iframe
          class="ps-preview"
          title="Print Setup Live Preview"
          sandbox=""
          :srcdoc="previewHtml"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.ps-wrap { display: flex; flex-direction: column; gap: 10px; }
.ps-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.ps-panel { background: #fff; border: 1px solid #dde3ea; border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 8px; }
.ps-row-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.ps-row-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.ps-field { display: flex; flex-direction: column; gap: 3px; }
.ps-field label { font-size: 11px; font-weight: 700; color: #334155; }
.ps-input, .ps-select { height: 32px; padding: 0 8px; border: 1px solid #c8d1dc; border-radius: 7px; font-size: 12px; background: #fff; }
.ps-checks { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; justify-content: center; }
.ps-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.ps-btn { height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid #c8d1dc; background: #fff; font-size: 12px; font-weight: 700; cursor: pointer; }
.ps-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.ps-btn-primary { background: #3a6cdd; border-color: #2c57be; color: #fff; }
.ps-preview { width: 100%; height: 470px; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
.ps-alert { padding: 8px 11px; border-radius: 7px; font-size: 11.5px; border: 1px solid transparent; }
.ps-ok { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
.ps-err { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
.ps-muted { font-size: 10.5px; color: #64748b; }
</style>
