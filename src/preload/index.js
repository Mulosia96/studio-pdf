import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('pdfApp', {
  openPdfFiles: () => ipcRenderer.invoke('pdf:open-files'),
  openImageFile: () => ipcRenderer.invoke('pdf:open-image-file'),
  saveCopy: (payload) => ipcRenderer.invoke('pdf:save-copy', payload)
})
