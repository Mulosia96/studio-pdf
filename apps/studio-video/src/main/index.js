import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

function createWindow() {
  const window = new BrowserWindow({
    width: 1540,
    height: 980,
    minWidth: 1120,
    minHeight: 740,
    backgroundColor: '#101216',
    title: 'Studio Video',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
  }
}

ipcMain.handle('studio-video:save-export', async (_event, { data, suggestedName }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Esporta video',
    defaultPath: suggestedName || 'video-studio.webm',
    filters: [{ name: 'Video WebM', extensions: ['webm'] }]
  });
  if (canceled || !filePath) return { canceled: true };
  await writeFile(filePath, Buffer.from(data));
  return { canceled: false, filePath };
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
