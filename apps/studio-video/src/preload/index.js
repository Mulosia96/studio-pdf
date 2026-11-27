import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioVideo', {
  saveExport: (data, suggestedName) => ipcRenderer.invoke('studio-video:save-export', { data, suggestedName }),
  saveProject: (data, suggestedName) => ipcRenderer.invoke('studio-video:save-project', { data, suggestedName }),
  openProject: () => ipcRenderer.invoke('studio-video:open-project')
});
