<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { CheckCircle2, Edit3, Eye, PackageCheck, Plus, RefreshCw, Search } from 'lucide-vue-next'
import type { PurchaseRecord, PurchaseStatus } from '@shared/purchase'
import type { GenericPrintDocumentInput } from '@shared/print'
import { useAppStore } from '../../stores/appStore'
import { usePurchaseStore } from '../../stores/purchaseStore'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const appStore = useAppStore()
const purchaseStore = usePurchaseStore()
const detailModal = ref<PurchaseRecord | null>(null)

onMounted(() => void purchaseStore.loadPurchases())

watch(
  () => [
    purchaseStore.filters.factoryId,
    purchaseStore.filters.status,
    purchaseStore.filters.dateFrom,
    purchaseStore.filters.dateTo
  ],
  () => void purchaseStore.loadPurchases()
)

let timer: number | undefined
watch(
  () => purchaseStore.filters.search,
  () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void purchaseStore.loadPurchases(), 180)
  }
)

function statusLabel(s: PurchaseStatus): string {
  switch (s) {
    case 'draft':
      return 'Draft'
    case 'confirmed':
      return 'Confirmed'
    case 'partially_received':
      return 'Partially Received'
    case 'fully_received':
      return 'Fully Received'
  }
}

function statusClass(s: PurchaseStatus): string {
  if (s === 'fully_received') return 'status-transit'
  if (s === 'partially_received') return 'status-pending'
  if (s === 'confirmed') return 'status-ready'
  return 'status-draft'
}

async function confirmDraft(p: PurchaseRecord): Promise<void> {
  if (!window.afErp?.purchase) return
  const res = await window.afErp.purchase.confirmPurchase(p.id)
  if (res.ok) {
    appStore.showNotice(`Purchase ${p.purchaseNo} confirmed and ready for Goods Inward.`)
    await purchaseStore.loadPurchases()
  } else {
    appStore.showNotice(res.error ?? 'Failed to confirm purchase.')
  }
}

function buildPurchaseDoc(p: PurchaseRecord): GenericPrintDocumentInput {
  return {
    title: 'Factory Purchase Order',
    docRef: p.purchaseNo,
    docDate: p.purchaseDate,
    statusLabel: statusLabel(p.status).toUpperCase(),
    subtitle: `Factory: ${p.factoryName}`,
    metaLines: [
      `Ordered: ${p.totalOrderedPairs} pairs | Received: ${p.totalReceivedPairs} pairs | Pending: ${p.totalPendingPairs} pairs`,
      `Inward Batches: ${p.inwardBatches.length}`
    ],
    headers: ['Article', 'Color', 'Packing', 'Ordered', 'Received', 'Pending', 'Rate/Pair'],
    numericCols: [3, 4, 5, 6],
    rows: p.lines.map((l) => [
      l.articleCode,
      l.colorName,
      l.packingType,
      l.orderedPairs,
      l.receivedPairs,
      l.pendingPairs,
      `PKR ${l.perPairRate}`
    ]),
    totals: [
      { label: 'Total Ordered Value (PO Only)', value: `PKR ${p.totalAmount.toLocaleString('en-US')}`, emphasize: true }
    ],
    footerNote: 'Purchase Order value does not represent paid amounts or factory ledger balance.',
    filename: `PO-${p.purchaseNo}`
  }
}

async function handleExportPurchasePdf(p: PurchaseRecord): Promise<void> {
  const out = await exportErpDocumentPdf(buildPurchaseDoc(p))
  appStore.showNotice(out.message)
}

async function handlePrintPurchase(p: PurchaseRecord): Promise<void> {
  const out = await printErpDocument(buildPurchaseDoc(p))
  appStore.showNotice(out.message)
}
</script>

<template>
  <div class="panel-card">
    <div class="catalog-header-row">
      <div>
        <h2 class="panel-title" style="font-size: 16px">Factory Purchase &amp; Inward Batches</h2>
        <div style="font-size: 11px; color: #64748b">
          Screen 06 — Ordered amounts represent purchase order value only (NOT paid amounts or factory account balances).
        </div>
      </div>
      <div style="display: flex; gap: 6px">
        <button type="button" class="btn-secondary" @click="purchaseStore.loadPurchases()">
          <RefreshCw :size="13" /> Refresh
        </button>
        <button type="button" class="btn-primary-blue" @click="purchaseStore.startNewPurchase()">
          <Plus :size="14" /> New Purchase
        </button>
      </div>
    </div>

    <div class="catalog-toolbar">
      <div class="catalog-search-wrap">
        <Search :size="13" class="search-icon" />
        <input
          v-model="purchaseStore.filters.search"
          type="search"
          class="erp-input"
          style="padding-inline-start: 28px"
          placeholder="Search purchase no, factory, reference..."
        />
      </div>
      <select v-model="purchaseStore.filters.factoryId" class="erp-input catalog-filter-select">
        <option :value="0">All Factories</option>
        <option v-for="f in purchaseStore.factories" :key="f.id" :value="f.id">{{ f.name }}</option>
      </select>
      <select v-model="purchaseStore.filters.status" class="erp-input catalog-filter-select">
        <option value="all">All Statuses</option>
        <option value="draft">Draft</option>
        <option value="confirmed">Confirmed</option>
        <option value="partially_received">Partially Received</option>
        <option value="fully_received">Fully Received</option>
      </select>
      <input v-model="purchaseStore.filters.dateFrom" type="date" class="erp-input catalog-filter-select" />
      <input v-model="purchaseStore.filters.dateTo" type="date" class="erp-input catalog-filter-select" />
    </div>

    <div class="table-scroll">
      <table class="erp-table">
        <thead>
          <tr>
            <th>Purchase No.</th>
            <th>Factory</th>
            <th>Date</th>
            <th style="text-align: end">Ordered</th>
            <th style="text-align: end">Received</th>
            <th style="text-align: end">Pending</th>
            <th style="text-align: end">Amount (PKR)</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="purchaseStore.purchases.length === 0">
            <td colspan="9" class="table-empty-cell">No factory purchases recorded yet.</td>
          </tr>
          <tr v-for="p in purchaseStore.purchases" :key="p.id">
            <td class="num-cell"><strong>{{ p.purchaseNo }}</strong></td>
            <td>{{ p.factoryName }}</td>
            <td class="num-cell">{{ p.purchaseDate }}</td>
            <td class="num-cell" style="text-align: end">{{ p.totalOrderedPairs }} pr</td>
            <td class="num-cell" style="text-align: end">{{ p.totalReceivedPairs }} pr</td>
            <td class="num-cell" style="text-align: end">{{ p.totalPendingPairs }} pr</td>
            <td class="num-cell" style="text-align: end">{{ p.totalAmount.toLocaleString('en-US') }}</td>
            <td><span class="status-badge" :class="statusClass(p.status)">{{ statusLabel(p.status) }}</span></td>
            <td>
              <div class="row-actions-group">
                <button type="button" class="row-action-btn" @click="detailModal = p">
                  <Eye :size="11" /> View
                </button>
                <button v-if="p.status === 'draft'" type="button" class="row-action-btn row-btn-amber" @click="purchaseStore.startEditDraft(p)">
                  <Edit3 :size="11" /> Edit
                </button>
                <button v-if="p.status === 'draft'" type="button" class="row-action-btn" style="background: #20a168" @click="confirmDraft(p)">
                  <CheckCircle2 :size="11" /> Confirm
                </button>
                <button
                  v-if="p.status === 'confirmed' || p.status === 'partially_received'"
                  type="button"
                  class="row-action-btn"
                  style="background: #20a168"
                  @click="purchaseStore.startInwardFor(p)"
                >
                  <PackageCheck :size="11" /> Receive
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Purchase & Inward Batch Details Modal -->
    <div v-if="detailModal" class="modal-backdrop" @click.self="detailModal = null">
      <div class="modal-card" style="width: 720px; max-width: 94vw" role="dialog" aria-modal="true">
        <h3>{{ detailModal.purchaseNo }} — {{ detailModal.factoryName }}</h3>
        <p>
          Status: <strong>{{ statusLabel(detailModal.status) }}</strong> &nbsp;|&nbsp;
          Ordered: <strong>{{ detailModal.totalOrderedPairs }} pr</strong> &nbsp;|&nbsp;
          Received: <strong>{{ detailModal.totalReceivedPairs }} pr</strong> &nbsp;|&nbsp;
          Pending: <strong>{{ detailModal.totalPendingPairs }} pr</strong>
        </p>
        <div class="table-scroll" style="margin-bottom: 10px">
          <table class="erp-table">
            <thead>
              <tr><th>Article</th><th>Color</th><th>Packing</th><th>Ordered</th><th>Received</th><th>Pending</th><th>Rate</th></tr>
            </thead>
            <tbody>
              <tr v-for="l in detailModal.lines" :key="l.id">
                <td><strong>{{ l.articleCode }}</strong></td>
                <td>{{ l.colorName }}</td>
                <td>{{ l.packingType }}</td>
                <td>{{ l.orderedPairs }}</td>
                <td>{{ l.receivedPairs }}</td>
                <td>{{ l.pendingPairs }}</td>
                <td>PKR {{ l.perPairRate }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div style="font-size: 12px; font-weight: 700; margin-bottom: 4px">
          Inward Batches ({{ detailModal.inwardBatches.length }})
        </div>
        <div v-if="detailModal.inwardBatches.length === 0" style="font-size: 11px; color: #64748b">
          No goods received yet.
        </div>
        <div v-else style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px">
          <div v-for="b in detailModal.inwardBatches" :key="b.id" class="sub-box" style="padding: 8px">
            <div style="font-size: 11.5px; margin-bottom: 4px">
              <strong>{{ b.batchNo }}</strong> · {{ b.receivingDate }} · {{ b.locationName }} ·
              <strong>{{ b.totalReceivedPairs }} pairs</strong> (Stock Tx #{{ b.stockTransactionId }})
            </div>
            <table class="erp-table" style="font-size: 10.5px">
              <thead>
                <tr>
                  <th>Article / Color</th>
                  <th style="text-align: center">36</th><th style="text-align: center">37</th>
                  <th style="text-align: center">38</th><th style="text-align: center">39</th>
                  <th style="text-align: center">40</th><th style="text-align: center">41</th>
                  <th style="text-align: end">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="bl in b.lines" :key="bl.id">
                  <td><strong>{{ bl.articleCode }}</strong> — {{ bl.colorName }}</td>
                  <td style="text-align: center">{{ bl.sizes[36] }}</td>
                  <td style="text-align: center">{{ bl.sizes[37] }}</td>
                  <td style="text-align: center">{{ bl.sizes[38] }}</td>
                  <td style="text-align: center">{{ bl.sizes[39] }}</td>
                  <td style="text-align: center">{{ bl.sizes[40] }}</td>
                  <td style="text-align: center">{{ bl.sizes[41] }}</td>
                  <td style="text-align: end"><strong>{{ bl.receivedPairs }}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn-secondary" @click="handleExportPurchasePdf(detailModal)">Export PDF</button>
          <button type="button" class="btn-secondary" @click="handlePrintPurchase(detailModal)">Print</button>
          <button type="button" class="btn-secondary" @click="detailModal = null">Close</button>
        </div>
      </div>
    </div>
  </div>
</template>
