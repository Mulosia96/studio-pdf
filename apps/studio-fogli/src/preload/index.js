import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioFogli', {
  saveFile: (data, suggestedName, extension) => ipcRenderer.invoke('studio-fogli:save-file', { data, suggestedName, extension }),
  getSyncCredentialStatus: () => ipcRenderer.invoke('studio-sync-credential:fogli:status'),
  getSavedSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:fogli:get'),
  saveSyncCredential: (baseUrl, token) => ipcRenderer.invoke('studio-sync-credential:fogli:save', baseUrl, token),
  clearSyncCredential: () => ipcRenderer.invoke('studio-sync-credential:fogli:clear')
});
