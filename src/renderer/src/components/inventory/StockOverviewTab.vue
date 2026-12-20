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
  await stockStore.loadOverview()
})

watch(
  () => [
    stockStore.filters.color,
    stockStore.filters.size,
    stockStore.filters.packingType,
    stockStore.filters.locationId
  ],
  () => {
    void stockStore.loadOverview()
  }
)

let timer: number | undefined
watch(
  () => stockStore.filters.search,
  () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void stockStore.loadOverview(), 180)
  }
)
</script>

<template>
  <div class="stock-overview-view">
    <!-- Real DB KPI Summary Row -->
    <section class="kpi-row" style="grid-template-columns: repeat(6, minmax(0, 1fr))">
      <div class="kpi-card" style="background: linear-gradient(135deg, #df5457, #e74d67)">
        <div class="kpi-title">Total Physical Stock</div>
        <div class="kpi-value">{{ stockStore.summary.totalPairs.toLocaleString('en-US') }} Pairs</div>
        <div class="kpi-sub">Real SQLite balance</div>
      </div>
      <div class="kpi-card" style="background: linear-gradient(135deg, #d69143, #e58b33)">
        <div class="kpi-title">Shop Stock</div>
        <div class="kpi-value">{{ stockStore.summary.shopPairs.toLocaleString('en-US') }} Pairs</div>
        <div class="kpi-sub">Main Shop location</div>
      </div>
      <div class="kpi-card" style="background: linear-gradient(135deg, #3e6fbe, #456bcc)">
        <div class="kpi-title">Warehouse Stock</div>
        <div class="kpi-value">{{ stockStore.summary.warehousePairs.toLocaleString('en-US') }} Pairs</div>
        <div class="kpi-sub">Main Warehouse location</div>
      </div>
      <div class="kpi-card" style="background: linear-gradient(135deg, #44a677, #35a16d)">
        <div class="kpi-title">6-Pair Equiv (Alt.)</div>
        <div class="kpi-value">{{ stockStore.summary.complete6PairEquiv }} Sets</div>
        <div class="kpi-sub">OR {{ stockStore.summary.complete12PairEquiv }} × 12-pair sets</div>
      </div>
      <div class="kpi-card" style="background: linear-gradient(135deg, #8651bb, #864cc5)">
        <div class="kpi-title">Designs In Stock</div>
        <div class="kpi-value">{{ stockStore.summary.designsInStock }}</div>
        <div class="kpi-sub">{{ stockStore.summary.colorsInStock }} color variants</div>
      </div>
      <div class="kpi-card" style="background: linear-gradient(135deg, #da5572, #e94371)">
        <div class="kpi-title">Incomplete Pairs</div>
        <div class="kpi-value">{{ stockStore.summary.incompletePairsRemaining }} Pairs</div>
        <div class="kpi-sub">Low: {{ stockStore.summary.lowStockRows }} · Zero: {{ stockStore.summary.zeroStockRows }}</div>
      </div>
    </section>

    <div class="panel-card">
      <div class="catalog-header-row">
        <div>
          <h2 class="panel-title" style="font-size: 16px">Stock Overview (Real Database Balances)</h2>
          <div style="font-size: 11px; color: #64748b">
            6-pair and 12-pair pack equivalents are alternative calculations from the SAME physical pairs — never added together.
          </div>
        </div>
        <button type="button" class="btn-secondary" @click="stockStore.loadOverview()">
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

        <select v-model="stockStore.filters.size" class="erp-input catalog-filter-select">
          <option :value="0">All Sizes</option>
          <option v-for="s in SHOE_SIZES" :key="s" :value="s">Size {{ s }}</option>
        </select>

        <select v-model="stockStore.filters.packingType" class="erp-input catalog-filter-select">
          <option value="all">All Packings</option>
          <option value="6-pair">6-Pair</option>
          <option value="12-pair">12-Pair</option>
        </select>

        <button
          type="button"
          class="btn-secondary"
          @click="stockStore.resetFilters(); stockStore.loadOverview()"
        >
          Reset
        </button>
      </div>

      <div class="table-scroll">
        <table class="erp-table">
          <thead>
            <tr>
              <th>Article</th>
              <th>Design Name</th>
              <th>Color</th>
              <th>Location</th>
              <th style="text-align: end">Total Pairs</th>
              <th style="text-align: end">6-Pair Equiv*</th>
              <th style="text-align: end">12-Pair Equiv*</th>
              <th style="text-align: end">Incomplete</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="stockStore.loading">
              <td colspan="9" class="table-empty-cell">Loading stock balances...</td>
            </tr>
            <tr v-else-if="stockStore.rows.length === 0">
              <td colspan="9" class="table-empty-cell">
                No active designs/colors found. Add designs in <strong>Products &amp; Catalog</strong> and post <strong>Opening Stock</strong>.
              </td>
            </tr>
            <tr v-for="row in stockStore.rows" :key="`${row.designId}-${row.colorId}-${row.locationId}`">
              <td class="num-cell"><strong>{{ row.articleCode }}</strong></td>
              <td>{{ row.designName }}</td>
              <td>
                <span class="row-color-pill">
                  <span class="color-swatch-sm" :style="{ backgroundColor: row.hexCode }"></span>
                  {{ row.colorName }}
                </span>
              </td>
              <td>{{ row.locationName }}</td>
              <td class="num-cell" style="text-align: end"><strong>{{ row.totalPairs }}</strong></td>
              <td class="num-cell" style="text-align: end">{{ row.complete6PairEquiv }} sets</td>
              <td class="num-cell" style="text-align: end">{{ row.complete12PairEquiv }} sets</td>
              <td class="num-cell" style="text-align: end">
                <span :style="row.incompletePairsRemaining > 0 ? { color: '#b45309', fontWeight: '700' } : undefined">
                  {{ row.incompletePairsRemaining }}
                </span>
              </td>
              <td>
                <span v-if="row.totalPairs === 0" class="status-badge status-draft">Zero Stock</span>
                <span v-else-if="row.complete6PairEquiv <= 2" class="status-badge status-pending">Low Stock</span>
                <span v-else class="status-badge status-transit">In Stock</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style="font-size: 10px; color: #64748b; margin-top: 6px">
        * Alternative views of the same physical pairs. Never add 6-Pair Equiv and 12-Pair Equiv together.
      </div>
    </div>
  </div>
</template>
