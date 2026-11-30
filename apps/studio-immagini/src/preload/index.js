import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('studioImages', {
  openImage: () => ipcRenderer.invoke('images:open'),
  saveImage: (payload) => ipcRenderer.invoke('images:save', payload)
})
