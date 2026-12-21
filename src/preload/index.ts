import { contextBridge, ipcRenderer } from 'electron'
import type { AfErpApi } from './index.d'

const api: AfErpApi = {
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizeChange: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => {
      callback(maximized)
    }
    ipcRenderer.on('window:maximize-changed', listener)
    return () => {
      ipcRenderer.removeListener('window:maximize-changed', listener)
    }
  },
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  catalog: {
    getStats: () => ipcRenderer.invoke('catalog:stats'),
    listDesigns: (filter) => ipcRenderer.invoke('catalog:list', filter),
    getDesign: (id) => ipcRenderer.invoke('catalog:get', id),
    listColors: () => ipcRenderer.invoke('catalog:colors'),
    createDesign: (input) => ipcRenderer.invoke('catalog:create', input),
    updateDesign: (id, input) => ipcRenderer.invoke('catalog:update', id, input),
    setDesignStatus: (id, status) => ipcRenderer.invoke('catalog:set-status', id, status),
    pickImage: () => ipcRenderer.invoke('catalog:pick-image')
  },
  stock: {
    listLocations: () => ipcRenderer.invoke('stock:locations'),
    getOverview: (filter) => ipcRenderer.invoke('stock:overview', filter),
    getMatrix: (filter) => ipcRenderer.invoke('stock:matrix', filter),
    listLedger: (filter) => ipcRenderer.invoke('stock:ledger', filter),
    postOpeningStock: (input) => ipcRenderer.invoke('stock:opening-post', input),
    postAdjustment: (input) => ipcRenderer.invoke('stock:adjustment-post', input),
    postTransfer: (input) => ipcRenderer.invoke('stock:transfer-post', input),
    reconcile: () => ipcRenderer.invoke('stock:reconcile')
  },
  purchase: {
    listFactories: (search, status) => ipcRenderer.invoke('factory:list', search, status),
    createFactory: (input) => ipcRenderer.invoke('factory:create', input),
    updateFactory: (id, input) => ipcRenderer.invoke('factory:update', id, input),
    setFactoryStatus: (id, status) => ipcRenderer.invoke('factory:set-status', id, status),
    listPurchases: (filter) => ipcRenderer.invoke('purchase:list', filter),
    getPurchase: (id) => ipcRenderer.invoke('purchase:get', id),
    createDraft: (input) => ipcRenderer.invoke('purchase:create-draft', input),
    updateDraft: (id, input) => ipcRenderer.invoke('purchase:update-draft', id, input),
    confirmPurchase: (id) => ipcRenderer.invoke('purchase:confirm', id),
    receiveInward: (input) => ipcRenderer.invoke('purchase:receive-inward', input),
    listBatches: () => ipcRenderer.invoke('purchase:list-batches')
  },
  damaged: {
    listExceptions: () => ipcRenderer.invoke('damaged:list'),
    createException: (input) => ipcRenderer.invoke('damaged:create', input),
    reverseException: (input) => ipcRenderer.invoke('damaged:reverse', input)
  },
  factoryLedger: {
    getSummary: (factoryId) => ipcRenderer.invoke('factory-ledger:summary', factoryId),
    getStatement: (filter) => ipcRenderer.invoke('factory-ledger:statement', filter),
    listPurchaseOutstandings: (factoryId) =>
      ipcRenderer.invoke('factory-ledger:purchase-outstandings', factoryId),
    listAdvanceSources: (factoryId) =>
      ipcRenderer.invoke('factory-ledger:advance-sources', factoryId),
    listOpeningBalances: (factoryId) =>
      ipcRenderer.invoke('factory-ledger:opening-list', factoryId),
    setOpeningBalance: (input) => ipcRenderer.invoke('factory-ledger:opening-set', input),
    reverseOpeningBalance: (input) => ipcRenderer.invoke('factory-ledger:opening-reverse', input),
    listPayments: (factoryId) => ipcRenderer.invoke('factory-ledger:payments-list', factoryId),
    createPaymentDraft: (input) => ipcRenderer.invoke('factory-ledger:payment-create-draft', input),
    createSplitPaymentDraft: (input) =>
      ipcRenderer.invoke('factory-ledger:payment-create-split', input),
    cancelDraftPayment: (paymentId) =>
      ipcRenderer.invoke('factory-ledger:payment-cancel-draft', paymentId),
    approvePayment: (paymentId) => ipcRenderer.invoke('factory-ledger:payment-approve', paymentId),
    reversePayment: (input) => ipcRenderer.invoke('factory-ledger:payment-reverse', input),
    listCheques: (factoryId) => ipcRenderer.invoke('factory-ledger:cheques-list', factoryId),
    issueCheque: (input) => ipcRenderer.invoke('factory-ledger:cheque-issue', input),
    transitionCheque: (input) => ipcRenderer.invoke('factory-ledger:cheque-transition', input),
    listAdvanceAdjustments: (factoryId) =>
      ipcRenderer.invoke('factory-ledger:adjustments-list', factoryId),
    postAdvanceAdjustment: (input) =>
      ipcRenderer.invoke('factory-ledger:adjustment-post', input),
    reverseAdvanceAdjustment: (input) =>
      ipcRenderer.invoke('factory-ledger:adjustment-reverse', input),
    listDeductions: (factoryId) => ipcRenderer.invoke('factory-ledger:deductions-list', factoryId),
    createDeductionDraft: (input) =>
      ipcRenderer.invoke('factory-ledger:deduction-create-draft', input),
    cancelDraftDeduction: (deductionId) =>
      ipcRenderer.invoke('factory-ledger:deduction-cancel-draft', deductionId),
    approveDeduction: (deductionId) =>
      ipcRenderer.invoke('factory-ledger:deduction-approve', deductionId),
    reverseDeduction: (input) => ipcRenderer.invoke('factory-ledger:deduction-reverse', input),
    listInwardLinks: (factoryId) => ipcRenderer.invoke('factory-ledger:inward-links', factoryId),
    reverseInwardBatch: (input) => ipcRenderer.invoke('factory-ledger:inward-reverse', input),
    reconcile: (factoryId) => ipcRenderer.invoke('factory-ledger:reconcile', factoryId),
    exportPdf: (filter) => ipcRenderer.invoke('factory-ledger:export-pdf', filter),
    printStatement: (filter) => ipcRenderer.invoke('factory-ledger:print', filter)
  }
}

contextBridge.exposeInMainWorld('afErp', api)
