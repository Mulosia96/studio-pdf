import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioPresentazioni', {
  saveFile: (data, suggestedName) => ipcRenderer.invoke('studio-presentazioni:save-file', { data, suggestedName }),
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:presentazioni:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:presentazioni:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:presentazioni:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:presentazioni:clear')
});
