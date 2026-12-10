import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioVideo', {
  saveExport: (data, suggestedName) => ipcRenderer.invoke('studio-video:save-export', { data, suggestedName }),
  saveProject: (data, suggestedName) => ipcRenderer.invoke('studio-video:save-project', { data, suggestedName }),
  openProject: () => ipcRenderer.invoke('studio-video:open-project'),
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:video:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:video:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:video:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:video:clear')
});
