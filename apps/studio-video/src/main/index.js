import { app, BrowserWindow, dialog, ipcMain, Menu, MenuItem, safeStorage, session } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { attachItalianSpellcheckerMenu, configureItalianSpellchecker } from '../../../../packages/studio-core/src/electron-spellchecker.js';
import { registerSecureSyncCredentialHandlers } from '../../../../packages/studio-core/src/electron-sync-credentials.js';

registerSecureSyncCredentialHandlers({ app, safeStorage, ipcMain, BrowserWindow, product: 'video' });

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
      sandbox: true,
      spellcheck: true
    }
  });
  attachItalianSpellcheckerMenu(window.webContents, { Menu, MenuItem, session: window.webContents.session, window });

  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
  }
}

ipcMain.handle('studio-video:save-export', async (_event, { data, suggestedName }) => {
  const extension = suggestedName?.split('.').pop()?.toLowerCase() || 'webm';
  const label = extension === 'mp4' ? 'Video MP4' : 'Video WebM';
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Esporta video',
    defaultPath: suggestedName || `video-studio.${extension}`,
    filters: [{ name: label, extensions: [extension] }]
  });
  if (canceled || !filePath) return { canceled: true };
  await writeFile(filePath, Buffer.from(data));
  return { canceled: false, filePath };
});

ipcMain.handle('studio-video:save-project', async (_event, { data, suggestedName }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Salva progetto Studio Video',
    defaultPath: suggestedName || 'progetto-studio-video.svproj',
    filters: [{ name: 'Progetto Studio Video', extensions: ['svproj'] }]
  });
  if (canceled || !filePath) return { canceled: true };
  await writeFile(filePath, Buffer.from(data));
  return { canceled: false, filePath };
});

ipcMain.handle('studio-video:open-project', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Apri progetto Studio Video',
    properties: ['openFile'],
    filters: [{ name: 'Progetto Studio Video', extensions: ['svproj'] }]
  });
  if (canceled || !filePaths[0]) return { canceled: true };
  const data = await readFile(filePaths[0]);
  return { canceled: false, name: filePaths[0].split(/[\\/]/).pop(), data: new Uint8Array(data) };
});

app.whenReady().then(() => {
  configureItalianSpellchecker(session.defaultSession, process.platform);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

