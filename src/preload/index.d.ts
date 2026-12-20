import type {
  CatalogApiResult,
  CatalogFilter,
  CatalogStats,
  DesignStatus,
  ImagePayload,
  ProductDesignRecord,
  SaveDesignInput
} from '../shared/catalog'
import type {
  OpeningStockInput,
  ReconciliationResult,
  StockAdjustmentInput,
  StockFilter,
  StockLedgerEntry,
  StockLocationRecord,
  StockMatrixRow,
  StockOverviewResult,
  StockTransferInput
} from '../shared/inventory'
import type {
  CreateDamagedExceptionInput,
  DamagedExceptionRecord,
  ReverseDamagedExceptionInput
} from '../shared/damaged'
import type {
  FactoryRecord,
  FactoryStatus,
  InwardBatchRecord,
  PurchaseFilter,
  PurchaseRecord,
  ReceiveInwardInput,
  SaveFactoryInput,
  SavePurchaseInput
} from '../shared/purchase'

export interface AppInfo {
  name: string
  version: string
  platform: string
  electronVersion: string
  chromeVersion: string
  nodeVersion: string
}

export interface PickedImageResult {
  metadata: ImagePayload
  dataUrl: string
}

export interface CatalogBridgeApi {
  getStats: () => Promise<CatalogApiResult<CatalogStats>>
  listDesigns: (filter?: Partial<CatalogFilter>) => Promise<CatalogApiResult<ProductDesignRecord[]>>
  getDesign: (id: number) => Promise<CatalogApiResult<ProductDesignRecord>>
  listColors: () => Promise<CatalogApiResult<string[]>>
  createDesign: (input: SaveDesignInput) => Promise<CatalogApiResult<ProductDesignRecord>>
  updateDesign: (
    id: number,
    input: SaveDesignInput
  ) => Promise<CatalogApiResult<ProductDesignRecord>>
  setDesignStatus: (
    id: number,
    status: DesignStatus
  ) => Promise<CatalogApiResult<ProductDesignRecord>>
  pickImage: () => Promise<CatalogApiResult<PickedImageResult | null>>
}

export interface StockBridgeApi {
  listLocations: () => Promise<CatalogApiResult<StockLocationRecord[]>>
  getOverview: (filter?: Partial<StockFilter>) => Promise<CatalogApiResult<StockOverviewResult>>
  getMatrix: (filter?: Partial<StockFilter>) => Promise<CatalogApiResult<StockMatrixRow[]>>
  listLedger: (filter?: Partial<StockFilter>) => Promise<CatalogApiResult<StockLedgerEntry[]>>
  postOpeningStock: (
    input: OpeningStockInput
  ) => Promise<CatalogApiResult<{ transactionId: number; referenceNo: string; totalPairs: number }>>
  postAdjustment: (
    input: StockAdjustmentInput
  ) => Promise<
    CatalogApiResult<{ transactionId: number; referenceNo: string; totalPairsChanged: number }>
  >
  postTransfer: (
    input: StockTransferInput
  ) => Promise<
    CatalogApiResult<{ transactionId: number; referenceNo: string; totalPairsMoved: number }>
  >
  reconcile: () => Promise<CatalogApiResult<ReconciliationResult>>
}

export interface PurchaseBridgeApi {
  listFactories: (
    search?: string,
    status?: 'all' | FactoryStatus
  ) => Promise<CatalogApiResult<FactoryRecord[]>>
  createFactory: (input: SaveFactoryInput) => Promise<CatalogApiResult<FactoryRecord>>
  updateFactory: (id: number, input: SaveFactoryInput) => Promise<CatalogApiResult<FactoryRecord>>
  setFactoryStatus: (
    id: number,
    status: FactoryStatus
  ) => Promise<CatalogApiResult<FactoryRecord>>
  listPurchases: (filter?: Partial<PurchaseFilter>) => Promise<CatalogApiResult<PurchaseRecord[]>>
  getPurchase: (id: number) => Promise<CatalogApiResult<PurchaseRecord>>
  createDraft: (input: SavePurchaseInput) => Promise<CatalogApiResult<PurchaseRecord>>
  updateDraft: (id: number, input: SavePurchaseInput) => Promise<CatalogApiResult<PurchaseRecord>>
  confirmPurchase: (id: number) => Promise<CatalogApiResult<PurchaseRecord>>
  receiveInward: (input: ReceiveInwardInput) => Promise<CatalogApiResult<InwardBatchRecord>>
  listBatches: () => Promise<CatalogApiResult<InwardBatchRecord[]>>
}

export interface DamagedBridgeApi {
  listExceptions: () => Promise<CatalogApiResult<DamagedExceptionRecord[]>>
  createException: (
    input: CreateDamagedExceptionInput
  ) => Promise<CatalogApiResult<DamagedExceptionRecord>>
  reverseException: (
    input: ReverseDamagedExceptionInput
  ) => Promise<CatalogApiResult<DamagedExceptionRecord>>
}

export interface AfErpApi {
  minimizeWindow: () => Promise<void>
  toggleMaximizeWindow: () => Promise<boolean>
  closeWindow: () => Promise<void>
  isMaximized: () => Promise<boolean>
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void
  getAppInfo: () => Promise<AppInfo>
  catalog: CatalogBridgeApi
  stock: StockBridgeApi
  purchase: PurchaseBridgeApi
  damaged: DamagedBridgeApi
}

declare global {
  interface Window {
    afErp?: AfErpApi
  }
}

export {}
