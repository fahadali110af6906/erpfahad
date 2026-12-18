<script setup lang="ts">
import { ref } from 'vue'
import { Archive, ArrowLeft, Edit3, RotateCcw } from 'lucide-vue-next'
import type { ProductDesignRecord } from '@shared/catalog'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'

const props = defineProps<{
  design: ProductDesignRecord
}>()

const appStore = useAppStore()
const catalogStore = useCatalogStore()
const confirmStatusOpen = ref(false)

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short'
  })
}

async function confirmToggleStatus(): Promise<void> {
  confirmStatusOpen.value = false
  const nextStatus = props.design.status === 'active' ? 'archived' : 'active'
  const res = await catalogStore.changeStatus(props.design.id, nextStatus)
  if (res.ok) {
    appStore.showNotice(
      nextStatus === 'archived'
        ? `Archived "${props.design.articleCode}". It remains available under Archived filter.`
        : `Restored "${props.design.articleCode}" to Active catalog.`
    )
  } else {
    appStore.showNotice(res.error ?? 'Failed to update status.')
  }
}
</script>

<template>
  <div class="panel-card detail-shell">
    <div class="catalog-header-row">
      <div>
        <div style="display: flex; align-items: center; gap: 8px">
          <h2 class="panel-title" style="font-size: 17px">
            {{ design.articleCode }} — {{ design.name }}
          </h2>
          <span
            class="status-badge"
            :class="design.status === 'active' ? 'status-transit' : 'status-draft'"
          >
            {{ design.status === 'active' ? 'Active' : 'Archived' }}
          </span>
        </div>
        <div style="font-size: 11px; color: #64748b; margin-top: 2px">
          Created: {{ formatDate(design.createdAt) }} &nbsp;|&nbsp;
          Last Updated: {{ formatDate(design.updatedAt) }}
        </div>
      </div>

      <div style="display: flex; gap: 7px">
        <button type="button" class="btn-secondary" @click="catalogStore.backToList()">
          <ArrowLeft :size="13" /> Back
        </button>
        <button type="button" class="btn-primary-blue" @click="catalogStore.openEditDesign(design)">
          <Edit3 :size="13" /> Edit Design
        </button>
        <button type="button" class="btn-danger-outline" @click="confirmStatusOpen = true">
          <Archive v-if="design.status === 'active'" :size="13" />
          <RotateCcw v-else :size="13" />
          {{ design.status === 'active' ? 'Archive' : 'Restore' }}
        </button>
      </div>
    </div>

    <div class="detail-grid">
      <div class="detail-image-panel">
        <img
          v-if="design.primaryImage?.dataUrl"
          :src="design.primaryImage.dataUrl"
          :alt="design.name"
          class="detail-hero-img"
        />
        <div v-else class="detail-no-img">No Product Image Uploaded</div>
        <div v-if="design.primaryImage" style="font-size: 10.5px; color: #64748b; margin-top: 6px">
          {{ design.primaryImage.originalName }} ·
          {{ Math.round(design.primaryImage.byteSize / 1024) }} KB ·
          {{ design.primaryImage.mimeType }}
        </div>
      </div>

      <div class="detail-info-panel">
        <div class="sub-box">
          <div class="sub-box-title">Description</div>
          <p style="margin: 0; font-size: 12.5px; color: #334155">
            {{ design.description || 'No description provided.' }}
          </p>
        </div>

        <div class="sub-box">
          <div class="sub-box-title">Pricing ({{ design.currency }})</div>
          <div class="form-row-3">
            <div class="price-calc-box">
              <span class="price-calc-label">Per-Pair Price</span>
              <strong class="price-calc-val num-cell">
                PKR {{ design.perPairPrice.toLocaleString('en-US') }}
              </strong>
            </div>
            <div class="price-calc-box">
              <span class="price-calc-label">6-Pair Packet</span>
              <strong class="price-calc-val num-cell">
                PKR {{ design.packet6Price.toLocaleString('en-US') }}
              </strong>
            </div>
            <div class="price-calc-box">
              <span class="price-calc-label">12-Pair Packet</span>
              <strong class="price-calc-val num-cell">
                PKR {{ design.packet12Price.toLocaleString('en-US') }}
              </strong>
            </div>
          </div>
        </div>

        <div class="sub-box">
          <div class="sub-box-title">Available Colors ({{ design.colors.length }})</div>
          <div class="color-chips-wrap">
            <span v-for="c in design.colors" :key="c.id" class="color-chip">
              <span class="color-swatch" :style="{ backgroundColor: c.hexCode }"></span>
              {{ c.colorName }} ({{ c.hexCode }})
            </span>
          </div>
        </div>

        <div class="sub-box">
          <div class="sub-box-title">Packing &amp; Size Matrix (36–41)</div>
          <div v-for="p in design.packings" :key="p.id" class="detail-packing-block">
            <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px">
              <strong>
                {{ p.packingType === '6-pair' ? '6-Pair Packing' : '12-Pair Packing' }}
              </strong>
              <span
                class="status-badge"
                :class="p.isEnabled ? 'status-ready' : 'status-draft'"
              >
                {{ p.isEnabled ? `Enabled • Total ${p.totalPairs} Pairs` : 'Disabled' }}
              </span>
            </div>
            <table class="erp-table" style="font-size: 11px">
              <thead>
                <tr>
                  <th v-for="s in p.sizes" :key="s.size" style="text-align: center">{{ s.size }}</th>
                  <th style="text-align: center">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td v-for="s in p.sizes" :key="s.size" style="text-align: center">
                    {{ s.pairsCount }}
                  </td>
                  <td style="text-align: center"><strong>{{ p.totalPairs }}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <div v-if="confirmStatusOpen" class="modal-backdrop" @click.self="confirmStatusOpen = false">
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>{{ design.status === 'active' ? 'Archive Design?' : 'Restore Design?' }}</h3>
        <p v-if="design.status === 'active'">
          Archive <strong>{{ design.articleCode }} — {{ design.name }}</strong>?
          It will be hidden from the active catalog list but can be restored anytime via the Archived filter.
        </p>
        <p v-else>
          Restore <strong>{{ design.articleCode }} — {{ design.name }}</strong> to the Active catalog?
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="confirmStatusOpen = false">Cancel</button>
          <button type="button" class="btn-primary-blue" @click="confirmToggleStatus">
            Confirm
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
