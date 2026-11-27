import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioVideo', {
  saveExport: (data, suggestedName) => ipcRenderer.invoke('studio-video:save-export', { data, suggestedName })
});
