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
  },
  auth: {
    getBootstrapStatus: () => ipcRenderer.invoke('auth:bootstrap-status'),
    setupOwner: (input) => ipcRenderer.invoke('auth:setup-owner', input),
    login: (input) => ipcRenderer.invoke('auth:login', input),
    me: () => ipcRenderer.invoke('auth:me'),
    logout: () => ipcRenderer.invoke('auth:logout'),
    lock: () => ipcRenderer.invoke('auth:lock'),
    unlock: (password) => ipcRenderer.invoke('auth:unlock', { password }),
    heartbeat: () => ipcRenderer.invoke('auth:heartbeat'),
    changeOwnPassword: (input) => ipcRenderer.invoke('auth:change-own-password', input),
    recoverOwner: (input) => ipcRenderer.invoke('auth:recover-owner', input),
    rotateRecoveryCode: (currentPassword) =>
      ipcRenderer.invoke('auth:rotate-recovery-code', currentPassword),
    onLocked: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, reason: string) => {
        callback(reason)
      }
      ipcRenderer.on('auth:locked', listener)
      return () => {
        ipcRenderer.removeListener('auth:locked', listener)
      }
    }
  },
  users: {
    list: () => ipcRenderer.invoke('users:list'),
    createSalesman: (input) => ipcRenderer.invoke('users:create-salesman', input),
    updateDisplayName: (input) => ipcRenderer.invoke('users:update-display-name', input),
    setActiveStatus: (input) => ipcRenderer.invoke('users:set-active-status', input),
    resetPassword: (input) => ipcRenderer.invoke('users:reset-password', input),
    setPermissions: (input) => ipcRenderer.invoke('users:set-permissions', input)
  },
  security: {
    getSettings: () => ipcRenderer.invoke('security:get-settings'),
    updateTimeout: (input) => ipcRenderer.invoke('security:update-timeout', input)
  },
  audit: {
    list: (filter) => ipcRenderer.invoke('audit:list', filter)
  },
  backup: {
    getDashboard: () => ipcRenderer.invoke('backup:get-dashboard'),
    list: () => ipcRenderer.invoke('backup:list'),
    selectFolder: () => ipcRenderer.invoke('backup:select-folder'),
    selectFile: () => ipcRenderer.invoke('backup:select-file'),
    createManual: (input) => ipcRenderer.invoke('backup:create-manual', input),
    verify: (filePath) => ipcRenderer.invoke('backup:verify', filePath),
    deleteBackup: (filePath) => ipcRenderer.invoke('backup:delete', filePath),
    updateSettings: (input) => ipcRenderer.invoke('backup:update-settings', input),
    previewRetention: (override) => ipcRenderer.invoke('backup:preview-retention', override),
    runRetention: () => ipcRenderer.invoke('backup:run-retention'),
    validateRestore: (input) => ipcRenderer.invoke('backup:validate-restore', input),
    executeRestore: (input) => ipcRenderer.invoke('backup:execute-restore', input),
    runHealthCheck: () => ipcRenderer.invoke('backup:run-health-check')
  },
  customer: {
    list: (filter) => ipcRenderer.invoke('customer:list', filter),
    get: (id) => ipcRenderer.invoke('customer:get', id),
    create: (input) => ipcRenderer.invoke('customer:create', input),
    update: (input) => ipcRenderer.invoke('customer:update', input),
    setStatus: (id, status) => ipcRenderer.invoke('customer:set-status', id, status),
    getStatement: (filter) => ipcRenderer.invoke('customer-ledger:get', filter),
    exportStatementPdf: (filter) => ipcRenderer.invoke('customer-ledger:export-pdf', filter),
    reconcile: (customerId) => ipcRenderer.invoke('customer-ledger:reconcile', customerId),
    stageImport: (input) => ipcRenderer.invoke('customer-import:stage', input),
    commitImport: (batchId) => ipcRenderer.invoke('customer-import:commit', batchId)
  },
  sales: {
    list: (filter) => ipcRenderer.invoke('sales:invoice-list', filter),
    get: (id) => ipcRenderer.invoke('sales:invoice-get', id),
    saveDraft: (input) => ipcRenderer.invoke('sales:invoice-save-draft', input),
    approve: (invoiceId) => ipcRenderer.invoke('sales:invoice-approve', invoiceId),
    rejectDraft: (input) => ipcRenderer.invoke('sales:invoice-reject-draft', input),
    cancelDraft: (input) => ipcRenderer.invoke('sales:invoice-cancel-draft', input),
    reviseRejected: (rejectedInvoiceId) =>
      ipcRenderer.invoke('sales:invoice-revise-rejected', rejectedInvoiceId),
    reverse: (input) => ipcRenderer.invoke('sales:invoice-reverse', input),
    exportPdf: (invoiceId) => ipcRenderer.invoke('sales:invoice-export-pdf', invoiceId)
  },
  receipts: {
    list: (customerId) => ipcRenderer.invoke('customer-receipt:list', customerId),
    listOutstandings: (customerId) => ipcRenderer.invoke('customer-receipt:outstandings', customerId),
    createDraft: (input) => ipcRenderer.invoke('customer-receipt:create-draft', input),
    approve: (receiptId) => ipcRenderer.invoke('customer-receipt:approve', receiptId),
    transitionCheque: (input) => ipcRenderer.invoke('customer-receipt:cheque-transition', input),
    reverse: (input) => ipcRenderer.invoke('customer-receipt:reverse', input),
    allocateAdvance: (input) => ipcRenderer.invoke('customer-receipt:allocate-advance', input)
  },
  cashBank: {
    listAccounts: () => ipcRenderer.invoke('cash-bank:accounts-list'),
    createAccount: (input) => ipcRenderer.invoke('cash-bank:account-create', input),
    updateAccount: (input) => ipcRenderer.invoke('cash-bank:account-update', input),
    postOpeningBalance: (input) => ipcRenderer.invoke('cash-bank:opening-post', input),
    listExpenseCategories: () => ipcRenderer.invoke('cash-bank:expense-categories-list'),
    createExpenseCategory: (input) => ipcRenderer.invoke('cash-bank:expense-category-create', input),
    listVouchers: (accountId) => ipcRenderer.invoke('cash-bank:vouchers-list', accountId),
    createVoucher: (input) => ipcRenderer.invoke('cash-bank:voucher-create', input),
    approveVoucher: (voucherId) => ipcRenderer.invoke('cash-bank:voucher-approve', voucherId),
    reverseVoucher: (input) => ipcRenderer.invoke('cash-bank:voucher-reverse', input),
    listTransfers: () => ipcRenderer.invoke('cash-bank:transfers-list'),
    createTransfer: (input) => ipcRenderer.invoke('cash-bank:transfer-create', input),
    reverseTransfer: (input) => ipcRenderer.invoke('cash-bank:transfer-reverse', input),
    listExternalCandidates: () => ipcRenderer.invoke('cash-bank:external-candidates'),
    linkExternalPayment: (input) => ipcRenderer.invoke('cash-bank:external-link', input),
    getStatement: (filter) => ipcRenderer.invoke('cash-bank:statement', filter),
    listCheques: () => ipcRenderer.invoke('cash-bank:cheques-list'),
    listDailyClosings: () => ipcRenderer.invoke('cash-bank:daily-closings-list'),
    performDailyClosing: (input) => ipcRenderer.invoke('cash-bank:daily-closing-create', input),
    listBankReconciliations: () => ipcRenderer.invoke('cash-bank:bank-reconciliations-list'),
    performBankReconciliation: (input) =>
      ipcRenderer.invoke('cash-bank:bank-reconciliation-create', input),
    reconcile: () => ipcRenderer.invoke('cash-bank:reconcile')
  },
  rawMaterials: {
    listCategories: () => ipcRenderer.invoke('raw-material:categories-list'),
    createCategory: (input) => ipcRenderer.invoke('raw-material:category-create', input),
    listMaterials: () => ipcRenderer.invoke('raw-material:list'),
    createMaterial: (input) => ipcRenderer.invoke('raw-material:create', input),
    listSuppliers: () => ipcRenderer.invoke('raw-material:suppliers-list'),
    createSupplier: (input) => ipcRenderer.invoke('raw-material:supplier-create', input),
    receivePurchase: (input) => ipcRenderer.invoke('raw-material:purchase-receive', input),
    listIssues: () => ipcRenderer.invoke('raw-material:issues-list'),
    issueToFactory: (input) => ipcRenderer.invoke('raw-material:issue-create', input),
    reconcileIssue: (input) => ipcRenderer.invoke('raw-material:issue-reconcile', input),
    postAdjustment: (input) => ipcRenderer.invoke('raw-material:adjustment-post', input),
    listLedger: () => ipcRenderer.invoke('raw-material:ledger-list'),
    getFactoryStatement: (factoryId) => ipcRenderer.invoke('raw-material:factory-statement', factoryId),
    getValuationSummary: () => ipcRenderer.invoke('raw-material:valuation-summary')
  },
  production: {
    listOrders: () => ipcRenderer.invoke('production:orders-list'),
    createOrder: (input) => ipcRenderer.invoke('production:order-create', input),
    linkMaterialIssue: (input) => ipcRenderer.invoke('production:material-link', input),
    receiveFinishedGoods: (input) => ipcRenderer.invoke('production:receive-goods', input),
    recordCost: (input) => ipcRenderer.invoke('production:record-cost', input),
    getReport: () => ipcRenderer.invoke('production:report')
  },
  claims: {
    list: () => ipcRenderer.invoke('customer-claim:list'),
    create: (input) => ipcRenderer.invoke('customer-claim:create', input),
    confirmFactory: (input) => ipcRenderer.invoke('customer-claim:confirm-factory', input),
    setRouting: (input) => ipcRenderer.invoke('customer-claim:set-routing', input),
    approve: (claimId) => ipcRenderer.invoke('customer-claim:approve', claimId),
    reject: (input) => ipcRenderer.invoke('customer-claim:reject', input),
    dispatchReturn: (input) => ipcRenderer.invoke('customer-claim:dispatch-return', input),
    acknowledgeReturn: (input) => ipcRenderer.invoke('customer-claim:acknowledge-return', input),
    getRecoveryReport: () => ipcRenderer.invoke('customer-claim:recovery-report')
  },
  repairs: {
    list: () => ipcRenderer.invoke('repair:list'),
    create: (input) => ipcRenderer.invoke('repair:create', input),
    transition: (input) => ipcRenderer.invoke('repair:transition', input),
    approveCost: (input) => ipcRenderer.invoke('repair:approve-cost', input),
    getFactoryReport: () => ipcRenderer.invoke('repair:factory-report')
  },
  clearance: {
    list: () => ipcRenderer.invoke('clearance:list'),
    createDraft: (input) => ipcRenderer.invoke('clearance:create-draft', input),
    approve: (clearanceId) => ipcRenderer.invoke('clearance:approve', clearanceId),
    reverse: (input) => ipcRenderer.invoke('clearance:reverse', input),
    getReportSummary: () => ipcRenderer.invoke('clearance:report-summary')
  },
  delivery: {
    listPersons: () => ipcRenderer.invoke('delivery:persons-list'),
    createPerson: (input) => ipcRenderer.invoke('delivery:person-create', input),
    setPersonActive: (id, isActive) => ipcRenderer.invoke('delivery:person-set-active', id, isActive),
    listJobs: () => ipcRenderer.invoke('delivery:jobs-list'),
    createJob: (input) => ipcRenderer.invoke('delivery:job-create', input),
    assignPerson: (input) => ipcRenderer.invoke('delivery:job-assign', input),
    transitionStatus: (input) => ipcRenderer.invoke('delivery:job-transition', input),
    getPersonReport: () => ipcRenderer.invoke('delivery:person-report')
  },
  reports: {
    getExecutiveAnalytics: (range) => ipcRenderer.invoke('reports:executive', range)
  },
  staffPayroll: {
    getSettings: () => ipcRenderer.invoke('staff:settings-get'),
    updateSettings: (input) => ipcRenderer.invoke('staff:settings-update', input),
    getPolicy: () => ipcRenderer.invoke('staff:policy-get'),
    updatePolicy: (input) => ipcRenderer.invoke('staff:policy-update', input),
    listEmployees: () => ipcRenderer.invoke('staff:employees-list'),
    createEmployee: (input) => ipcRenderer.invoke('staff:employee-create', input),
    updateEmployee: (input) => ipcRenderer.invoke('staff:employee-update', input),
    setEmployeeStatus: (input) => ipcRenderer.invoke('staff:employee-status', input),
    changeSalary: (input) => ipcRenderer.invoke('staff:salary-change', input),
    getSalaryHistory: (employeeId) => ipcRenderer.invoke('staff:salary-history', employeeId),
    recordAttendance: (input) => ipcRenderer.invoke('attendance:record', input),
    updateAttendance: (input) => ipcRenderer.invoke('attendance:update', input),
    listAttendanceByDate: (date) => ipcRenderer.invoke('attendance:list-by-date', date),
    getMonthlyAttendanceSummary: (year, month) =>
      ipcRenderer.invoke('attendance:monthly-summary', year, month),
    listPayrollRuns: () => ipcRenderer.invoke('payroll:runs-list'),
    generatePayrollDraft: (input) => ipcRenderer.invoke('payroll:draft-generate', input),
    adjustPayrollDraftLine: (input) => ipcRenderer.invoke('payroll:draft-adjust-line', input),
    approvePayrollRun: (payrollRunId) => ipcRenderer.invoke('payroll:approve', payrollRunId),
    reversePayrollRun: (input) => ipcRenderer.invoke('payroll:reverse', input),
    recordPayment: (input) => ipcRenderer.invoke('staff:payment-record', input),
    reversePayment: (input) => ipcRenderer.invoke('staff:payment-reverse', input),
    listPayments: (employeeId) => ipcRenderer.invoke('staff:payments-list', employeeId),
    getStatement: (employeeId) => ipcRenderer.invoke('staff:statement', employeeId)
  },
  mobile: {
    status: () => ipcRenderer.invoke('mobile:status'),
    setEnabled: (enabled) => ipcRenderer.invoke('mobile:set-enabled', enabled)
  },
  print: {
    getSettings: () => ipcRenderer.invoke('print:get-settings'),
    saveSettings: (input) => ipcRenderer.invoke('print:save-settings', input),
    resetSettings: () => ipcRenderer.invoke('print:reset-settings'),
    listPrinters: () => ipcRenderer.invoke('print:list-printers'),
    getPreviewHtml: (override) => ipcRenderer.invoke('print:preview-html', override),
    printTestPage: (silent) => ipcRenderer.invoke('print:test-print', silent),
    exportDocumentPdf: (doc) => ipcRenderer.invoke('print:document-pdf', doc),
    printDocument: (doc, silent) => ipcRenderer.invoke('print:document-print', doc, silent)
  }
}

contextBridge.exposeInMainWorld('afErp', api)
