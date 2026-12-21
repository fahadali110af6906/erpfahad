import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  AdvanceSourceRow,
  FactoryAdvanceAdjustmentRecord,
  FactoryBalanceSummary,
  FactoryChequeRecord,
  FactoryDeductionRecord,
  FactoryLedgerReconciliationResult,
  FactoryOpeningBalanceRecord,
  FactoryPaymentRecord,
  FactoryStatementFilter,
  FactoryStatementResult,
  InwardBatchLedgerLinkRecord,
  PurchaseOutstandingRow
} from '@shared/factoryLedger'

export type LedgerSection =
  | 'statement'
  | 'payments'
  | 'cheques'
  | 'advances'
  | 'deductions'
  | 'opening'
  | 'inward-links'

export const useFactoryLedgerStore = defineStore('factoryLedger', () => {
  const activeSection = ref<LedgerSection>('statement')
  const selectedFactoryId = ref<number>(0)
  const dateFrom = ref('')
  const dateTo = ref('')
  const entryType = ref<FactoryStatementFilter['entryType']>('all')

  const summary = ref<FactoryBalanceSummary | null>(null)
  const statement = ref<FactoryStatementResult | null>(null)
  const purchaseOutstandings = ref<PurchaseOutstandingRow[]>([])
  const advanceSources = ref<AdvanceSourceRow[]>([])
  const openingBalances = ref<FactoryOpeningBalanceRecord[]>([])
  const payments = ref<FactoryPaymentRecord[]>([])
  const cheques = ref<FactoryChequeRecord[]>([])
  const adjustments = ref<FactoryAdvanceAdjustmentRecord[]>([])
  const deductions = ref<FactoryDeductionRecord[]>([])
  const inwardLinks = ref<InwardBatchLedgerLinkRecord[]>([])
  const reconciliation = ref<FactoryLedgerReconciliationResult | null>(null)

  const loading = ref(false)
  const errorMessage = ref<string | null>(null)
  const statusMessage = ref<string | null>(null)

  async function refreshFactory(factoryId?: number): Promise<void> {
    const fid = factoryId ?? selectedFactoryId.value
    if (!fid || !window.afErp?.factoryLedger) return
    selectedFactoryId.value = fid
    loading.value = true
    errorMessage.value = null
    try {
      const api = window.afErp.factoryLedger
      const [sumRes, stRes, poRes, srcRes, obRes, payRes, chqRes, adjRes, dedRes, linkRes] =
        await Promise.all([
          api.getSummary(fid),
          api.getStatement({
            factoryId: fid,
            dateFrom: dateFrom.value,
            dateTo: dateTo.value,
            entryType: entryType.value
          }),
          api.listPurchaseOutstandings(fid),
          api.listAdvanceSources(fid),
          api.listOpeningBalances(fid),
          api.listPayments(fid),
          api.listCheques(fid),
          api.listAdvanceAdjustments(fid),
          api.listDeductions(fid),
          api.listInwardLinks(fid)
        ])

      if (sumRes.ok && sumRes.data) summary.value = sumRes.data
      else errorMessage.value = sumRes.error ?? 'Failed to load factory ledger summary.'

      if (stRes.ok && stRes.data) statement.value = stRes.data
      if (poRes.ok && poRes.data) purchaseOutstandings.value = poRes.data
      if (srcRes.ok && srcRes.data) advanceSources.value = srcRes.data
      if (obRes.ok && obRes.data) openingBalances.value = obRes.data
      if (payRes.ok && payRes.data) payments.value = payRes.data
      if (chqRes.ok && chqRes.data) cheques.value = chqRes.data
      if (adjRes.ok && adjRes.data) adjustments.value = adjRes.data
      if (dedRes.ok && dedRes.data) deductions.value = dedRes.data
      if (linkRes.ok && linkRes.data) inwardLinks.value = linkRes.data
    } finally {
      loading.value = false
    }
  }

  async function runReconcile(): Promise<void> {
    if (!window.afErp?.factoryLedger) return
    const res = await window.afErp.factoryLedger.reconcile(selectedFactoryId.value || undefined)
    if (res.ok && res.data) {
      reconciliation.value = res.data
      statusMessage.value = res.data.ok
        ? `Ledger reconciled cleanly (${res.data.checkedFactories} factory/factories checked, 0 issues).`
        : `Reconciliation found ${res.data.issues.length} issue(s).`
    } else {
      errorMessage.value = res.error ?? 'Reconciliation failed.'
    }
  }

  return {
    activeSection,
    selectedFactoryId,
    dateFrom,
    dateTo,
    entryType,
    summary,
    statement,
    purchaseOutstandings,
    advanceSources,
    openingBalances,
    payments,
    cheques,
    adjustments,
    deductions,
    inwardLinks,
    reconciliation,
    loading,
    errorMessage,
    statusMessage,
    refreshFactory,
    runReconcile
  }
})
