<script setup lang="ts">
import { computed } from 'vue'
import {
  BOOKING_FILTER_TABS,
  DEMO_BOOKINGS,
  DEMO_FAST_MOVING_ARTICLES,
  DEMO_KPI_CARDS,
  DEMO_SALES_CHART,
  SIZE_MATRIX_CHIPS,
  type BookingStatus
} from '../data/demoData'
import { useAppStore } from '../stores/appStore'

const store = useAppStore()

const filteredBookings = computed(() => {
  const q = store.searchQuery.trim().toLowerCase()
  return DEMO_BOOKINGS.filter((row) => {
    const matchesTab =
      store.activeBookingFilter === 'all' ||
      (store.activeBookingFilter === 'draft' &&
        (row.status === 'Draft Invoice' || row.status === 'Pending Approval')) ||
      (store.activeBookingFilter === 'ready' &&
        (row.status === 'Ready to Dispatch' || row.status === 'Pending Bilty')) ||
      (store.activeBookingFilter === 'transit' && row.status === 'In Transit')

    if (!matchesTab) return false
    if (!q) return true
    return (
      row.orderId.toLowerCase().includes(q) ||
      row.dealerAndCity.toLowerCase().includes(q) ||
      row.articleStyle.toLowerCase().includes(q) ||
      row.cargoTransporter.toLowerCase().includes(q) ||
      row.status.toLowerCase().includes(q)
    )
  })
})

function statusClass(status: BookingStatus): string {
  switch (status) {
    case 'Draft Invoice':
      return 'status-draft'
    case 'Pending Approval':
      return 'status-pending'
    case 'Ready to Dispatch':
      return 'status-ready'
    case 'In Transit':
      return 'status-transit'
    case 'Pending Bilty':
      return 'status-bilty'
  }
}

function formatPkr(amount: number): string {
  return `PKR ${amount.toLocaleString('en-US')}`
}

function handleViewOrder(orderId: string, status: BookingStatus): void {
  store.showNotice(
    `Demo row ${orderId} (${status}): Detailed invoice & approval workflow planned for a future phase.`
  )
}
</script>

<template>
  <div class="dashboard-view">
    <!-- Band 1: 6 Gradient KPI Cards -->
    <section class="kpi-row" aria-label="Key performance indicators">
      <div
        v-for="card in DEMO_KPI_CARDS"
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
      <!-- Left Column (~62%): Recent Wholesale Bookings & Shipments -->
      <div class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Recent Wholesale Bookings &amp; Shipments</h2>
          <span class="demo-chip">SYNTHETIC DEMO DATA</span>
        </div>

        <div class="tabs-row" role="tablist" aria-label="Filter bookings by status">
          <button
            v-for="tab in BOOKING_FILTER_TABS"
            :key="tab.id"
            type="button"
            role="tab"
            class="filter-tab"
            :class="{ active: store.activeBookingFilter === tab.id }"
            :style="{ backgroundColor: tab.color }"
            :aria-selected="store.activeBookingFilter === tab.id"
            @click="store.activeBookingFilter = tab.id"
          >
            {{ tab.label }}
          </button>
        </div>

        <div class="table-scroll">
          <table class="erp-table">
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Date</th>
                <th>Dealer &amp; City</th>
                <th>Article / Style</th>
                <th>Packets</th>
                <th>Pairs</th>
                <th>Amount</th>
                <th>Cargo / Transporter</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in filteredBookings" :key="row.orderId">
                <td class="num-cell"><strong>{{ row.orderId }}</strong></td>
                <td>{{ row.dateLabel }}</td>
                <td>{{ row.dealerAndCity }}</td>
                <td>{{ row.articleStyle }}</td>
                <td class="num-cell">{{ row.cartons }} × {{ row.packing }}</td>
                <td class="num-cell">{{ row.pairs }} Pairs</td>
                <td class="num-cell">{{ formatPkr(row.totalAmountPkr) }}</td>
                <td>{{ row.cargoTransporter }}</td>
                <td>
                  <span class="status-badge" :class="statusClass(row.status)">
                    {{ row.status }}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    class="row-action-btn"
                    @click="handleViewOrder(row.orderId, row.status)"
                  >
                    View
                  </button>
                </td>
              </tr>
              <tr v-if="filteredBookings.length === 0">
                <td colspan="10" style="text-align: center; padding: 18px; color: #64748b">
                  No demo bookings match the current filter/search.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Middle Column (~19%): Fast-Moving Articles -->
      <div class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Fast-Moving Articles</h2>
        </div>

        <div class="articles-list">
          <article
            v-for="item in DEMO_FAST_MOVING_ARTICLES"
            :key="item.code"
            class="article-card"
          >
            <img :src="item.image" :alt="item.name" class="article-thumb" />
            <div class="article-meta">
              <span class="article-code">{{ item.code }} {{ item.name }}</span>
              <span class="article-detail">{{ item.detail }}</span>
              <span class="article-stock">{{ item.stockSummary }}</span>
            </div>
          </article>
        </div>
      </div>

      <!-- Right Column (~19%): 3 Stacked Compact Widgets -->
      <div class="right-stack">
        <!-- Widget 1: Size Matrix Chips -->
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

        <!-- Widget 2: Dealer Credit & Ledger Summary -->
        <div class="panel-card">
          <div class="panel-header" style="margin-bottom: 6px">
            <h2 class="panel-title" style="font-size: 12.5px">
              Dealer Credit &amp; Ledger Summary
            </h2>
          </div>
          <div class="ledger-summary-lines">
            <div class="ledger-row">
              <span>Customer Receivable (Demo):</span>
              <span class="ledger-val-red">PKR 2,180,000</span>
            </div>
            <div class="ledger-row">
              <span>Drafts Awaiting Approval:</span>
              <span>PKR 450,000</span>
            </div>
            <div class="ledger-row">
              <span>Active Credit Dealers:</span>
              <span class="ledger-val-green">38</span>
            </div>
            <div class="ledger-row" style="font-size: 9.5px; color: #64748b">
              <span>Factory ledger is kept separate.</span>
            </div>
          </div>
        </div>

        <!-- Widget 3: Wholesale Sales Volume Mini Bar Chart -->
        <div class="panel-card" style="flex: 1">
          <div class="panel-header" style="margin-bottom: 4px">
            <h2 class="panel-title" style="font-size: 12.5px">
              Wholesale Sales Volume (Demo)
            </h2>
          </div>

          <div class="mini-chart" role="img" aria-label="Synthetic weekly wholesale sales bar chart">
            <div v-for="bar in DEMO_SALES_CHART" :key="bar.label" class="chart-bar-wrap">
              <div
                class="chart-bar"
                :style="{ height: `${bar.heightPct}%`, backgroundColor: bar.color }"
                :title="`${bar.label}: PKR ${bar.value}k (demo)`"
              ></div>
            </div>
          </div>
          <div class="chart-labels">
            <span v-for="bar in DEMO_SALES_CHART" :key="bar.label">{{ bar.label }}</span>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
