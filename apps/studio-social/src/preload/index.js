import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('studioSocial', {
  saveFile: (content, fileName, extension) => ipcRenderer.invoke('studio-social:save-file', { content, fileName, extension }),
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:social:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:social:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:social:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:social:clear')
})
