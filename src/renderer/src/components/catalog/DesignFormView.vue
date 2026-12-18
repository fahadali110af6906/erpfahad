<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { ArrowLeft, ImagePlus, Plus, RotateCcw, Save, Trash2 } from 'lucide-vue-next'
import {
  calculatePacketPrice,
  createDefaultPackingConfig,
  expectedPairsPerSize,
  expectedTotalPairs,
  SaveDesignInputSchema,
  SHOE_SIZES,
  validatePackingConfig,
  type DesignStatus,
  type ImagePayload,
  type PackingConfigInput,
  type ProductDesignRecord
} from '@shared/catalog'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'

const props = defineProps<{
  existing: ProductDesignRecord | null
}>()

const appStore = useAppStore()
const catalogStore = useCatalogStore()

const isEditMode = computed(() => props.existing !== null)

const articleCode = ref(props.existing?.articleCode ?? '')
const name = ref(props.existing?.name ?? '')
const description = ref(props.existing?.description ?? '')
const status = ref<DesignStatus>(props.existing?.status ?? 'active')
const perPairPrice = ref<number>(props.existing?.perPairPrice ?? 0)

const colors = ref<Array<{ colorName: string; hexCode: string }>>(
  props.existing && props.existing.colors.length > 0
    ? props.existing.colors.map((c) => ({ colorName: c.colorName, hexCode: c.hexCode }))
    : [{ colorName: 'Black', hexCode: '#1F2937' }]
)

const newColorName = ref('')
const newColorHex = ref('#D946EF')

function initPacking(type: '6-pair' | '12-pair'): PackingConfigInput {
  const existing = props.existing?.packings.find((p) => p.packingType === type)
  if (existing) {
    return {
      packingType: existing.packingType,
      isEnabled: existing.isEnabled,
      sizes: existing.sizes.map((s) => ({ size: s.size, pairsCount: s.pairsCount }))
    }
  }
  return createDefaultPackingConfig(type, true)
}

const packing6 = reactive<PackingConfigInput>(initPacking('6-pair'))
const packing12 = reactive<PackingConfigInput>(initPacking('12-pair'))

const imageMetadata = ref<ImagePayload | null>(
  props.existing?.primaryImage
    ? {
        originalName: props.existing.primaryImage.originalName,
        storedFilename: props.existing.primaryImage.storedFilename,
        mimeType: props.existing.primaryImage.mimeType as ImagePayload['mimeType'],
        byteSize: props.existing.primaryImage.byteSize
      }
    : null
)
const imagePreviewUrl = ref<string | null>(props.existing?.primaryImage?.dataUrl ?? null)
const removeImageFlag = ref<boolean>(false)

const saving = ref(false)
const formError = ref<string | null>(null)
const fieldErrors = ref<Record<string, string>>({})
const confirmEditOpen = ref(false)

const packet6Price = computed(() =>
  perPairPrice.value > 0 ? calculatePacketPrice(perPairPrice.value, '6-pair') : 0
)
const packet12Price = computed(() =>
  perPairPrice.value > 0 ? calculatePacketPrice(perPairPrice.value, '12-pair') : 0
)

const packing6Total = computed(() =>
  packing6.sizes.reduce((sum, s) => sum + (Number(s.pairsCount) || 0), 0)
)
const packing12Total = computed(() =>
  packing12.sizes.reduce((sum, s) => sum + (Number(s.pairsCount) || 0), 0)
)

const packing6Error = computed(() => validatePackingConfig(packing6))
const packing12Error = computed(() => validatePackingConfig(packing12))

const COLOR_PRESETS = [
  { name: 'Black', hex: '#1F2937' },
  { name: 'Red', hex: '#DC2626' },
  { name: 'Navy', hex: '#1E3A8A' },
  { name: 'Nude', hex: '#D6B29C' },
  { name: 'Blush Pink', hex: '#EC4899' },
  { name: 'Gold', hex: '#CA8A04' },
  { name: 'Maroon', hex: '#7F1D1D' },
  { name: 'Ivory', hex: '#E5E7EB' }
]

function addColor(presetName?: string, presetHex?: string): void {
  const cName = (presetName ?? newColorName.value).trim()
  const cHex = (presetHex ?? newColorHex.value).trim()
  if (!cName) {
    fieldErrors.value.colors = 'Please enter a color name.'
    return
  }
  if (colors.value.some((c) => c.colorName.toLowerCase() === cName.toLowerCase())) {
    fieldErrors.value.colors = `Color "${cName}" is already added.`
    return
  }
  colors.value.push({ colorName: cName, hexCode: cHex })
  newColorName.value = ''
  delete fieldErrors.value.colors
}

function removeColor(idx: number): void {
  colors.value.splice(idx, 1)
}

function resetPackingSizes(target: PackingConfigInput): void {
  const perSize = expectedPairsPerSize(target.packingType)
  target.sizes = SHOE_SIZES.map((size) => ({ size, pairsCount: perSize }))
}

async function handlePickImage(): Promise<void> {
  if (!window.afErp?.catalog) return
  formError.value = null
  const res = await window.afErp.catalog.pickImage()
  if (!res.ok) {
    formError.value = res.error ?? 'Failed to select product image.'
    return
  }
  if (res.data) {
    imageMetadata.value = res.data.metadata
    imagePreviewUrl.value = res.data.dataUrl
    removeImageFlag.value = false
  }
}

function handleRemoveImage(): void {
  imageMetadata.value = null
  imagePreviewUrl.value = null
  removeImageFlag.value = true
}

function buildPayload() {
  return {
    articleCode: articleCode.value.trim(),
    name: name.value.trim(),
    description: description.value.trim(),
    status: status.value,
    perPairPrice: Number(perPairPrice.value),
    colors: colors.value.map((c) => ({ colorName: c.colorName.trim(), hexCode: c.hexCode })),
    packings: [
      {
        packingType: '6-pair' as const,
        isEnabled: packing6.isEnabled,
        sizes: packing6.sizes.map((s) => ({ size: s.size, pairsCount: Number(s.pairsCount) }))
      },
      {
        packingType: '12-pair' as const,
        isEnabled: packing12.isEnabled,
        sizes: packing12.sizes.map((s) => ({ size: s.size, pairsCount: Number(s.pairsCount) }))
      }
    ],
    primaryImage: removeImageFlag.value ? null : imageMetadata.value,
    removeImage: removeImageFlag.value
  }
}

function handleSubmitClick(): void {
  formError.value = null
  fieldErrors.value = {}
  const payload = buildPayload()
  const parsed = SaveDesignInputSchema.safeParse(payload)
  if (!parsed.success) {
    const errs: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const k = issue.path.join('.') || 'form'
      if (!errs[k]) errs[k] = issue.message
    }
    fieldErrors.value = errs
    formError.value = parsed.error.issues[0]?.message ?? 'Please fix validation errors.'
    return
  }

  if (isEditMode.value) {
    confirmEditOpen.value = true
  } else {
    void executeSave()
  }
}

async function executeSave(): Promise<void> {
  confirmEditOpen.value = false
  saving.value = true
  formError.value = null
  try {
    const payload = buildPayload()
    const res = await catalogStore.saveDesign(payload, props.existing?.id)
    if (!res.ok) {
      formError.value = res.error ?? 'Failed to save design.'
      if (res.fieldErrors) fieldErrors.value = res.fieldErrors
      return
    }
    appStore.showNotice(
      isEditMode.value
        ? `Updated design "${res.data?.articleCode}" successfully.`
        : `Created design "${res.data?.articleCode}" successfully.`
    )
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="catalog-form-shell">
    <div class="panel-card">
      <!-- Form Header (Screen 03) -->
      <div class="catalog-header-row">
        <div>
          <h2 class="panel-title" style="font-size: 16px">
            {{ isEditMode ? `Edit Design — ${props.existing?.articleCode}` : 'Add New Design' }}
          </h2>
          <div style="font-size: 11px; color: #64748b">
            Screen 03 — Product master data, colors, 6-pair &amp; 12-pair packing matrix (36–41), and pricing
          </div>
        </div>
        <button type="button" class="btn-secondary" @click="catalogStore.backToList()">
          <ArrowLeft :size="13" />
          Back to Catalog
        </button>
      </div>

      <div v-if="formError" class="form-alert-error" role="alert">
        {{ formError }}
      </div>

      <!-- Screen 03 Two-Column Form Layout -->
      <form class="design-form-grid" @submit.prevent="handleSubmitClick">
        <!-- Left Column: Identity, Pricing, Image -->
        <div class="form-col">
          <div class="form-row-2">
            <label class="form-field">
              <span>Article / Design Code *</span>
              <input
                v-model="articleCode"
                type="text"
                class="erp-input"
                placeholder="e.g. AF-524"
                maxlength="40"
              />
              <small v-if="fieldErrors.articleCode" class="field-err">{{ fieldErrors.articleCode }}</small>
              <small v-else-if="isEditMode" class="field-hint">
                Unique code — changing is validated against duplicates.
              </small>
            </label>

            <label class="form-field">
              <span>Record Status</span>
              <select v-model="status" class="erp-input">
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>

          <label class="form-field">
            <span>Design Name *</span>
            <input
              v-model="name"
              type="text"
              class="erp-input"
              placeholder="e.g. Red Cap Stiletto Heel"
              maxlength="120"
            />
            <small v-if="fieldErrors.name" class="field-err">{{ fieldErrors.name }}</small>
          </label>

          <label class="form-field">
            <span>Description (Optional)</span>
            <textarea
              v-model="description"
              rows="2"
              class="erp-input"
              placeholder="Heel height, upper material, sole details..."
              maxlength="500"
            ></textarea>
          </label>

          <!-- Pricing Section -->
          <div class="sub-box">
            <div class="sub-box-title">Selling Price (PKR)</div>
            <div class="form-row-3">
              <label class="form-field">
                <span>Per-Pair Price *</span>
                <input
                  v-model.number="perPairPrice"
                  type="number"
                  step="0.01"
                  min="0"
                  class="erp-input num-cell"
                  placeholder="0"
                />
                <small v-if="fieldErrors.perPairPrice" class="field-err">{{ fieldErrors.perPairPrice }}</small>
              </label>

              <div class="price-calc-box">
                <span class="price-calc-label">6-Pair Packet (× 6)</span>
                <strong class="price-calc-val num-cell">
                  PKR {{ packet6Price.toLocaleString('en-US') }}
                </strong>
              </div>

              <div class="price-calc-box">
                <span class="price-calc-label">12-Pair Packet (× 12)</span>
                <strong class="price-calc-val num-cell">
                  PKR {{ packet12Price.toLocaleString('en-US') }}
                </strong>
              </div>
            </div>
          </div>

          <!-- Product Image Management -->
          <div class="sub-box">
            <div class="sub-box-title">Product Image (Managed App Storage, Max 5 MB)</div>
            <div class="image-picker-row">
              <div class="image-preview-frame">
                <img
                  v-if="imagePreviewUrl"
                  :src="imagePreviewUrl"
                  alt="Selected product preview"
                  class="image-preview-img"
                />
                <span v-else class="image-placeholder">No Image</span>
              </div>

              <div class="image-picker-actions">
                <button type="button" class="btn-secondary" @click="handlePickImage">
                  <ImagePlus :size="14" />
                  {{ imagePreviewUrl ? 'Replace Image' : 'Select Image' }}
                </button>
                <button
                  v-if="imagePreviewUrl"
                  type="button"
                  class="btn-danger-outline"
                  @click="handleRemoveImage"
                >
                  <Trash2 :size="13" />
                  Remove
                </button>
                <div v-if="imageMetadata" class="image-meta-text">
                  {{ imageMetadata.originalName }} ({{ Math.round(imageMetadata.byteSize / 1024) }} KB)
                </div>
                <div v-else class="image-meta-text">
                  Supports PNG, JPG, JPEG, WebP. Original file is preserved untouched.
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Right Column: Colors + Dual Packing Size Matrix (36–41) -->
        <div class="form-col">
          <!-- Multi-Color Manager -->
          <div class="sub-box">
            <div class="sub-box-title">Colors ({{ colors.length }} added)</div>

            <div class="color-chips-wrap">
              <span v-for="(color, idx) in colors" :key="color.colorName" class="color-chip">
                <span class="color-swatch" :style="{ backgroundColor: color.hexCode }"></span>
                {{ color.colorName }}
                <button
                  type="button"
                  class="chip-remove-btn"
                  title="Remove color"
                  @click="removeColor(idx)"
                >
                  ×
                </button>
              </span>
            </div>

            <div class="add-color-row">
              <input
                v-model="newColorName"
                type="text"
                class="erp-input"
                placeholder="Color name (e.g. Emerald)"
                @keydown.enter.prevent="addColor()"
              />
              <input v-model="newColorHex" type="color" class="color-input-native" title="Pick swatch color" />
              <button type="button" class="btn-secondary" @click="addColor()">
                <Plus :size="13" />
                Add
              </button>
            </div>

            <div class="preset-colors-row">
              <button
                v-for="preset in COLOR_PRESETS"
                :key="preset.name"
                type="button"
                class="preset-swatch-btn"
                :title="`Quick add ${preset.name}`"
                @click="addColor(preset.name, preset.hex)"
              >
                <span class="color-swatch" :style="{ backgroundColor: preset.hex }"></span>
                {{ preset.name }}
              </button>
            </div>
            <small v-if="fieldErrors.colors" class="field-err">{{ fieldErrors.colors }}</small>
          </div>

          <!-- 6-Pair Packing Matrix -->
          <div class="sub-box">
            <div class="packing-head">
              <label class="checkbox-label">
                <input v-model="packing6.isEnabled" type="checkbox" />
                <strong>6-Pair Packing</strong> (1 pair per size, Total = 6)
              </label>
              <button
                type="button"
                class="btn-link-sm"
                title="Reset to standard 1 each"
                @click="resetPackingSizes(packing6)"
              >
                <RotateCcw :size="11" /> Reset
              </button>
            </div>

            <div class="size-matrix-inputs" :class="{ disabled: !packing6.isEnabled }">
              <div v-for="entry in packing6.sizes" :key="entry.size" class="size-input-cell">
                <span class="size-label">{{ entry.size }}</span>
                <input
                  v-model.number="entry.pairsCount"
                  type="number"
                  min="0"
                  max="12"
                  class="erp-input size-num-input"
                  :disabled="!packing6.isEnabled"
                />
              </div>
              <div
                class="size-total-cell"
                :class="{ invalid: packing6.isEnabled && packing6Total !== expectedTotalPairs('6-pair') }"
              >
                <span class="size-label">Total</span>
                <strong>{{ packing6Total }}</strong>
              </div>
            </div>
            <small v-if="packing6Error" class="field-err">{{ packing6Error }}</small>
          </div>

          <!-- 12-Pair Packing Matrix -->
          <div class="sub-box">
            <div class="packing-head">
              <label class="checkbox-label">
                <input v-model="packing12.isEnabled" type="checkbox" />
                <strong>12-Pair Packing</strong> (2 pairs per size, Total = 12)
              </label>
              <button
                type="button"
                class="btn-link-sm"
                title="Reset to standard 2 each"
                @click="resetPackingSizes(packing12)"
              >
                <RotateCcw :size="11" /> Reset
              </button>
            </div>

            <div class="size-matrix-inputs" :class="{ disabled: !packing12.isEnabled }">
              <div v-for="entry in packing12.sizes" :key="entry.size" class="size-input-cell">
                <span class="size-label">{{ entry.size }}</span>
                <input
                  v-model.number="entry.pairsCount"
                  type="number"
                  min="0"
                  max="12"
                  class="erp-input size-num-input"
                  :disabled="!packing12.isEnabled"
                />
              </div>
              <div
                class="size-total-cell"
                :class="{ invalid: packing12.isEnabled && packing12Total !== expectedTotalPairs('12-pair') }"
              >
                <span class="size-label">Total</span>
                <strong>{{ packing12Total }}</strong>
              </div>
            </div>
            <small v-if="packing12Error" class="field-err">{{ packing12Error }}</small>
          </div>

          <small v-if="fieldErrors.packings" class="field-err">{{ fieldErrors.packings }}</small>
        </div>

        <!-- Bottom Action Row -->
        <div class="form-footer-bar">
          <button type="button" class="btn-secondary" @click="catalogStore.backToList()">
            Cancel
          </button>
          <button type="submit" class="btn-primary-blue" :disabled="saving">
            <Save :size="14" />
            {{ saving ? 'Saving...' : isEditMode ? 'Save Changes' : 'Save New Design' }}
          </button>
        </div>
      </form>
    </div>

    <!-- Confirmation Modal for Editing Existing Design -->
    <div v-if="confirmEditOpen" class="modal-backdrop" @click.self="confirmEditOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>Confirm Design Changes</h3>
        <p>
          Save updates to <strong>{{ articleCode }} — {{ name }}</strong>?
          Existing record history and timestamps will be updated safely in SQLite.
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmEditOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="executeSave">Confirm &amp; Save</button>
        </div>
      </div>
    </div>
  </div>
</template>
