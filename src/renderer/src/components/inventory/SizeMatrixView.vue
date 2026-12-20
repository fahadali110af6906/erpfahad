<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { RefreshCw, Search } from 'lucide-vue-next'
import { SHOE_SIZES } from '@shared/inventory'
import { useCatalogStore } from '../../stores/catalogStore'
import { useStockStore } from '../../stores/stockStore'

const stockStore = useStockStore()
const catalogStore = useCatalogStore()

onMounted(async () => {
  await catalogStore.fetchCatalog()
  await stockStore.loadMatrix()
})

watch(
  () => [stockStore.filters.color, stockStore.filters.locationId, stockStore.filters.packingType],
  () => void stockStore.loadMatrix()
)

let timer: number | undefined
watch(
  () => stockStore.filters.search,
  () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void stockStore.loadMatrix(), 180)
  }
)
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Size &amp; Carton Matrix Stock (36–41)</h2>
        <div style="font-size: 11px; color: #64748b">
          Screen 05 — Physical pair counts per size &amp; location. 6-pair and 12-pair counts are alternative views (NOT summed).
        </div>
      </div>
      <button type="button" class="btn-secondary" @click="stockStore.loadMatrix()">
        <RefreshCw :size="13" /> Refresh
      </button>
    </div>

    <div class="catalog-toolbar">
      <div class="catalog-search-wrap">
        <Search :size="13" class="search-icon" />
        <input
          v-model="stockStore.filters.search"
          type="search"
          class="erp-input"
          style="padding-inline-start: 28px"
          placeholder="Search article code or design name..."
        />
      </div>

      <select v-model="stockStore.filters.locationId" class="erp-input catalog-filter-select">
        <option :value="0">All Locations</option>
        <option v-for="loc in stockStore.locations" :key="loc.id" :value="loc.id">
          {{ loc.name }}
        </option>
      </select>

      <select v-model="stockStore.filters.color" class="erp-input catalog-filter-select">
        <option value="">All Colors</option>
        <option v-for="c in catalogStore.distinctColors" :key="c" :value="c">{{ c }}</option>
      </select>
    </div>

    <div class="table-scroll">
      <table class="erp-table">
        <thead>
          <tr>
            <th>Article</th>
            <th>Color</th>
            <th>Location</th>
            <th v-for="s in SHOE_SIZES" :key="s" style="text-align: center">{{ s }}</th>
            <th style="text-align: end">Total Pairs</th>
            <th style="text-align: end">6-Pr Equiv*</th>
            <th style="text-align: end">12-Pr Equiv*</th>
            <th style="text-align: end">Incomplete</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="stockStore.loading">
            <td colspan="13" class="table-empty-cell">Loading size matrix...</td>
          </tr>
          <tr v-else-if="stockStore.rows.length === 0">
            <td colspan="13" class="table-empty-cell">No stock matrix records found.</td>
          </tr>
          <tr v-for="row in stockStore.rows" :key="`${row.designId}-${row.colorId}-${row.locationId}`">
            <td class="num-cell">
              <strong>{{ row.articleCode }}</strong>
              <div style="font-size: 9.5px; color: #64748b">{{ row.designName }}</div>
            </td>
            <td>
              <span class="row-color-pill">
                <span class="color-swatch-sm" :style="{ backgroundColor: row.hexCode }"></span>
                {{ row.colorName }}
              </span>
            </td>
            <td>{{ row.locationName }}</td>
            <td
              v-for="s in SHOE_SIZES"
              :key="s"
              class="num-cell"
              style="text-align: center; font-weight: 700"
              :style="{ color: row.sizes[s] === 0 ? '#94a3b8' : '#1f2937' }"
            >
              {{ row.sizes[s] }}
            </td>
            <td class="num-cell" style="text-align: end"><strong>{{ row.totalPairs }}</strong></td>
            <td class="num-cell" style="text-align: end; color: #0f766e">{{ row.complete6PairEquiv }}</td>
            <td class="num-cell" style="text-align: end; color: #4338ca">{{ row.complete12PairEquiv }}</td>
            <td
              class="num-cell"
              style="text-align: end; font-weight: 700"
              :style="{ color: row.incompletePairsRemaining > 0 ? '#b45309' : '#64748b' }"
            >
              {{ row.incompletePairsRemaining }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div style="font-size: 10px; color: #64748b; margin-top: 6px">
      * Example: 2 pairs in every size 36–41 = 12 total pairs → EITHER 2 six-pair sets OR 1 twelve-pair set (0 incomplete). Never sum them.
    </div>
  </div>
</template>
