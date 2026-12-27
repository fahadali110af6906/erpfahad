<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { SIZE_MATRIX_CHIPS } from '../config/appConfig'
import { useAppStore } from '../stores/appStore'
import { useAuthStore } from '../stores/authStore'
import type { ErpExecutiveAnalytics } from '../../../shared/reports'
import type { CatalogStats } from '../../../shared/catalog'
import type { StockOverviewSummary } from '../../../shared/inventory'
import type { SalesInvoiceRecord } from '../../../shared/salesInvoices'

const store = useAppStore()
const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

const loading = ref(false)
const loadError = ref<string | null>(null)
const analytics = ref<ErpExecutiveAnalytics | null>(null)
const recentInvoices = ref<SalesInvoiceRecord[]>([])
const catalogStats = ref<CatalogStats | null>(null)
const stockSummary = ref<StockOverviewSummary | null>(null)

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
}

async function loadDashboard(): Promise<void> {
  if (!window.afErp) {
    loadError.value = 'Desktop bridge unavailable — live figures cannot be loaded.'
    return
  }
  loading.value = true
  loadError.value = null
  try {
    if (isOwner.value) {
      const [repRes, invRes] = await Promise.all([
        window.afErp.reports.getExecutiveAnalytics(),
        window.afErp.sales.list({})
      ])
      if (!repRes.ok || !repRes.data) {
        analytics.value = null
        loadError.value = repRes.error || 'Executive analytics unavailable.'
      } else {
        analytics.value = repRes.data
      }
      if (invRes.ok && invRes.data) {
        recentInvoices.value = invRes.data.slice(0, 12)
      }
    } else {
      // Salesman: ONLY authorized catalog and stock summaries (zero Owner financial data)
      const [catRes, stkRes] = await Promise.all([
        window.afErp.catalog.getStats(),
        window.afErp.stock.getOverview()
      ])
      if (catRes.ok && catRes.data) catalogStats.value = catRes.data
      else catalogStats.value = null
      if (stkRes.ok && stkRes.data) stockSummary.value = stkRes.data.summary
      else stockSummary.value = null
      if (!catRes.ok && !stkRes.ok) {
        loadError.value = 'Authorized catalog and stock summaries are currently unavailable.'
      }
    }
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Unable to load live dashboard.'
  } finally {
    loading.value = false
  }
}

interface KpiCardView {
  id: string
  title: string
  value: string
  subtext: string
  gradientStart: string
  gradientEnd: string
}

const kpiCards = computed<KpiCardView[]>(() => {
  if (isOwner.value) {
    const a = analytics.value
    const val = (fn: (x: ErpExecutiveAnalytics) => string): string =>
      loading.value ? 'Loading...' : a ? fn(a) : 'Unavailable'
    return [
      {
        id: 'sales',
        title: 'Approved Sales',
        value: val((x) => fmtPkr(x.sales.netSalesPaisa)),
        subtext: a ? `${a.sales.invoiceCount} invoices / ${a.sales.totalPairs} pairs` : 'Live SQLite data',
        gradientStart: '#FB6969',
        gradientEnd: '#F05C6C'
      },
      {
        id: 'receivable',
        title: 'Customer Receivable (DR)',
        value: val((x) => fmtPkr(x.totalCustomerReceivablePaisa)),
        subtext: 'قابلِ وصول رقم',
        gradientStart: '#3A6CDD',
        gradientEnd: '#4771D5'
      },
      {
        id: 'liquid',
        title: 'Cash / Bank / Wallets',
        value: val((x) => fmtPkr(x.liquid.grandTotalLiquidPaisa)),
        subtext: a ? `Cash ${fmtPkr(a.liquid.totalCashPaisa)}` : 'Liquid balances',
        gradientStart: '#20A168',
        gradientEnd: '#54BE8E'
      },
      {
        id: 'stock',
        title: 'Stock on Hand',
        value: val((x) => `${x.totalStockOnHandPairs.toLocaleString('en-US')} Pairs`),
        subtext: a ? `Raw mat. ${fmtPkr(a.rawMaterialValuePaisa)}` : 'Sizes 36–41',
        gradientStart: '#E88B33',
        gradientEnd: '#E07F2B'
      },
      {
        id: 'factory-payable',
        title: 'Factory Payable',
        value: val((x) => fmtPkr(x.totalFactoryPayablePaisa)),
        subtext: a ? `Advance ${fmtPkr(a.totalFactoryAdvancePaisa)}` : 'Unified factories',
        gradientStart: '#8651BB',
        gradientEnd: '#7C3AED'
      },
      {
        id: 'deliveries',
        title: 'Deliveries Completed',
        value: val((x) => `${x.deliveryDeliveredJobs} / ${x.deliveryTotalJobs}`),
        subtext: a ? `Claims ${fmtPkr(a.claimsDeductedPaisa)}` : 'Approved jobs',
        gradientStart: '#28A4B0',
        gradientEnd: '#0EA5E9'
      }
    ]
  }

  // Salesman view: strictly non-financial authorized summaries
  const c = catalogStats.value
  const s = stockSummary.value
  return [
    {
      id: 'active-designs',
      title: 'Active Designs',
      value: loading.value ? 'Loading...' : c ? String(c.activeCount) : 'Unavailable',
      subtext: c ? `${c.activeCount + c.archivedCount} total in catalog` : 'Catalog access',
      gradientStart: '#3A6CDD',
      gradientEnd: '#4771D5'
    },
    {
      id: 'total-colors',
      title: 'Color Variants',
      value: loading.value ? 'Loading...' : c ? String(c.totalColors) : 'Unavailable',
      subtext: 'Available palette',
      gradientStart: '#8651BB',
      gradientEnd: '#7C3AED'
    },
    {
      id: 'stock-pairs',
      title: 'Stock on Hand',
      value: loading.value ? 'Loading...' : s ? `${s.totalPairs} Pairs` : 'Unavailable',
      subtext: 'Complete 6/12 packets',
      gradientStart: '#20A168',
      gradientEnd: '#54BE8E'
    },
    {
      id: 'shop-stock',
      title: 'Shop Available',
      value: loading.value ? 'Loading...' : s ? `${s.shopPairs} Pairs` : 'Unavailable',
      subtext: 'Shop location',
      gradientStart: '#E88B33',
      gradientEnd: '#E07F2B'
    },
    {
      id: 'wh-stock',
      title: 'Warehouse Stock',
      value: loading.value ? 'Loading...' : s ? `${s.warehousePairs} Pairs` : 'Unavailable',
      subtext: 'Warehouse location',
      gradientStart: '#28A4B0',
      gradientEnd: '#0EA5E9'
    },
    {
      id: 'packing-rule',
      title: 'Packing Standard',
      value: '6 / 12 Pairs',
      subtext: 'Sizes 36–41 exact',
      gradientStart: '#FB6969',
      gradientEnd: '#F05C6C'
    }
  ]
})

const filteredInvoices = computed(() => {
  const q = store.searchQuery.trim().toLowerCase()
  if (!q) return recentInvoices.value
  return recentInvoices.value.filter(
    (inv) =>
      (inv.invoiceNo || inv.draftNo).toLowerCase().includes(q) ||
      inv.customerName.toLowerCase().includes(q) ||
      inv.status.toLowerCase().includes(q)
  )
})

const chartBars = computed(() => {
  const rows = (analytics.value?.sales.byDate ?? []).slice(0, 7).reverse()
  const max = Math.max(1, ...rows.map((r) => r.netSalesPaisa))
  const colors = ['#3A6CDD', '#20A168', '#E88B33', '#8651BB', '#28A4B0', '#FB6969', '#4771D5']
  return rows.map((r, i) => ({
    label: r.date.slice(5),
    value: r.netSalesPaisa,
    heightPct: Math.max(10, Math.round((r.netSalesPaisa / max) * 100)),
    color: colors[i % colors.length]
  }))
})

onMounted(() => {
  void loadDashboard()
})
</script>

<template>
  <div class="dashboard-view">
    <div v-if="loadError" class="dash-error" role="alert">
      <span>Live data unavailable: {{ loadError }}</span>
      <button type="button" @click="loadDashboard">Retry</button>
    </div>

    <!-- Band 1: 6 Gradient KPI Cards -->
    <section class="kpi-row" aria-label="Live key performance indicators">
      <div
        v-for="card in kpiCards"
        :key="card.id"
        class="kpi-card"
        :style="{
          background: `linear-gradient(135deg, ${card.gradientStart} 0%, ${card.gradientEnd} 100%)`
        }"
      >
        <div class="kpi-title">{{ card.title }}</div>
        <div class="kpi-value">{{ card.value }}</div>
        <div class="kpi-sub">{{ card.subtext }}</div>
      </div>
    </section>

    <!-- Band 2: 3-Column Content Grid -->
    <section class="dashboard-grid">
      <!-- Left Column: Live Recent Sales Invoices (Owner) or Salesman Operational Notice -->
      <div class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">
            {{ isOwner ? 'Recent Sales Invoices (Live)' : 'Salesman Operational Summary' }}
          </h2>
          <button type="button" class="row-action-btn" :disabled="loading" @click="loadDashboard">
            {{ loading ? 'Refreshing...' : 'Refresh' }}
          </button>
        </div>

        <div v-if="isOwner" class="table-scroll">
          <table class="erp-table">
            <thead>
              <tr>
                <th>Invoice / Draft</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Pairs</th>
                <th>Net Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="inv in filteredInvoices" :key="inv.id">
                <td><strong>{{ inv.invoiceNo || inv.draftNo }}</strong></td>
                <td>{{ inv.invoiceDate }}</td>
                <td>{{ inv.customerName }}</td>
                <td class="num-cell">{{ inv.totalPairs }} Pairs</td>
                <td class="num-cell">{{ fmtPkr(inv.netTotalPaisa) }}</td>
                <td><span class="status-badge">{{ inv.status }}</span></td>
              </tr>
              <tr v-if="!loading && filteredInvoices.length === 0">
                <td colspan="6" style="text-align: center; padding: 18px; color: #64748b">
                  {{ loadError ? 'Unable to load invoices.' : 'No sales invoices recorded yet.' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="salesman-note">
          <p>Authorized view: Catalog &amp; Stock summaries only.</p>
          <p>Financial analytics, factory payables, and profit margins are restricted to Owner accounts.</p>
        </div>
      </div>

      <!-- Middle Column: Top Designs (Owner) -->
      <div class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">{{ isOwner ? 'Top Designs by Sales' : 'Quick Navigation' }}</h2>
        </div>
        <div v-if="isOwner" class="articles-list">
          <div v-if="!loading && (analytics?.sales.byDesign.length ?? 0) === 0" class="muted-empty">
            {{ loadError ? 'Unavailable' : 'No approved sales yet.' }}
          </div>
          <article
            v-for="item in (analytics?.sales.byDesign ?? []).slice(0, 5)"
            :key="item.designCode"
            class="article-card"
          >
            <div class="article-meta">
              <span class="article-code">{{ item.designCode }} {{ item.designName }}</span>
              <span class="article-detail">{{ item.totalPairs }} pairs sold</span>
              <span class="article-stock">{{ fmtPkr(item.netSalesPaisa) }}</span>
            </div>
          </article>
        </div>
        <div v-else class="articles-list">
          <button type="button" class="row-action-btn" @click="store.navigateTo('stock-inventory')">
            Stock &amp; Catalog
          </button>
          <button type="button" class="row-action-btn" @click="store.navigateTo('dealers-retailers')">
            Customers &amp; Receipts
          </button>
          <button type="button" class="row-action-btn" @click="store.navigateTo('invoices-billing')">
            Sales Invoice Drafts
          </button>
        </div>
      </div>

      <!-- Right Column: Size Matrix + Ledger Summary + Live Chart -->
      <div class="right-stack">
        <div class="panel-card">
          <div class="panel-header" style="margin-bottom: 6px">
            <h2 class="panel-title" style="font-size: 12.5px">
              Standard 12-Pair Set Size Matrix
            </h2>
          </div>
          <div class="size-chip-grid">
            <div
              v-for="chip in SIZE_MATRIX_CHIPS"
              :key="chip.size"
              class="size-chip"
              :style="{
                background: `linear-gradient(135deg, ${chip.gradientStart} 0%, ${chip.gradientEnd} 100%)`
              }"
            >
              <div class="size-chip-num">{{ chip.size }}</div>
              <div class="size-chip-sub">{{ chip.pairsIn12Set }} pr / 12</div>
            </div>
          </div>
          <p class="matrix-note">
            6-pair packet: 1 pair of sizes 36–41. Complete packets only.
          </p>
        </div>

        <div v-if="isOwner" class="panel-card">
          <div class="panel-header" style="margin-bottom: 6px">
            <h2 class="panel-title" style="font-size: 12.5px">
              Ledger &amp; Recovery Summary
            </h2>
          </div>
          <div class="ledger-summary-lines">
            <div class="ledger-row">
              <span>Customer Receivable (DR):</span>
              <span class="ledger-val-red">{{
                analytics ? fmtPkr(analytics.totalCustomerReceivablePaisa) : 'Unavailable'
              }}</span>
            </div>
            <div class="ledger-row">
              <span>Customer Credit (CR):</span>
              <span class="ledger-val-green">{{
                analytics ? fmtPkr(analytics.totalCustomerCreditPaisa) : 'Unavailable'
              }}</span>
            </div>
            <div class="ledger-row">
              <span>Clearance Recovery:</span>
              <span>{{ analytics ? fmtPkr(analytics.clearanceRecoveryPaisa) : 'Unavailable' }}</span>
            </div>
            <div class="ledger-row" style="font-size: 9.5px; color: #64748b">
              <span>Factory ledger is kept separate.</span>
            </div>
          </div>
        </div>

        <div v-if="isOwner" class="panel-card" style="flex: 1">
          <div class="panel-header" style="margin-bottom: 4px">
            <h2 class="panel-title" style="font-size: 12.5px">Approved Sales Trend (Live)</h2>
          </div>
          <div v-if="chartBars.length > 0" class="mini-chart" role="img" aria-label="Live approved sales bar chart">
            <div v-for="bar in chartBars" :key="bar.label" class="chart-bar-wrap">
              <div
                class="chart-bar"
                :style="{ height: `${bar.heightPct}%`, backgroundColor: bar.color }"
                :title="`${bar.label}: ${fmtPkr(bar.value)}`"
              ></div>
            </div>
          </div>
          <div v-else class="muted-empty">No sales data yet.</div>
          <div v-if="chartBars.length > 0" class="chart-labels">
            <span v-for="bar in chartBars" :key="bar.label">{{ bar.label }}</span>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.dash-error {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #fee2e2;
  color: #991b1b;
  padding: 7px 12px;
  border-radius: 6px;
  font-size: 12px;
  margin-bottom: 8px;
}
.salesman-note {
  padding: 16px;
  color: #475569;
  font-size: 12.5px;
}
.muted-empty {
  color: #64748b;
  font-size: 12px;
  padding: 12px 4px;
}
</style>
