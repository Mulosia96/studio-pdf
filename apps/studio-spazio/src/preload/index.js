import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('studioSpazio', Object.freeze({
  desktop: true,
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:spazio:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:spazio:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:spazio:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:spazio:clear')
}))
