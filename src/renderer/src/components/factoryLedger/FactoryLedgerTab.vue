<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  formatPaisaAsPkr,
  realPkrToPaisaStrict,
  pkrInputToPaisaAllowZero,
  type FactoryPaymentMethod,
  type AllocationKind
} from '@shared/factoryLedger'
import { useFactoryLedgerStore, type LedgerSection } from '../../stores/factoryLedgerStore'
import { usePurchaseStore } from '../../stores/purchaseStore'
import type { FactoryPaymentRecord } from '@shared/factoryLedger'
import type { GenericPrintDocumentInput } from '@shared/print'
import { exportErpDocumentPdf, printErpDocument } from '../../utils/documentPrint'

const ledgerStore = useFactoryLedgerStore()
const purchaseStore = usePurchaseStore()

const SECTIONS: Array<{ id: LedgerSection; label: string }> = [
  { id: 'statement', label: 'Statement' },
  { id: 'payments', label: 'Payments & Advances' },
  { id: 'cheques', label: 'Cheques' },
  { id: 'advances', label: 'Advance Adjustments' },
  { id: 'deductions', label: 'Deductions' },
  { id: 'opening', label: 'Opening Balance' },
  { id: 'inward-links', label: 'Inward Links' }
]

const today = new Date().toISOString().slice(0, 10)
const actionError = ref<string | null>(null)
const actionSuccess = ref<string | null>(null)

// In-app reason modal (replaces Electron-unsupported window.prompt)
const reasonModal = ref<{
  title: string
  promptText: string
  reason: string
  onConfirm: (reason: string) => Promise<void>
} | null>(null)

function openReasonModal(
  title: string,
  promptText: string,
  onConfirm: (reason: string) => Promise<void>
): void {
  reasonModal.value = { title, promptText, reason: '', onConfirm }
}

async function submitReasonModal(): Promise<void> {
  const m = reasonModal.value
  if (!m) return
  const trimmed = m.reason.trim()
  if (trimmed.length < 3) {
    actionError.value = 'Please enter a reason (minimum 3 characters).'
    return
  }
  const fn = m.onConfirm
  reasonModal.value = null
  await fn(trimmed)
}

function genKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function clearAlerts(): void {
  actionError.value = null
  actionSuccess.value = null
}

// Forms
const payForm = reactive({
  paymentNo: `FP-${Date.now().toString().slice(-6)}`,
  paymentKind: 'payable_settlement' as 'payable_settlement' | 'advance',
  method: 'cash' as FactoryPaymentMethod,
  paymentDate: today,
  amountPkr: '',
  referenceNo: '',
  accountLabel: '',
  notes: '',
  allocPurchaseId: 0,
  allocAmountPkr: ''
})

const chqIssueForm = reactive({
  paymentId: 0,
  chequeNo: '',
  bankName: '',
  branchName: '',
  issueDate: today,
  dueDate: today
})

const adjForm = reactive({
  adjustmentNo: `ADJ-${Date.now().toString().slice(-6)}`,
  adjustmentDate: today,
  allocationKind: 'purchase' as AllocationKind,
  targetPurchaseId: 0,
  sourceLedgerEntryId: 0,
  amountPkr: '',
  notes: ''
})

const dedForm = reactive({
  deductionNo: `DED-${Date.now().toString().slice(-6)}`,
  deductionDate: today,
  allocationKind: 'purchase' as AllocationKind,
  targetPurchaseId: 0,
  amountPkr: '',
  reason: '',
  supportingRefNo: '',
  notes: ''
})

const obForm = reactive({
  effectiveDate: today,
  openingPayablePkr: '0',
  openingAdvancePkr: '0',
  notes: '',
  supersedesOpeningId: null as number | null
})

const activeOpening = computed(() =>
  ledgerStore.openingBalances.find((o) => o.status === 'active') ?? null
)
const availablePurchases = computed(() =>
  ledgerStore.purchaseOutstandings.filter((p) => p.status !== 'draft')
)
const availableAdvanceSources = computed(() =>
  ledgerStore.advanceSources.filter((s) => !s.isReversed && s.remainingAmountPaisa > 0)
)
const fmt = (p: number) => formatPaisaAsPkr(p)

onMounted(async () => {
  await purchaseStore.loadFactories('', 'all')
  if (!ledgerStore.selectedFactoryId && purchaseStore.factories.length > 0) {
    ledgerStore.selectedFactoryId = purchaseStore.factories[0].id
  }
  if (ledgerStore.selectedFactoryId) {
    await ledgerStore.refreshFactory(ledgerStore.selectedFactoryId)
  }
})

async function onFactoryChange(): Promise<void> {
  clearAlerts()
  await ledgerStore.refreshFactory(ledgerStore.selectedFactoryId)
}

async function handleExportPdf(): Promise<void> {
  if (!window.afErp?.factoryLedger || !ledgerStore.selectedFactoryId) return
  clearAlerts()
  const res = await window.afErp.factoryLedger.exportPdf({
    factoryId: ledgerStore.selectedFactoryId,
    dateFrom: ledgerStore.dateFrom,
    dateTo: ledgerStore.dateTo,
    entryType: ledgerStore.entryType
  })
  if (res.ok && res.data?.saved) actionSuccess.value = `PDF saved: ${res.data.filePath}`
  else if (!res.ok) actionError.value = res.error ?? 'PDF export failed.'
}

async function handlePrint(): Promise<void> {
  if (!window.afErp?.factoryLedger || !ledgerStore.selectedFactoryId) return
  clearAlerts()
  const res = await window.afErp.factoryLedger.printStatement({
    factoryId: ledgerStore.selectedFactoryId,
    dateFrom: ledgerStore.dateFrom,
    dateTo: ledgerStore.dateTo,
    entryType: ledgerStore.entryType
  })
  if (!res.ok) actionError.value = res.error ?? 'Print failed.'
}

async function submitPaymentDraft(): Promise<void> {
  if (!window.afErp?.factoryLedger || !ledgerStore.selectedFactoryId) return
  clearAlerts()
  try {
    const amountPaisa = realPkrToPaisaStrict(Number(payForm.amountPkr), 'payment amount')
    const allocations =
      payForm.paymentKind === 'payable_settlement' && payForm.allocPurchaseId > 0
        ? [
            {
              allocationKind: 'purchase' as const,
              purchaseId: payForm.allocPurchaseId,
              amountPaisa: payForm.allocAmountPkr
                ? realPkrToPaisaStrict(Number(payForm.allocAmountPkr), 'allocation amount')
                : amountPaisa
            }
          ]
        : []

    const res = await window.afErp.factoryLedger.createPaymentDraft({
      paymentNo: payForm.paymentNo,
      idempotencyKey: genKey('pay'),
      factoryId: ledgerStore.selectedFactoryId,
      paymentKind: payForm.paymentKind,
      method: payForm.method,
      paymentDate: payForm.paymentDate,
      amountPaisa,
      referenceNo: payForm.referenceNo,
      accountLabel: payForm.accountLabel,
      notes: payForm.notes,
      splitGroupId: null,
      allocations
    })
    if (!res.ok) {
      actionError.value = res.error ?? 'Failed to save draft payment.'
      return
    }
    actionSuccess.value = `Draft payment ${res.data?.paymentNo} saved (no ledger impact until owner approval).`
    payForm.paymentNo = `FP-${Date.now().toString().slice(-6)}`
    payForm.amountPkr = ''
    payForm.allocAmountPkr = ''
    payForm.referenceNo = ''
    payForm.notes = ''
    await ledgerStore.refreshFactory()
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : String(err)
  }
}

async function approvePayment(id: number, no: string): Promise<void> {
  if (!window.afErp?.factoryLedger) return
  if (!window.confirm(`Approve and POST payment ${no} to the immutable factory ledger?`)) return
  clearAlerts()
  const res = await window.afErp.factoryLedger.approvePayment(id)
  if (!res.ok) actionError.value = res.error ?? 'Approval failed.'
  else {
    actionSuccess.value = `Payment ${no} posted to ledger.`
    await ledgerStore.refreshFactory()
  }
}

async function cancelPaymentDraft(id: number, no: string): Promise<void> {
  if (!window.afErp?.factoryLedger) return
  if (!window.confirm(`Cancel draft payment ${no}?`)) return
  clearAlerts()
  const res = await window.afErp.factoryLedger.cancelDraftPayment(id)
  if (!res.ok) actionError.value = res.error ?? 'Cancel failed.'
  else {
    actionSuccess.value = `Draft payment ${no} cancelled.`
    await ledgerStore.refreshFactory()
  }
}

function reversePaymentAction(id: number, no: string): void {
  if (!window.afErp?.factoryLedger) return
  openReasonModal(
    `Reverse Posted Payment ${no}`,
    `Enter mandatory reversal reason for posted payment ${no}:`,
    async (reason) => {
      clearAlerts()
      const res = await window.afErp!.factoryLedger.reversePayment({
        paymentId: id,
        reason
      })
      if (!res.ok) actionError.value = res.error ?? 'Reversal failed.'
      else {
        actionSuccess.value = `Payment ${no} reversed atomically.`
        await ledgerStore.refreshFactory()
      }
    }
  )
}

function buildFactoryVoucherDoc(p: FactoryPaymentRecord): GenericPrintDocumentInput {
  const fName = purchaseStore.factories.find((f) => f.id === ledgerStore.selectedFactoryId)?.name ?? `Factory #${ledgerStore.selectedFactoryId}`
  return {
    title: 'Factory Payment Voucher',
    docRef: p.paymentNo,
    docDate: p.paymentDate,
    statusLabel: p.status.toUpperCase(),
    subtitle: `Factory: ${fName}`,
    metaLines: [
      `Kind: ${p.paymentKind === 'advance' ? 'Advance Payment' : 'Payable Settlement'}`,
      `Method: ${p.method.replace(/_/g, ' ').toUpperCase()}`,
      p.referenceNo ? `Reference: ${p.referenceNo}` : '',
      p.notes ? `Notes: ${p.notes}` : ''
    ].filter(Boolean),
    headers: ['Allocation Target', 'Status', 'Amount'],
    numericCols: [2],
    rows:
      p.allocations.length > 0
        ? p.allocations.map((a) => [a.allocationKind === 'purchase' ? (a.purchaseNo || 'PO') : 'General Payable Pool', a.status, fmt(a.amountPaisa)])
        : [['General Pool / Advance', p.status, fmt(p.amountPaisa)]],
    totals: [{ label: 'Voucher Total', value: fmt(p.amountPaisa), emphasize: true }],
    footerNote: 'Authorized Signature: ___________________   Receiver Signature: ___________________',
    filename: `Factory-Voucher-${p.paymentNo}`
  }
}

async function handleExportVoucherPdf(p: FactoryPaymentRecord): Promise<void> {
  clearAlerts()
  const out = await exportErpDocumentPdf(buildFactoryVoucherDoc(p))
  if (out.ok) actionSuccess.value = out.message
  else actionError.value = out.message
}

async function handlePrintVoucher(p: FactoryPaymentRecord): Promise<void> {
  clearAlerts()
  const out = await printErpDocument(buildFactoryVoucherDoc(p))
  if (!out.ok) actionError.value = out.message
}

async function submitIssueCheque(paymentId: number): Promise<void> {
  if (!window.afErp?.factoryLedger) return
  clearAlerts()
  const res = await window.afErp.factoryLedger.issueCheque({
    paymentId,
    chequeNo: chqIssueForm.chequeNo,
    bankName: chqIssueForm.bankName,
    branchName: chqIssueForm.branchName,
    issueDate: chqIssueForm.issueDate,
    dueDate: chqIssueForm.dueDate
  })
  if (!res.ok) actionError.value = res.error ?? 'Cheque issue failed.'
  else {
    actionSuccess.value = 'Cheque issued (pending bank clearance — zero ledger impact).'
    chqIssueForm.paymentId = 0
    chqIssueForm.chequeNo = ''
    chqIssueForm.bankName = ''
    chqIssueForm.branchName = ''
    await ledgerStore.refreshFactory()
  }
}

async function handleChequeTransition(
  chequeId: number,
  chequeNo: string,
  toStatus: 'cleared' | 'bounced' | 'cancelled'
): Promise<void> {
  if (!window.afErp?.factoryLedger) return
  const execute = async (reason: string): Promise<void> => {
    clearAlerts()
    const res = await window.afErp!.factoryLedger.transitionCheque({
      chequeId,
      toStatus,
      eventDate: today,
      reason
    })
    if (!res.ok) actionError.value = res.error ?? 'Cheque status update failed.'
    else {
      actionSuccess.value = `Cheque #${chequeNo} marked ${toStatus}.`
      await ledgerStore.refreshFactory()
    }
  }
  if (toStatus === 'cleared') {
    if (!window.confirm(`Confirm bank clearance of cheque #${chequeNo}? This posts to the ledger.`)) return
    await execute('Bank clearance confirmed')
  } else {
    openReasonModal(
      `Mark Cheque #${chequeNo} as ${toStatus}`,
      `Enter reason for marking cheque #${chequeNo} as ${toStatus}:`,
      execute
    )
  }
}

async function submitAdvanceAdjustment(): Promise<void> {
  if (!window.afErp?.factoryLedger || !ledgerStore.selectedFactoryId) return
  clearAlerts()
  try {
    const src = availableAdvanceSources.value.find(
      (s) => s.sourceLedgerEntryId === adjForm.sourceLedgerEntryId
    )
    if (!src) {
      actionError.value = 'Select an active advance source.'
      return
    }
    const amountPaisa = realPkrToPaisaStrict(Number(adjForm.amountPkr), 'adjustment amount')
    const res = await window.afErp.factoryLedger.postAdvanceAdjustment({
      adjustmentNo: adjForm.adjustmentNo,
      idempotencyKey: genKey('adj'),
      factoryId: ledgerStore.selectedFactoryId,
      adjustmentDate: adjForm.adjustmentDate,
      allocationKind: adjForm.allocationKind,
      targetPurchaseId: adjForm.allocationKind === 'purchase' ? adjForm.targetPurchaseId : null,
      amountPaisa,
      notes: adjForm.notes,
      sources: [
        {
          sourceKind: src.sourceKind,
          sourcePaymentId: src.sourcePaymentId,
          sourceOpeningBalanceId: src.sourceOpeningBalanceId,
          sourceLedgerEntryId: src.sourceLedgerEntryId,
          amountPaisa
        }
      ]
    })
    if (!res.ok) actionError.value = res.error ?? 'Advance adjustment failed.'
    else {
      actionSuccess.value = `Advance adjustment ${adjForm.adjustmentNo} posted.`
      adjForm.adjustmentNo = `ADJ-${Date.now().toString().slice(-6)}`
      adjForm.amountPkr = ''
      adjForm.notes = ''
      await ledgerStore.refreshFactory()
    }
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : String(err)
  }
}

function reverseAdjustmentAction(id: number, no: string): void {
  if (!window.afErp?.factoryLedger) return
  openReasonModal(
    `Reverse Advance Adjustment ${no}`,
    `Enter reversal reason for advance adjustment ${no}:`,
    async (reason) => {
      clearAlerts()
      const res = await window.afErp!.factoryLedger.reverseAdvanceAdjustment({
        adjustmentId: id,
        reason
      })
      if (!res.ok) actionError.value = res.error ?? 'Reversal failed.'
      else {
        actionSuccess.value = `Advance adjustment ${no} reversed & source advance restored.`
        await ledgerStore.refreshFactory()
      }
    }
  )
}

async function submitDeductionDraft(): Promise<void> {
  if (!window.afErp?.factoryLedger || !ledgerStore.selectedFactoryId) return
  clearAlerts()
  try {
    const amountPaisa = realPkrToPaisaStrict(Number(dedForm.amountPkr), 'deduction amount')
    const res = await window.afErp.factoryLedger.createDeductionDraft({
      deductionNo: dedForm.deductionNo,
      idempotencyKey: genKey('ded'),
      factoryId: ledgerStore.selectedFactoryId,
      deductionDate: dedForm.deductionDate,
      allocationKind: dedForm.allocationKind,
      targetPurchaseId: dedForm.allocationKind === 'purchase' ? dedForm.targetPurchaseId : null,
      amountPaisa,
      reason: dedForm.reason,
      supportingRefType: 'manual',
      supportingRefId: null,
      supportingRefNo: dedForm.supportingRefNo,
      notes: dedForm.notes
    })
    if (!res.ok) actionError.value = res.error ?? 'Failed to save draft deduction.'
    else {
      actionSuccess.value = `Draft deduction ${dedForm.deductionNo} saved.`
      dedForm.deductionNo = `DED-${Date.now().toString().slice(-6)}`
      dedForm.amountPkr = ''
      dedForm.reason = ''
      dedForm.supportingRefNo = ''
      await ledgerStore.refreshFactory()
    }
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : String(err)
  }
}

async function approveDeductionAction(id: number, no: string): Promise<void> {
  if (!window.afErp?.factoryLedger) return
  if (!window.confirm(`Approve and post non-cash deduction ${no}?`)) return
  clearAlerts()
  const res = await window.afErp.factoryLedger.approveDeduction(id)
  if (!res.ok) actionError.value = res.error ?? 'Deduction approval failed.'
  else {
    actionSuccess.value = `Deduction ${no} posted.`
    await ledgerStore.refreshFactory()
  }
}

function reverseDeductionAction(id: number, no: string): void {
  if (!window.afErp?.factoryLedger) return
  openReasonModal(
    `Reverse Deduction ${no}`,
    `Enter reversal reason for deduction ${no}:`,
    async (reason) => {
      clearAlerts()
      const res = await window.afErp!.factoryLedger.reverseDeduction({
        deductionId: id,
        reason
      })
      if (!res.ok) actionError.value = res.error ?? 'Deduction reversal failed.'
      else {
        actionSuccess.value = `Deduction ${no} reversed.`
        await ledgerStore.refreshFactory()
      }
    }
  )
}

async function submitOpeningBalance(): Promise<void> {
  if (!window.afErp?.factoryLedger || !ledgerStore.selectedFactoryId) return
  clearAlerts()
  try {
    const openingPayablePaisa = pkrInputToPaisaAllowZero(
      Number(obForm.openingPayablePkr || 0),
      'opening payable'
    )
    const openingAdvancePaisa = pkrInputToPaisaAllowZero(
      Number(obForm.openingAdvancePkr || 0),
      'opening advance'
    )
    const res = await window.afErp.factoryLedger.setOpeningBalance({
      factoryId: ledgerStore.selectedFactoryId,
      effectiveDate: obForm.effectiveDate,
      openingPayablePaisa,
      openingAdvancePaisa,
      notes: obForm.notes,
      supersedesOpeningId: obForm.supersedesOpeningId
    })
    if (!res.ok) actionError.value = res.error ?? 'Opening balance failed.'
    else {
      actionSuccess.value = 'Opening balance posted to factory ledger.'
      obForm.openingPayablePkr = '0'
      obForm.openingAdvancePkr = '0'
      obForm.notes = ''
      obForm.supersedesOpeningId = null
      await ledgerStore.refreshFactory()
    }
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : String(err)
  }
}

function reverseOpeningAction(id: number): void {
  if (!window.afErp?.factoryLedger) return
  openReasonModal(
    `Reverse Opening Balance OB-${id}`,
    `Enter reason to reverse opening balance OB-${id}:`,
    async (reason) => {
      clearAlerts()
      const res = await window.afErp!.factoryLedger.reverseOpeningBalance({
        openingBalanceId: id,
        reason
      })
      if (!res.ok) actionError.value = res.error ?? 'Opening balance reversal failed.'
      else {
        actionSuccess.value = `Opening balance OB-${id} reversed. You may now enter a corrected replacement.`
        obForm.supersedesOpeningId = id
        await ledgerStore.refreshFactory()
      }
    }
  )
}

function reverseInwardAction(batchId: number, batchNo: string): void {
  if (!window.afErp?.factoryLedger) return
  openReasonModal(
    `Reverse Inward Batch ${batchNo}`,
    `Enter reason to REVERSE inward batch ${batchNo} (reverses BOTH stock AND payable atomically):`,
    async (reason) => {
      clearAlerts()
      const res = await window.afErp!.factoryLedger.reverseInwardBatch({
        inwardBatchId: batchId,
        reversalNo: `INW-REV-${batchNo}-${Date.now().toString().slice(-4)}`,
        idempotencyKey: genKey(`inwrev-${batchId}`),
        reason
      })
      if (!res.ok) actionError.value = res.error ?? 'Inward batch reversal failed.'
      else {
        actionSuccess.value = `Inward batch ${batchNo} reversed atomically (${res.data?.reversalNo}).`
        await ledgerStore.refreshFactory()
        await purchaseStore.loadPurchases()
      }
    }
  )
}
</script>

<template>
  <div class="fl-wrap">
    <!-- Top Factory Selector & Actions Bar -->
    <div class="fl-toolbar">
      <label class="fl-lbl">
        Factory / Artisan Account
        <select
          v-model.number="ledgerStore.selectedFactoryId"
          class="erp-input fl-select"
          @change="onFactoryChange"
        >
          <option :value="0" disabled>Select Factory...</option>
          <option v-for="f in purchaseStore.factories" :key="f.id" :value="f.id">
            {{ f.name }} ({{ f.code }}) {{ f.status === 'inactive' ? '[Inactive]' : '' }}
          </option>
        </select>
      </label>

      <label class="fl-lbl">
        From
        <input v-model="ledgerStore.dateFrom" type="date" class="erp-input fl-date" />
      </label>
      <label class="fl-lbl">
        To
        <input v-model="ledgerStore.dateTo" type="date" class="erp-input fl-date" />
      </label>
      <label class="fl-lbl">
        Type
        <select v-model="ledgerStore.entryType" class="erp-input fl-type">
          <option value="all">All Types</option>
          <option value="opening_payable">Opening Payable</option>
          <option value="opening_advance">Opening Advance</option>
          <option value="inward_payable">Inward Payable</option>
          <option value="payment_payable">Payment</option>
          <option value="advance_payment">Advance Payment</option>
          <option value="advance_adjustment">Advance Adjustment</option>
          <option value="deduction">Deduction</option>
          <option value="reversal">Reversal</option>
        </select>
      </label>

      <button type="button" class="erp-btn erp-btn-primary" @click="onFactoryChange">Apply</button>
      <button type="button" class="erp-btn" @click="ledgerStore.runReconcile">Reconcile</button>
      <button type="button" class="erp-btn" @click="handlePrint">Print</button>
      <button type="button" class="erp-btn" @click="handleExportPdf">Export PDF</button>
    </div>

    <div v-if="actionError || ledgerStore.errorMessage" class="fl-alert fl-err">
      {{ actionError || ledgerStore.errorMessage }}
    </div>
    <div v-if="actionSuccess || ledgerStore.statusMessage" class="fl-alert fl-ok">
      {{ actionSuccess || ledgerStore.statusMessage }}
    </div>

    <!-- KPI Dual Balance Strip (Payable & Advance ALWAYS Separate) -->
    <div v-if="ledgerStore.summary" class="fl-kpis">
      <div class="fl-kpi kpi-pay">
        <span class="kpi-lbl">Factory Payable (Owed)</span>
        <strong class="kpi-val">{{ fmt(ledgerStore.summary.factoryPayablePaisa) }}</strong>
        <span class="kpi-sub">General Pool: {{ fmt(ledgerStore.summary.generalUnallocatedPayablePoolPaisa) }}</span>
      </div>
      <div class="fl-kpi kpi-adv">
        <span class="kpi-lbl">Unadjusted Advance</span>
        <strong class="kpi-val">{{ fmt(ledgerStore.summary.unadjustedAdvancePaisa) }}</strong>
        <span class="kpi-sub">Separate from payable</span>
      </div>
      <div class="fl-kpi kpi-net">
        <span class="kpi-lbl">Net Position (Payable − Advance)</span>
        <strong class="kpi-val">{{ fmt(ledgerStore.summary.netPositionPaisa) }}</strong>
        <span class="kpi-sub">{{ ledgerStore.summary.netPositionPaisa >= 0 ? 'Net Payable' : 'Net Advance' }}</span>
      </div>
      <div class="fl-kpi kpi-pend">
        <span class="kpi-lbl">Pending Draft / Cheques</span>
        <strong class="kpi-val">{{ fmt(ledgerStore.summary.pendingChequesPayablePaisa + ledgerStore.summary.pendingChequesAdvancePaisa) }}</strong>
        <span class="kpi-sub">Drafts: {{ fmt(ledgerStore.summary.pendingDraftPaymentsPaisa) }} (Not posted)</span>
      </div>
    </div>

    <!-- Internal Ledger Sub-Views -->
    <div class="fl-sec-tabs">
      <button
        v-for="sec in SECTIONS"
        :key="sec.id"
        type="button"
        class="fl-sec-btn"
        :class="{ active: ledgerStore.activeSection === sec.id }"
        @click="ledgerStore.activeSection = sec.id; clearAlerts()"
      >
        {{ sec.label }}
      </button>
    </div>

    <div v-if="!ledgerStore.selectedFactoryId" class="fl-empty">
      Select or create a factory in Factory Master to view its unified ledger.
    </div>

    <!-- STATEMENT -->
    <div v-else-if="ledgerStore.activeSection === 'statement'" class="fl-panel">
      <div v-if="ledgerStore.statement" class="fl-table-wrap">
        <div class="fl-st-meta">
          <span>Opening Payable: <strong>{{ fmt(ledgerStore.statement.openingPayablePaisa) }}</strong></span>
          <span>Opening Advance: <strong>{{ fmt(ledgerStore.statement.openingAdvancePaisa) }}</strong></span>
          <span>Closing Payable: <strong>{{ fmt(ledgerStore.statement.closingPayablePaisa) }}</strong></span>
          <span>Closing Advance: <strong>{{ fmt(ledgerStore.statement.closingAdvancePaisa) }}</strong></span>
        </div>
        <table class="fl-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Entry #</th>
              <th>Type</th>
              <th>Source / PO</th>
              <th>Description</th>
              <th class="num">Pay Cr (+)</th>
              <th class="num">Pay Dr (-)</th>
              <th class="num">Adv Dr (+)</th>
              <th class="num">Adv Cr (-)</th>
              <th class="num">Run Pay / Adv</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="ledgerStore.statement.rows.length === 0">
              <td colspan="10" class="fl-empty-cell">No posted ledger entries for this filter.</td>
            </tr>
            <tr v-for="r in ledgerStore.statement.rows" :key="r.id">
              <td>{{ r.entryDate }}</td>
              <td>{{ r.entryNo }}</td>
              <td>{{ r.entryType.replace(/_/g, ' ') }}</td>
              <td>{{ r.sourceRef }}<span v-if="r.purchaseNo"> / {{ r.purchaseNo }}</span></td>
              <td>{{ r.description }}</td>
              <td class="num">{{ r.payableCreditPaisa ? fmt(r.payableCreditPaisa) : '-' }}</td>
              <td class="num">{{ r.payableDebitPaisa ? fmt(r.payableDebitPaisa) : '-' }}</td>
              <td class="num">{{ r.advanceDebitPaisa ? fmt(r.advanceDebitPaisa) : '-' }}</td>
              <td class="num">{{ r.advanceCreditPaisa ? fmt(r.advanceCreditPaisa) : '-' }}</td>
              <td class="num">
                <strong>{{ fmt(r.runningPayablePaisa) }}</strong>
                <div class="fl-tiny">Adv: {{ fmt(r.runningAdvancePaisa) }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- PAYMENTS & ADVANCES -->
    <div v-else-if="ledgerStore.activeSection === 'payments'" class="fl-panel">
      <form class="fl-form-grid" @submit.prevent="submitPaymentDraft">
        <input v-model="payForm.paymentNo" class="erp-input" placeholder="Payment #" required />
        <select v-model="payForm.paymentKind" class="erp-input">
          <option value="payable_settlement">Payable Settlement</option>
          <option value="advance">Advance Payment</option>
        </select>
        <select v-model="payForm.method" class="erp-input">
          <option value="cash">Cash</option>
          <option value="bank_transfer">Bank Transfer</option>
          <option value="jazzcash">JazzCash</option>
          <option value="easypaisa">Easypaisa</option>
          <option value="cheque">Cheque</option>
        </select>
        <input v-model="payForm.paymentDate" type="date" class="erp-input" required />
        <input v-model="payForm.amountPkr" type="number" step="0.01" min="0.01" class="erp-input" placeholder="Amount (PKR)" required />
        <input v-model="payForm.referenceNo" class="erp-input" placeholder="Bank/Wallet Ref #" />
        <select v-if="payForm.paymentKind === 'payable_settlement'" v-model.number="payForm.allocPurchaseId" class="erp-input">
          <option :value="0">General Payable Pool (Full Remainder)</option>
          <option v-for="po in availablePurchases" :key="po.purchaseId" :value="po.purchaseId">
            {{ po.purchaseNo }} (Due: {{ fmt(po.outstandingPayablePaisa) }})
          </option>
        </select>
        <input
          v-if="payForm.paymentKind === 'payable_settlement' && payForm.allocPurchaseId > 0"
          v-model="payForm.allocAmountPkr"
          type="number"
          step="0.01"
          min="0.01"
          class="erp-input"
          placeholder="PO Alloc PKR (blank = full)"
        />
        <input v-model="payForm.notes" class="erp-input" placeholder="Notes" />
        <button type="submit" class="erp-btn erp-btn-primary">Save Draft Payment</button>
      </form>

      <div class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr>
              <th>Payment #</th><th>Date</th><th>Kind</th><th>Method</th>
              <th class="num">Amount</th><th>Allocations</th><th>Status</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="ledgerStore.payments.length === 0">
              <td colspan="8" class="fl-empty-cell">No payments recorded yet.</td>
            </tr>
            <tr v-for="p in ledgerStore.payments" :key="p.id">
              <td>{{ p.paymentNo }}</td>
              <td>{{ p.paymentDate }}</td>
              <td>{{ p.paymentKind === 'advance' ? 'Advance' : 'Payable' }}</td>
              <td>{{ p.method }}</td>
              <td class="num">{{ fmt(p.amountPaisa) }}</td>
              <td>
                <div v-for="a in p.allocations" :key="a.id" class="fl-tiny">
                  {{ a.allocationKind === 'purchase' ? a.purchaseNo : 'General Pool' }}: {{ fmt(a.amountPaisa) }} [{{ a.status }}]
                </div>
                <span v-if="p.allocations.length === 0" class="fl-tiny">—</span>
              </td>
              <td><span class="fl-badge" :class="`st-${p.status}`">{{ p.status }}</span></td>
              <td class="fl-actions">
                <button type="button" class="erp-btn erp-btn-sm" @click="handleExportVoucherPdf(p)">PDF</button>
                <button type="button" class="erp-btn erp-btn-sm" @click="handlePrintVoucher(p)">Print</button>
                <button v-if="p.status === 'draft' && p.method !== 'cheque'" type="button" class="erp-btn erp-btn-sm erp-btn-primary" @click="approvePayment(p.id, p.paymentNo)">Approve & Post</button>
                <button v-if="p.status === 'draft' && p.method === 'cheque'" type="button" class="erp-btn erp-btn-sm erp-btn-primary" @click="chqIssueForm.paymentId = p.id">Issue Cheque</button>
                <button v-if="p.status === 'draft'" type="button" class="erp-btn erp-btn-sm" @click="cancelPaymentDraft(p.id, p.paymentNo)">Cancel</button>
                <button v-if="p.status === 'posted'" type="button" class="erp-btn erp-btn-sm" @click="reversePaymentAction(p.id, p.paymentNo)">Reverse</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <form v-if="chqIssueForm.paymentId > 0" class="fl-form-grid fl-subbox" @submit.prevent="submitIssueCheque(chqIssueForm.paymentId)">
        <strong>Issue Cheque for Payment #{{ chqIssueForm.paymentId }}</strong>
        <input v-model="chqIssueForm.chequeNo" class="erp-input" placeholder="Cheque #" required />
        <input v-model="chqIssueForm.bankName" class="erp-input" placeholder="Bank Name" required />
        <input v-model="chqIssueForm.branchName" class="erp-input" placeholder="Branch" />
        <input v-model="chqIssueForm.issueDate" type="date" class="erp-input" required />
        <input v-model="chqIssueForm.dueDate" type="date" class="erp-input" required />
        <button type="submit" class="erp-btn erp-btn-primary">Confirm Issue</button>
        <button type="button" class="erp-btn" @click="chqIssueForm.paymentId = 0">Close</button>
      </form>
    </div>

    <!-- CHEQUES -->
    <div v-else-if="ledgerStore.activeSection === 'cheques'" class="fl-panel">
      <div class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr>
              <th>Cheque #</th><th>Bank</th><th>Payment #</th><th>Kind</th>
              <th>Due Date</th><th class="num">Amount</th><th>Status</th><th>Event History</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="ledgerStore.cheques.length === 0">
              <td colspan="9" class="fl-empty-cell">No cheques issued yet.</td>
            </tr>
            <tr v-for="c in ledgerStore.cheques" :key="c.id">
              <td>{{ c.chequeNo }}</td>
              <td>{{ c.bankName }}</td>
              <td>{{ c.paymentNo }}</td>
              <td>{{ c.paymentKind === 'advance' ? 'Advance' : 'Payable' }}</td>
              <td>{{ c.dueDate }}</td>
              <td class="num">{{ fmt(c.amountPaisa) }}</td>
              <td><span class="fl-badge" :class="`st-${c.status}`">{{ c.status }}</span></td>
              <td>
                <div v-for="ev in c.events" :key="ev.id" class="fl-tiny">
                  {{ ev.eventDate }}: {{ ev.fromStatus ?? 'new' }} → {{ ev.toStatus }}
                </div>
              </td>
              <td class="fl-actions">
                <button v-if="c.status === 'issued_pending'" type="button" class="erp-btn erp-btn-sm erp-btn-primary" @click="handleChequeTransition(c.id, c.chequeNo, 'cleared')">Mark Cleared</button>
                <button v-if="c.status === 'issued_pending'" type="button" class="erp-btn erp-btn-sm" @click="handleChequeTransition(c.id, c.chequeNo, 'bounced')">Bounced</button>
                <button v-if="c.status === 'issued_pending'" type="button" class="erp-btn erp-btn-sm" @click="handleChequeTransition(c.id, c.chequeNo, 'cancelled')">Cancel</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ADVANCE ADJUSTMENTS -->
    <div v-else-if="ledgerStore.activeSection === 'advances'" class="fl-panel">
      <form class="fl-form-grid" @submit.prevent="submitAdvanceAdjustment">
        <input v-model="adjForm.adjustmentNo" class="erp-input" placeholder="Adj #" required />
        <input v-model="adjForm.adjustmentDate" type="date" class="erp-input" required />
        <select v-model.number="adjForm.sourceLedgerEntryId" class="erp-input" required>
          <option :value="0" disabled>Select Advance Source...</option>
          <option v-for="s in availableAdvanceSources" :key="s.sourceLedgerEntryId" :value="s.sourceLedgerEntryId">
            {{ s.sourceRef }} (Rem: {{ fmt(s.remainingAmountPaisa) }})
          </option>
        </select>
        <select v-model="adjForm.allocationKind" class="erp-input">
          <option value="purchase">Against Purchase</option>
          <option value="general_payable">Against General Pool</option>
        </select>
        <select v-if="adjForm.allocationKind === 'purchase'" v-model.number="adjForm.targetPurchaseId" class="erp-input">
          <option :value="0" disabled>Select Purchase...</option>
          <option v-for="po in availablePurchases" :key="po.purchaseId" :value="po.purchaseId">
            {{ po.purchaseNo }} (Due: {{ fmt(po.outstandingPayablePaisa) }})
          </option>
        </select>
        <input v-model="adjForm.amountPkr" type="number" step="0.01" min="0.01" class="erp-input" placeholder="Amount (PKR)" required />
        <input v-model="adjForm.notes" class="erp-input" placeholder="Notes" />
        <button type="submit" class="erp-btn erp-btn-primary">Post Adjustment</button>
      </form>

      <div class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr><th>Adj #</th><th>Date</th><th>Target</th><th class="num">Amount</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            <tr v-if="ledgerStore.adjustments.length === 0">
              <td colspan="6" class="fl-empty-cell">No advance adjustments yet.</td>
            </tr>
            <tr v-for="a in ledgerStore.adjustments" :key="a.id">
              <td>{{ a.adjustmentNo }}</td>
              <td>{{ a.adjustmentDate }}</td>
              <td>{{ a.allocationKind === 'purchase' ? a.targetPurchaseNo : 'General Pool' }}</td>
              <td class="num">{{ fmt(a.amountPaisa) }}</td>
              <td><span class="fl-badge" :class="`st-${a.status}`">{{ a.status }}</span></td>
              <td>
                <button v-if="a.status === 'posted'" type="button" class="erp-btn erp-btn-sm" @click="reverseAdjustmentAction(a.id, a.adjustmentNo)">Reverse</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- DEDUCTIONS -->
    <div v-else-if="ledgerStore.activeSection === 'deductions'" class="fl-panel">
      <form class="fl-form-grid" @submit.prevent="submitDeductionDraft">
        <input v-model="dedForm.deductionNo" class="erp-input" placeholder="Ded #" required />
        <input v-model="dedForm.deductionDate" type="date" class="erp-input" required />
        <select v-model="dedForm.allocationKind" class="erp-input">
          <option value="purchase">Against Purchase</option>
          <option value="general_payable">Against General Pool</option>
        </select>
        <select v-if="dedForm.allocationKind === 'purchase'" v-model.number="dedForm.targetPurchaseId" class="erp-input">
          <option :value="0" disabled>Select Purchase...</option>
          <option v-for="po in availablePurchases" :key="po.purchaseId" :value="po.purchaseId">
            {{ po.purchaseNo }} (Due: {{ fmt(po.outstandingPayablePaisa) }})
          </option>
        </select>
        <input v-model="dedForm.amountPkr" type="number" step="0.01" min="0.01" class="erp-input" placeholder="Amount (PKR)" required />
        <input v-model="dedForm.reason" class="erp-input" placeholder="Reason (required)" required />
        <input v-model="dedForm.supportingRefNo" class="erp-input" placeholder="Supporting Ref (optional)" />
        <button type="submit" class="erp-btn erp-btn-primary">Save Draft Deduction</button>
      </form>

      <div class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr><th>Ded #</th><th>Date</th><th>Target</th><th>Reason</th><th class="num">Amount</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            <tr v-if="ledgerStore.deductions.length === 0">
              <td colspan="7" class="fl-empty-cell">No deductions recorded yet.</td>
            </tr>
            <tr v-for="d in ledgerStore.deductions" :key="d.id">
              <td>{{ d.deductionNo }}</td>
              <td>{{ d.deductionDate }}</td>
              <td>{{ d.allocationKind === 'purchase' ? d.targetPurchaseNo : 'General Pool' }}</td>
              <td>{{ d.reason }} <span v-if="d.supportingRefNo" class="fl-tiny">({{ d.supportingRefNo }})</span></td>
              <td class="num">{{ fmt(d.amountPaisa) }}</td>
              <td><span class="fl-badge" :class="`st-${d.status}`">{{ d.status }}</span></td>
              <td class="fl-actions">
                <button v-if="d.status === 'draft'" type="button" class="erp-btn erp-btn-sm erp-btn-primary" @click="approveDeductionAction(d.id, d.deductionNo)">Approve</button>
                <button v-if="d.status === 'posted'" type="button" class="erp-btn erp-btn-sm" @click="reverseDeductionAction(d.id, d.deductionNo)">Reverse</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- OPENING BALANCE -->
    <div v-else-if="ledgerStore.activeSection === 'opening'" class="fl-panel">
      <div v-if="ledgerStore.summary && ledgerStore.summary.backfilledInwardTotalPaisa > 0" class="fl-alert fl-warn">
        Already-received inward batches in this ERP (<strong>{{ fmt(ledgerStore.summary.backfilledInwardTotalPaisa) }}</strong>) are ALREADY posted in this ledger. Enter ONLY historical balances from strictly before the earliest inward batch date.
      </div>

      <form v-if="!activeOpening" class="fl-form-grid" @submit.prevent="submitOpeningBalance">
        <input v-model="obForm.effectiveDate" type="date" class="erp-input" required />
        <input v-model="obForm.openingPayablePkr" type="number" step="0.01" min="0" class="erp-input" placeholder="Opening Payable (PKR)" />
        <input v-model="obForm.openingAdvancePkr" type="number" step="0.01" min="0" class="erp-input" placeholder="Opening Advance (PKR)" />
        <input v-model="obForm.notes" class="erp-input" placeholder="Notes" />
        <button type="submit" class="erp-btn erp-btn-primary">Post Opening Balance</button>
      </form>

      <div class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr><th>OB #</th><th>Effective Date</th><th class="num">Opening Payable</th><th class="num">Opening Advance</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            <tr v-if="ledgerStore.openingBalances.length === 0">
              <td colspan="6" class="fl-empty-cell">No opening balance set for this factory.</td>
            </tr>
            <tr v-for="o in ledgerStore.openingBalances" :key="o.id">
              <td>OB-{{ o.id }}</td>
              <td>{{ o.effectiveDate }}</td>
              <td class="num">{{ fmt(o.openingPayablePaisa) }}</td>
              <td class="num">{{ fmt(o.openingAdvancePaisa) }}</td>
              <td><span class="fl-badge" :class="`st-${o.status}`">{{ o.status }}</span></td>
              <td>
                <button v-if="o.status === 'active'" type="button" class="erp-btn erp-btn-sm" @click="reverseOpeningAction(o.id)">Reverse</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- INWARD LINKS & ATOMIC REVERSALS -->
    <div v-else-if="ledgerStore.activeSection === 'inward-links'" class="fl-panel">
      <div class="fl-table-wrap">
        <table class="fl-table">
          <thead>
            <tr><th>Batch #</th><th>PO #</th><th>Location</th><th>Date</th><th class="num">Pairs</th><th class="num">Payable</th><th>Origin</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            <tr v-if="ledgerStore.inwardLinks.length === 0">
              <td colspan="9" class="fl-empty-cell">No inward batches linked to this factory ledger yet.</td>
            </tr>
            <tr v-for="l in ledgerStore.inwardLinks" :key="l.id">
              <td>{{ l.batchNo }}</td>
              <td>{{ l.purchaseNo }}</td>
              <td>{{ l.locationName }}</td>
              <td>{{ l.receivingDate }}</td>
              <td class="num">{{ l.totalReceivedPairs }}</td>
              <td class="num">{{ fmt(l.computedAmountPaisa) }}</td>
              <td>{{ l.origin === 'migration_v5_backfill' ? 'v5 Backfill' : 'Live Inward' }}</td>
              <td><span class="fl-badge" :class="l.reversalNo ? 'st-reversed' : 'st-posted'">{{ l.reversalNo ? 'reversed' : 'posted' }}</span></td>
              <td>
                <button v-if="!l.reversalNo" type="button" class="erp-btn erp-btn-sm" @click="reverseInwardAction(l.inwardBatchId, l.batchNo)">Reverse Batch</button>
                <span v-else class="fl-tiny">{{ l.reversalNo }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-if="reasonModal" class="modal-backdrop" @click.self="reasonModal = null">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width: 440px">
        <h3 style="margin: 0 0 8px">{{ reasonModal.title }}</h3>
        <p style="font-size: 12px; color: #334155; margin: 0 0 8px">{{ reasonModal.promptText }}</p>
        <input
          v-model="reasonModal.reason"
          type="text"
          class="erp-input"
          placeholder="Mandatory reason (min 3 characters)"
          style="width: 100%; margin-bottom: 10px"
          @keyup.enter="submitReasonModal"
        />
        <div class="modal-actions">
          <button type="button" class="erp-btn" @click="reasonModal = null">Cancel</button>
          <button type="button" class="erp-btn erp-btn-primary" @click="submitReasonModal">Confirm</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fl-wrap { display: flex; flex-direction: column; gap: 8px; }
.fl-toolbar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; padding: 8px 10px; background: #ffffff; border: 1px solid #d7dee6; border-radius: 4px; }
.fl-lbl { display: flex; flex-direction: column; gap: 2px; font-size: 11px; color: #475569; font-weight: 600; }
.fl-select { min-width: 220px; }
.fl-date { width: 132px; }
.fl-type { width: 145px; }
.fl-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.fl-kpi { background: #ffffff; border: 1px solid #d7dee6; border-left: 4px solid #3a6cdd; border-radius: 4px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
.kpi-pay { border-left-color: #df6941; }
.kpi-adv { border-left-color: #20a168; }
.kpi-net { border-left-color: #3a6cdd; }
.kpi-pend { border-left-color: #d99a26; }
.kpi-lbl { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
.kpi-val { font-size: 15px; color: #0f172a; }
.kpi-sub { font-size: 10px; color: #64748b; }
.fl-sec-tabs { display: flex; flex-wrap: wrap; gap: 4px; }
.fl-sec-btn { border: 1px solid #cbd5e1; background: #f1f5f9; color: #334155; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 4px; cursor: pointer; }
.fl-sec-btn.active { background: #1e3a5f; border-color: #1e3a5f; color: #ffffff; }
.fl-panel { background: #ffffff; border: 1px solid #d7dee6; border-radius: 4px; padding: 8px; display: flex; flex-direction: column; gap: 8px; }
.fl-form-grid { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px; }
.fl-subbox { background: #eff6ff; border-color: #93c5fd; }
.fl-table-wrap { overflow-x: auto; }
.fl-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.fl-table th, .fl-table td { border: 1px solid #e2e8f0; padding: 4px 6px; text-align: left; }
.fl-table th { background: #f1f5f9; font-weight: 700; color: #334155; }
.num { text-align: right !important; white-space: nowrap; }
.fl-tiny { font-size: 10px; color: #64748b; }
.fl-actions { display: flex; gap: 4px; flex-wrap: wrap; }
.erp-btn-sm { padding: 2px 6px; font-size: 10px; }
.fl-badge { display: inline-block; padding: 1px 6px; border-radius: 10px; font-size: 10px; font-weight: 600; background: #e2e8f0; color: #334155; }
.st-posted, .st-cleared, .st-active { background: #dcfce7; color: #166534; }
.st-draft, .st-issued_pending, .st-pending_clearance { background: #fef3c7; color: #92400e; }
.st-reversed, .st-bounced, .st-cancelled { background: #fee2e2; color: #991b1b; }
.fl-alert { padding: 6px 10px; border-radius: 4px; font-size: 11px; font-weight: 600; }
.fl-err { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
.fl-ok { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
.fl-warn { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
.fl-empty, .fl-empty-cell { text-align: center; color: #64748b; padding: 16px; font-size: 12px; }
.fl-st-meta { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11px; padding: 4px 2px 6px; color: #334155; }
</style>
