import type {
  CatalogApiResult,
  CatalogFilter,
  CatalogStats,
  DesignStatus,
  ImagePayload,
  ProductDesignRecord,
  SaveDesignInput
} from '../shared/catalog'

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

export interface AfErpApi {
  minimizeWindow: () => Promise<void>
  toggleMaximizeWindow: () => Promise<boolean>
  closeWindow: () => Promise<void>
  isMaximized: () => Promise<boolean>
  onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void
  getAppInfo: () => Promise<AppInfo>
  catalog: CatalogBridgeApi
}

declare global {
  interface Window {
    afErp?: AfErpApi
  }
}

export {}
