import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('studioImages', {
  openImage: () => ipcRenderer.invoke('images:open'),
  saveImage: (payload) => ipcRenderer.invoke('images:save', payload),
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:immagini:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:immagini:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:immagini:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:immagini:clear')
})
