import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { ZodError } from 'zod'
import { resolveIsolationConfig } from './services/isolationConfig'
import {
  ALLOWED_IMAGE_EXTENSIONS,
  CatalogFilterSchema,
  DesignStatusSchema,
  SaveDesignInputSchema,
  type CatalogApiResult
} from '../shared/catalog'
import {
  createDesign,
  getCatalogStats,
  getDesignById,
  listDesigns,
  listDistinctColors,
  setDesignStatus,
  updateDesign
} from './database/catalogRepository'
import {
  getStockMatrix,
  getStockOverview,
  listLocations,
  listStockLedger,
  postOpeningStock,
  postStockAdjustment,
  postStockTransfer,
  reconcileStockBalances
} from './database/stockRepository'
import {
  confirmPurchase,
  createFactory,
  createPurchaseDraft,
  getPurchaseById,
  listAllInwardBatches,
  listFactories,
  listPurchases,
  receiveInwardBatch,
  setFactoryStatus,
  updateFactory,
  updatePurchaseDraft
} from './database/purchaseRepository'
import {
  createDamagedException,
  listDamagedExceptions,
  reverseDamagedException
} from './database/damagedRepository'
import {
  approveAndPostDeduction,
  approveAndPostPayment,
  cancelDraftDeduction,
  cancelDraftPayment,
  createDeductionDraft,
  createPaymentDraft,
  createSplitPaymentDraft,
  getFactoryBalanceSummary,
  getFactoryStatement,
  issueCheque,
  listAdvanceAdjustments,
  listAdvanceSources,
  listCheques,
  listDeductions,
  listInwardLedgerLinks,
  listOpeningBalances,
  listPayments,
  listPurchaseOutstandings,
  postAdvanceAdjustment,
  reconcileFactoryLedger,
  reverseAdvanceAdjustment,
  reverseDeduction,
  reverseInwardBatch,
  reverseOpeningBalance,
  reversePayment,
  setOpeningBalance,
  transitionCheque
} from './database/factoryLedgerRepository'
import {
  allocateCustomerAdvance,
  approveCustomerReceipt,
  createCustomerReceiptDraft,
  listCustomerInvoiceOutstandings,
  listCustomerReceipts,
  reverseCustomerReceipt,
  transitionCustomerCheque
} from './database/customerReceiptRepository'
import {
  AllocateAdvanceInputSchema,
  CreateReceiptDraftInputSchema,
  ReverseReceiptInputSchema,
  TransitionChequeInputSchema
} from '../shared/customerReceipts'
import {
  approveFinancialVoucher,
  createExpenseCategory,
  createFinancialAccount,
  createFinancialTransfer,
  createFinancialVoucher,
  getAccountStatement,
  linkExternalPaymentToAccount,
  listBankReconciliations,
  listDailyCashClosings,
  listExpenseCategories,
  listExternalLinkCandidates,
  listFinancialAccounts,
  listFinancialTransfers,
  listFinancialVouchers,
  listUnifiedCheques,
  performBankReconciliation,
  performDailyCashClosing,
  postAccountOpeningBalance,
  reconcileCashBank,
  reverseFinancialTransfer,
  reverseFinancialVoucher,
  updateFinancialAccount
} from './database/cashBankRepository'
import {
  AccountStatementFilterSchema,
  CreateBankReconciliationInputSchema,
  CreateExpenseCategoryInputSchema,
  CreateFinancialAccountInputSchema,
  CreateTransferInputSchema,
  CreateVoucherInputSchema,
  DailyCashClosingInputSchema,
  LinkExternalPaymentInputSchema,
  PostAccountOpeningBalanceInputSchema,
  ReverseFinancialItemInputSchema,
  UpdateFinancialAccountInputSchema
} from '../shared/cashBank'
import {
  createMaterialCategory,
  createMaterialSupplier,
  createRawMaterial,
  getFactoryMaterialStatement,
  getMaterialValuationSummary,
  issueMaterialToFactory,
  listMaterialCategories,
  listMaterialFactoryIssues,
  listMaterialLedger,
  listMaterialSuppliers,
  listRawMaterials,
  postMaterialAdjustment,
  receiveMaterialPurchase,
  reconcileMaterialIssue
} from './database/rawMaterialRepository'
import {
  CreateMaterialCategoryInputSchema,
  CreateMaterialInputSchema,
  CreateMaterialSupplierInputSchema,
  IssueMaterialToFactoryInputSchema,
  MaterialAdjustmentInputSchema,
  ReceiveMaterialPurchaseInputSchema,
  ReturnOrConsumeMaterialInputSchema
} from '../shared/rawMaterials'
import {
  createProductionOrder,
  getProductionReport,
  linkMaterialIssueToOrder,
  listProductionOrders,
  receiveFinishedGoods,
  recordProductionCost
} from './database/productionRepository'
import {
  CreateProductionOrderInputSchema,
  LinkProductionIssueInputSchema,
  ReceiveFinishedGoodsInputSchema,
  RecordProductionCostInputSchema
} from '../shared/production'
import {
  acknowledgeFactoryReturn,
  approveCustomerClaim,
  confirmClaimItemFactory,
  createCustomerClaim,
  dispatchFactoryReturn,
  getFactoryRecoveryReport,
  listCustomerClaims,
  rejectCustomerClaim,
  setClaimItemRouting
} from './database/customerClaimRepository'
import {
  AcknowledgeFactoryReturnInputSchema,
  ConfirmClaimItemFactoryInputSchema,
  CreateCustomerClaimInputSchema,
  DispatchFactoryReturnInputSchema,
  RejectCustomerClaimInputSchema,
  SetClaimItemRoutingInputSchema
} from '../shared/customerClaims'
import {
  approveRepairCostDeduction,
  createRepairCase,
  getRepairFactoryReport,
  listRepairCases,
  transitionRepairStatus
} from './database/repairRepository'
import {
  ApproveRepairCostInputSchema,
  CreateRepairCaseInputSchema,
  TransitionRepairStatusInputSchema
} from '../shared/repairs'
import {
  approveClearanceRecord,
  createClearanceDraft,
  getClearanceReportSummary,
  listClearanceRecords,
  reverseClearanceRecord
} from './database/clearanceRepository'
import {
  CreateClearanceDraftInputSchema,
  ReverseClearanceInputSchema
} from '../shared/clearance'
import {
  assignDeliveryPerson,
  createDeliveryJob,
  createDeliveryPerson,
  getDeliveryPersonReport,
  listDeliveryJobs,
  listDeliveryPersons,
  setDeliveryPersonActive,
  transitionDeliveryStatus
} from './database/deliveryRepository'
import {
  AssignDeliveryPersonInputSchema,
  CreateDeliveryJobInputSchema,
  CreateDeliveryPersonInputSchema,
  TransitionDeliveryStatusInputSchema
} from '../shared/delivery'
import {
  buildSamplePreviewHtml,
  exportGenericDocumentPdf,
  getPrintSettings,
  listSystemPrinters,
  loadBrandLogoDataUri,
  printHtmlDocument,
  resetPrintSettings,
  savePrintSettings
} from './services/printService'
import { buildErpDocumentHtml, GenericPrintDocumentSchema, PrintSettingsInputSchema } from '../shared/print'
import { getErpExecutiveAnalytics } from './database/reportsRepository'
import {
  adjustPayrollDraftLine,
  approvePayrollRun,
  changeEmployeeSalary,
  createEmployee,
  generatePayrollDraft,
  getEmployeeStatement,
  getMonthlyAttendanceSummary,
  getPayrollPolicy,
  getStaffPayrollSettings,
  listAttendanceByDate,
  listEmployeePayments,
  listEmployeeSalaryHistory,
  listEmployees,
  listPayrollRuns,
  recordAttendance,
  recordEmployeePayment,
  reverseEmployeePayment,
  reversePayrollRun,
  savePayrollPolicy,
  setEmployeeStatus,
  updateAttendance,
  updateEmployee,
  updateStaffPayrollSettings
} from './database/staffPayrollRepository'
import {
  AdjustPayrollDraftLineInputSchema,
  ChangeEmployeeSalaryInputSchema,
  CreateEmployeeInputSchema,
  GeneratePayrollDraftInputSchema,
  PayrollPolicySchema,
  RecordAttendanceInputSchema,
  RecordEmployeePaymentInputSchema,
  ReverseEmployeePaymentInputSchema,
  ReversePayrollRunInputSchema,
  SetEmployeeStatusInputSchema,
  UpdateAttendanceInputSchema,
  UpdateEmployeeInputSchema,
  UpdateStaffPayrollSettingsSchema
} from '../shared/staffPayroll'
import { ReportDateRangeSchema } from '../shared/reports'
import { exportFactoryStatementPdf, printFactoryStatement } from './services/factoryLedgerPdf'
import {
  createCustomer,
  getCustomerById,
  listCustomers,
  setCustomerStatus,
  updateCustomer
} from './database/customerRepository'
import {
  getCustomerStatement,
  reconcileCustomerLedger
} from './database/customerLedgerRepository'
import {
  commitHistoricalCustomerImport,
  stageHistoricalCustomerImport
} from './database/customerImportRepository'
import {
  approveSalesInvoice,
  cancelSalesInvoiceDraft,
  getSalesInvoiceById,
  listSalesInvoices,
  rejectSalesInvoiceDraft,
  reverseSalesInvoice,
  reviseRejectedInvoiceDraft,
  saveSalesInvoiceDraft
} from './database/salesInvoiceRepository'
import {
  exportCustomerStatementPdf,
  exportSalesInvoicePdf
} from './services/customerPdfService'
import {
  CreateCustomerInputSchema,
  CustomerFilterSchema,
  CustomerLedgerFilterSchema,
  CustomerStatusSchema,
  StageHistoricalImportInputSchema,
  UpdateCustomerInputSchema
} from '../shared/customers'
import {
  CancelDraftInputSchema,
  RejectDraftInputSchema,
  ReverseInvoiceInputSchema,
  SalesInvoiceFilterSchema,
  SaveSalesDraftInputSchema
} from '../shared/salesInvoices'
import { closeDatabase, getDatabase, initDatabase } from './database/db'
import { startMobileServer, stopMobileServer, isMobileServerRunning, lanAddresses } from './mobile/mobileServer'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { findUserById } from './database/authRepository'
import { verifyPassword } from './services/passwordHasher'
import {
  BackupConfigSchema,
  CreateManualBackupInputSchema,
  ExecuteRestoreInputSchema,
  ValidateRestoreInputSchema
} from '../shared/backup'
import {
  createBackupPackage,
  deleteBackupFile,
  detectAndRecoverInterruptedRestore,
  getBackupDashboard,
  listBackups,
  previewRetentionCleanup,
  restoreBackupPackage,
  runDailyStartupBackupIfNeeded,
  runRetentionCleanup,
  saveBackupConfig,
  validateBackupForRestore
} from './services/backupService'
import {
  AuthorizationError,
  attachSessionDatabase,
  cleanupSessionTimers,
  getCurrentSession,
  invalidateSession,
  lockSession,
  logoutSession,
  markSessionUnlocked,
  recordSessionHeartbeat,
  requireAnyPermission,
  requireAuthenticated,
  requireOwner,
  requirePermission,
  startAuthenticatedSession
} from './services/authSession'
import {
  bootstrapFirstOwner,
  changeOwnPassword,
  consumeOwnerRecoveryCode,
  createSalesmanAccount,
  getBootstrapStatus,
  listUsersForOwner,
  readSecuritySettings,
  resetSalesmanPassword,
  rotateOwnerRecoveryCode,
  setSalesmanActiveStatus,
  setSalesmanPermissions,
  updateInactivityTimeout,
  updateUserDisplayName,
  verifyLoginCredentials
} from './services/authService'
import { listAuditEvents } from './services/auditService'
import {
  AuthServiceError,
  UnlockSessionInputSchema,
  type AuditQueryFilter
} from '../shared/auth'
import { importProductImage } from './services/imageStorage'

let mainWindow: BrowserWindow | null = null
let dataDirectory = ''

const WINDOW_TITLE =
  'AF Shoes ERP v6.0 - Enterprise Desktop Software [Wholesale Ladies Footwear Management System] | Lahore Main Wholesale Hub'

function formatError(err: unknown): CatalogApiResult<never> {
  if (err instanceof ZodError) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of err.issues) {
      const key = issue.path.join('.') || 'form'
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message
      }
    }
    return {
      ok: false,
      error: err.issues[0]?.message ?? 'Validation failed.',
      fieldErrors
    }
  }
  if (err instanceof AuthorizationError || err instanceof AuthServiceError) {
    return {
      ok: false,
      error: err.message,
      code: err.code
    } as CatalogApiResult<never>
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : 'An unexpected error occurred.'
  }
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1120,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#EBEFF2',
    title: WINDOW_TITLE,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximize-changed', true)
  })

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximize-changed', false)
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // Prevent unauthorized popup windows and external navigation (offline-only desktop app)
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const isAllowedLocal =
      navUrl.startsWith('file://') || (devUrl ? navUrl.startsWith(devUrl) : false)
    if (!isAllowedLocal) {
      event.preventDefault()
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpcHandlers(): void {
  // Window controls
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize()
  })

  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return false
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize()
      return false
    }
    mainWindow.maximize()
    return true
  })

  ipcMain.handle('window:close', () => {
    mainWindow?.close()
  })

  ipcMain.handle('window:is-maximized', () => {
    return mainWindow?.isMaximized() ?? false
  })

  ipcMain.handle('app:get-info', () => {
    return {
      name: 'AF Shoes ERP v6.0',
      version: app.getVersion(),
      platform: process.platform,
      electronVersion: process.versions.electron,
      chromeVersion: process.versions.chrome,
      nodeVersion: process.versions.node
    }
  })

  // Mobile access (optional, off by default): phone on same WiFi / Tailscale.
  const mobileSettingsPath = (): string => join(app.getPath('userData'), 'mobile-access.json')
  const readMobileSetting = (): boolean => {
    try { return existsSync(mobileSettingsPath()) && JSON.parse(readFileSync(mobileSettingsPath(), 'utf8')).enabled === true } catch { return false }
  }
  ipcMain.handle('mobile:status', () => {
    try {
      requireAuthenticated('View Mobile Access Status')
      return { ok: true, data: { enabled: readMobileSetting(), running: isMobileServerRunning(), urls: lanAddresses(8787) } }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('mobile:set-enabled', async (_event, enabled: unknown) => {
    try {
      requireOwner('Manage Mobile Access Server')
      const on = enabled === true
      writeFileSync(mobileSettingsPath(), JSON.stringify({ enabled: on }))
      if (on) await startMobileServer(() => getDatabase())
      else await stopMobileServer()
      return { ok: true, data: { enabled: on, running: isMobileServerRunning(), urls: lanAddresses(8787) } }
    } catch (err) { return formatError(err) }
  })
  if (readMobileSetting()) { startMobileServer(() => getDatabase()).catch(() => undefined) }

  // Phase 09 — Authentication, Session, Users, Security & Audit IPC handlers
  ipcMain.handle('auth:bootstrap-status', () => {
    try {
      return { ok: true, data: getBootstrapStatus(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:setup-owner', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: bootstrapFirstOwner(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:login', (_event, rawInput: unknown) => {
    try {
      const db = getDatabase()
      const user = verifyLoginCredentials(db, rawInput)
      const session = startAuthenticatedSession(db, {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        mustChangePassword: user.mustChangePassword
      })
      return { ok: true, data: session }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:me', () => {
    return { ok: true, data: getCurrentSession() }
  })

  ipcMain.handle('auth:logout', () => {
    try {
      logoutSession(getDatabase())
      return { ok: true, data: true }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:lock', () => {
    try {
      return { ok: true, data: lockSession(getDatabase(), 'manual_lock') }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:unlock', (_event, rawInput: unknown) => {
    try {
      const current = getCurrentSession()
      if (!current) {
        throw new AuthorizationError('UNAUTHENTICATED', 'Authentication required.')
      }
      const parsed = UnlockSessionInputSchema.parse(rawInput)
      const db = getDatabase()
      // Renderer NEVER chooses which user to unlock — always verifies the current session user.
      verifyLoginCredentials(db, {
        username: current.username,
        password: parsed.password
      })
      return { ok: true, data: markSessionUnlocked(db) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:heartbeat', () => {
    return { ok: true, data: recordSessionHeartbeat() }
  })

  ipcMain.handle('auth:change-own-password', (_event, rawInput: unknown) => {
    try {
      const user = requireAuthenticated('Change Own Password', {
        allowMustChangePassword: true
      })
      return { ok: true, data: changeOwnPassword(getDatabase(), user.userId, rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:recover-owner', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: consumeOwnerRecoveryCode(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('auth:rotate-recovery-code', (_event, rawCurrentPassword: unknown) => {
    try {
      const owner = requireOwner('Rotate Owner Recovery Code')
      return {
        ok: true,
        data: rotateOwnerRecoveryCode(getDatabase(), {
          ownerUserId: owner.userId,
          currentPassword: typeof rawCurrentPassword === 'string' ? rawCurrentPassword : ''
        })
      }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('users:list', () => {
    try {
      requireOwner('List User Accounts')
      return { ok: true, data: listUsersForOwner(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('users:create-salesman', (_event, rawInput: unknown) => {
    try {
      const owner = requireOwner('Create Salesman Account')
      return { ok: true, data: createSalesmanAccount(getDatabase(), owner.userId, rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('users:update-display-name', (_event, rawInput: unknown) => {
    try {
      const owner = requireOwner('Update User Display Name')
      return { ok: true, data: updateUserDisplayName(getDatabase(), owner.userId, rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('users:set-active-status', (_event, rawInput: unknown) => {
    try {
      const owner = requireOwner('Change User Active Status')
      return { ok: true, data: setSalesmanActiveStatus(getDatabase(), owner.userId, rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('users:reset-password', (_event, rawInput: unknown) => {
    try {
      const owner = requireOwner('Reset Salesman Password')
      return { ok: true, data: resetSalesmanPassword(getDatabase(), owner.userId, rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('users:set-permissions', (_event, rawInput: unknown) => {
    try {
      const owner = requireOwner('Assign Salesman Permissions')
      return { ok: true, data: setSalesmanPermissions(getDatabase(), owner.userId, rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('security:get-settings', () => {
    try {
      requireOwner('View Security Settings')
      return { ok: true, data: readSecuritySettings(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('security:update-timeout', (_event, rawInput: unknown) => {
    try {
      const owner = requireOwner('Update Security Settings')
      return { ok: true, data: updateInactivityTimeout(getDatabase(), owner.userId, rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('audit:list', (_event, rawFilter: unknown) => {
    try {
      requireOwner('View Audit Trail')
      return {
        ok: true,
        data: listAuditEvents(getDatabase(), (rawFilter ?? {}) as Partial<AuditQueryFilter>)
      }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 09.5 — Backup & Restore (strictly Owner-only: db.backup_restore)
  ipcMain.handle('backup:get-dashboard', () => {
    try {
      requireOwner('View Backup Dashboard')
      return { ok: true, data: getBackupDashboard(dataDirectory, isolationConfig.documentsBackupRoot) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:list', () => {
    try {
      requireOwner('List Backups')
      return { ok: true, data: listBackups(dataDirectory, isolationConfig.documentsBackupRoot) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:select-folder', async () => {
    try {
      requireOwner('Select Backup Folder')
      const res = mainWindow
        ? await dialog.showOpenDialog(mainWindow, {
            title: 'Select Backup Folder',
            properties: ['openDirectory', 'createDirectory']
          })
        : await dialog.showOpenDialog({
            title: 'Select Backup Folder',
            properties: ['openDirectory', 'createDirectory']
          })
      if (res.canceled || res.filePaths.length === 0) return { ok: true, data: null }
      return { ok: true, data: res.filePaths[0] }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:select-file', async () => {
    try {
      requireOwner('Select Backup File')
      const res = mainWindow
        ? await dialog.showOpenDialog(mainWindow, {
            title: 'Select Backup Archive',
            properties: ['openFile'],
            filters: [
              { name: 'AF Shoes ERP Backups', extensions: ['afbak', 'enc', 'bak'] },
              { name: 'All Files', extensions: ['*'] }
            ]
          })
        : await dialog.showOpenDialog({
            title: 'Select Backup Archive',
            properties: ['openFile'],
            filters: [
              { name: 'AF Shoes ERP Backups', extensions: ['afbak', 'enc', 'bak'] },
              { name: 'All Files', extensions: ['*'] }
            ]
          })
      if (res.canceled || res.filePaths.length === 0) return { ok: true, data: null }
      return { ok: true, data: res.filePaths[0] }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:create-manual', async (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Manual Backup')
      const input = CreateManualBackupInputSchema.parse(rawInput ?? {})
      const entry = await createBackupPackage({
        db: getDatabase(),
        dataDir: dataDirectory,
        documentsDir: isolationConfig.documentsBackupRoot,
        appVersion: app.getVersion(),
        trigger: 'manual',
        destinationDir: input.destinationDir,
        includeImages: input.includeImages,
        encrypt: input.encrypt,
        password: input.password
      })
      return { ok: true, data: entry }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:verify', async (_event, rawPath: unknown) => {
    try {
      requireOwner('Verify Backup')
      if (typeof rawPath !== 'string' || !rawPath.trim()) {
        throw new Error('Backup file path is required.')
      }
      const { report } = await validateBackupForRestore({
        backupPath: rawPath.trim(),
        dataDir: dataDirectory
      })
      return { ok: true, data: report }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:delete', (_event, rawPath: unknown) => {
    try {
      requireOwner('Delete Backup')
      if (typeof rawPath !== 'string' || !rawPath.trim()) {
        throw new Error('Backup file path is required.')
      }
      return { ok: true, data: deleteBackupFile(dataDirectory, isolationConfig.documentsBackupRoot, rawPath.trim()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:update-settings', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Backup Settings')
      const cfg = saveBackupConfig(dataDirectory, isolationConfig.documentsBackupRoot, rawInput ?? {})
      return { ok: true, data: cfg }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:preview-retention', (_event, rawOverride: unknown) => {
    try {
      requireOwner('Preview Backup Retention')
      const parsed = rawOverride ? BackupConfigSchema.partial().parse(rawOverride) : undefined
      return {
        ok: true,
        data: previewRetentionCleanup(dataDirectory, isolationConfig.documentsBackupRoot, parsed)
      }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:run-retention', () => {
    try {
      requireOwner('Run Backup Retention Cleanup')
      return { ok: true, data: runRetentionCleanup(dataDirectory, isolationConfig.documentsBackupRoot) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:validate-restore', async (_event, rawInput: unknown) => {
    try {
      requireOwner('Validate Restore Backup')
      const input = ValidateRestoreInputSchema.parse(rawInput ?? {})
      const { report } = await validateBackupForRestore({
        backupPath: input.backupPath,
        dataDir: dataDirectory,
        password: input.password
      })
      return { ok: true, data: report }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:execute-restore', async (_event, rawInput: unknown) => {
    try {
      const actor = requireOwner('Execute Database Restore')
      const input = ExecuteRestoreInputSchema.parse(rawInput ?? {})
      const user = findUserById(getDatabase(), actor.userId)
      if (!user || !verifyPassword(input.ownerCurrentPassword, user.passwordHash)) {
        throw new Error('Owner password verification failed. Restore aborted.')
      }
      const result = await restoreBackupPackage({
        backupPath: input.backupPath,
        dataDir: dataDirectory,
        password: input.password
      })
      return { ok: true, data: result }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('backup:run-health-check', () => {
    try {
      requireOwner('Run Backup Health Check')
      const recovery = detectAndRecoverInterruptedRestore(dataDirectory)
      const db = getDatabase()
      const integrity =
        (db.pragma('integrity_check') as Array<{ integrity_check: string }>)[0]?.integrity_check ??
        'unknown'
      const fkIssues = (db.pragma('foreign_key_check') as unknown[]).length
      return {
        ok: true,
        data: {
          status: recovery.status,
          message: recovery.message,
          integrity,
          fkIssues
        }
      }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 10 — Customer Master, Sales Invoices, Customer Ledger & Historical Import
  ipcMain.handle('customer:list', (_event, rawFilter: unknown) => {
    try {
      const filter = CustomerFilterSchema.parse(rawFilter ?? {})
      return { ok: true, data: listCustomers(getDatabase(), filter) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer:get', (_event, rawId: unknown) => {
    try {
      return { ok: true, data: getCustomerById(getDatabase(), Number(rawId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer:create', (_event, rawInput: unknown) => {
    try {
      const input = CreateCustomerInputSchema.parse(rawInput ?? {})
      return { ok: true, data: createCustomer(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer:update', (_event, rawInput: unknown) => {
    try {
      const input = UpdateCustomerInputSchema.parse(rawInput ?? {})
      return { ok: true, data: updateCustomer(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer:set-status', (_event, rawId: unknown, rawStatus: unknown) => {
    try {
      requireOwner('Change Customer Status')
      const status = CustomerStatusSchema.parse(rawStatus)
      return { ok: true, data: setCustomerStatus(getDatabase(), Number(rawId), status) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-ledger:get', (_event, rawFilter: unknown) => {
    try {
      requirePermission('customer_ledger.view', 'View Customer Ledger')
      const filter = CustomerLedgerFilterSchema.parse(rawFilter ?? {})
      return { ok: true, data: getCustomerStatement(getDatabase(), filter) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-ledger:export-pdf', async (_event, rawFilter: unknown) => {
    try {
      requirePermission('customer_ledger.view', 'Export Customer Statement PDF')
      const filter = CustomerLedgerFilterSchema.parse(rawFilter ?? {})
      const stmt = getCustomerStatement(getDatabase(), filter)
      const printSettings = getPrintSettings(dataDirectory)
      const logoUri = printSettings.showLogo ? loadBrandLogoDataUri(dataDirectory) : null
      return { ok: true, data: await exportCustomerStatementPdf(mainWindow, stmt, printSettings, logoUri) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-ledger:reconcile', (_event, rawCustomerId: unknown) => {
    try {
      requireOwner('Reconcile Customer Ledger')
      const cid = rawCustomerId ? Number(rawCustomerId) : undefined
      return { ok: true, data: reconcileCustomerLedger(getDatabase(), cid) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-import:stage', (_event, rawInput: unknown) => {
    try {
      requireOwner('Stage Historical Customer Import')
      const input = StageHistoricalImportInputSchema.parse(rawInput ?? {})
      return { ok: true, data: stageHistoricalCustomerImport(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-import:commit', (_event, rawBatchId: unknown) => {
    try {
      requireOwner('Commit Historical Customer Import')
      return { ok: true, data: commitHistoricalCustomerImport(getDatabase(), Number(rawBatchId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-list', (_event, rawFilter: unknown) => {
    try {
      const filter = SalesInvoiceFilterSchema.parse(rawFilter ?? {})
      return { ok: true, data: listSalesInvoices(getDatabase(), filter) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-get', (_event, rawId: unknown) => {
    try {
      return { ok: true, data: getSalesInvoiceById(getDatabase(), Number(rawId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-save-draft', (_event, rawInput: unknown) => {
    try {
      const input = SaveSalesDraftInputSchema.parse(rawInput ?? {})
      return { ok: true, data: saveSalesInvoiceDraft(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-approve', (_event, rawId: unknown) => {
    try {
      requireOwner('Approve Sales Invoice')
      return { ok: true, data: approveSalesInvoice(getDatabase(), Number(rawId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-reject-draft', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reject Draft Sales Invoice')
      const input = RejectDraftInputSchema.parse(rawInput ?? {})
      return { ok: true, data: rejectSalesInvoiceDraft(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-revise-rejected', (_event, rawId: unknown) => {
    try {
      return { ok: true, data: reviseRejectedInvoiceDraft(getDatabase(), Number(rawId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-cancel-draft', (_event, rawInput: unknown) => {
    try {
      const input = CancelDraftInputSchema.parse(rawInput ?? {})
      return { ok: true, data: cancelSalesInvoiceDraft(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Sales Invoice')
      const input = ReverseInvoiceInputSchema.parse(rawInput ?? {})
      return { ok: true, data: reverseSalesInvoice(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('sales:invoice-export-pdf', async (_event, rawId: unknown) => {
    try {
      requirePermission('sales.invoice.view', 'Export Sales Invoice PDF')
      const inv = getSalesInvoiceById(getDatabase(), Number(rawId))
      const printSettings = getPrintSettings(dataDirectory)
      const logoUri = printSettings.showLogo ? loadBrandLogoDataUri(dataDirectory) : null
      return { ok: true, data: await exportSalesInvoicePdf(mainWindow, inv, printSettings, logoUri) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 11 — Customer Payments & Receipts
  ipcMain.handle('customer-receipt:list', (_event, rawCustomerId: unknown) => {
    try {
      const cid = rawCustomerId ? Number(rawCustomerId) : undefined
      return { ok: true, data: listCustomerReceipts(getDatabase(), cid) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-receipt:outstandings', (_event, rawCustomerId: unknown) => {
    try {
      return { ok: true, data: listCustomerInvoiceOutstandings(getDatabase(), Number(rawCustomerId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-receipt:create-draft', (_event, rawInput: unknown) => {
    try {
      const input = CreateReceiptDraftInputSchema.parse(rawInput ?? {})
      return { ok: true, data: createCustomerReceiptDraft(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-receipt:approve', (_event, rawId: unknown) => {
    try {
      requireOwner('Approve Customer Receipt')
      return { ok: true, data: approveCustomerReceipt(getDatabase(), Number(rawId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-receipt:cheque-transition', (_event, rawInput: unknown) => {
    try {
      requireOwner('Manage Customer Cheque')
      const input = TransitionChequeInputSchema.parse(rawInput ?? {})
      return { ok: true, data: transitionCustomerCheque(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-receipt:reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Customer Receipt')
      const input = ReverseReceiptInputSchema.parse(rawInput ?? {})
      return { ok: true, data: reverseCustomerReceipt(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-receipt:allocate-advance', (_event, rawInput: unknown) => {
    try {
      requireOwner('Allocate Customer Advance')
      const input = AllocateAdvanceInputSchema.parse(rawInput ?? {})
      return { ok: true, data: allocateCustomerAdvance(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 12 — Cash & Bank Management IPC handlers
  ipcMain.handle('cash-bank:accounts-list', () => {
    try {
      requirePermission('cash_bank.view', 'List Financial Accounts')
      return { ok: true, data: listFinancialAccounts(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:account-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Financial Account')
      const input = CreateFinancialAccountInputSchema.parse(rawInput ?? {})
      return { ok: true, data: createFinancialAccount(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:account-update', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Financial Account')
      const input = UpdateFinancialAccountInputSchema.parse(rawInput ?? {})
      return { ok: true, data: updateFinancialAccount(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:opening-post', (_event, rawInput: unknown) => {
    try {
      requireOwner('Post Account Opening Balance')
      const input = PostAccountOpeningBalanceInputSchema.parse(rawInput ?? {})
      return { ok: true, data: postAccountOpeningBalance(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:expense-categories-list', () => {
    try {
      requirePermission('cash_bank.view', 'List Expense Categories')
      return { ok: true, data: listExpenseCategories(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:expense-category-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Expense Category')
      const input = CreateExpenseCategoryInputSchema.parse(rawInput ?? {})
      return { ok: true, data: createExpenseCategory(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:vouchers-list', (_event, accountId?: number) => {
    try {
      requirePermission('cash_bank.view', 'List Financial Vouchers')
      return { ok: true, data: listFinancialVouchers(getDatabase(), accountId) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:voucher-create', (_event, rawInput: unknown) => {
    try {
      requirePermission('cash_bank.voucher.draft', 'Create Financial Voucher')
      const input = CreateVoucherInputSchema.parse(rawInput ?? {})
      return { ok: true, data: createFinancialVoucher(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:voucher-approve', (_event, voucherId: number) => {
    try {
      requireOwner('Approve Financial Voucher')
      return { ok: true, data: approveFinancialVoucher(getDatabase(), Number(voucherId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:voucher-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Financial Voucher')
      const input = ReverseFinancialItemInputSchema.parse(rawInput ?? {})
      return { ok: true, data: reverseFinancialVoucher(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:transfers-list', () => {
    try {
      requirePermission('cash_bank.view', 'List Account Transfers')
      return { ok: true, data: listFinancialTransfers(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:transfer-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Account Transfer')
      const input = CreateTransferInputSchema.parse(rawInput ?? {})
      return { ok: true, data: createFinancialTransfer(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:transfer-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Account Transfer')
      const input = ReverseFinancialItemInputSchema.parse(rawInput ?? {})
      return { ok: true, data: reverseFinancialTransfer(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:external-candidates', () => {
    try {
      requirePermission('cash_bank.view', 'List Linkable Payments')
      return { ok: true, data: listExternalLinkCandidates(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:external-link', (_event, rawInput: unknown) => {
    try {
      requireOwner('Link Payment to Account')
      const input = LinkExternalPaymentInputSchema.parse(rawInput ?? {})
      return { ok: true, data: linkExternalPaymentToAccount(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:statement', (_event, rawFilter: unknown) => {
    try {
      requirePermission('cash_bank.view', 'View Account Statement')
      const filter = AccountStatementFilterSchema.parse(rawFilter ?? {})
      return { ok: true, data: getAccountStatement(getDatabase(), filter) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:cheques-list', () => {
    try {
      requirePermission('cash_bank.view', 'List Unified Cheques')
      return { ok: true, data: listUnifiedCheques(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:daily-closings-list', () => {
    try {
      requirePermission('cash_bank.view', 'List Daily Cash Closings')
      return { ok: true, data: listDailyCashClosings(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:daily-closing-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Perform Daily Cash Closing')
      const input = DailyCashClosingInputSchema.parse(rawInput ?? {})
      return { ok: true, data: performDailyCashClosing(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:bank-reconciliations-list', () => {
    try {
      requirePermission('cash_bank.view', 'List Bank Reconciliations')
      return { ok: true, data: listBankReconciliations(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:bank-reconciliation-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Perform Bank Reconciliation')
      const input = CreateBankReconciliationInputSchema.parse(rawInput ?? {})
      return { ok: true, data: performBankReconciliation(getDatabase(), input) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('cash-bank:reconcile', () => {
    try {
      requireOwner('Reconcile Cash & Bank')
      return { ok: true, data: reconcileCashBank(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 13 — Raw Material Management IPC handlers
  ipcMain.handle('raw-material:categories-list', () => {
    try {
      requirePermission('raw_material.view', 'List Material Categories')
      return { ok: true, data: listMaterialCategories(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:category-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Material Category')
      return {
        ok: true,
        data: createMaterialCategory(getDatabase(), CreateMaterialCategoryInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:list', () => {
    try {
      requirePermission('raw_material.view', 'List Raw Materials')
      return { ok: true, data: listRawMaterials(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Raw Material')
      return {
        ok: true,
        data: createRawMaterial(getDatabase(), CreateMaterialInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:suppliers-list', () => {
    try {
      requirePermission('raw_material.view', 'List Material Suppliers')
      return { ok: true, data: listMaterialSuppliers(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:supplier-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Material Supplier')
      return {
        ok: true,
        data: createMaterialSupplier(getDatabase(), CreateMaterialSupplierInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:purchase-receive', (_event, rawInput: unknown) => {
    try {
      requireOwner('Receive Raw Material Purchase')
      return {
        ok: true,
        data: receiveMaterialPurchase(getDatabase(), ReceiveMaterialPurchaseInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:issues-list', () => {
    try {
      requirePermission('raw_material.view', 'List Material Factory Issues')
      return { ok: true, data: listMaterialFactoryIssues(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:issue-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Issue Raw Material to Factory')
      return {
        ok: true,
        data: issueMaterialToFactory(getDatabase(), IssueMaterialToFactoryInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:issue-reconcile', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reconcile Material Issue')
      return {
        ok: true,
        data: reconcileMaterialIssue(getDatabase(), ReturnOrConsumeMaterialInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:adjustment-post', (_event, rawInput: unknown) => {
    try {
      requireOwner('Post Raw Material Adjustment')
      return {
        ok: true,
        data: postMaterialAdjustment(getDatabase(), MaterialAdjustmentInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:ledger-list', () => {
    try {
      requirePermission('raw_material.view', 'List Material Ledger')
      return { ok: true, data: listMaterialLedger(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:factory-statement', (_event, factoryId?: number) => {
    try {
      requirePermission('raw_material.view', 'Factory Material Statement')
      return { ok: true, data: getFactoryMaterialStatement(getDatabase(), factoryId) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('raw-material:valuation-summary', () => {
    try {
      requirePermission('raw_material.view', 'Raw Material Valuation Summary')
      return { ok: true, data: getMaterialValuationSummary(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 14 — Production & Factory Material Accounting IPC handlers
  ipcMain.handle('production:orders-list', () => {
    try {
      requirePermission('production.view', 'List Production Orders')
      return { ok: true, data: listProductionOrders(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('production:order-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Production Order')
      return {
        ok: true,
        data: createProductionOrder(getDatabase(), CreateProductionOrderInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('production:material-link', (_event, rawInput: unknown) => {
    try {
      requireOwner('Link Material Issue to Order')
      return {
        ok: true,
        data: linkMaterialIssueToOrder(getDatabase(), LinkProductionIssueInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('production:receive-goods', (_event, rawInput: unknown) => {
    try {
      requireOwner('Receive Production Finished Goods')
      return {
        ok: true,
        data: receiveFinishedGoods(getDatabase(), ReceiveFinishedGoodsInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('production:record-cost', (_event, rawInput: unknown) => {
    try {
      requireOwner('Record Production Cost')
      return {
        ok: true,
        data: recordProductionCost(getDatabase(), RecordProductionCostInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('production:report', () => {
    try {
      requirePermission('production.view', 'Get Production Report')
      return { ok: true, data: getProductionReport(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 15 — Customer Claims, Returns & Factory Recovery IPC handlers
  ipcMain.handle('customer-claim:list', () => {
    try {
      requirePermission('customer_claim.view', 'List Customer Claims')
      return { ok: true, data: listCustomerClaims(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:create', (_event, rawInput: unknown) => {
    try {
      requirePermission('customer_claim.create', 'Register Customer Claim')
      return {
        ok: true,
        data: createCustomerClaim(getDatabase(), CreateCustomerClaimInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:confirm-factory', (_event, rawInput: unknown) => {
    try {
      requireOwner('Confirm Claim Item Factory')
      return {
        ok: true,
        data: confirmClaimItemFactory(
          getDatabase(),
          ConfirmClaimItemFactoryInputSchema.parse(rawInput ?? {})
        )
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:set-routing', (_event, rawInput: unknown) => {
    try {
      requireOwner('Set Claim Item Routing')
      return {
        ok: true,
        data: setClaimItemRouting(getDatabase(), SetClaimItemRoutingInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:approve', (_event, claimId: number) => {
    try {
      requireOwner('Approve Customer Claim')
      return { ok: true, data: approveCustomerClaim(getDatabase(), Number(claimId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:reject', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reject Customer Claim')
      return {
        ok: true,
        data: rejectCustomerClaim(getDatabase(), RejectCustomerClaimInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:dispatch-return', (_event, rawInput: unknown) => {
    try {
      requireOwner('Dispatch Factory Return')
      return {
        ok: true,
        data: dispatchFactoryReturn(
          getDatabase(),
          DispatchFactoryReturnInputSchema.parse(rawInput ?? {})
        )
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:acknowledge-return', (_event, rawInput: unknown) => {
    try {
      requireOwner('Acknowledge Factory Return')
      return {
        ok: true,
        data: acknowledgeFactoryReturn(
          getDatabase(),
          AcknowledgeFactoryReturnInputSchema.parse(rawInput ?? {})
        )
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('customer-claim:recovery-report', () => {
    try {
      requirePermission('customer_claim.view', 'Get Factory Recovery Report')
      return { ok: true, data: getFactoryRecoveryReport(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 16 — Repair Management IPC handlers
  ipcMain.handle('repair:list', () => {
    try {
      requirePermission('repair.view', 'List Repair Cases')
      return { ok: true, data: listRepairCases(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('repair:create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Repair Case')
      return {
        ok: true,
        data: createRepairCase(getDatabase(), CreateRepairCaseInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('repair:transition', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Repair Status')
      return {
        ok: true,
        data: transitionRepairStatus(
          getDatabase(),
          TransitionRepairStatusInputSchema.parse(rawInput ?? {})
        )
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('repair:approve-cost', (_event, rawInput: unknown) => {
    try {
      requireOwner('Approve Repair Cost')
      return {
        ok: true,
        data: approveRepairCostDeduction(
          getDatabase(),
          ApproveRepairCostInputSchema.parse(rawInput ?? {})
        )
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('repair:factory-report', () => {
    try {
      requirePermission('repair.view', 'Get Repair Factory Report')
      return { ok: true, data: getRepairFactoryReport(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 17 — Clearance Management IPC handlers
  ipcMain.handle('clearance:list', () => {
    try {
      requirePermission('clearance.view', 'List Clearance Records')
      return { ok: true, data: listClearanceRecords(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('clearance:create-draft', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Clearance Draft')
      return {
        ok: true,
        data: createClearanceDraft(getDatabase(), CreateClearanceDraftInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('clearance:approve', (_event, clearanceId: number) => {
    try {
      requireOwner('Approve Clearance Sale')
      return { ok: true, data: approveClearanceRecord(getDatabase(), Number(clearanceId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('clearance:reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Clearance Sale')
      return {
        ok: true,
        data: reverseClearanceRecord(getDatabase(), ReverseClearanceInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('clearance:report-summary', () => {
    try {
      requirePermission('clearance.view', 'Get Clearance Report Summary')
      return { ok: true, data: getClearanceReportSummary(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 18 — Delivery Management IPC handlers
  ipcMain.handle('delivery:persons-list', () => {
    try {
      requirePermission('delivery.view', 'List Delivery Persons')
      return { ok: true, data: listDeliveryPersons(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('delivery:person-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Delivery Person')
      return {
        ok: true,
        data: createDeliveryPerson(getDatabase(), CreateDeliveryPersonInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('delivery:person-set-active', (_event, id: number, isActive: boolean) => {
    try {
      requireOwner('Toggle Delivery Person Status')
      return { ok: true, data: setDeliveryPersonActive(getDatabase(), Number(id), Boolean(isActive)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('delivery:jobs-list', () => {
    try {
      requirePermission('delivery.view', 'List Delivery Jobs')
      return { ok: true, data: listDeliveryJobs(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('delivery:job-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Delivery Job')
      return {
        ok: true,
        data: createDeliveryJob(getDatabase(), CreateDeliveryJobInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('delivery:job-assign', (_event, rawInput: unknown) => {
    try {
      requireOwner('Assign Delivery Person')
      return {
        ok: true,
        data: assignDeliveryPerson(getDatabase(), AssignDeliveryPersonInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('delivery:job-transition', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Delivery Status')
      return {
        ok: true,
        data: transitionDeliveryStatus(
          getDatabase(),
          TransitionDeliveryStatusInputSchema.parse(rawInput ?? {})
        )
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('delivery:person-report', () => {
    try {
      requirePermission('delivery.view', 'Get Delivery Person Report')
      return { ok: true, data: getDeliveryPersonReport(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 19 — Unified Reports & Business Analytics (Owner-only financial visibility)
  ipcMain.handle('reports:executive', (_event, rawRange: unknown) => {
    try {
      requireOwner('View Executive ERP Reports')
      return {
        ok: true,
        data: getErpExecutiveAnalytics(getDatabase(), ReportDateRangeSchema.parse(rawRange ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 30.1 — Print Setup & Printing Management
  ipcMain.handle('print:get-settings', () => {
    try {
      requireAuthenticated('View Print Setup Settings')
      return { ok: true, data: getPrintSettings(dataDirectory) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('print:save-settings', (_event, rawInput: unknown) => {
    try {
      requireOwner('Save Print Setup Settings')
      return {
        ok: true,
        data: savePrintSettings(dataDirectory, getDatabase(), PrintSettingsInputSchema.parse(rawInput ?? {}))
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('print:reset-settings', () => {
    try {
      requireOwner('Reset Print Setup Settings')
      return { ok: true, data: resetPrintSettings(dataDirectory, getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('print:list-printers', async () => {
    try {
      requireOwner('List Installed Printers')
      return { ok: true, data: await listSystemPrinters(mainWindow) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('print:preview-html', (_event, rawOverride?: unknown) => {
    try {
      requireOwner('Preview Print Setup')
      const base = getPrintSettings(dataDirectory)
      const settings = rawOverride
        ? { ...base, ...PrintSettingsInputSchema.parse(rawOverride) }
        : base
      const logoUri = settings.showLogo ? loadBrandLogoDataUri(dataDirectory) : null
      return { ok: true, data: buildSamplePreviewHtml(settings, logoUri) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('print:test-print', async (_event, rawSilent?: unknown) => {
    try {
      requireOwner('Print Test Page')
      const settings = getPrintSettings(dataDirectory)
      const logoUri = settings.showLogo ? loadBrandLogoDataUri(dataDirectory) : null
      const html = buildSamplePreviewHtml(settings, logoUri)
      const result = await printHtmlDocument(html, settings, { silent: Boolean(rawSilent) })
      return { ok: result.printed, data: result, error: result.error }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('print:document-pdf', async (_event, rawDoc: unknown) => {
    try {
      requireAuthenticated('Export Document PDF')
      const doc = GenericPrintDocumentSchema.parse(rawDoc ?? {})
      const settings = getPrintSettings(dataDirectory)
      return { ok: true, data: await exportGenericDocumentPdf(mainWindow, doc, settings, dataDirectory) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('print:document-print', async (_event, rawDoc: unknown, rawSilent?: unknown) => {
    try {
      requireAuthenticated('Print Document')
      const doc = GenericPrintDocumentSchema.parse(rawDoc ?? {})
      const settings = getPrintSettings(dataDirectory)
      const logoUri = settings.showLogo ? loadBrandLogoDataUri(dataDirectory) : null
      const html = buildErpDocumentHtml(doc, settings, logoUri)
      const result = await printHtmlDocument(html, settings, { silent: Boolean(rawSilent) })
      return { ok: result.printed, data: result, error: result.error }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 29.1 — Staff & Payroll (STRICTLY Owner-only, non-delegable)
  ipcMain.handle('staff:settings-get', () => {
    try {
      requireOwner('View Staff & Payroll Settings')
      return { ok: true, data: getStaffPayrollSettings(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:settings-update', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Staff & Payroll Settings')
      return { ok: true, data: updateStaffPayrollSettings(getDatabase(), UpdateStaffPayrollSettingsSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:policy-get', () => {
    try {
      requireOwner('View Payroll Policy')
      return { ok: true, data: getPayrollPolicy(dataDirectory) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:policy-update', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Payroll Policy')
      return { ok: true, data: savePayrollPolicy(dataDirectory, getDatabase(), PayrollPolicySchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:employees-list', () => {
    try {
      requireOwner('List Employees')
      return { ok: true, data: listEmployees(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:employee-create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Employee')
      return { ok: true, data: createEmployee(getDatabase(), CreateEmployeeInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:employee-update', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Employee')
      return { ok: true, data: updateEmployee(getDatabase(), UpdateEmployeeInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:employee-status', (_event, rawInput: unknown) => {
    try {
      requireOwner('Change Employee Status')
      return { ok: true, data: setEmployeeStatus(getDatabase(), SetEmployeeStatusInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:salary-change', (_event, rawInput: unknown) => {
    try {
      requireOwner('Change Employee Salary')
      return { ok: true, data: changeEmployeeSalary(getDatabase(), ChangeEmployeeSalaryInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:salary-history', (_event, rawEmpId: unknown) => {
    try {
      requireOwner('View Employee Salary History')
      return { ok: true, data: listEmployeeSalaryHistory(getDatabase(), Number(rawEmpId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('attendance:record', (_event, rawInput: unknown) => {
    try {
      requireOwner('Record Employee Attendance')
      return { ok: true, data: recordAttendance(getDatabase(), RecordAttendanceInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('attendance:update', (_event, rawInput: unknown) => {
    try {
      requireOwner('Correct Employee Attendance')
      return { ok: true, data: updateAttendance(getDatabase(), UpdateAttendanceInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('attendance:list-by-date', (_event, rawDate: unknown) => {
    try {
      requireOwner('View Employee Attendance')
      return { ok: true, data: listAttendanceByDate(getDatabase(), String(rawDate ?? '')) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('attendance:monthly-summary', (_event, rawYear: unknown, rawMonth: unknown) => {
    try {
      requireOwner('View Monthly Attendance Summary')
      return { ok: true, data: getMonthlyAttendanceSummary(getDatabase(), Number(rawYear), Number(rawMonth)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('payroll:runs-list', () => {
    try {
      requireOwner('List Payroll Runs')
      return { ok: true, data: listPayrollRuns(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('payroll:draft-generate', (_event, rawInput: unknown) => {
    try {
      requireOwner('Generate Payroll Draft')
      const policy = getPayrollPolicy(dataDirectory)
      return {
        ok: true,
        data: generatePayrollDraft(getDatabase(), GeneratePayrollDraftInputSchema.parse(rawInput ?? {}), policy)
      }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('payroll:draft-adjust-line', (_event, rawInput: unknown) => {
    try {
      requireOwner('Adjust Payroll Draft Line')
      return { ok: true, data: adjustPayrollDraftLine(getDatabase(), AdjustPayrollDraftLineInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('payroll:approve', (_event, rawRunId: unknown) => {
    try {
      requireOwner('Approve Payroll Run')
      return { ok: true, data: approvePayrollRun(getDatabase(), Number(rawRunId)) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('payroll:reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Payroll Run')
      return { ok: true, data: reversePayrollRun(getDatabase(), ReversePayrollRunInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:payment-record', (_event, rawInput: unknown) => {
    try {
      requireOwner('Record Employee Payment')
      return { ok: true, data: recordEmployeePayment(getDatabase(), RecordEmployeePaymentInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:payment-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Employee Payment')
      return { ok: true, data: reverseEmployeePayment(getDatabase(), ReverseEmployeePaymentInputSchema.parse(rawInput ?? {})) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:payments-list', (_event, rawEmpId?: unknown) => {
    try {
      requireOwner('List Employee Payments')
      const empId = rawEmpId === undefined || rawEmpId === null ? undefined : Number(rawEmpId)
      return { ok: true, data: listEmployeePayments(getDatabase(), empId) }
    } catch (err) {
      return formatError(err)
    }
  })
  ipcMain.handle('staff:statement', (_event, rawEmpId: unknown) => {
    try {
      requireOwner('View Employee Statement')
      return { ok: true, data: getEmployeeStatement(getDatabase(), Number(rawEmpId)) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 04 — Products & Design Catalog IPC handlers (strictly validated)
  ipcMain.handle('catalog:stats', () => {
    try {
      requirePermission('catalog.view', 'View Catalog Stats')
      return { ok: true, data: getCatalogStats(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:list', (_event, rawFilter: unknown) => {
    try {
      requirePermission('catalog.view', 'List Product Designs')
      const filter = CatalogFilterSchema.parse(rawFilter ?? {})
      const designs = listDesigns(getDatabase(), filter, dataDirectory)
      return { ok: true, data: designs }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:get', (_event, rawId: unknown) => {
    try {
      requirePermission('catalog.view', 'View Product Design')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) {
        return { ok: false, error: 'Invalid design ID.' }
      }
      const design = getDesignById(getDatabase(), id, dataDirectory)
      if (!design) return { ok: false, error: 'Design not found.' }
      return { ok: true, data: design }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:colors', () => {
    try {
      requirePermission('catalog.view', 'List Design Colors')
      return { ok: true, data: listDistinctColors(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:create', (_event, rawInput: unknown) => {
    try {
      requirePermission('catalog.create', 'Create Product Design')
      const input = SaveDesignInputSchema.parse(rawInput)
      const created = createDesign(getDatabase(), input, dataDirectory)
      return { ok: true, data: created }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:update', (_event, rawId: unknown, rawInput: unknown) => {
    try {
      requirePermission('catalog.edit', 'Update Product Design')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) {
        return { ok: false, error: 'Invalid design ID.' }
      }
      const input = SaveDesignInputSchema.parse(rawInput)
      const updated = updateDesign(getDatabase(), id, input, dataDirectory)
      return { ok: true, data: updated }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:set-status', (_event, rawId: unknown, rawStatus: unknown) => {
    try {
      requireOwner('Change Product Design Status')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) {
        return { ok: false, error: 'Invalid design ID.' }
      }
      const status = DesignStatusSchema.parse(rawStatus)
      const updated = setDesignStatus(getDatabase(), id, status, dataDirectory)
      return { ok: true, data: updated }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:pick-image', async () => {
    try {
      requireAnyPermission(['catalog.create', 'catalog.edit'], 'Pick Product Image')
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, {
            title: 'Select Product Image',
            properties: ['openFile'],
            filters: [
              {
                name: 'Product Images',
                extensions: ALLOWED_IMAGE_EXTENSIONS.map((e) => e.slice(1))
              }
            ]
          })
        : await dialog.showOpenDialog({
            title: 'Select Product Image',
            properties: ['openFile'],
            filters: [
              {
                name: 'Product Images',
                extensions: ALLOWED_IMAGE_EXTENSIONS.map((e) => e.slice(1))
              }
            ]
          })

      if (result.canceled || result.filePaths.length === 0) {
        return { ok: true, data: null }
      }

      const imported = importProductImage(result.filePaths[0], dataDirectory)
      return { ok: true, data: imported }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 05 — Stock & Inventory IPC handlers (trusted main-process auth + Zod validation)
  // Note: temporary `stock:session-user` removed in Subphase 9.2; replaced by `auth:me`.

  ipcMain.handle('stock:locations', () => {
    try {
      requirePermission('stock.view', 'List Stock Locations')
      return { ok: true, data: listLocations(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:overview', (_event, rawFilter: unknown) => {
    try {
      requirePermission('stock.view', 'View Stock Overview')
      return { ok: true, data: getStockOverview(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:matrix', (_event, rawFilter: unknown) => {
    try {
      requirePermission('stock.view', 'View Size Matrix')
      return { ok: true, data: getStockMatrix(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:ledger', (_event, rawFilter: unknown) => {
    try {
      requirePermission('stock.ledger.view', 'View Stock Ledger')
      return { ok: true, data: listStockLedger(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:opening-post', (_event, rawInput: unknown) => {
    try {
      requireOwner('Opening Stock Entry')
      const result = postOpeningStock(getDatabase(), rawInput as never)
      return { ok: true, data: result }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:adjustment-post', (_event, rawInput: unknown) => {
    try {
      requireOwner('Stock Adjustment')
      const result = postStockAdjustment(getDatabase(), rawInput as never)
      return { ok: true, data: result }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:transfer-post', (_event, rawInput: unknown) => {
    try {
      requireOwner('Shop/Warehouse Transfer')
      const result = postStockTransfer(getDatabase(), rawInput as never)
      return { ok: true, data: result }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:reconcile', () => {
    try {
      requireOwner('Reconcile Stock Balances')
      return { ok: true, data: reconcileStockBalances(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 06 — Factory Master, Purchases & Inward Batches IPC handlers
  ipcMain.handle('factory:list', (_event, rawSearch: unknown, rawStatus: unknown) => {
    try {
      requirePermission('factory.view', 'List Factories')
      const search = typeof rawSearch === 'string' ? rawSearch : ''
      const status =
        rawStatus === 'active' || rawStatus === 'inactive' ? rawStatus : 'all'
      return { ok: true, data: listFactories(getDatabase(), search, status) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory:create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Factory')
      return { ok: true, data: createFactory(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory:update', (_event, rawId: unknown, rawInput: unknown) => {
    try {
      requireOwner('Update Factory')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid factory ID.' }
      return { ok: true, data: updateFactory(getDatabase(), id, rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory:set-status', (_event, rawId: unknown, rawStatus: unknown) => {
    try {
      requireOwner('Change Factory Status')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid factory ID.' }
      if (rawStatus !== 'active' && rawStatus !== 'inactive') {
        return { ok: false, error: 'Invalid factory status.' }
      }
      return { ok: true, data: setFactoryStatus(getDatabase(), id, rawStatus) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:list', (_event, rawFilter: unknown) => {
    try {
      requirePermission('purchase.view', 'List Purchases')
      return { ok: true, data: listPurchases(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:get', (_event, rawId: unknown) => {
    try {
      requirePermission('purchase.view', 'View Purchase')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid purchase ID.' }
      const p = getPurchaseById(getDatabase(), id)
      return p ? { ok: true, data: p } : { ok: false, error: 'Purchase not found.' }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:create-draft', (_event, rawInput: unknown) => {
    try {
      requirePermission('purchase.draft.create', 'Create Purchase Draft')
      return { ok: true, data: createPurchaseDraft(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:update-draft', (_event, rawId: unknown, rawInput: unknown) => {
    try {
      requirePermission('purchase.draft.edit', 'Edit Purchase Draft')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid purchase ID.' }
      return { ok: true, data: updatePurchaseDraft(getDatabase(), id, rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:confirm', (_event, rawId: unknown) => {
    try {
      requireOwner('Confirm Purchase')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid purchase ID.' }
      return { ok: true, data: confirmPurchase(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:receive-inward', (_event, rawInput: unknown) => {
    try {
      requireOwner('Confirm Goods Inward')
      return { ok: true, data: receiveInwardBatch(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:list-batches', () => {
    try {
      requirePermission('purchase.view', 'List Inward Batches')
      return { ok: true, data: listAllInwardBatches(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Special Owner-Authorized Damaged / Wasted Stock Exception IPC handlers
  ipcMain.handle('damaged:list', () => {
    try {
      requirePermission('damaged.view', 'List Damaged Stock Exceptions')
      return { ok: true, data: listDamagedExceptions(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('damaged:create', (_event, rawInput: unknown) => {
    try {
      requireOwner('Damaged / Wasted Stock Exception')
      return { ok: true, data: createDamagedException(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('damaged:reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Damaged / Wasted Stock Exception')
      return { ok: true, data: reverseDamagedException(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 08 — Unified Factory Ledger IPC handlers (ALL 29 strictly Owner-only)
  ipcMain.handle('factory-ledger:summary', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Balance Summary')
      const factoryId = Number(rawFactoryId)
      if (!Number.isInteger(factoryId) || factoryId <= 0) {
        return { ok: false, error: 'Invalid factory ID.' }
      }
      return { ok: true, data: getFactoryBalanceSummary(getDatabase(), factoryId) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:statement', (_event, rawFilter: unknown) => {
    try {
      requireOwner('View Factory Ledger Statement')
      return { ok: true, data: getFactoryStatement(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:purchase-outstandings', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Purchase Outstandings')
      const factoryId = Number(rawFactoryId)
      if (!Number.isInteger(factoryId) || factoryId <= 0) return { ok: false, error: 'Invalid factory ID.' }
      return { ok: true, data: listPurchaseOutstandings(getDatabase(), factoryId) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:advance-sources', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Advance Sources')
      const factoryId = Number(rawFactoryId)
      if (!Number.isInteger(factoryId) || factoryId <= 0) return { ok: false, error: 'Invalid factory ID.' }
      return { ok: true, data: listAdvanceSources(getDatabase(), factoryId) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:opening-list', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Opening Balances')
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listOpeningBalances(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:opening-set', (_event, rawInput: unknown) => {
    try {
      requireOwner('Set Factory Opening Balance')
      return { ok: true, data: setOpeningBalance(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:opening-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Opening Balance')
      return { ok: true, data: reverseOpeningBalance(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payments-list', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Payments')
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listPayments(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-create-draft', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Factory Payment Draft')
      return { ok: true, data: createPaymentDraft(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-create-split', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Split Factory Payment Draft')
      return { ok: true, data: createSplitPaymentDraft(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-cancel-draft', (_event, rawId: unknown) => {
    try {
      requireOwner('Cancel Draft Factory Payment')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid payment ID.' }
      return { ok: true, data: cancelDraftPayment(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-approve', (_event, rawId: unknown) => {
    try {
      requireOwner('Approve & Post Factory Payment')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid payment ID.' }
      return { ok: true, data: approveAndPostPayment(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Factory Payment')
      return { ok: true, data: reversePayment(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:cheques-list', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Cheques')
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listCheques(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:cheque-issue', (_event, rawInput: unknown) => {
    try {
      requireOwner('Issue Factory Cheque')
      return { ok: true, data: issueCheque(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:cheque-transition', (_event, rawInput: unknown) => {
    try {
      requireOwner('Update Cheque Status')
      return { ok: true, data: transitionCheque(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:adjustments-list', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Advance Adjustments')
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listAdvanceAdjustments(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:adjustment-post', (_event, rawInput: unknown) => {
    try {
      requireOwner('Post Advance Adjustment')
      return { ok: true, data: postAdvanceAdjustment(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:adjustment-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Advance Adjustment')
      return { ok: true, data: reverseAdvanceAdjustment(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deductions-list', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Deductions')
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listDeductions(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-create-draft', (_event, rawInput: unknown) => {
    try {
      requireOwner('Create Factory Deduction Draft')
      return { ok: true, data: createDeductionDraft(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-cancel-draft', (_event, rawId: unknown) => {
    try {
      requireOwner('Cancel Draft Factory Deduction')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid deduction ID.' }
      return { ok: true, data: cancelDraftDeduction(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-approve', (_event, rawId: unknown) => {
    try {
      requireOwner('Approve & Post Factory Deduction')
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid deduction ID.' }
      return { ok: true, data: approveAndPostDeduction(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Factory Deduction')
      return { ok: true, data: reverseDeduction(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:inward-links', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('View Factory Inward Ledger Links')
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listInwardLedgerLinks(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:inward-reverse', (_event, rawInput: unknown) => {
    try {
      requireOwner('Reverse Inward Batch')
      return { ok: true, data: reverseInwardBatch(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:reconcile', (_event, rawFactoryId: unknown) => {
    try {
      requireOwner('Reconcile Factory Ledger')
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: reconcileFactoryLedger(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:export-pdf', async (_event, rawFilter: unknown) => {
    try {
      requireOwner('Export Factory Ledger PDF')
      const statement = getFactoryStatement(
        getDatabase(),
        (rawFilter ?? {}) as Record<string, unknown>
      )
      const printSettings = getPrintSettings(dataDirectory)
      const logoUri = printSettings.showLogo ? loadBrandLogoDataUri(dataDirectory) : null
      return { ok: true, data: await exportFactoryStatementPdf(mainWindow, statement, printSettings, logoUri) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:print', async (_event, rawFilter: unknown) => {
    try {
      requireOwner('Print Factory Ledger Statement')
      const statement = getFactoryStatement(
        getDatabase(),
        (rawFilter ?? {}) as Record<string, unknown>
      )
      const printSettings = getPrintSettings(dataDirectory)
      const logoUri = printSettings.showLogo ? loadBrandLogoDataUri(dataDirectory) : null
      await printFactoryStatement(statement, printSettings, logoUri)
      return { ok: true, data: true }
    } catch (err) {
      return formatError(err)
    }
  })
}

const productionUserDataDir = app.getPath('userData')
const productionDocumentsDir = app.getPath('documents')
const isolationConfig = resolveIsolationConfig({
  productionUserDataDir,
  productionDocumentsDir,
  argv: process.argv,
  env: process.env
})

// Redirect Electron userData BEFORE single-instance lock, DB init, or migrations
if (isolationConfig.isTestMode) {
  app.setPath('userData', isolationConfig.userDataDir)
  console.info(
    `[AF Shoes ERP] ISOLATED TEST MODE (${isolationConfig.source}) | userData=${isolationConfig.userDataDir} | db=${isolationConfig.databasePath} | backupsRoot=${isolationConfig.documentsBackupRoot}`
  )
} else {
  console.info(
    `[AF Shoes ERP] PRODUCTION MODE | userData=${isolationConfig.userDataDir} | db=${isolationConfig.databasePath}`
  )
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.afshoes.erp')
    dataDirectory = isolationConfig.dataDir
    // Phase 09.5: Check & recover any interrupted restore journal BEFORE opening normal DB/UI
    const startupRecovery = detectAndRecoverInterruptedRestore(dataDirectory)
    if (startupRecovery.status !== 'clean' && startupRecovery.message) {
      console.warn('[Phase 09.5 Recovery]', startupRecovery.status, startupRecovery.message)
    }
    initDatabase(dataDirectory)
    attachSessionDatabase(
      () => getDatabase(),
      (reason) => {
        mainWindow?.webContents.send('auth:locked', reason)
      }
    )
    registerIpcHandlers()
    createMainWindow()

    // Non-blocking unencrypted daily startup backup (approved OQ-02)
    // In isolated test mode, writes strictly inside isolated documentsBackupRoot.
    if (startupRecovery.status !== 'recovery_required') {
      void runDailyStartupBackupIfNeeded(
        getDatabase(),
        dataDirectory,
        isolationConfig.documentsBackupRoot,
        app.getVersion()
      )
        .then(() => runRetentionCleanup(dataDirectory, isolationConfig.documentsBackupRoot))
        .catch(() => {
          // Non-fatal on startup; Owner can inspect in System Settings -> Backup & Restore
        })
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow()
      }
    })
  })
}

app.on('before-quit', () => {
  cleanupSessionTimers()
  invalidateSession('app_shutdown', null)
  closeDatabase()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
