import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioDocumenti', {
  open: () => ipcRenderer.invoke('studio-documenti:open'),
  save: (data, suggestedName) => ipcRenderer.invoke('studio-documenti:save', { data, suggestedName }),
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:documenti:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:documenti:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:documenti:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:documenti:clear')
});
