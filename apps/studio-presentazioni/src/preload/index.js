import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioPresentazioni', {
  saveFile: (data, suggestedName) => ipcRenderer.invoke('studio-presentazioni:save-file', { data, suggestedName })
});

