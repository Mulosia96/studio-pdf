import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('studioFogli', {
  saveFile: (data, suggestedName, extension) => ipcRenderer.invoke('studio-fogli:save-file', { data, suggestedName, extension })
});

