import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('pdfApp', {
  openPdfFiles: () => ipcRenderer.invoke('pdf:open-files'),
  saveCopy: (payload) => ipcRenderer.invoke('pdf:save-copy', payload)
})
