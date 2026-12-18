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
  }
}

contextBridge.exposeInMainWorld('afErp', api)
