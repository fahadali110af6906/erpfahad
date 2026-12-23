<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type {
  CustomerImportMode,
  CustomerRecord,
  CustomerStatementResult,
  CustomerType,
  StageImportResult
} from '../../../../shared/customers'
import { formatPaisaAsPkr } from '../../../../shared/factoryLedger'
import { useAuthStore } from '../../stores/authStore'
import CustomerReceiptsTab from './CustomerReceiptsTab.vue'
import CustomerClaimsTab from './CustomerClaimsTab.vue'
import RepairsTab from './RepairsTab.vue'

const authStore = useAuthStore()
type Tab = 'customers' | 'ledger' | 'receipts' | 'claims' | 'repairs' | 'import'
const activeTab = ref<Tab>('customers')
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const customers = ref<CustomerRecord[]>([])
const search = ref('')
const typeFilter = ref<'all' | CustomerType>('all')
const selected = ref<CustomerRecord | null>(null)

// Create/Edit modal
const modalOpen = ref(false)
const editId = ref<number | null>(null)
const formName = ref('')
const formType = ref<CustomerType>('wholesaler')
const formPhone = ref('')
const formCity = ref('')
const formAddress = ref('')
const formOpenPkr = ref(0)
const formOpenDir = ref<'debit' | 'credit'>('debit')

// Ledger
const ledgerCustomerId = ref<number>(0)
const dateFrom = ref('')
const dateTo = ref('')
const statement = ref<CustomerStatementResult | null>(null)

// Import
const impCustomerId = ref<number>(0)
const impMode = ref<CustomerImportMode>('combined')
const impStartDate = ref('2026-01-01')
const impCutoffDate = ref('2026-02-01')
const impOpenPkr = ref(0)
const impOpenDir = ref<'debit' | 'credit'>('debit')
const impExpectedPkr = ref(0)
const impRowsText = ref('')
const stagedResult = ref<StageImportResult | null>(null)

const canCreate = computed(() => authStore.isOwner || authStore.hasPermission('customer.create'))
const canEdit = computed(() => authStore.isOwner || authStore.hasPermission('customer.edit'))
const canLedger = computed(() => authStore.isOwner || authStore.hasPermission('customer_ledger.view'))

async function loadCustomers(): Promise<void> {
  const res = await window.afErp?.customer.list({ search: search.value, customerType: typeFilter.value })
  if (res?.ok && res.data) {
    customers.value = res.data
    if (!ledgerCustomerId.value && res.data[0]) ledgerCustomerId.value = res.data[0].id
    if (!impCustomerId.value && res.data[0]) impCustomerId.value = res.data[0].id
    if (selected.value) selected.value = res.data.find((c) => c.id === selected.value?.id) ?? null
  }
}

function openCreate(): void {
  editId.value = null
  formName.value = ''
  formType.value = 'wholesaler'
  formPhone.value = ''
  formCity.value = ''
  formAddress.value = ''
  formOpenPkr.value = 0
  formOpenDir.value = 'debit'
  modalOpen.value = true
}

function openEdit(c: CustomerRecord): void {
  editId.value = c.id
  formName.value = c.name
  formType.value = c.customerType
  formPhone.value = c.phone
  formCity.value = c.city
  formAddress.value = c.address
  modalOpen.value = true
}

async function saveCustomer(): Promise<void> {
  const res = editId.value
    ? await window.afErp?.customer.update({
        id: editId.value,
        name: formName.value,
        customerType: formType.value,
        contactPerson: '',
        phone: formPhone.value,
        city: formCity.value,
        address: formAddress.value,
        notes: ''
      })
    : await window.afErp?.customer.create({
        name: formName.value,
        customerType: formType.value,
        contactPerson: '',
        phone: formPhone.value,
        city: formCity.value,
        address: formAddress.value,
        notes: '',
        openingBalancePkr: authStore.isOwner && formOpenPkr.value > 0 ? formOpenPkr.value : undefined,
        openingBalanceDirection: authStore.isOwner && formOpenPkr.value > 0 ? formOpenDir.value : undefined
      })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Could not save customer.' }
    return
  }
  modalOpen.value = false
  notice.value = { type: 'success', text: `Saved ${res.data?.customerCode ?? 'customer'}.` }
  await loadCustomers()
}

async function toggleStatus(c: CustomerRecord): Promise<void> {
  const next = c.status === 'active' ? 'inactive' : 'active'
  const res = await window.afErp?.customer.setStatus(c.id, next)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Could not change status.' }
    return
  }
  await loadCustomers()
}

async function loadStatement(): Promise<void> {
  if (!ledgerCustomerId.value) return
  const res = await window.afErp?.customer.getStatement({
    customerId: ledgerCustomerId.value,
    dateFrom: dateFrom.value,
    dateTo: dateTo.value
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Could not load statement.' }
    return
  }
  statement.value = res.data ?? null
}

async function exportPdf(): Promise<void> {
  if (!ledgerCustomerId.value) return
  const res = await window.afErp?.customer.exportStatementPdf({
    customerId: ledgerCustomerId.value,
    dateFrom: dateFrom.value,
    dateTo: dateTo.value
  })
  if (res?.ok && res.data?.saved) {
    notice.value = { type: 'success', text: `Statement PDF exported: ${res.data.filePath}` }
  }
}

async function runStageImport(): Promise<void> {
  const parsedRows = impRowsText.value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [entryDate, externalRef, entryType, direction, amtStr, description] = line.split(',').map((s) => s.trim())
      return {
        entryDate,
        externalRef,
        entryType: entryType as 'historical_sale' | 'historical_receipt' | 'historical_adjustment',
        direction: direction as 'debit' | 'credit',
        amountPkr: Number(amtStr),
        description: description || ''
      }
    })
  const res = await window.afErp?.customer.stageImport({
    customerId: impCustomerId.value,
    importMode: impMode.value,
    openingBalanceEffectiveDate: impMode.value === 'opening_balance' ? impCutoffDate.value : impMode.value === 'combined' ? impStartDate.value : null,
    historicalStartDate: impMode.value === 'opening_balance' ? null : impStartDate.value,
    cutoffDate: impCutoffDate.value,
    openingAmountPkr: impOpenPkr.value,
    openingDirection: impOpenDir.value,
    expectedClosingPkr: impExpectedPkr.value,
    sourceFilename: 'manual-entry.csv',
    rows: parsedRows
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Import staging failed.' }
    return
  }
  stagedResult.value = res.data ?? null
}

async function commitImport(): Promise<void> {
  if (!stagedResult.value) return
  const res = await window.afErp?.customer.commitImport(stagedResult.value.batchId)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Commit failed.' }
    return
  }
  notice.value = {
    type: 'success',
    text: `Imported ${res.data?.postedCount ?? 0} row(s); skipped ${res.data?.skippedDuplicates ?? 0} duplicate(s).`
  }
  stagedResult.value = null
  await loadCustomers()
}

onMounted(() => {
  void loadCustomers()
})
</script>

<template>
  <div class="cs-root">
    <div class="cs-hdr">
      <h2>Dealers &amp; Retailers — Customer Master &amp; Ledger</h2>
      <div class="cs-tabs">
        <button type="button" class="cs-tab" :class="{ active: activeTab === 'customers' }" @click="activeTab = 'customers'">Customers</button>
        <button v-if="canLedger" type="button" class="cs-tab" :class="{ active: activeTab === 'ledger' }" @click="activeTab = 'ledger'; loadStatement()">Customer Ledger</button>
        <button type="button" class="cs-tab" :class="{ active: activeTab === 'receipts' }" @click="activeTab = 'receipts'">Receipts</button>
        <button type="button" class="cs-tab" :class="{ active: activeTab === 'claims' }" @click="activeTab = 'claims'">Claims &amp; Returns</button>
        <button type="button" class="cs-tab" :class="{ active: activeTab === 'repairs' }" @click="activeTab = 'repairs'">Repairs</button>
        <button v-if="authStore.isOwner" type="button" class="cs-tab" :class="{ active: activeTab === 'import' }" @click="activeTab = 'import'">Historical Import</button>
      </div>
    </div>

    <div v-if="notice" class="cs-notice" :class="notice.type">{{ notice.text }}</div>

    <!-- CUSTOMERS -->
    <div v-if="activeTab === 'customers'" class="cs-card">
      <div class="cs-toolbar">
        <input v-model="search" class="cs-input" placeholder="Search code, name, city, phone..." @input="loadCustomers" />
        <select v-model="typeFilter" class="cs-input narrow" @change="loadCustomers">
          <option value="all">All Types</option>
          <option value="wholesaler">Wholesaler</option>
          <option value="retailer">Retailer</option>
          <option value="other">Other</option>
        </select>
        <button v-if="canCreate" type="button" class="cs-btn primary" @click="openCreate">+ Add Customer</button>
      </div>
      <table class="cs-table">
        <thead><tr><th>Code</th><th>Name</th><th>Type</th><th>City</th><th>Phone</th><th>Balance</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="c in customers" :key="c.id" @click="selected = c">
            <td class="ltr"><strong>{{ c.customerCode }}</strong></td>
            <td>{{ c.name }}</td>
            <td>{{ c.customerType }}</td>
            <td>{{ c.city || '—' }}</td>
            <td class="ltr">{{ c.phone }}</td>
            <td class="ltr">{{ formatPaisaAsPkr(c.currentBalancePaisa) }} {{ c.currentBalancePaisa >= 0 ? 'DR' : 'CR' }}</td>
            <td>{{ c.status }}</td>
            <td>
              <button v-if="canEdit" type="button" class="cs-btn sm" @click.stop="openEdit(c)">Edit</button>
              <button v-if="authStore.isOwner" type="button" class="cs-btn sm" @click.stop="toggleStatus(c)">{{ c.status === 'active' ? 'Deactivate' : 'Activate' }}</button>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="selected" class="cs-detail">
        <strong>{{ selected.name }}</strong> (<span class="ltr">{{ selected.customerCode }}</span>) —
        Balance: <strong class="ltr">{{ formatPaisaAsPkr(selected.currentBalancePaisa) }} {{ selected.currentBalancePaisa >= 0 ? 'DR' : 'CR' }}</strong>
        <span class="muted">
          ({{ selected.currentBalancePaisa >= 0 ? 'DR — قابلِ وصول رقم (Customer owes the business)' : "CR — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)" }})
        </span>
      </div>
    </div>

    <!-- LEDGER -->
    <div v-else-if="activeTab === 'ledger' && canLedger" class="cs-card">
      <div class="cs-drcr">
        <span><strong>DR</strong> — قابلِ وصول رقم (Customer owes the business)</span>
        <span><strong>CR</strong> — کسٹمر کے کھاتے میں کریڈٹ (Credit balance in customer's account)</span>
      </div>
      <div class="cs-toolbar">
        <select v-model.number="ledgerCustomerId" class="cs-input" @change="loadStatement">
          <option v-for="c in customers" :key="c.id" :value="c.id">{{ c.customerCode }} — {{ c.name }}</option>
        </select>
        <input v-model="dateFrom" type="date" class="cs-input narrow" />
        <input v-model="dateTo" type="date" class="cs-input narrow" />
        <button type="button" class="cs-btn" @click="loadStatement">Filter</button>
        <button type="button" class="cs-btn primary" @click="exportPdf">Export PDF</button>
      </div>
      <table v-if="statement" class="cs-table">
        <thead><tr><th>Date</th><th>Prio</th><th>Origin / Type</th><th>Ref</th><th>Description</th><th>Debit (+)</th><th>Credit (−)</th><th>Running Bal</th></tr></thead>
        <tbody>
          <tr v-for="r in statement.rows" :key="r.id">
            <td class="ltr">{{ r.entryDate }}</td>
            <td>{{ r.originPriority }}</td>
            <td>{{ r.originKind }} / {{ r.entryType }}</td>
            <td class="ltr">{{ r.sourceRef }}</td>
            <td>{{ r.description }}</td>
            <td class="ltr">{{ r.debitPaisa ? formatPaisaAsPkr(r.debitPaisa) : '—' }}</td>
            <td class="ltr">{{ r.creditPaisa ? formatPaisaAsPkr(r.creditPaisa) : '—' }}</td>
            <td class="ltr"><strong>{{ formatPaisaAsPkr(r.runningBalancePaisa) }}</strong></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- RECEIPTS -->
    <CustomerReceiptsTab v-else-if="activeTab === 'receipts'" />
    <CustomerClaimsTab v-else-if="activeTab === 'claims'" />
    <RepairsTab v-else-if="activeTab === 'repairs'" />

    <!-- HISTORICAL IMPORT -->
    <div v-else-if="activeTab === 'import' && authStore.isOwner" class="cs-card">
      <div class="cs-grid">
        <label class="cs-field"><span>Customer</span><select v-model.number="impCustomerId" class="cs-input"><option v-for="c in customers" :key="c.id" :value="c.id">{{ c.customerCode }} — {{ c.name }}</option></select></label>
        <label class="cs-field"><span>Mode</span><select v-model="impMode" class="cs-input"><option value="combined">Combined</option><option value="opening_balance">Opening Balance</option><option value="historical_detail">Historical Detail</option></select></label>
        <label class="cs-field"><span>Start Date (Inclusive)</span><input v-model="impStartDate" type="date" class="cs-input" /></label>
        <label class="cs-field"><span>Cutoff Date (Exclusive for History)</span><input v-model="impCutoffDate" type="date" class="cs-input" /></label>
        <label class="cs-field"><span>Opening Amount (PKR)</span><input v-model.number="impOpenPkr" type="number" class="cs-input" /></label>
        <label class="cs-field"><span>Opening Direction</span><select v-model="impOpenDir" class="cs-input"><option value="debit">DR</option><option value="credit">CR</option></select></label>
        <label class="cs-field"><span>Expected Closing (PKR)</span><input v-model.number="impExpectedPkr" type="number" class="cs-input" /></label>
      </div>
      <label class="cs-field" style="margin-top:8px">
        <span>Historical Rows (CSV: date,ref,type,debit|credit,amountPkr,description)</span>
        <textarea v-model="impRowsText" class="cs-input ltr" rows="4" placeholder="2026-01-10,LEG-01,historical_sale,debit,30000,Legacy sale"></textarea>
      </label>
      <div class="cs-toolbar" style="margin-top:8px">
        <button type="button" class="cs-btn primary" @click="runStageImport">Preview &amp; Validate</button>
        <button v-if="stagedResult?.reconciliationPassed" type="button" class="cs-btn success" @click="commitImport">Commit Batch</button>
      </div>
      <div v-if="stagedResult" style="margin-top:8px; font-size:12px">
        Computed: <strong>{{ formatPaisaAsPkr(stagedResult.computedClosingPaisa) }}</strong> |
        Expected: <strong>{{ formatPaisaAsPkr(stagedResult.expectedClosingPaisa) }}</strong> |
        Variance: <strong>{{ formatPaisaAsPkr(stagedResult.variancePaisa) }}</strong> |
        Valid: {{ stagedResult.validCount }}, Duplicates: {{ stagedResult.duplicateCount }}, Errors: {{ stagedResult.errorCount }}
      </div>
    </div>

    <!-- Modal -->
    <div v-if="modalOpen" class="cs-backdrop">
      <div class="cs-modal">
        <h3>{{ editId ? 'Edit Customer (Code Immutable)' : 'Add Customer (Auto CUS-*)' }}</h3>
        <div class="cs-grid">
          <label class="cs-field"><span>Name *</span><input v-model="formName" class="cs-input" /></label>
          <label class="cs-field"><span>Type</span><select v-model="formType" class="cs-input"><option value="wholesaler">Wholesaler</option><option value="retailer">Retailer</option><option value="other">Other</option></select></label>
          <label class="cs-field"><span>Phone *</span><input v-model="formPhone" class="cs-input" /></label>
          <label class="cs-field"><span>City</span><input v-model="formCity" class="cs-input" /></label>
          <label class="cs-field"><span>Address</span><input v-model="formAddress" class="cs-input" /></label>
          <label v-if="!editId && authStore.isOwner" class="cs-field"><span>Opening Balance (PKR)</span><input v-model.number="formOpenPkr" type="number" class="cs-input" min="0" /></label>
        </div>
        <div class="cs-toolbar" style="justify-content:flex-end; margin-top:10px">
          <button type="button" class="cs-btn" @click="modalOpen = false">Cancel</button>
          <button type="button" class="cs-btn primary" @click="saveCustomer">Save</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cs-hdr { display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px; }
.cs-hdr h2 { margin:0; font-size:17px; color:#1e3a5f; }
.cs-tabs { display:flex; gap:6px; }
.cs-tab { border:1px solid #cbd5e1; background:#fff; padding:6px 12px; border-radius:6px; cursor:pointer; font-weight:600; }
.cs-tab.active { background:#1e3a5f; color:#fff; border-color:#1e3a5f; }
.cs-card { background:#fff; border:1px solid #d4dde8; border-radius:8px; padding:12px; }
.cs-toolbar { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:10px; }
.cs-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
.cs-field { display:flex; flex-direction:column; gap:3px; font-size:12px; font-weight:600; }
.cs-input { border:1px solid #cbd5e1; border-radius:5px; padding:6px 8px; font-size:12px; }
.cs-input.narrow { max-width:160px; }
.cs-btn { border:1px solid #cbd5e1; background:#fff; padding:6px 12px; border-radius:5px; cursor:pointer; font-weight:600; font-size:12px; }
.cs-btn.primary { background:#2563eb; color:#fff; border-color:#2563eb; }
.cs-btn.success { background:#16a34a; color:#fff; border-color:#16a34a; }
.cs-btn.sm { padding:3px 8px; font-size:11px; margin-right:4px; }
.cs-table { width:100%; border-collapse:collapse; font-size:12px; }
.cs-table th, .cs-table td { border-bottom:1px solid #e2e8f0; padding:7px; text-align:left; }
.cs-detail { margin-top:10px; padding:8px; background:#f8fafc; border-radius:6px; font-size:12px; }
.cs-drcr { display:flex; gap:14px; flex-wrap:wrap; background:#eff6ff; border:1px solid #93c5fd; padding:7px 10px; border-radius:6px; margin-bottom:10px; font-size:12px; }
.cs-notice { padding:8px 10px; border-radius:6px; margin-bottom:8px; font-size:12px; }
.cs-notice.success { background:#dcfce7; color:#166534; }
.cs-notice.error { background:#fee2e2; color:#991b1b; }
.cs-backdrop { position:fixed; inset:0; background:rgba(15,23,42,0.5); display:grid; place-items:center; z-index:90; }
.cs-modal { background:#fff; padding:16px; border-radius:8px; width:min(680px,96%); }
.ltr { direction:ltr; unicode-bidi:isolate; font-family:Consolas, monospace; }
.muted { color:#64748b; }
</style>
