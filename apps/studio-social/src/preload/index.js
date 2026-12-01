import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('studioSocial', {
  saveFile: (content, fileName, extension) => ipcRenderer.invoke('studio-social:save-file', { content, fileName, extension })
})
