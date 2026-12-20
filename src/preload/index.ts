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
  }
}

contextBridge.exposeInMainWorld('afErp', api)
