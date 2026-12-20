<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Plus, Save, Trash2 } from 'lucide-vue-next'
import type { PackingType } from '@shared/catalog'
import { expandPacketsToSizes, sumSizeQuantities } from '@shared/inventory'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'
import { usePurchaseStore } from '../../stores/purchaseStore'

const appStore = useAppStore()
const catalogStore = useCatalogStore()
const purchaseStore = usePurchaseStore()

interface DraftLine {
  designId: number
  colorId: number
  packingType: PackingType
  packetCount: number
  perPairRate: number
}

const today = new Date().toISOString().slice(0, 10)
const editing = computed(() => purchaseStore.editingPurchase)

const purchaseNo = ref(editing.value?.purchaseNo ?? `PUR-${today.replace(/-/g, '')}-001`)
const factoryId = ref(editing.value?.factoryId ?? 0)
const purchaseDate = ref(editing.value?.purchaseDate ?? today)
const expectedDeliveryDate = ref(editing.value?.expectedDeliveryDate ?? '')
const reference = ref(editing.value?.reference ?? '')
const notes = ref(editing.value?.notes ?? '')
const lines = ref<DraftLine[]>(
  editing.value?.lines.map((l) => ({
    designId: l.designId,
    colorId: l.colorId,
    packingType: l.packingType,
    packetCount: l.packetCount,
    perPairRate: l.perPairRate
  })) ?? []
)

const errorMsg = ref<string | null>(null)
const saving = ref(false)

onMounted(async () => {
  await Promise.all([catalogStore.fetchCatalog(), purchaseStore.loadFactories('', 'active')])
  if (!factoryId.value && purchaseStore.factories.length > 0) {
    factoryId.value = purchaseStore.factories[0].id
  }
  if (lines.value.length === 0 && catalogStore.designs.length > 0) {
    addLine()
  }
})

function addLine(): void {
  const first = catalogStore.designs[0]
  if (!first) return
  const enabledPack = first.packings.find((p) => p.isEnabled)?.packingType ?? '6-pair'
  lines.value.push({
    designId: first.id,
    colorId: first.colors[0]?.id ?? 0,
    packingType: enabledPack,
    packetCount: 1,
    perPairRate: first.perPairPrice
  })
}

function removeLine(idx: number): void {
  lines.value.splice(idx, 1)
}

function designById(id: number) {
  return catalogStore.designs.find((d) => d.id === id) ?? null
}

function onLineDesignChange(line: DraftLine): void {
  const d = designById(line.designId)
  if (!d) return
  line.colorId = d.colors[0]?.id ?? 0
  line.packingType = d.packings.find((p) => p.isEnabled)?.packingType ?? '6-pair'
  line.perPairRate = d.perPairPrice
}

function linePairs(line: DraftLine): number {
  return sumSizeQuantities(expandPacketsToSizes(line.packingType, Math.max(0, Number(line.packetCount) || 0)))
}

function lineAmount(line: DraftLine): number {
  return Math.round(linePairs(line) * Math.max(0, Number(line.perPairRate) || 0) * 100) / 100
}

const totalPairs = computed(() => lines.value.reduce((s, l) => s + linePairs(l), 0))
const totalAmount = computed(() => lines.value.reduce((s, l) => s + lineAmount(l), 0))

async function saveDraft(): Promise<void> {
  if (!window.afErp?.purchase) return
  errorMsg.value = null
  saving.value = true
  try {
    const payload = {
      purchaseNo: purchaseNo.value.trim(),
      factoryId: factoryId.value,
      purchaseDate: purchaseDate.value,
      expectedDeliveryDate: expectedDeliveryDate.value,
      reference: reference.value.trim(),
      notes: notes.value.trim(),
      lines: lines.value.map((l) => ({
        designId: l.designId,
        colorId: l.colorId,
        packingType: l.packingType,
        packetCount: Number(l.packetCount),
        perPairRate: Number(l.perPairRate)
      }))
    }
    const res = editing.value
      ? await window.afErp.purchase.updateDraft(editing.value.id, payload)
      : await window.afErp.purchase.createDraft(payload)
    if (!res.ok) {
      errorMsg.value = res.error ?? 'Failed to save purchase draft.'
      return
    }
    appStore.showNotice(
      `Saved draft purchase ${res.data?.purchaseNo} (stock is NOT updated until goods inward confirmation).`
    )
    purchaseStore.editingPurchase = null
    await purchaseStore.loadPurchases()
    purchaseStore.activeTab = 'history'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">
          {{ editing ? `Edit Draft Purchase — ${editing.purchaseNo}` : 'New Purchase Order (Draft)' }}
        </h2>
        <div style="font-size: 11px; color: #64748b">
          Draft purchases never affect stock. Confirm and receive goods via <strong>Goods Inward</strong> to update inventory.
        </div>
      </div>
      <button type="button" class="btn-secondary" @click="addLine" :disabled="catalogStore.designs.length === 0">
        <Plus :size="13" /> Add Line
      </button>
    </div>

    <div v-if="errorMsg" class="form-alert-error" role="alert">{{ errorMsg }}</div>

    <div class="form-row-3" style="margin-bottom: 10px">
      <label class="form-field"><span>Purchase No. *</span><input v-model="purchaseNo" class="erp-input" /></label>
      <label class="form-field">
        <span>Active Factory *</span>
        <select v-model="factoryId" class="erp-input">
          <option :value="0">Select Factory...</option>
          <option v-for="f in purchaseStore.factories" :key="f.id" :value="f.id">{{ f.code }} — {{ f.name }}</option>
        </select>
      </label>
      <label class="form-field"><span>Purchase Date *</span><input v-model="purchaseDate" type="date" class="erp-input" /></label>
    </div>

    <div class="form-row-3" style="margin-bottom: 10px">
      <label class="form-field"><span>Expected Delivery (Optional)</span><input v-model="expectedDeliveryDate" type="date" class="erp-input" /></label>
      <label class="form-field"><span>Reference (Optional)</span><input v-model="reference" class="erp-input" placeholder="Factory memo / order ref" /></label>
      <label class="form-field"><span>Notes (Optional)</span><input v-model="notes" class="erp-input" /></label>
    </div>

    <div class="table-scroll">
      <table class="erp-table">
        <thead>
          <tr>
            <th>Design / Article</th>
            <th>Color</th>
            <th>Packing</th>
            <th>Packets</th>
            <th>Per-Pair Rate (PKR)</th>
            <th style="text-align: end">Ordered Pairs</th>
            <th style="text-align: end">Line Amount</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="lines.length === 0">
            <td colspan="8" class="table-empty-cell">Add at least one active design line.</td>
          </tr>
          <tr v-for="(line, idx) in lines" :key="idx">
            <td>
              <select v-model="line.designId" class="erp-input" style="min-width: 170px" @change="onLineDesignChange(line)">
                <option v-for="d in catalogStore.designs" :key="d.id" :value="d.id">
                  {{ d.articleCode }} — {{ d.name }}
                </option>
              </select>
            </td>
            <td>
              <select v-model="line.colorId" class="erp-input" style="min-width: 110px">
                <option v-for="c in designById(line.designId)?.colors ?? []" :key="c.id" :value="c.id">
                  {{ c.colorName }}
                </option>
              </select>
            </td>
            <td>
              <select v-model="line.packingType" class="erp-input" style="min-width: 96px">
                <option
                  v-for="p in (designById(line.designId)?.packings ?? []).filter((x) => x.isEnabled)"
                  :key="p.packingType"
                  :value="p.packingType"
                >
                  {{ p.packingType }}
                </option>
              </select>
            </td>
            <td><input v-model.number="line.packetCount" type="number" min="1" step="1" class="erp-input num-cell" style="width: 72px" /></td>
            <td><input v-model.number="line.perPairRate" type="number" min="1" step="0.01" class="erp-input num-cell" style="width: 100px" /></td>
            <td class="num-cell" style="text-align: end"><strong>{{ linePairs(line) }}</strong></td>
            <td class="num-cell" style="text-align: end">PKR {{ lineAmount(line).toLocaleString('en-US') }}</td>
            <td>
              <button type="button" class="btn-danger-outline" style="height: 26px; padding: 0 6px" @click="removeLine(idx)">
                <Trash2 :size="12" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="form-footer-bar" style="align-items: center; margin-top: 10px">
      <div style="margin-inline-end: auto; font-size: 12.5px">
        Total Ordered: <strong>{{ totalPairs }} Pairs</strong> &nbsp;|&nbsp;
        Ordered Amount: <strong>PKR {{ totalAmount.toLocaleString('en-US') }}</strong>
        <span style="font-size: 10px; color: #64748b"> (Not a paid amount or factory ledger balance)</span>
      </div>
      <button type="button" class="btn-secondary" @click="purchaseStore.activeTab = 'history'">Cancel</button>
      <button type="button" class="btn-primary-blue" :disabled="saving" @click="saveDraft">
        <Save :size="14" /> {{ saving ? 'Saving...' : 'Save Purchase Draft' }}
      </button>
    </div>
  </div>
</template>
