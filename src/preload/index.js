import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('pdfApp', {
  openPdfFiles: () => ipcRenderer.invoke('pdf:open-files'),
  openImageFile: () => ipcRenderer.invoke('pdf:open-image-file'),
  saveCopy: (payload) => ipcRenderer.invoke('pdf:save-copy', payload),
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:pdf:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:pdf:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:pdf:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:pdf:clear')
})
