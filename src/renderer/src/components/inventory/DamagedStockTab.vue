<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { AlertTriangle, RotateCcw, Save } from 'lucide-vue-next'
import type { DamagedExceptionRecord, DamageStage } from '@shared/damaged'
import { SHOE_SIZES } from '@shared/inventory'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'
import { usePurchaseStore } from '../../stores/purchaseStore'
import { useStockStore } from '../../stores/stockStore'

const appStore = useAppStore()
const catalogStore = useCatalogStore()
const stockStore = useStockStore()
const purchaseStore = usePurchaseStore()

const records = ref<DamagedExceptionRecord[]>([])
const today = new Date().toISOString().slice(0, 10)

const recordNo = ref(`DMG-${today.replace(/-/g, '')}-${String(Math.floor(Math.random() * 900) + 100)}`)
const exceptionDate = ref(today)
const stage = ref<DamageStage>('in_stock')
const designId = ref(0)
const colorId = ref(0)
const size = ref<36 | 37 | 38 | 39 | 40 | 41>(38)
const quantityPairs = ref(1)
const locationId = ref<number>(0)
const factoryId = ref<number>(0)
const purchaseId = ref<number>(0)
const recoverableAmountRef = ref<number | null>(null)
const reason = ref('')
const notes = ref('')

const errorMsg = ref<string | null>(null)
const saving = ref(false)
const confirmOpen = ref(false)

const reversingTarget = ref<DamagedExceptionRecord | null>(null)
const reversalReason = ref('')

async function loadRecords(): Promise<void> {
  if (!window.afErp?.damaged) return
  const res = await window.afErp.damaged.listExceptions()
  if (res.ok && res.data) records.value = res.data
}

onMounted(async () => {
  await Promise.all([
    catalogStore.fetchCatalog(),
    stockStore.loadLocations(),
    purchaseStore.loadPurchases(),
    loadRecords()
  ])
  if (catalogStore.designs.length > 0) {
    designId.value = catalogStore.designs[0].id
    colorId.value = catalogStore.designs[0].colors[0]?.id ?? 0
  }
  if (stockStore.locations.length > 0) locationId.value = stockStore.locations[0].id
  if (purchaseStore.factories.length > 0) factoryId.value = purchaseStore.factories[0].id
})

const selectedDesign = computed(() => catalogStore.designs.find((d) => d.id === designId.value) ?? null)
const availableColors = computed(() => selectedDesign.value?.colors ?? [])

function onDesignChange(): void {
  colorId.value = availableColors.value[0]?.id ?? 0
}

async function submitException(): Promise<void> {
  confirmOpen.value = false
  if (!window.afErp?.damaged) return
  errorMsg.value = null
  saving.value = true
  try {
    const res = await window.afErp.damaged.createException({
      recordNo: recordNo.value.trim(),
      idempotencyKey: `dmg-${recordNo.value.trim()}-${designId.value}-${size.value}`,
      exceptionDate: exceptionDate.value,
      stage: stage.value,
      designId: designId.value,
      colorId: colorId.value,
      size: size.value,
      quantityPairs: Number(quantityPairs.value),
      locationId: stage.value === 'in_stock' ? locationId.value || null : null,
      factoryId: factoryId.value > 0 ? factoryId.value : null,
      purchaseId: purchaseId.value > 0 ? purchaseId.value : null,
      inwardBatchId: null,
      recoverableAmountRef: recoverableAmountRef.value,
      reason: reason.value.trim(),
      notes: notes.value.trim()
    })
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Failed to record damage/wastage.'
      return
    }
    appStore.showNotice(`Recorded Damaged/Wasted Exception ${res.data?.recordNo}.`)
    reason.value = ''
    notes.value = ''
    recordNo.value = `DMG-${today.replace(/-/g, '')}-${String(Math.floor(Math.random() * 900) + 100)}`
    await Promise.all([loadRecords(), stockStore.loadOverview()])
  } finally {
    saving.value = false
  }
}

async function confirmReversal(): Promise<void> {
  if (!reversingTarget.value || !window.afErp?.damaged) return
  const res = await window.afErp.damaged.reverseException({
    exceptionId: reversingTarget.value.id,
    reason: reversalReason.value.trim()
  })
  if (!res.ok) {
    errorMsg.value = res.error ?? 'Reversal failed.'
    return
  }
  appStore.showNotice(`Reversed ${reversingTarget.value.recordNo} with full audit trail.`)
  reversingTarget.value = null
  reversalReason.value = ''
  await Promise.all([loadRecords(), stockStore.loadOverview()])
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px; display: flex; align-items: center; gap: 6px">
          <AlertTriangle :size="16" style="color: #dc2626" />
          Damaged / Wasted Stock (Owner-Authorized Exception Workflow)
        </h2>
        <div style="font-size: 11px; color: #64748b">
          NOT a packing type and NOT sellable stock. Normal business uses only complete 6-pair packets and 12-pair items.
        </div>
      </div>
    </div>

    <div v-if="errorMsg" class="form-alert-error" role="alert">{{ errorMsg }}</div>

    <form class="design-form-grid" style="margin-bottom: 14px" @submit.prevent="confirmOpen = true">
      <div class="form-col">
        <div class="form-row-2">
          <label class="form-field"><span>Exception Record No. *</span><input v-model="recordNo" class="erp-input" /></label>
          <label class="form-field"><span>Date *</span><input v-model="exceptionDate" type="date" class="erp-input" /></label>
        </div>

        <label class="form-field">
          <span>Situation *</span>
          <select v-model="stage" class="erp-input">
            <option value="in_stock">A — Discovered After Stock Inward (reduces sellable stock)</option>
            <option value="at_factory">B — Damaged at Factory Before Inward (no stock change)</option>
          </select>
        </label>

        <div class="form-row-2">
          <label class="form-field">
            <span>Design / Article *</span>
            <select v-model="designId" class="erp-input" @change="onDesignChange">
              <option v-for="d in catalogStore.designs" :key="d.id" :value="d.id">{{ d.articleCode }} — {{ d.name }}</option>
            </select>
          </label>
          <label class="form-field">
            <span>Color *</span>
            <select v-model="colorId" class="erp-input">
              <option v-for="c in availableColors" :key="c.id" :value="c.id">{{ c.colorName }}</option>
            </select>
          </label>
        </div>

        <div class="form-row-2">
          <label class="form-field">
            <span>Exact Damaged Size *</span>
            <select v-model="size" class="erp-input">
              <option v-for="s in SHOE_SIZES" :key="s" :value="s">Size {{ s }}</option>
            </select>
          </label>
          <label class="form-field">
            <span>Damaged Pairs (Integer) *</span>
            <input v-model.number="quantityPairs" type="number" min="1" step="1" class="erp-input num-cell" />
          </label>
        </div>
      </div>

      <div class="form-col">
        <div class="form-row-2">
          <label v-if="stage === 'in_stock'" class="form-field">
            <span>Stock Location *</span>
            <select v-model="locationId" class="erp-input">
              <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">{{ loc.name }}</option>
            </select>
          </label>
          <label class="form-field">
            <span>Related Factory {{ stage === 'at_factory' ? '*' : '(Optional)' }}</span>
            <select v-model="factoryId" class="erp-input">
              <option :value="0">— None —</option>
              <option v-for="f in purchaseStore.factories" :key="f.id" :value="f.id">{{ f.name }}</option>
            </select>
          </label>
        </div>

        <div class="form-row-2">
          <label class="form-field">
            <span>Related Purchase (Optional)</span>
            <select v-model="purchaseId" class="erp-input">
              <option :value="0">— None —</option>
              <option v-for="p in purchaseStore.purchases" :key="p.id" :value="p.id">{{ p.purchaseNo }}</option>
            </select>
          </label>
          <label class="form-field">
            <span>Recoverable Loss Ref (PKR, Optional)</span>
            <input v-model.number="recoverableAmountRef" type="number" min="0" step="0.01" class="erp-input num-cell" placeholder="No auto-deduction" />
          </label>
        </div>

        <label class="form-field">
          <span>Reason for Damage / Wastage *</span>
          <input v-model="reason" class="erp-input" placeholder="e.g. Torn strap / sole defect discovered" />
        </label>
        <label class="form-field">
          <span>Notes (Optional)</span>
          <input v-model="notes" class="erp-input" />
        </label>
      </div>

      <div class="form-footer-bar">
        <button type="submit" class="btn-danger-outline" style="height: 32px; font-weight: 700" :disabled="saving">
          <Save :size="14" /> {{ saving ? 'Recording...' : 'Authorize & Post Damage Exception' }}
        </button>
      </div>
    </form>

    <div class="table-scroll">
      <table class="erp-table">
        <thead>
          <tr>
            <th>Record No.</th><th>Date</th><th>Stage</th><th>Article / Color</th>
            <th>Size</th><th>Qty</th><th>Location / Factory</th><th>Status</th><th>Reason</th><th>Action</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="records.length === 0">
            <td colspan="10" class="table-empty-cell">No damaged/wasted stock exceptions recorded.</td>
          </tr>
          <tr v-for="r in records" :key="r.id">
            <td><strong>{{ r.recordNo }}</strong></td>
            <td class="num-cell">{{ r.exceptionDate }}</td>
            <td>
              <span class="status-badge" :class="r.stage === 'in_stock' ? 'status-pending' : 'status-draft'">
                {{ r.stage === 'in_stock' ? 'In Stock Loss' : 'At Factory' }}
              </span>
            </td>
            <td>{{ r.articleCode }} — {{ r.colorName }}</td>
            <td class="num-cell">{{ r.size }}</td>
            <td class="num-cell"><strong>{{ r.quantityPairs }} pr</strong></td>
            <td style="font-size: 10px">{{ r.locationName || r.factoryName || '—' }}</td>
            <td>
              <span class="status-badge" :class="r.status === 'posted' ? 'status-transit' : 'status-draft'">
                {{ r.status === 'posted' ? 'Posted' : 'Reversed' }}
              </span>
            </td>
            <td style="font-size: 10px">{{ r.reason }}</td>
            <td>
              <button
                v-if="r.status === 'posted'"
                type="button"
                class="row-action-btn row-btn-slate"
                @click="reversingTarget = r; reversalReason = ''"
              >
                <RotateCcw :size="11" /> Reverse
              </button>
              <span v-else style="font-size: 9.5px; color: #64748b">Audit Kept</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="confirmOpen" class="modal-backdrop" @click.self="confirmOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Owner Authorization Required</h3>
        <p>
          Post damage exception <strong>{{ recordNo }}</strong> for
          <strong>{{ quantityPairs }} pair(s)</strong> (Size {{ size }})?
          <br />
          <span v-if="stage === 'in_stock'">This will reduce sellable stock immediately.</span>
          <span v-else>Recorded at factory — sellable stock will NOT change.</span>
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="submitException">Authorize &amp; Post</button>
        </div>
      </div>
    </div>

    <div v-if="reversingTarget" class="modal-backdrop" @click.self="reversingTarget = null">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Reverse {{ reversingTarget.recordNo }}</h3>
        <p>Posted records are never deleted. Provide a reason to create a controlled reversal audit entry.</p>
        <label class="form-field">
          <span>Reversal Reason *</span>
          <input v-model="reversalReason" class="erp-input" placeholder="e.g. Entered on wrong size" />
        </label>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="reversingTarget = null">Cancel</button>
          <button type="button" class="btn-primary-blue" :disabled="reversalReason.trim().length < 3" @click="confirmReversal">Confirm Reversal</button>
        </div>
      </div>
    </div>
  </div>
</template>
