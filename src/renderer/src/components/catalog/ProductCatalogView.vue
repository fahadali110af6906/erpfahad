<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { Archive, Edit3, Eye, Plus, RotateCcw, Search } from 'lucide-vue-next'
import type { ProductDesignRecord } from '@shared/catalog'
import { useAppStore } from '../../stores/appStore'
import { useCatalogStore } from '../../stores/catalogStore'
import DesignDetailView from './DesignDetailView.vue'
import DesignFormView from './DesignFormView.vue'

const appStore = useAppStore()
const catalogStore = useCatalogStore()
const pendingArchiveTarget = ref<ProductDesignRecord | null>(null)

onMounted(() => {
  void catalogStore.fetchCatalog()
})

let searchTimer: number | undefined
watch(
  () => catalogStore.filters.search,
  () => {
    window.clearTimeout(searchTimer)
    searchTimer = window.setTimeout(() => {
      void catalogStore.fetchCatalog()
    }, 180)
  }
)

watch(
  () => [
    catalogStore.filters.color,
    catalogStore.filters.packingType,
    catalogStore.filters.status
  ],
  () => {
    void catalogStore.fetchCatalog()
  }
)

function enabledPackingLabels(design: ProductDesignRecord): string[] {
  return design.packings
    .filter((p) => p.isEnabled)
    .map((p) => (p.packingType === '6-pair' ? '6-Pair' : '12-Pair'))
}

async function confirmStatusChange(): Promise<void> {
  const target = pendingArchiveTarget.value
  pendingArchiveTarget.value = null
  if (!target) return
  const nextStatus = target.status === 'active' ? 'archived' : 'active'
  const res = await catalogStore.changeStatus(target.id, nextStatus)
  if (res.ok) {
    appStore.showNotice(
      nextStatus === 'archived'
        ? `Archived "${target.articleCode}".`
        : `Restored "${target.articleCode}" to active catalog.`
    )
  } else {
    appStore.showNotice(res.error ?? 'Status update failed.')
  }
}
</script>

<template>
  <div class="catalog-module">
    <DesignFormView
      v-if="catalogStore.subView === 'form'"
      :existing="catalogStore.editingDesign"
    />

    <DesignDetailView
      v-else-if="catalogStore.subView === 'detail' && catalogStore.selectedDesign"
      :design="catalogStore.selectedDesign"
    />

    <!-- Screen 02: Products & Design Catalog (Left Thumbnail Gallery + Right Table) -->
    <div v-else class="catalog-screen02-layout">
      <!-- Left Vertical Gallery Strip (Matches Screen 02) -->
      <aside class="panel-card catalog-gallery-panel" aria-label="Design thumbnails gallery">
        <div class="panel-header" style="margin-bottom: 6px">
          <h3 class="panel-title" style="font-size: 12.5px">Design Gallery</h3>
          <span class="gallery-count">{{ catalogStore.designs.length }}</span>
        </div>

        <div v-if="catalogStore.designs.length > 0" class="gallery-thumb-grid">
          <button
            v-for="item in catalogStore.designs.slice(0, 8)"
            :key="item.id"
            type="button"
            class="gallery-tile-btn"
            :title="`${item.articleCode} — ${item.name}`"
            @click="catalogStore.openDesignDetail(item.id)"
          >
            <img
              v-if="item.primaryImage?.dataUrl"
              :src="item.primaryImage.dataUrl"
              :alt="item.name"
              class="gallery-tile-img"
            />
            <span v-else class="gallery-tile-fallback">{{ item.articleCode }}</span>
            <span class="gallery-tile-code">{{ item.articleCode }}</span>
          </button>
        </div>
        <div v-else class="gallery-empty">
          No designs in view.
        </div>
      </aside>

      <!-- Right Main Catalog Workspace -->
      <section class="panel-card catalog-main-panel">
        <div class="catalog-header-row">
          <div>
            <h2 class="panel-title" style="font-size: 16px">Products &amp; Design Catalog</h2>
            <div style="font-size: 11px; color: #64748b">
              Active: {{ catalogStore.stats?.activeCount ?? 0 }} &nbsp;|&nbsp;
              Archived: {{ catalogStore.stats?.archivedCount ?? 0 }} &nbsp;|&nbsp;
              Stock quantities are tracked in a future phase.
            </div>
          </div>

          <button type="button" class="btn-primary-blue" @click="catalogStore.openNewDesign()">
            <Plus :size="14" />
            Add New Design
          </button>
        </div>

        <!-- Search & Filter Toolbar -->
        <div class="catalog-toolbar">
          <div class="catalog-search-wrap">
            <Search :size="13" class="search-icon" />
            <input
              v-model="catalogStore.filters.search"
              type="search"
              class="erp-input"
              style="padding-inline-start: 28px"
              placeholder="Search by article code or design name..."
              aria-label="Search catalog"
            />
          </div>

          <select
            v-model="catalogStore.filters.color"
            class="erp-input catalog-filter-select"
            aria-label="Filter by color"
          >
            <option value="">All Colors</option>
            <option v-for="c in catalogStore.distinctColors" :key="c" :value="c">
              {{ c }}
            </option>
          </select>

          <select
            v-model="catalogStore.filters.packingType"
            class="erp-input catalog-filter-select"
            aria-label="Filter by packing type"
          >
            <option value="all">All Packings</option>
            <option value="6-pair">6-Pair Only</option>
            <option value="12-pair">12-Pair Only</option>
          </select>

          <select
            v-model="catalogStore.filters.status"
            class="erp-input catalog-filter-select"
            aria-label="Filter by status"
          >
            <option value="active">Active Designs</option>
            <option value="archived">Archived Designs</option>
            <option value="all">All Statuses</option>
          </select>

          <button
            type="button"
            class="btn-secondary"
            @click="catalogStore.resetFilters()"
          >
            Reset
          </button>
        </div>

        <div v-if="catalogStore.errorMessage" class="form-alert-error" role="alert">
          {{ catalogStore.errorMessage }}
        </div>

        <!-- Catalog Data Table -->
        <div class="table-scroll">
          <table class="erp-table">
            <thead>
              <tr>
                <th>Image</th>
                <th>Article Code</th>
                <th>Design Name</th>
                <th>Colors</th>
                <th>Packing Types</th>
                <th>Per Pair</th>
                <th>6-Pair Pkt</th>
                <th>12-Pair Pkt</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="catalogStore.loading">
                <td colspan="10" class="table-empty-cell">Loading product catalog...</td>
              </tr>

              <tr v-else-if="catalogStore.designs.length === 0">
                <td colspan="10" class="table-empty-cell">
                  No designs found matching your filters. Click <strong>Add New Design</strong> to register a ladies' shoe design.
                </td>
              </tr>

              <tr v-for="design in catalogStore.designs" :key="design.id">
                <td>
                  <div class="catalog-row-thumb">
                    <img
                      v-if="design.primaryImage?.dataUrl"
                      :src="design.primaryImage.dataUrl"
                      :alt="design.name"
                    />
                    <span v-else>—</span>
                  </div>
                </td>
                <td class="num-cell"><strong>{{ design.articleCode }}</strong></td>
                <td>{{ design.name }}</td>
                <td>
                  <div class="row-color-list">
                    <span v-for="c in design.colors" :key="c.id" class="row-color-pill">
                      <span class="color-swatch-sm" :style="{ backgroundColor: c.hexCode }"></span>
                      {{ c.colorName }}
                    </span>
                  </div>
                </td>
                <td>
                  <div class="row-pack-list">
                    <span
                      v-for="label in enabledPackingLabels(design)"
                      :key="label"
                      class="pack-pill"
                    >
                      {{ label }}
                    </span>
                  </div>
                </td>
                <td class="num-cell">PKR {{ design.perPairPrice.toLocaleString('en-US') }}</td>
                <td class="num-cell">PKR {{ design.packet6Price.toLocaleString('en-US') }}</td>
                <td class="num-cell">PKR {{ design.packet12Price.toLocaleString('en-US') }}</td>
                <td>
                  <span
                    class="status-badge"
                    :class="design.status === 'active' ? 'status-transit' : 'status-draft'"
                  >
                    {{ design.status === 'active' ? 'Active' : 'Archived' }}
                  </span>
                </td>
                <td>
                  <div class="row-actions-group">
                    <button
                      type="button"
                      class="row-action-btn"
                      title="View details"
                      @click="catalogStore.openDesignDetail(design.id)"
                    >
                      <Eye :size="11" /> View
                    </button>
                    <button
                      type="button"
                      class="row-action-btn row-btn-amber"
                      title="Edit design"
                      @click="catalogStore.openEditDesign(design)"
                    >
                      <Edit3 :size="11" /> Edit
                    </button>
                    <button
                      type="button"
                      class="row-action-btn row-btn-slate"
                      :title="design.status === 'active' ? 'Archive design' : 'Restore design'"
                      @click="pendingArchiveTarget = design"
                    >
                      <Archive v-if="design.status === 'active'" :size="11" />
                      <RotateCcw v-else :size="11" />
                      {{ design.status === 'active' ? 'Archive' : 'Restore' }}
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <!-- Archive / Restore Confirmation Modal -->
    <div
      v-if="pendingArchiveTarget"
      class="modal-backdrop"
      @click.self="pendingArchiveTarget = null"
    >
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3>
          {{ pendingArchiveTarget.status === 'active' ? 'Archive Design?' : 'Restore Design?' }}
        </h3>
        <p v-if="pendingArchiveTarget.status === 'active'">
          Archive <strong>{{ pendingArchiveTarget.articleCode }} — {{ pendingArchiveTarget.name }}</strong>?
          It will be hidden from the default Active catalog but kept safely in SQLite.
        </p>
        <p v-else>
          Restore <strong>{{ pendingArchiveTarget.articleCode }} — {{ pendingArchiveTarget.name }}</strong>
          to the Active catalog?
        </p>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="pendingArchiveTarget = null">
            Cancel
          </button>
          <button type="button" class="btn-primary-blue" @click="confirmStatusChange">
            Confirm
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
