import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { join } from 'path'
import { ZodError } from 'zod'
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
import { exportFactoryStatementPdf, printFactoryStatement } from './services/factoryLedgerPdf'
import { closeDatabase, getDatabase, initDatabase } from './database/db'
import { getCurrentSessionUser } from './services/authSession'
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

  // Prevent unauthorized popup windows and external navigation
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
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

  // Phase 04 — Products & Design Catalog IPC handlers (strictly validated)
  ipcMain.handle('catalog:stats', () => {
    try {
      return { ok: true, data: getCatalogStats(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:list', (_event, rawFilter: unknown) => {
    try {
      const filter = CatalogFilterSchema.parse(rawFilter ?? {})
      const designs = listDesigns(getDatabase(), filter, dataDirectory)
      return { ok: true, data: designs }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:get', (_event, rawId: unknown) => {
    try {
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
      return { ok: true, data: listDistinctColors(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:create', (_event, rawInput: unknown) => {
    try {
      const input = SaveDesignInputSchema.parse(rawInput)
      const created = createDesign(getDatabase(), input, dataDirectory)
      return { ok: true, data: created }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('catalog:update', (_event, rawId: unknown, rawInput: unknown) => {
    try {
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
  ipcMain.handle('stock:session-user', () => {
    return { ok: true, data: getCurrentSessionUser() }
  })

  ipcMain.handle('stock:locations', () => {
    try {
      return { ok: true, data: listLocations(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:overview', (_event, rawFilter: unknown) => {
    try {
      return { ok: true, data: getStockOverview(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:matrix', (_event, rawFilter: unknown) => {
    try {
      return { ok: true, data: getStockMatrix(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:ledger', (_event, rawFilter: unknown) => {
    try {
      return { ok: true, data: listStockLedger(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:opening-post', (_event, rawInput: unknown) => {
    try {
      const result = postOpeningStock(getDatabase(), rawInput as never)
      return { ok: true, data: result }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:adjustment-post', (_event, rawInput: unknown) => {
    try {
      const result = postStockAdjustment(getDatabase(), rawInput as never)
      return { ok: true, data: result }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:transfer-post', (_event, rawInput: unknown) => {
    try {
      const result = postStockTransfer(getDatabase(), rawInput as never)
      return { ok: true, data: result }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('stock:reconcile', () => {
    try {
      return { ok: true, data: reconcileStockBalances(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 06 — Factory Master, Purchases & Inward Batches IPC handlers
  ipcMain.handle('factory:list', (_event, rawSearch: unknown, rawStatus: unknown) => {
    try {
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
      return { ok: true, data: createFactory(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory:update', (_event, rawId: unknown, rawInput: unknown) => {
    try {
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid factory ID.' }
      return { ok: true, data: updateFactory(getDatabase(), id, rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory:set-status', (_event, rawId: unknown, rawStatus: unknown) => {
    try {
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
      return { ok: true, data: listPurchases(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:get', (_event, rawId: unknown) => {
    try {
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
      return { ok: true, data: createPurchaseDraft(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:update-draft', (_event, rawId: unknown, rawInput: unknown) => {
    try {
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid purchase ID.' }
      return { ok: true, data: updatePurchaseDraft(getDatabase(), id, rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:confirm', (_event, rawId: unknown) => {
    try {
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid purchase ID.' }
      return { ok: true, data: confirmPurchase(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:receive-inward', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: receiveInwardBatch(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('purchase:list-batches', () => {
    try {
      return { ok: true, data: listAllInwardBatches(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Special Owner-Authorized Damaged / Wasted Stock Exception IPC handlers
  ipcMain.handle('damaged:list', () => {
    try {
      return { ok: true, data: listDamagedExceptions(getDatabase()) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('damaged:create', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: createDamagedException(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('damaged:reverse', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: reverseDamagedException(getDatabase(), rawInput as never) }
    } catch (err) {
      return formatError(err)
    }
  })

  // Phase 08 — Unified Factory Ledger IPC handlers
  ipcMain.handle('factory-ledger:summary', (_event, rawFactoryId: unknown) => {
    try {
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
      return { ok: true, data: getFactoryStatement(getDatabase(), (rawFilter ?? {}) as Record<string, unknown>) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:purchase-outstandings', (_event, rawFactoryId: unknown) => {
    try {
      const factoryId = Number(rawFactoryId)
      if (!Number.isInteger(factoryId) || factoryId <= 0) return { ok: false, error: 'Invalid factory ID.' }
      return { ok: true, data: listPurchaseOutstandings(getDatabase(), factoryId) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:advance-sources', (_event, rawFactoryId: unknown) => {
    try {
      const factoryId = Number(rawFactoryId)
      if (!Number.isInteger(factoryId) || factoryId <= 0) return { ok: false, error: 'Invalid factory ID.' }
      return { ok: true, data: listAdvanceSources(getDatabase(), factoryId) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:opening-list', (_event, rawFactoryId: unknown) => {
    try {
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listOpeningBalances(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:opening-set', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: setOpeningBalance(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:opening-reverse', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: reverseOpeningBalance(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payments-list', (_event, rawFactoryId: unknown) => {
    try {
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listPayments(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-create-draft', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: createPaymentDraft(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-create-split', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: createSplitPaymentDraft(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-cancel-draft', (_event, rawId: unknown) => {
    try {
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid payment ID.' }
      return { ok: true, data: cancelDraftPayment(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-approve', (_event, rawId: unknown) => {
    try {
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid payment ID.' }
      return { ok: true, data: approveAndPostPayment(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:payment-reverse', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: reversePayment(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:cheques-list', (_event, rawFactoryId: unknown) => {
    try {
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listCheques(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:cheque-issue', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: issueCheque(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:cheque-transition', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: transitionCheque(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:adjustments-list', (_event, rawFactoryId: unknown) => {
    try {
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listAdvanceAdjustments(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:adjustment-post', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: postAdvanceAdjustment(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:adjustment-reverse', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: reverseAdvanceAdjustment(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deductions-list', (_event, rawFactoryId: unknown) => {
    try {
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listDeductions(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-create-draft', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: createDeductionDraft(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-cancel-draft', (_event, rawId: unknown) => {
    try {
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid deduction ID.' }
      return { ok: true, data: cancelDraftDeduction(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-approve', (_event, rawId: unknown) => {
    try {
      const id = Number(rawId)
      if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid deduction ID.' }
      return { ok: true, data: approveAndPostDeduction(getDatabase(), id) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:deduction-reverse', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: reverseDeduction(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:inward-links', (_event, rawFactoryId: unknown) => {
    try {
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: listInwardLedgerLinks(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:inward-reverse', (_event, rawInput: unknown) => {
    try {
      return { ok: true, data: reverseInwardBatch(getDatabase(), rawInput) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:reconcile', (_event, rawFactoryId: unknown) => {
    try {
      const fid = rawFactoryId ? Number(rawFactoryId) : undefined
      return { ok: true, data: reconcileFactoryLedger(getDatabase(), fid) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:export-pdf', async (_event, rawFilter: unknown) => {
    try {
      const statement = getFactoryStatement(
        getDatabase(),
        (rawFilter ?? {}) as Record<string, unknown>
      )
      return { ok: true, data: await exportFactoryStatementPdf(mainWindow, statement) }
    } catch (err) {
      return formatError(err)
    }
  })

  ipcMain.handle('factory-ledger:print', async (_event, rawFilter: unknown) => {
    try {
      const statement = getFactoryStatement(
        getDatabase(),
        (rawFilter ?? {}) as Record<string, unknown>
      )
      await printFactoryStatement(statement)
      return { ok: true, data: true }
    } catch (err) {
      return formatError(err)
    }
  })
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
    dataDirectory = process.env['AF_ERP_DATA_DIR']?.trim() || app.getPath('userData')
    initDatabase(dataDirectory)
    registerIpcHandlers()
    createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow()
      }
    })
  })
}

app.on('before-quit', () => {
  closeDatabase()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
