<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../../stores/authStore'
import type {
  AccountStatementResult,
  BankReconciliationRecord,
  DailyCashClosingRecord,
  ExpenseCategoryRecord,
  ExternalLinkCandidateRow,
  FinancialAccountRecord,
  FinancialAccountType,
  FinancialTransferRecord,
  FinancialVoucherRecord,
  FinancialVoucherType,
  UnifiedChequeSummaryRow
} from '../../../../shared/cashBank'

const authStore = useAuthStore()
const isOwner = computed(() => authStore.isOwner)

type TabId = 'accounts' | 'vouchers' | 'transfers' | 'cheques' | 'links' | 'statement' | 'closing' | 'reconcile'
const activeTab = ref<TabId>('accounts')
const notice = ref<{ type: 'success' | 'error'; text: string } | null>(null)

const accounts = ref<FinancialAccountRecord[]>([])
const categories = ref<ExpenseCategoryRecord[]>([])
const vouchers = ref<FinancialVoucherRecord[]>([])
const transfers = ref<FinancialTransferRecord[]>([])
const cheques = ref<UnifiedChequeSummaryRow[]>([])
const candidates = ref<ExternalLinkCandidateRow[]>([])
const closings = ref<DailyCashClosingRecord[]>([])
const reconciliations = ref<BankReconciliationRecord[]>([])
const statement = ref<AccountStatementResult | null>(null)

// Forms
const acctForm = ref<{
  accountType: FinancialAccountType
  code: string
  accountName: string
  bankName: string
  accountNumber: string
  allowNegative: boolean
}>({
  accountType: 'bank',
  code: '',
  accountName: '',
  bankName: '',
  accountNumber: '',
  allowNegative: false
})
const openingForm = ref({ accountId: 0, asOfDate: today(), amountPkr: '0', notes: '' })
const voucherForm = ref<{
  voucherType: FinancialVoucherType
  voucherDate: string
  accountId: number
  counterpartyName: string
  expenseCategoryId: number | null
  referenceNo: string
  amountPkr: string
  description: string
  autoPost: boolean
}>({
  voucherType: 'receipt_voucher',
  voucherDate: today(),
  accountId: 0,
  counterpartyName: '',
  expenseCategoryId: null,
  referenceNo: '',
  amountPkr: '',
  description: '',
  autoPost: false
})
const transferForm = ref({
  transferDate: today(),
  fromAccountId: 0,
  toAccountId: 0,
  amountPkr: '',
  referenceNo: '',
  notes: ''
})
const statementFilter = ref({ accountId: 0, dateFrom: '', dateTo: '' })
const closingForm = ref({ accountId: 0, closingDate: today(), physicalCountedPkr: '', notes: '' })
const reconForm = ref({
  accountId: 0,
  statementDate: today(),
  statementRef: '',
  statementClosingPkr: '',
  notes: ''
})
const linkAccountMap = ref<Record<string, number>>({})

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function fmtPkr(paisa: number): string {
  return `PKR ${(paisa / 100).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const totalCash = computed(() =>
  accounts.value.filter((a) => a.accountType === 'cash').reduce((s, a) => s + a.balancePaisa, 0)
)
const totalBank = computed(() =>
  accounts.value.filter((a) => a.accountType === 'bank').reduce((s, a) => s + a.balancePaisa, 0)
)
const totalWallets = computed(() =>
  accounts.value
    .filter((a) => a.accountType === 'jazzcash' || a.accountType === 'easypaisa')
    .reduce((s, a) => s + a.balancePaisa, 0)
)

async function loadAll(): Promise<void> {
  if (!window.afErp?.cashBank) return
  const [acRes, catRes, vRes, tRes, chRes, candRes, clRes, rRes] = await Promise.all([
    window.afErp.cashBank.listAccounts(),
    window.afErp.cashBank.listExpenseCategories(),
    window.afErp.cashBank.listVouchers(),
    window.afErp.cashBank.listTransfers(),
    window.afErp.cashBank.listCheques(),
    window.afErp.cashBank.listExternalCandidates(),
    window.afErp.cashBank.listDailyClosings(),
    window.afErp.cashBank.listBankReconciliations()
  ])
  if (acRes.ok && acRes.data) {
    accounts.value = acRes.data
    const firstId = acRes.data[0]?.id ?? 0
    if (!openingForm.value.accountId) openingForm.value.accountId = firstId
    if (!voucherForm.value.accountId) voucherForm.value.accountId = firstId
    if (!transferForm.value.fromAccountId) transferForm.value.fromAccountId = firstId
    if (!transferForm.value.toAccountId) transferForm.value.toAccountId = acRes.data[1]?.id ?? firstId
    if (!statementFilter.value.accountId) statementFilter.value.accountId = firstId
    if (!closingForm.value.accountId) {
      closingForm.value.accountId = acRes.data.find((a) => a.accountType === 'cash')?.id ?? firstId
    }
    if (!reconForm.value.accountId) {
      reconForm.value.accountId = acRes.data.find((a) => a.accountType === 'bank')?.id ?? firstId
    }
  }
  if (catRes.ok && catRes.data) {
    categories.value = catRes.data
    if (!voucherForm.value.expenseCategoryId) voucherForm.value.expenseCategoryId = catRes.data[0]?.id ?? null
  }
  if (vRes.ok && vRes.data) vouchers.value = vRes.data
  if (tRes.ok && tRes.data) transfers.value = tRes.data
  if (chRes.ok && chRes.data) cheques.value = chRes.data
  if (candRes.ok && candRes.data) candidates.value = candRes.data
  if (clRes.ok && clRes.data) closings.value = clRes.data
  if (rRes.ok && rRes.data) reconciliations.value = rRes.data
}

async function submitAccount(): Promise<void> {
  if (!window.afErp?.cashBank) return
  const res = await window.afErp.cashBank.createAccount({
    accountType: acctForm.value.accountType,
    code: acctForm.value.code,
    accountName: acctForm.value.accountName,
    bankName: acctForm.value.bankName,
    accountNumber: acctForm.value.accountNumber,
    iban: '',
    branch: '',
    allowNegative: acctForm.value.allowNegative,
    isDefault: false
  })
  if (!res.ok) {
    notice.value = { type: 'error', text: res.error || 'Failed to create account.' }
    return
  }
  acctForm.value.code = ''
  acctForm.value.accountName = ''
  acctForm.value.bankName = ''
  acctForm.value.accountNumber = ''
  notice.value = { type: 'success', text: `Account ${res.data?.code} created.` }
  await loadAll()
}

async function submitOpening(): Promise<void> {
  if (!window.afErp?.cashBank) return
  const res = await window.afErp.cashBank.postOpeningBalance({
    accountId: openingForm.value.accountId,
    asOfDate: openingForm.value.asOfDate,
    amountPkr: openingForm.value.amountPkr,
    notes: openingForm.value.notes
  })
  if (!res.ok) {
    notice.value = { type: 'error', text: res.error || 'Opening balance failed.' }
    return
  }
  notice.value = { type: 'success', text: `Opening balance posted for ${res.data?.code}.` }
  openingForm.value.amountPkr = '0'
  openingForm.value.notes = ''
  await loadAll()
}

async function submitVoucher(): Promise<void> {
  if (!window.afErp?.cashBank) return
  const res = await window.afErp.cashBank.createVoucher({
    voucherType: voucherForm.value.voucherType,
    voucherDate: voucherForm.value.voucherDate,
    accountId: voucherForm.value.accountId,
    counterpartyName: voucherForm.value.counterpartyName,
    expenseCategoryId:
      voucherForm.value.voucherType === 'expense' ? voucherForm.value.expenseCategoryId : null,
    referenceNo: voucherForm.value.referenceNo,
    amountPkr: voucherForm.value.amountPkr,
    description: voucherForm.value.description,
    autoPost: isOwner.value && voucherForm.value.autoPost
  })
  if (!res.ok) {
    notice.value = { type: 'error', text: res.error || 'Failed to save voucher.' }
    return
  }
  notice.value = { type: 'success', text: `Voucher ${res.data?.voucherNo} saved (${res.data?.status}).` }
  voucherForm.value.amountPkr = ''
  voucherForm.value.referenceNo = ''
  voucherForm.value.description = ''
  await loadAll()
}

async function approveVoucher(id: number): Promise<void> {
  const res = await window.afErp?.cashBank.approveVoucher(id)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Approval failed.' }
    return
  }
  notice.value = { type: 'success', text: `Voucher ${res.data?.voucherNo} posted.` }
  await loadAll()
}

async function reverseVoucher(id: number): Promise<void> {
  const res = await window.afErp?.cashBank.reverseVoucher({ id, reason: 'Owner authorized reversal' })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Reversal failed.' }
    return
  }
  notice.value = { type: 'success', text: `Voucher ${res.data?.voucherNo} reversed.` }
  await loadAll()
}

async function submitTransfer(): Promise<void> {
  if (!window.afErp?.cashBank) return
  const res = await window.afErp.cashBank.createTransfer(transferForm.value)
  if (!res.ok) {
    notice.value = { type: 'error', text: res.error || 'Transfer failed.' }
    return
  }
  notice.value = { type: 'success', text: `Transfer ${res.data?.transferNo} posted.` }
  transferForm.value.amountPkr = ''
  transferForm.value.referenceNo = ''
  transferForm.value.notes = ''
  await loadAll()
}

async function reverseTransfer(id: number): Promise<void> {
  const res = await window.afErp?.cashBank.reverseTransfer({ id, reason: 'Owner authorized reversal' })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Reversal failed.' }
    return
  }
  notice.value = { type: 'success', text: `Transfer ${res.data?.transferNo} reversed.` }
  await loadAll()
}

async function linkCandidate(c: ExternalLinkCandidateRow): Promise<void> {
  const key = `${c.linkType}:${c.externalId}`
  const acctId = linkAccountMap.value[key] || accounts.value[0]?.id
  if (!acctId) return
  const res = await window.afErp?.cashBank.linkExternalPayment({
    linkType: c.linkType,
    externalId: c.externalId,
    accountId: acctId
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Linking failed.' }
    return
  }
  notice.value = { type: 'success', text: `Linked ${c.referenceNo} to financial account.` }
  await loadAll()
}

async function loadStatement(): Promise<void> {
  if (!statementFilter.value.accountId || !window.afErp?.cashBank) return
  const res = await window.afErp.cashBank.getStatement({
    accountId: statementFilter.value.accountId,
    dateFrom: statementFilter.value.dateFrom || undefined,
    dateTo: statementFilter.value.dateTo || undefined
  })
  if (res.ok && res.data) statement.value = res.data
  else notice.value = { type: 'error', text: res.error || 'Failed to load statement.' }
}

async function submitDailyClosing(): Promise<void> {
  const res = await window.afErp?.cashBank.performDailyClosing(closingForm.value)
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Daily cash closing failed.' }
    return
  }
  notice.value = {
    type: 'success',
    text: `Closed ${res.data?.accountCode} (${res.data?.closingDate}). Variance: ${fmtPkr(res.data?.variancePaisa ?? 0)}`
  }
  closingForm.value.physicalCountedPkr = ''
  closingForm.value.notes = ''
  await loadAll()
}

async function submitBankRecon(): Promise<void> {
  const res = await window.afErp?.cashBank.performBankReconciliation({
    accountId: reconForm.value.accountId,
    statementDate: reconForm.value.statementDate,
    statementRef: reconForm.value.statementRef,
    statementClosingPkr: reconForm.value.statementClosingPkr,
    matchedEntryIds: [],
    notes: reconForm.value.notes
  })
  if (!res?.ok) {
    notice.value = { type: 'error', text: res?.error || 'Reconciliation failed.' }
    return
  }
  notice.value = {
    type: 'success',
    text: `Reconciled ref ${res.data?.statementRef}. Diff: ${fmtPkr(res.data?.differencePaisa ?? 0)}`
  }
  reconForm.value.statementRef = ''
  reconForm.value.statementClosingPkr = ''
  reconForm.value.notes = ''
  await loadAll()
}

onMounted(() => {
  void loadAll()
})
</script>

<template>
  <section class="cb-hub">
    <header class="cb-header">
      <div>
        <h2>Cash &amp; Bank Management — کیش اور بینک</h2>
        <p class="muted">Unified cash, multiple banks, JazzCash/Easypaisa wallets, vouchers, transfers &amp; reconciliation</p>
      </div>
      <div class="cb-kpis">
        <div class="kpi"><span>Cash</span><strong>{{ fmtPkr(totalCash) }}</strong></div>
        <div class="kpi"><span>Banks</span><strong>{{ fmtPkr(totalBank) }}</strong></div>
        <div class="kpi"><span>Wallets</span><strong>{{ fmtPkr(totalWallets) }}</strong></div>
        <div class="kpi total"><span>Total Liquid</span><strong>{{ fmtPkr(totalCash + totalBank + totalWallets) }}</strong></div>
      </div>
    </header>

    <div v-if="notice" class="cb-notice" :class="notice.type" role="status">
      {{ notice.text }}
      <button type="button" @click="notice = null">×</button>
    </div>

    <nav class="cb-tabs">
      <button
        v-for="t in ([
          ['accounts', 'Accounts & Opening'],
          ['vouchers', 'Vouchers & Expenses'],
          ['transfers', 'Transfers'],
          ['cheques', 'Cheques'],
          ['links', 'Link Receipts / Factory'],
          ['statement', 'Account Statement'],
          ['closing', 'Daily Cash Closing'],
          ['reconcile', 'Bank Reconciliation']
        ] as Array<[TabId, string]>)" :key="t[0]" type="button" :class="{ active: activeTab === t[0] }" @click="activeTab = t[0]"
      >
        {{ t[1] }}
      </button>
    </nav>

    <!-- Accounts Tab -->
    <div v-if="activeTab === 'accounts'" class="cb-panel">
      <table class="cb-table">
        <thead>
          <tr><th>Code</th><th>Type</th><th>Name</th><th>Bank / Ref</th><th>Allow Negative</th><th>Balance</th></tr>
        </thead>
        <tbody>
          <tr v-for="a in accounts" :key="a.id">
            <td><code>{{ a.code }}</code></td>
            <td>{{ a.accountType }}</td>
            <td>{{ a.accountName }}</td>
            <td>{{ a.bankName || a.accountNumber || '—' }}</td>
            <td>{{ a.allowNegative ? 'Yes' : 'No' }}</td>
            <td class="num"><strong>{{ fmtPkr(a.balancePaisa) }}</strong></td>
          </tr>
        </tbody>
      </table>

      <div v-if="isOwner" class="cb-forms-grid">
        <form class="cb-card" @submit.prevent="submitAccount">
          <h3>Add Financial Account</h3>
          <label>Type
            <select v-model="acctForm.accountType">
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="jazzcash">JazzCash</option>
              <option value="easypaisa">Easypaisa</option>
            </select>
          </label>
          <label>Code <input v-model="acctForm.code" required placeholder="BANK-HBL" /></label>
          <label>Account Name <input v-model="acctForm.accountName" required placeholder="HBL Main Business" /></label>
          <label>Bank / Provider <input v-model="acctForm.bankName" placeholder="HBL" /></label>
          <label>Account # / Mobile <input v-model="acctForm.accountNumber" /></label>
          <label class="cb-check"><input v-model="acctForm.allowNegative" type="checkbox" /> Allow negative balance</label>
          <button type="submit" class="btn-primary">Create Account</button>
        </form>

        <form class="cb-card" @submit.prevent="submitOpening">
          <h3>Post Opening Balance (Owner Only)</h3>
          <label>Account
            <select v-model.number="openingForm.accountId">
              <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.code }} — {{ a.accountName }}</option>
            </select>
          </label>
          <label>As-of Date <input v-model="openingForm.asOfDate" type="date" required /></label>
          <label>Opening Amount (PKR) <input v-model="openingForm.amountPkr" required /></label>
          <label>Notes <input v-model="openingForm.notes" /></label>
          <button type="submit" class="btn-primary">Post Opening Balance</button>
        </form>
      </div>
    </div>

    <!-- Vouchers & Expenses Tab -->
    <div v-else-if="activeTab === 'vouchers'" class="cb-panel">
      <form class="cb-card cb-inline" @submit.prevent="submitVoucher">
        <select v-model="voucherForm.voucherType">
          <option value="receipt_voucher">Receipt Voucher (IN)</option>
          <option value="payment_voucher">Payment Voucher (OUT)</option>
          <option value="bank_deposit">Bank Deposit (IN)</option>
          <option value="bank_withdrawal">Bank Withdrawal (OUT)</option>
          <option value="expense">Business Expense (OUT)</option>
        </select>
        <input v-model="voucherForm.voucherDate" type="date" required />
        <select v-model.number="voucherForm.accountId">
          <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.code }}</option>
        </select>
        <select v-if="voucherForm.voucherType === 'expense'" v-model.number="voucherForm.expenseCategoryId">
          <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <input v-model="voucherForm.counterpartyName" placeholder="Party / Payee" />
        <input v-model="voucherForm.referenceNo" placeholder="Ref #" />
        <input v-model="voucherForm.amountPkr" placeholder="Amount PKR" required />
        <input v-model="voucherForm.description" placeholder="Description" />
        <label v-if="isOwner" class="cb-check"><input v-model="voucherForm.autoPost" type="checkbox" /> Post now</label>
        <button type="submit" class="btn-primary">Save Voucher</button>
      </form>

      <table class="cb-table">
        <thead>
          <tr><th>Voucher</th><th>Type</th><th>Date</th><th>Account</th><th>Party / Category</th><th>Ref</th><th>Amount</th><th>Status</th><th>Actions</th></tr>
        </thead>
        <tbody>
          <tr v-for="v in vouchers" :key="v.id">
            <td><code>{{ v.voucherNo }}</code></td>
            <td>{{ v.voucherType }}</td>
            <td>{{ v.voucherDate }}</td>
            <td>{{ v.accountCode }}</td>
            <td>{{ v.expenseCategoryName || v.counterpartyName || '—' }}</td>
            <td>{{ v.referenceNo || '—' }}</td>
            <td class="num">{{ fmtPkr(v.amountPaisa) }}</td>
            <td><span class="badge" :class="v.status">{{ v.status }}</span></td>
            <td>
              <button v-if="isOwner && v.status === 'draft'" type="button" @click="approveVoucher(v.id)">Approve</button>
              <button v-if="isOwner && v.status === 'posted'" type="button" class="danger" @click="reverseVoucher(v.id)">Reverse</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Transfers Tab -->
    <div v-else-if="activeTab === 'transfers'" class="cb-panel">
      <form v-if="isOwner" class="cb-card cb-inline" @submit.prevent="submitTransfer">
        <input v-model="transferForm.transferDate" type="date" required />
        <select v-model.number="transferForm.fromAccountId">
          <option v-for="a in accounts" :key="a.id" :value="a.id">From: {{ a.code }}</option>
        </select>
        <select v-model.number="transferForm.toAccountId">
          <option v-for="a in accounts" :key="a.id" :value="a.id">To: {{ a.code }}</option>
        </select>
        <input v-model="transferForm.amountPkr" placeholder="Amount PKR" required />
        <input v-model="transferForm.referenceNo" placeholder="Ref #" />
        <input v-model="transferForm.notes" placeholder="Notes" />
        <button type="submit" class="btn-primary">Post Transfer</button>
      </form>
      <table class="cb-table">
        <thead><tr><th>Transfer</th><th>Date</th><th>From</th><th>To</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          <tr v-for="t in transfers" :key="t.id">
            <td><code>{{ t.transferNo }}</code></td>
            <td>{{ t.transferDate }}</td>
            <td>{{ t.fromAccountCode }}</td>
            <td>{{ t.toAccountCode }}</td>
            <td class="num">{{ fmtPkr(t.amountPaisa) }}</td>
            <td><span class="badge" :class="t.status">{{ t.status }}</span></td>
            <td><button v-if="isOwner && t.status === 'posted'" type="button" class="danger" @click="reverseTransfer(t.id)">Reverse</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Unified Cheques Tab -->
    <div v-else-if="activeTab === 'cheques'" class="cb-panel">
      <table class="cb-table">
        <thead><tr><th>Direction</th><th>Source</th><th>Party</th><th>Cheque #</th><th>Bank</th><th>Date</th><th>Amount</th><th>Status</th><th>Linked Account</th></tr></thead>
        <tbody>
          <tr v-for="ch in cheques" :key="`${ch.direction}-${ch.chequeId}`">
            <td>{{ ch.direction }}</td>
            <td><code>{{ ch.sourceNo }}</code></td>
            <td>{{ ch.partyName }}</td>
            <td>{{ ch.chequeNo }}</td>
            <td>{{ ch.bankName }}</td>
            <td>{{ ch.chequeDate }}</td>
            <td class="num">{{ fmtPkr(ch.amountPaisa) }}</td>
            <td><span class="badge">{{ ch.status }}</span></td>
            <td>{{ ch.linkedAccountName || 'Not linked' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- External Links Tab -->
    <div v-else-if="activeTab === 'links'" class="cb-panel">
      <p class="muted">Link posted customer receipts and factory payments to their actual financial account (each item can only be posted once).</p>
      <table class="cb-table">
        <thead><tr><th>Type</th><th>Ref</th><th>Date</th><th>Party</th><th>Method</th><th>Amount</th><th>Status / Action</th></tr></thead>
        <tbody>
          <tr v-for="c in candidates" :key="`${c.linkType}-${c.externalId}`">
            <td>{{ c.linkType }}</td>
            <td><code>{{ c.referenceNo }}</code></td>
            <td>{{ c.date }}</td>
            <td>{{ c.partyName }}</td>
            <td>{{ c.method }}</td>
            <td class="num">{{ fmtPkr(c.amountPaisa) }}</td>
            <td>
              <span v-if="c.isLinked" class="badge posted">Linked: {{ c.linkedAccountName }}</span>
              <template v-else-if="isOwner">
                <select v-model.number="linkAccountMap[`${c.linkType}:${c.externalId}`]">
                  <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.code }}</option>
                </select>
                <button type="button" @click="linkCandidate(c)">Post to Account</button>
              </template>
              <span v-else class="muted">Pending Owner</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Statement Tab -->
    <div v-else-if="activeTab === 'statement'" class="cb-panel">
      <form class="cb-card cb-inline" @submit.prevent="loadStatement">
        <select v-model.number="statementFilter.accountId">
          <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.code }} — {{ a.accountName }}</option>
        </select>
        <input v-model="statementFilter.dateFrom" type="date" />
        <input v-model="statementFilter.dateTo" type="date" />
        <button type="submit" class="btn-primary">Load Statement</button>
      </form>
      <template v-if="statement">
        <div class="cb-summary-bar">
          <span>Opening: <strong>{{ fmtPkr(statement.openingBalancePaisa) }}</strong></span>
          <span>Total In: <strong>{{ fmtPkr(statement.totalInPaisa) }}</strong></span>
          <span>Total Out: <strong>{{ fmtPkr(statement.totalOutPaisa) }}</strong></span>
          <span>Closing: <strong>{{ fmtPkr(statement.closingBalancePaisa) }}</strong></span>
        </div>
        <table class="cb-table">
          <thead><tr><th>Date</th><th>Type</th><th>Ref</th><th>Description</th><th>In</th><th>Out</th><th>Running</th><th>Rec.</th></tr></thead>
          <tbody>
            <tr v-for="e in statement.entries" :key="e.id">
              <td>{{ e.entryDate }}</td>
              <td>{{ e.entryType }}</td>
              <td><code>{{ e.referenceNo }}</code></td>
              <td>{{ e.description }}</td>
              <td class="num">{{ e.direction === 'in' ? fmtPkr(e.amountPaisa) : '—' }}</td>
              <td class="num">{{ e.direction === 'out' ? fmtPkr(e.amountPaisa) : '—' }}</td>
              <td class="num"><strong>{{ fmtPkr(e.runningBalancePaisa ?? 0) }}</strong></td>
              <td>{{ e.isReconciled ? '✓' : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </template>
    </div>

    <!-- Daily Cash Closing Tab -->
    <div v-else-if="activeTab === 'closing'" class="cb-panel">
      <form v-if="isOwner" class="cb-card cb-inline" @submit.prevent="submitDailyClosing">
        <select v-model.number="closingForm.accountId">
          <option v-for="a in accounts.filter((x) => x.accountType === 'cash')" :key="a.id" :value="a.id">{{ a.code }} — {{ a.accountName }}</option>
        </select>
        <input v-model="closingForm.closingDate" type="date" required />
        <input v-model="closingForm.physicalCountedPkr" placeholder="Physical Count (PKR)" required />
        <input v-model="closingForm.notes" placeholder="Notes" />
        <button type="submit" class="btn-primary">Close Day</button>
      </form>
      <table class="cb-table">
        <thead><tr><th>Date</th><th>Account</th><th>Opening</th><th>In</th><th>Out</th><th>Expected</th><th>Physical</th><th>Variance</th></tr></thead>
        <tbody>
          <tr v-for="c in closings" :key="c.id">
            <td>{{ c.closingDate }}</td>
            <td>{{ c.accountCode }}</td>
            <td class="num">{{ fmtPkr(c.systemOpeningPaisa) }}</td>
            <td class="num">{{ fmtPkr(c.totalInPaisa) }}</td>
            <td class="num">{{ fmtPkr(c.totalOutPaisa) }}</td>
            <td class="num">{{ fmtPkr(c.expectedClosingPaisa) }}</td>
            <td class="num">{{ fmtPkr(c.physicalCountedPaisa) }}</td>
            <td class="num"><strong>{{ fmtPkr(c.variancePaisa) }}</strong></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Bank Reconciliation Tab -->
    <div v-else-if="activeTab === 'reconcile'" class="cb-panel">
      <form v-if="isOwner" class="cb-card cb-inline" @submit.prevent="submitBankRecon">
        <select v-model.number="reconForm.accountId">
          <option v-for="a in accounts" :key="a.id" :value="a.id">{{ a.code }} — {{ a.accountName }}</option>
        </select>
        <input v-model="reconForm.statementDate" type="date" required />
        <input v-model="reconForm.statementRef" placeholder="Statement Ref #" required />
        <input v-model="reconForm.statementClosingPkr" placeholder="Statement Closing PKR" required />
        <input v-model="reconForm.notes" placeholder="Notes" />
        <button type="submit" class="btn-primary">Record Reconciliation</button>
      </form>
      <table class="cb-table">
        <thead><tr><th>Date</th><th>Account</th><th>Ref</th><th>Statement</th><th>Book</th><th>Diff</th><th>Matched / Unmatched</th></tr></thead>
        <tbody>
          <tr v-for="r in reconciliations" :key="r.id">
            <td>{{ r.statementDate }}</td>
            <td>{{ r.accountCode }}</td>
            <td><code>{{ r.statementRef }}</code></td>
            <td class="num">{{ fmtPkr(r.statementClosingPaisa) }}</td>
            <td class="num">{{ fmtPkr(r.bookClosingPaisa) }}</td>
            <td class="num"><strong>{{ fmtPkr(r.differencePaisa) }}</strong></td>
            <td>{{ r.matchedCount }} / {{ r.unmatchedCount }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.cb-hub { padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; height: 100%; overflow: auto; }
.cb-header { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.cb-header h2 { margin: 0; font-size: 17px; color: #1e293b; }
.muted { margin: 2px 0 0; font-size: 12px; color: #64748b; }
.cb-kpis { display: flex; gap: 8px; flex-wrap: wrap; }
.kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 10px; display: flex; flex-direction: column; min-width: 120px; }
.kpi span { font-size: 11px; color: #64748b; }
.kpi strong { font-size: 13px; color: #0f172a; }
.kpi.total { border-color: #3b82f6; background: #eff6ff; }
.cb-notice { padding: 8px 12px; border-radius: 6px; display: flex; justify-content: space-between; font-size: 12px; }
.cb-notice.success { background: #dcfce7; color: #166534; }
.cb-notice.error { background: #fee2e2; color: #991b1b; }
.cb-tabs { display: flex; gap: 6px; flex-wrap: wrap; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; }
.cb-tabs button { padding: 5px 10px; border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 5px; font-size: 12px; cursor: pointer; }
.cb-tabs button.active { background: #1d4ed8; color: #fff; border-color: #1d4ed8; }
.cb-panel { display: flex; flex-direction: column; gap: 10px; }
.cb-forms-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
.cb-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 6px; }
.cb-card h3 { margin: 0 0 4px; font-size: 13px; }
.cb-card label { font-size: 11px; color: #334155; display: flex; flex-direction: column; gap: 2px; }
.cb-card label.cb-check { flex-direction: row; align-items: center; gap: 6px; }
.cb-inline { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 6px; }
.cb-card input, .cb-card select { padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 12px; }
.btn-primary { background: #1d4ed8; color: #fff; border: none; padding: 6px 10px; border-radius: 4px; font-size: 12px; cursor: pointer; }
.cb-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.cb-table th, .cb-table td { border: 1px solid #e2e8f0; padding: 5px 8px; text-align: left; }
.cb-table th { background: #f1f5f9; font-weight: 600; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.badge { padding: 2px 6px; border-radius: 4px; font-size: 11px; background: #e2e8f0; }
.badge.posted { background: #dcfce7; color: #166534; }
.badge.draft { background: #fef3c7; color: #92400e; }
.badge.reversed { background: #fee2e2; color: #991b1b; }
.danger { color: #b91c1c; }
.cb-summary-bar { display: flex; gap: 16px; background: #f8fafc; border: 1px solid #e2e8f0; padding: 8px 12px; border-radius: 6px; font-size: 12px; }
</style>
