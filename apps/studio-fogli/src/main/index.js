import { app, BrowserWindow, dialog, ipcMain, Menu, MenuItem, safeStorage, session } from 'electron';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { attachItalianSpellcheckerMenu, configureItalianSpellchecker } from '../../../../packages/studio-core/src/electron-spellchecker.js';
import { registerSecureSyncCredentialHandlers } from '../../../../packages/studio-core/src/electron-sync-credentials.js';

registerSecureSyncCredentialHandlers({ app, safeStorage, ipcMain, BrowserWindow, product: 'fogli' });

function createWindow() {
  const window = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1050,
    minHeight: 680,
    backgroundColor: '#111722',
    title: 'Studio Fogli',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });
  attachItalianSpellcheckerMenu(window.webContents, { Menu, MenuItem, session: window.webContents.session, window });

  if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL);
  else window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
}

ipcMain.handle('studio-fogli:save-file', async (_event, { data, suggestedName, extension }) => {
  const ext = extension || suggestedName?.split('.').pop()?.toLowerCase() || 'xlsx';
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Esporta foglio di calcolo',
    defaultPath: suggestedName || 'studio-fogli.xlsx',
    filters: [{ name: ext === 'csv' ? 'CSV' : 'Cartella di lavoro Excel', extensions: [ext] }]
  });
  if (canceled || !filePath) return { canceled: true };
  await writeFile(filePath, Buffer.from(data));
  return { canceled: false, filePath };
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

