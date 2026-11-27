import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioDocumenti', {
  open: () => ipcRenderer.invoke('studio-documenti:open'),
  save: (data, suggestedName) => ipcRenderer.invoke('studio-documenti:save', { data, suggestedName })
});

