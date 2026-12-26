<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { PackingType, ProductDesignRecord } from '../../../../shared/catalog'
import type { CustomerRecord } from '../../../../shared/customers'
import { formatPaisaAsPkr } from '../../../../shared/factoryLedger'
import type { StockLocationRecord, StockMatrixRow } from '../../../../shared/inventory'
import type { SalesInvoiceRecord, SalesInvoiceStatus } from '../../../../shared/salesInvoices'
import { useAppStore } from '../../stores/appStore'
import { useAuthStore } from '../../stores/authStore'

type BookingsTab = 'bookings' | 'new-order'
type StatusFilter = 'all' | SalesInvoiceStatus

interface OrderLineDraft {
  key: number
  designId: number
  colorId: number
  packingType: PackingType
  packetCount: number
  unitRatePkr: number
  lineDiscountPkr: number
  notes: string
}

const appStore = useAppStore()
const authStore = useAuthStore()

const activeTab = ref<BookingsTab>('bookings')
const loading = ref(false)
const busy = ref(false)
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

// Reference & operational data
const customers = ref<CustomerRecord[]>([])
const locations = ref<StockLocationRecord[]>([])
const designs = ref<ProductDesignRecord[]>([])
const stockRows = ref<StockMatrixRow[]>([])
const bookings = ref<SalesInvoiceRecord[]>([])

// Filters
const statusFilter = ref<StatusFilter>('all')
const searchTerm = ref('')

// Order form state
let nextLineKey = 1
const editingId = ref<number | null>(null)
const editingDraftNo = ref<string | null>(null)
const customerId = ref(0)
const locationId = ref(0)
const orderDate = ref(new Date().toISOString().slice(0, 10))
const orderDiscountPkr = ref(0)
const orderNotes = ref('')
const lines = ref<OrderLineDraft[]>([])

// Modals
const detailTarget = ref<SalesInvoiceRecord | null>(null)
const approveTarget = ref<SalesInvoiceRecord | null>(null)
const rejectTarget = ref<SalesInvoiceRecord | null>(null)
const rejectReason = ref('')
const cancelTarget = ref<SalesInvoiceRecord | null>(null)
const cancelReason = ref('')

function applyPendingTab(): void {
  const requested = appStore.consumePendingBookingsTab()
  if (requested === 'new-order') {
    activeTab.value = 'new-order'
    if (lines.value.length === 0 && designs.value.length > 0) {
      addLine()
    }
  } else if (requested === 'bookings') {
    activeTab.value = 'bookings'
  }
}

applyPendingTab()
watch(
  () => appStore.pendingBookingsTab,
  (tab) => {
    if (tab) applyPendingTab()
  }
)

const allowedLocations = computed(() =>
  authStore.isOwner ? locations.value : locations.value.filter((l) => l.code === 'SHOP')
)

const canApplyDiscount = computed(
  () => authStore.isOwner || authStore.hasPermission('sales.discount.apply')
)

function getDesign(id: number): ProductDesignRecord | undefined {
  return designs.value.find((d) => d.id === id)
}

function getEnabledPackings(designId: number): PackingType[] {
  const d = getDesign(designId)
  if (!d) return ['6-pair', '12-pair']
  const enabled = d.packings.filter((p) => p.isEnabled).map((p) => p.packingType)
  return enabled.length > 0 ? enabled : ['6-pair', '12-pair']
}

function getStockFor(designId: number, colorId: number, locId: number): StockMatrixRow | undefined {
  return stockRows.value.find(
    (r) => r.designId === designId && r.colorId === colorId && r.locationId === locId
  )
}

function availablePacketsForLine(line: OrderLineDraft): number {
  const row = getStockFor(line.designId, line.colorId, locationId.value)
  if (!row) return 0
  return line.packingType === '6-pair' ? row.complete6PairEquiv : row.complete12PairEquiv
}

function availablePairsForLine(line: OrderLineDraft): number {
  return getStockFor(line.designId, line.colorId, locationId.value)?.totalPairs ?? 0
}

function linePairs(line: OrderLineDraft): number {
  const mult = line.packingType === '12-pair' ? 12 : 6
  const qty = Number.isInteger(line.packetCount) && line.packetCount > 0 ? line.packetCount : 0
  return mult * qty
}

function lineGrossPaisa(line: OrderLineDraft): number {
  const ratePaisa = Math.round((Number.isFinite(line.unitRatePkr) ? line.unitRatePkr : 0) * 100)
  return Math.max(0, linePairs(line) * ratePaisa)
}

function lineDiscountPaisa(line: OrderLineDraft): number {
  return Math.max(0, Math.round((Number.isFinite(line.lineDiscountPkr) ? line.lineDiscountPkr : 0) * 100))
}

function lineNetPaisa(line: OrderLineDraft): number {
  return lineGrossPaisa(line) - lineDiscountPaisa(line)
}

function isDuplicateLine(idx: number): boolean {
  const target = lines.value[idx]
  if (!target || !target.designId || !target.colorId) return false
  return lines.value.some(
    (l, i) =>
      i !== idx &&
      l.designId === target.designId &&
      l.colorId === target.colorId &&
      l.packingType === target.packingType
  )
}

const orderSummary = computed(() => {
  let pkt6 = 0
  let pkt12 = 0
  let pairs = 0
  let grossPaisa = 0
  let lineDiscPaisa = 0
  for (const l of lines.value) {
    if (l.packingType === '6-pair') pkt6 += Math.max(0, Math.floor(l.packetCount || 0))
    else pkt12 += Math.max(0, Math.floor(l.packetCount || 0))
    pairs += linePairs(l)
    grossPaisa += lineGrossPaisa(l)
    lineDiscPaisa += lineDiscountPaisa(l)
  }
  const orderDiscPaisa = Math.max(
    0,
    Math.round((Number.isFinite(orderDiscountPkr.value) ? orderDiscountPkr.value : 0) * 100)
  )
  const netPaisa = grossPaisa - lineDiscPaisa - orderDiscPaisa
  return { pkt6, pkt12, pairs, grossPaisa, lineDiscPaisa, orderDiscPaisa, netPaisa }
})

const hasValidationIssue = computed(() => {
  if (!customerId.value || !locationId.value || lines.value.length === 0) return true
  if (orderSummary.value.netPaisa <= 0) return true
  if (
    orderSummary.value.orderDiscPaisa >
    orderSummary.value.grossPaisa - orderSummary.value.lineDiscPaisa
  ) {
    return true
  }
  return lines.value.some((l, idx) => {
    if (!l.designId || !l.colorId) return true
    if (!Number.isInteger(l.packetCount) || l.packetCount <= 0) return true
    if (!Number.isFinite(l.unitRatePkr) || l.unitRatePkr <= 0) return true
    if (lineDiscountPaisa(l) > lineGrossPaisa(l)) return true
    if (isDuplicateLine(idx)) return true
    return false
  })
})

const filteredBookings = computed(() => {
  const q = searchTerm.value.trim().toLowerCase()
  return bookings.value.filter((b) => {
    if (statusFilter.value !== 'all' && b.status !== statusFilter.value) return false
    if (!q) return true
    return (
      b.draftNo.toLowerCase().includes(q) ||
      (b.invoiceNo ?? '').toLowerCase().includes(q) ||
      b.customerName.toLowerCase().includes(q) ||
      b.customerCode.toLowerCase().includes(q)
    )
  })
})

const statusCounts = computed(() => {
  const counts = {
    all: bookings.value.length,
    draft: 0,
    approved: 0,
    rejected: 0,
    cancelled_draft: 0,
    reversed: 0
  }
  for (const b of bookings.value) {
    counts[b.status] += 1
  }
  return counts
})

function statusLabel(status: SalesInvoiceStatus): string {
  switch (status) {
    case 'draft':
      return 'Pending Approval'
    case 'approved':
      return 'Approved / Converted'
    case 'rejected':
      return 'Rejected'
    case 'cancelled_draft':
      return 'Cancelled'
    case 'reversed':
      return 'Reversed'
  }
}

function statusClass(status: SalesInvoiceStatus): string {
  switch (status) {
    case 'draft':
      return 'wb-badge wb-draft'
    case 'approved':
      return 'wb-badge wb-approved'
    case 'rejected':
      return 'wb-badge wb-rejected'
    case 'cancelled_draft':
      return 'wb-badge wb-cancelled'
    case 'reversed':
      return 'wb-badge wb-reversed'
  }
}

function addLine(): void {
  const firstDesign = designs.value[0]
  const enabled = firstDesign ? getEnabledPackings(firstDesign.id) : (['6-pair'] as PackingType[])
  lines.value.push({
    key: nextLineKey++,
    designId: firstDesign?.id ?? 0,
    colorId: firstDesign?.colors[0]?.id ?? 0,
    packingType: enabled[0] ?? '6-pair',
    packetCount: 1,
    unitRatePkr: firstDesign?.perPairPrice ?? 0,
    lineDiscountPkr: 0,
    notes: ''
  })
}

function removeLine(idx: number): void {
  lines.value.splice(idx, 1)
}

function onLineDesignChange(line: OrderLineDraft): void {
  const d = getDesign(line.designId)
  if (!d) return
  line.colorId = d.colors[0]?.id ?? 0
  line.unitRatePkr = d.perPairPrice
  const enabled = getEnabledPackings(d.id)
  if (!enabled.includes(line.packingType)) {
    line.packingType = enabled[0] ?? '6-pair'
  }
}

function resetOrderForm(): void {
  editingId.value = null
  editingDraftNo.value = null
  orderDate.value = new Date().toISOString().slice(0, 10)
  orderDiscountPkr.value = 0
  orderNotes.value = ''
  lines.value = []
  if (customers.value[0]) customerId.value = customers.value[0].id
  const defLoc = allowedLocations.value[0]
  if (defLoc) locationId.value = defLoc.id
  if (designs.value.length > 0) addLine()
}

function startNewOrder(): void {
  notice.value = null
  resetOrderForm()
  activeTab.value = 'new-order'
}

function canEditOrCancel(row: SalesInvoiceRecord): boolean {
  if (row.status !== 'draft') return false
  if (authStore.isOwner) return true
  return row.createdById === authStore.session?.userId
}

function canReviseRejected(row: SalesInvoiceRecord): boolean {
  if (row.status !== 'rejected') return false
  if (authStore.isOwner) return true
  return row.createdById === authStore.session?.userId
}

function editDraft(row: SalesInvoiceRecord): void {
  if (!canEditOrCancel(row)) {
    notice.value = { type: 'error', text: 'You can only edit your own draft orders.' }
    return
  }
  notice.value = null
  editingId.value = row.id
  editingDraftNo.value = row.draftNo
  customerId.value = row.customerId
  locationId.value = row.locationId
  orderDate.value = row.invoiceDate
  orderDiscountPkr.value = row.invoiceDiscountPaisa / 100
  orderNotes.value = row.notes
  lines.value = row.lines.map((l) => ({
    key: nextLineKey++,
    designId: l.designId,
    colorId: l.colorId,
    packingType: l.packingType,
    packetCount: l.packetCount,
    unitRatePkr: l.unitRatePaisa / 100,
    lineDiscountPkr: l.lineDiscountPaisa / 100,
    notes: l.notes
  }))
  activeTab.value = 'new-order'
}

async function loadAll(): Promise<void> {
  if (!window.afErp) return
  loading.value = true
  try {
    const [cRes, lRes, dRes, sRes, iRes] = await Promise.all([
      window.afErp.customer.list({ status: 'active' }),
      window.afErp.stock.listLocations(),
      window.afErp.catalog.listDesigns({ status: 'active' }),
      window.afErp.stock.getOverview(),
      window.afErp.sales.list()
    ])
    if (cRes?.ok && cRes.data) {
      customers.value = cRes.data
      if (!customerId.value && cRes.data[0]) customerId.value = cRes.data[0].id
    }
    if (lRes?.ok && lRes.data) {
      locations.value = lRes.data
      const defLoc = authStore.isOwner ? lRes.data[0] : lRes.data.find((l) => l.code === 'SHOP')
      if (!locationId.value && defLoc) locationId.value = defLoc.id
    }
    if (dRes?.ok && dRes.data) {
      designs.value = dRes.data
      if (activeTab.value === 'new-order' && lines.value.length === 0 && dRes.data.length > 0) {
        addLine()
      }
    }
    if (sRes?.ok && sRes.data) stockRows.value = sRes.data.rows
    if (iRes?.ok && iRes.data) bookings.value = iRes.data
  } catch (err) {
    notice.value = { type: 'error', text: err instanceof Error ? err.message : 'Failed to load bookings data.' }
  } finally {
    loading.value = false
  }
}

async function submitOrder(): Promise<void> {
  notice.value = null
  if (hasValidationIssue.value) {
    notice.value = {
      type: 'error',
      text: 'Please resolve line validation issues (customer, location, unique lines, positive complete packets, valid rates & discounts).'
    }
    return
  }
  busy.value = true
  try {
    const res = await window.afErp?.sales.saveDraft({
      id: editingId.value ?? undefined,
      customerId: customerId.value,
      locationId: locationId.value,
      invoiceDate: orderDate.value,
      invoiceDiscountPkr: canApplyDiscount.value ? orderDiscountPkr.value : 0,
      notes: orderNotes.value.trim(),
      lines: lines.value.map((l) => ({
        designId: l.designId,
        colorId: l.colorId,
        packingType: l.packingType,
        packetCount: l.packetCount,
        unitRatePkr: l.unitRatePkr,
        lineDiscountPkr: canApplyDiscount.value ? l.lineDiscountPkr : 0,
        notes: l.notes.trim()
      }))
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Could not save wholesale order draft.' }
      return
    }
    notice.value = {
      type: 'success',
      text: editingId.value
        ? `Order draft ${res.data.draftNo} updated. Pending Owner approval — no stock or ledger posted.`
        : `Order draft ${res.data.draftNo} created (${res.data.totalPairs} pairs). Pending Owner approval — no stock or ledger posted.`
    }
    resetOrderForm()
    activeTab.value = 'bookings'
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function confirmApprove(): Promise<void> {
  if (!approveTarget.value) return
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.sales.approve(approveTarget.value.id)
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
      return
    }
    notice.value = {
      type: 'success',
      text: `Order ${res.data.draftNo} approved → Official Invoice ${res.data.invoiceNo}. Stock deducted and customer ledger posted atomically.`
    }
    approveTarget.value = null
    if (detailTarget.value?.id === res.data.id) detailTarget.value = res.data
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function confirmReject(): Promise<void> {
  if (!rejectTarget.value || rejectReason.value.trim().length < 5) {
    notice.value = { type: 'error', text: 'Rejection reason must be at least 5 characters.' }
    return
  }
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.sales.rejectDraft({
      invoiceId: rejectTarget.value.id,
      reason: rejectReason.value.trim()
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Rejection failed.' }
      return
    }
    notice.value = {
      type: 'success',
      text: `Draft ${res.data.draftNo} rejected and retained in history.`
    }
    rejectTarget.value = null
    rejectReason.value = ''
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function confirmCancel(): Promise<void> {
  if (!cancelTarget.value || cancelReason.value.trim().length < 5) {
    notice.value = { type: 'error', text: 'Cancellation reason must be at least 5 characters.' }
    return
  }
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.sales.cancelDraft({
      invoiceId: cancelTarget.value.id,
      reason: cancelReason.value.trim()
    })
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Cancellation failed.' }
      return
    }
    notice.value = {
      type: 'success',
      text: `Draft ${res.data.draftNo} cancelled and retained in history (no stock/ledger impact).`
    }
    cancelTarget.value = null
    cancelReason.value = ''
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function reviseRejected(id: number): Promise<void> {
  const target = bookings.value.find((b) => b.id === id)
  if (target && !canReviseRejected(target)) {
    notice.value = { type: 'error', text: 'You can only revise your own rejected draft orders.' }
    return
  }
  busy.value = true
  notice.value = null
  try {
    const res = await window.afErp?.sales.reviseRejected(id)
    if (!res?.ok || !res.data) {
      notice.value = { type: 'error', text: res?.error || 'Could not revise rejected draft.' }
      return
    }
    notice.value = {
      type: 'success',
      text: `Created revised draft ${res.data.draftNo} (original rejected record preserved).`
    }
    await loadAll()
  } finally {
    busy.value = false
  }
}

async function exportPdf(id: number): Promise<void> {
  const res = await window.afErp?.sales.exportPdf(id)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'PDF export failed.' }
    return
  }
  if (res.data?.saved) {
    notice.value = { type: 'success', text: `PDF exported: ${res.data.filePath}` }
  }
}

onMounted(loadAll)
</script>

<template>
  <section class="wb-hub">
    <div class="wb-header">
      <div>
        <h2 class="wb-title">Wholesale Orders &amp; Bookings</h2>
        <p class="wb-sub">
          Multi-line wholesale orders using the unified Sales Invoice engine · Complete 6-pair / 12-pair packets (sizes 36–41) · Owner approval assigns official SINV-*
        </p>
      </div>
      <div class="wb-header-actions">
        <button type="button" class="wb-btn" :disabled="loading" @click="loadAll">
          {{ loading ? 'Refreshing...' : 'Refresh' }}
        </button>
        <button type="button" class="wb-btn wb-btn-primary" @click="startNewOrder">
          + New Wholesale Order
        </button>
      </div>
    </div>

    <div v-if="notice" class="wb-alert" :class="notice.type === 'success' ? 'wb-ok' : 'wb-err'">
      {{ notice.text }}
    </div>

    <div class="wb-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        class="wb-tab"
        :class="{ active: activeTab === 'bookings' }"
        @click="activeTab = 'bookings'"
      >
        Bookings &amp; Orders ({{ statusCounts.all }})
      </button>
      <button
        type="button"
        role="tab"
        class="wb-tab"
        :class="{ active: activeTab === 'new-order' }"
        @click="activeTab = 'new-order'"
      >
        {{ editingDraftNo ? `Edit Draft (${editingDraftNo})` : 'New Wholesale Order' }}
      </button>
    </div>

    <!-- BOOKINGS & ORDERS LIST -->
    <div v-if="activeTab === 'bookings'" class="wb-card">
      <div class="wb-toolbar">
        <div class="wb-pills">
          <button
            v-for="pill in [
              { id: 'all', label: `All (${statusCounts.all})` },
              { id: 'draft', label: `Pending Approval (${statusCounts.draft})` },
              { id: 'approved', label: `Approved (${statusCounts.approved})` },
              { id: 'rejected', label: `Rejected (${statusCounts.rejected})` },
              { id: 'cancelled_draft', label: `Cancelled (${statusCounts.cancelled_draft})` },
              { id: 'reversed', label: `Reversed (${statusCounts.reversed})` }
            ]"
            :key="pill.id"
            type="button"
            class="wb-pill"
            :class="{ active: statusFilter === pill.id }"
            @click="statusFilter = pill.id as StatusFilter"
          >
            {{ pill.label }}
          </button>
        </div>
        <input
          v-model="searchTerm"
          type="search"
          class="wb-input wb-search"
          placeholder="Search DRF, SINV, customer..."
        />
      </div>

      <div v-if="filteredBookings.length === 0" class="wb-empty">
        No wholesale orders match the current filter. Click <strong>+ New Wholesale Order</strong> to create a draft.
      </div>

      <div v-else class="wb-table-wrap">
        <table class="wb-table">
          <thead>
            <tr>
              <th>Order / Invoice</th>
              <th>Customer</th>
              <th>Date</th>
              <th>Lines</th>
              <th>Packets / Pairs</th>
              <th class="num">Total</th>
              <th>Created By</th>
              <th>Status</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in filteredBookings" :key="b.id">
              <td>
                <div class="mono fw">{{ b.draftNo }}</div>
                <div v-if="b.invoiceNo" class="mono small muted">{{ b.invoiceNo }}</div>
              </td>
              <td>
                <div class="fw">{{ b.customerName }}</div>
                <div class="small muted">{{ b.customerCode }} · {{ b.locationCode }}</div>
              </td>
              <td>{{ b.invoiceDate }}</td>
              <td>{{ b.lines.length }}</td>
              <td>
                <div>{{ b.totalPairs }} pairs</div>
                <div class="small muted">6p:{{ b.totalPackets6 }} / 12p:{{ b.totalPackets12 }}</div>
              </td>
              <td class="num fw">{{ formatPaisaAsPkr(b.netTotalPaisa) }}</td>
              <td>
                <div>{{ b.createdByName }}</div>
                <div class="small muted">{{ b.createdByRole }}</div>
              </td>
              <td><span :class="statusClass(b.status)">{{ statusLabel(b.status) }}</span></td>
              <td class="small muted">{{ b.updatedAt.slice(0, 10) }}</td>
              <td>
                <div class="wb-actions">
                  <button type="button" class="wb-btn wb-btn-sm" @click="detailTarget = b">View</button>
                  <button
                    v-if="canEditOrCancel(b)"
                    type="button"
                    class="wb-btn wb-btn-sm"
                    @click="editDraft(b)"
                  >
                    Edit
                  </button>
                  <button
                    v-if="authStore.isOwner && b.status === 'draft'"
                    type="button"
                    class="wb-btn wb-btn-sm wb-btn-success"
                    @click="approveTarget = b"
                  >
                    Approve
                  </button>
                  <button
                    v-if="authStore.isOwner && b.status === 'draft'"
                    type="button"
                    class="wb-btn wb-btn-sm wb-btn-danger"
                    @click="rejectTarget = b; rejectReason = ''"
                  >
                    Reject
                  </button>
                  <button
                    v-if="canEditOrCancel(b)"
                    type="button"
                    class="wb-btn wb-btn-sm"
                    @click="cancelTarget = b; cancelReason = ''"
                  >
                    Cancel
                  </button>
                  <button
                    v-if="canReviseRejected(b)"
                    type="button"
                    class="wb-btn wb-btn-sm wb-btn-primary"
                    @click="reviseRejected(b.id)"
                  >
                    Revise
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- NEW / EDIT WHOLESALE ORDER -->
    <div v-else class="wb-card">
      <div class="wb-card-head">
        <h3 style="margin: 0; font-size: 14px">
          {{ editingDraftNo ? `Editing Draft ${editingDraftNo}` : 'Create Multi-Line Wholesale Order Draft' }}
        </h3>
        <button v-if="editingId" type="button" class="wb-btn wb-btn-sm" @click="resetOrderForm">
          Cancel Edit
        </button>
      </div>

      <div class="wb-grid-4">
        <div class="wb-field">
          <label>Customer *</label>
          <select v-model.number="customerId" class="wb-select">
            <option :value="0" disabled>Select customer...</option>
            <option v-for="c in customers" :key="c.id" :value="c.id">
              {{ c.customerCode }} — {{ c.name }}
            </option>
          </select>
        </div>
        <div class="wb-field">
          <label>Stock Location *</label>
          <select v-model.number="locationId" class="wb-select">
            <option v-for="l in allowedLocations" :key="l.id" :value="l.id">
              {{ l.code }} — {{ l.name }}
            </option>
          </select>
        </div>
        <div class="wb-field">
          <label>Order Date *</label>
          <input v-model="orderDate" type="date" class="wb-input" />
        </div>
        <div class="wb-field">
          <label>Order-Level Discount (PKR)</label>
          <input
            v-model.number="orderDiscountPkr"
            type="number"
            min="0"
            step="0.01"
            class="wb-input"
            :disabled="!canApplyDiscount"
          />
        </div>
      </div>

      <div class="wb-table-wrap">
        <table class="wb-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Design</th>
              <th>Color</th>
              <th>Packing</th>
              <th>Packets</th>
              <th>Stock Avail.</th>
              <th>Rate / Pair</th>
              <th>Line Disc.</th>
              <th class="num">Pairs</th>
              <th class="num">Line Net</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(line, idx) in lines" :key="line.key" :class="{ 'wb-row-err': isDuplicateLine(idx) }">
              <td>{{ idx + 1 }}</td>
              <td>
                <select
                  v-model.number="line.designId"
                  class="wb-select"
                  @change="onLineDesignChange(line)"
                >
                  <option :value="0" disabled>Select design...</option>
                  <option v-for="d in designs" :key="d.id" :value="d.id">
                    {{ d.articleCode }} — {{ d.name }}
                  </option>
                </select>
              </td>
              <td>
                <select v-model.number="line.colorId" class="wb-select">
                  <option
                    v-for="c in getDesign(line.designId)?.colors ?? []"
                    :key="c.id"
                    :value="c.id"
                  >
                    {{ c.colorName }}
                  </option>
                </select>
              </td>
              <td>
                <select v-model="line.packingType" class="wb-select">
                  <option
                    v-for="p in getEnabledPackings(line.designId)"
                    :key="p"
                    :value="p"
                  >
                    {{ p === '6-pair' ? '6-Pair (1x 36–41)' : '12-Pair (2x 36–41)' }}
                  </option>
                </select>
              </td>
              <td>
                <input
                  v-model.number="line.packetCount"
                  type="number"
                  min="1"
                  step="1"
                  class="wb-input wb-num-in"
                />
              </td>
              <td>
                <span
                  class="wb-stock-pill"
                  :class="availablePacketsForLine(line) >= (line.packetCount || 0) ? 'ok' : 'low'"
                >
                  {{ availablePacketsForLine(line) }} pkts ({{ availablePairsForLine(line) }}p)
                </span>
              </td>
              <td>
                <input
                  v-model.number="line.unitRatePkr"
                  type="number"
                  min="1"
                  step="0.01"
                  class="wb-input wb-rate-in"
                />
              </td>
              <td>
                <input
                  v-model.number="line.lineDiscountPkr"
                  type="number"
                  min="0"
                  step="0.01"
                  class="wb-input wb-rate-in"
                  :disabled="!canApplyDiscount"
                />
              </td>
              <td class="num">{{ linePairs(line) }}</td>
              <td class="num fw">{{ formatPaisaAsPkr(lineNetPaisa(line)) }}</td>
              <td>
                <button
                  type="button"
                  class="wb-btn wb-btn-sm wb-btn-danger"
                  :disabled="lines.length === 1"
                  @click="removeLine(idx)"
                >
                  ×
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="wb-line-footer">
        <button type="button" class="wb-btn" :disabled="designs.length === 0" @click="addLine">
          + Add Design Line
        </button>
        <div class="small muted">
          Note: Duplicate design/color/packing lines are blocked. Stock is NOT deducted until Owner approves the draft.
        </div>
      </div>

      <div class="wb-field">
        <label>Order Notes</label>
        <input
          v-model="orderNotes"
          type="text"
          class="wb-input"
          placeholder="Optional delivery instructions, transporter reference, or special notes..."
        />
      </div>

      <div class="wb-summary">
        <div>
          <span class="muted small">6-Pair Packets:</span>
          <strong>{{ orderSummary.pkt6 }}</strong>
        </div>
        <div>
          <span class="muted small">12-Pair Packets:</span>
          <strong>{{ orderSummary.pkt12 }}</strong>
        </div>
        <div>
          <span class="muted small">Total Pairs:</span>
          <strong>{{ orderSummary.pairs }}</strong>
        </div>
        <div>
          <span class="muted small">Gross Subtotal:</span>
          <strong>{{ formatPaisaAsPkr(orderSummary.grossPaisa) }}</strong>
        </div>
        <div>
          <span class="muted small">Discounts:</span>
          <strong>{{ formatPaisaAsPkr(orderSummary.lineDiscPaisa + orderSummary.orderDiscPaisa) }}</strong>
        </div>
        <div class="wb-total">
          <span class="small">Net Order Total:</span>
          <strong>{{ formatPaisaAsPkr(orderSummary.netPaisa) }}</strong>
        </div>
      </div>

      <div class="wb-submit-row">
        <button
          type="button"
          class="wb-btn wb-btn-primary"
          :disabled="busy || hasValidationIssue"
          @click="submitOrder"
        >
          {{ busy ? 'Saving...' : editingId ? 'Update Order Draft' : 'Save Draft Order (DRF-*)' }}
        </button>
      </div>
    </div>

    <!-- DETAILS MODAL -->
    <div v-if="detailTarget" class="modal-backdrop" @click.self="detailTarget = null">
      <div class="modal-card wb-modal-lg">
        <div class="wb-card-head">
          <h3 style="margin: 0">
            {{ detailTarget.draftNo }}
            <span v-if="detailTarget.invoiceNo" class="mono muted"> → {{ detailTarget.invoiceNo }}</span>
          </h3>
          <span :class="statusClass(detailTarget.status)">{{ statusLabel(detailTarget.status) }}</span>
        </div>
        <p class="small muted" style="margin: 6px 0">
          Customer: <strong>{{ detailTarget.customerName }}</strong> ({{ detailTarget.customerCode }}) ·
          Location: <strong>{{ detailTarget.locationCode }}</strong> ·
          Date: <strong>{{ detailTarget.invoiceDate }}</strong> ·
          Created by: {{ detailTarget.createdByName }} ({{ detailTarget.createdByRole }})
        </p>
        <div v-if="detailTarget.rejectionReason" class="wb-alert wb-err">
          Rejection Reason: {{ detailTarget.rejectionReason }} (by {{ detailTarget.rejectedByName }})
        </div>
        <div v-if="detailTarget.approvedAt" class="wb-alert wb-ok">
          Approved by {{ detailTarget.approvedByName }} · Stock TX #{{ detailTarget.stockTransactionId }} ·
          Ledger Entry #{{ detailTarget.ledgerEntryId }}
        </div>
        <div class="wb-table-wrap" style="margin-top: 8px">
          <table class="wb-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Design / Color</th>
                <th>Packing</th>
                <th>Packets</th>
                <th>Sizes (36–41)</th>
                <th class="num">Rate</th>
                <th class="num">Line Net</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="l in detailTarget.lines" :key="l.id">
                <td>{{ l.lineNo }}</td>
                <td>
                  <strong>{{ l.articleCode }}</strong> {{ l.designName }}
                  <div class="small muted">{{ l.colorName }}</div>
                </td>
                <td>{{ l.packingType }}</td>
                <td>{{ l.packetCount }} ({{ l.totalPairs }}p)</td>
                <td class="small mono">
                  {{ l.sizes.map((s) => `${s.size}:${s.pairsQty}`).join(' ') }}
                </td>
                <td class="num">{{ formatPaisaAsPkr(l.unitRatePaisa) }}</td>
                <td class="num fw">{{ formatPaisaAsPkr(l.lineNetPaisa) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="detailTarget.notes" class="small" style="margin: 8px 0 0; white-space: pre-wrap">
          <strong>Notes:</strong> {{ detailTarget.notes }}
        </p>
        <div class="wb-modal-actions">
          <button type="button" class="wb-btn" @click="exportPdf(detailTarget.id)">Export PDF</button>
          <button type="button" class="wb-btn wb-btn-primary" @click="detailTarget = null">Close</button>
        </div>
      </div>
    </div>

    <!-- APPROVE CONFIRM MODAL -->
    <div v-if="approveTarget" class="modal-backdrop" @click.self="approveTarget = null">
      <div class="modal-card wb-modal-sm">
        <h3 style="margin: 0 0 8px">Approve Wholesale Order?</h3>
        <p class="small">
          Approving <strong>{{ approveTarget.draftNo }}</strong> for
          <strong>{{ approveTarget.customerName }}</strong> ({{ formatPaisaAsPkr(approveTarget.netTotalPaisa) }}) will:
        </p>
        <ul class="small" style="margin: 6px 0; padding-inline-start: 18px">
          <li>Assign the next official <code>SINV-*</code> invoice number.</li>
          <li>Revalidate &amp; deduct stock atomically from <strong>{{ approveTarget.locationCode }}</strong>.</li>
          <li>Post the immutable debit entry to the customer ledger.</li>
        </ul>
        <div class="wb-modal-actions">
          <button type="button" class="wb-btn" @click="approveTarget = null">Cancel</button>
          <button type="button" class="wb-btn wb-btn-success" :disabled="busy" @click="confirmApprove">
            {{ busy ? 'Approving...' : 'Confirm Approval' }}
          </button>
        </div>
      </div>
    </div>

    <!-- REJECT MODAL -->
    <div v-if="rejectTarget" class="modal-backdrop" @click.self="rejectTarget = null">
      <div class="modal-card wb-modal-sm">
        <h3 style="margin: 0 0 8px">Reject Draft {{ rejectTarget.draftNo }}</h3>
        <p class="small muted">The rejected draft is permanently retained in history with zero stock/ledger impact.</p>
        <textarea
          v-model="rejectReason"
          rows="3"
          class="wb-input"
          style="height: auto; padding: 8px; width: 100%"
          placeholder="Enter rejection reason (min 5 characters)..."
        />
        <div class="wb-modal-actions">
          <button type="button" class="wb-btn" @click="rejectTarget = null">Cancel</button>
          <button type="button" class="wb-btn wb-btn-danger" :disabled="busy" @click="confirmReject">
            Confirm Rejection
          </button>
        </div>
      </div>
    </div>

    <!-- CANCEL DRAFT MODAL -->
    <div v-if="cancelTarget" class="modal-backdrop" @click.self="cancelTarget = null">
      <div class="modal-card wb-modal-sm">
        <h3 style="margin: 0 0 8px">Cancel Draft {{ cancelTarget.draftNo }}</h3>
        <p class="small muted">The cancelled draft is preserved in history with zero stock/ledger impact.</p>
        <textarea
          v-model="cancelReason"
          rows="3"
          class="wb-input"
          style="height: auto; padding: 8px; width: 100%"
          placeholder="Enter cancellation reason (min 5 characters)..."
        />
        <div class="wb-modal-actions">
          <button type="button" class="wb-btn" @click="cancelTarget = null">Back</button>
          <button type="button" class="wb-btn wb-btn-danger" :disabled="busy" @click="confirmCancel">
            Confirm Cancel
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.wb-hub { display: flex; flex-direction: column; gap: 10px; }
.wb-header {
  background: #fff; border: 1px solid #dde3ea; border-radius: 10px; padding: 10px 14px;
  display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}
.wb-title { margin: 0; font-size: 15px; font-weight: 800; color: #111827; }
.wb-sub { margin: 2px 0 0; font-size: 11px; color: #526071; }
.wb-header-actions { display: flex; gap: 8px; }
.wb-tabs { display: flex; gap: 6px; border-bottom: 2px solid #dde3ea; }
.wb-tab {
  padding: 7px 14px; border: 1px solid #dde3ea; border-bottom: none;
  border-radius: 7px 7px 0 0; background: #f3f4f8; color: #526071;
  font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
}
.wb-tab.active {
  background: #fff; color: #111827; border-color: #c8d1dc;
  border-top: 3px solid #32aeb8; margin-bottom: -2px; padding-bottom: 8px;
}
.wb-card {
  background: #fff; border: 1px solid #dde3ea; border-radius: 10px; padding: 14px;
  display: flex; flex-direction: column; gap: 10px; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}
.wb-card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.wb-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.wb-pills { display: flex; gap: 6px; flex-wrap: wrap; }
.wb-pill {
  padding: 4px 10px; border-radius: 999px; border: 1px solid #cbd5e1; background: #f8fafc;
  color: #334155; font-size: 11px; font-weight: 700; cursor: pointer;
}
.wb-pill.active { background: #32aeb8; border-color: #218b96; color: #fff; }
.wb-search { min-width: 240px; }
.wb-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.wb-field { display: flex; flex-direction: column; gap: 4px; }
.wb-field label { font-size: 11.5px; font-weight: 700; color: #1f2937; }
.wb-input, .wb-select {
  height: 32px; padding: 0 8px; border: 1px solid #c8d1dc; border-radius: 7px;
  font-family: inherit; font-size: 12px; background: #fff;
}
.wb-num-in { width: 70px; }
.wb-rate-in { width: 92px; }
.wb-table-wrap { overflow-x: auto; border: 1px solid #dde3ea; border-radius: 8px; }
.wb-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.wb-table th {
  background: #f3f4f8; color: #526071; font-weight: 700; text-align: start;
  padding: 7px 9px; border-bottom: 1px solid #c8d1dc; white-space: nowrap;
}
.wb-table td { padding: 7px 9px; border-bottom: 1px solid #dde3ea; vertical-align: middle; }
.wb-table tr:last-child td { border-bottom: none; }
.wb-row-err { background: #fef2f2; }
.wb-actions { display: flex; gap: 4px; flex-wrap: wrap; }
.wb-line-footer { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.wb-summary {
  display: flex; gap: 18px; flex-wrap: wrap; align-items: center;
  padding: 10px 14px; border: 1px solid #dde3ea; border-radius: 8px; background: #f8fafc;
}
.wb-total { margin-inline-start: auto; font-size: 15px; color: #0f172a; }
.wb-submit-row { display: flex; justify-content: flex-end; gap: 8px; }
.wb-stock-pill {
  padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700; white-space: nowrap;
}
.wb-stock-pill.ok { background: #dcfce7; color: #166534; }
.wb-stock-pill.low { background: #fee2e2; color: #991b1b; }
.wb-badge { padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 700; white-space: nowrap; }
.wb-draft { background: #fef3c7; color: #92400e; }
.wb-approved { background: #d1fae5; color: #065f46; }
.wb-rejected { background: #fee2e2; color: #991b1b; }
.wb-cancelled { background: #e2e8f0; color: #334155; }
.wb-reversed { background: #ede9fe; color: #5b21b6; }
.wb-btn {
  height: 30px; padding: 0 12px; border-radius: 7px; border: 1px solid #c8d1dc;
  background: #fff; color: #1f2937; font-family: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
}
.wb-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.wb-btn-sm { height: 25px; padding: 0 8px; font-size: 11px; }
.wb-btn-primary { background: #3a6cdd; border-color: #2c57be; color: #fff; }
.wb-btn-success { background: #20a168; border-color: #168052; color: #fff; }
.wb-btn-danger { background: #dc2626; border-color: #b91c1c; color: #fff; }
.wb-alert { padding: 8px 11px; border-radius: 7px; font-size: 11.5px; border: 1px solid transparent; }
.wb-ok { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
.wb-err { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
.wb-empty { padding: 24px; text-align: center; color: #64748b; font-size: 12.5px; }
.wb-modal-lg { width: 100%; max-width: 780px; }
.wb-modal-sm { width: 100%; max-width: 440px; }
.wb-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }
.num { text-align: end; }
.mono { font-family: Consolas, monospace; }
.fw { font-weight: 700; }
.small { font-size: 11px; }
.muted { color: #64748b; }
</style>
