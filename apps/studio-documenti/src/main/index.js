import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function createWindow() {
  const window = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1050,
    minHeight: 720,
    backgroundColor: '#f3f5f8',
    title: 'Studio Documenti',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL);
  else window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
}

ipcMain.handle('studio-documenti:open', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Apri un documento',
    properties: ['openFile'],
    filters: [
      { name: 'Documenti', extensions: ['docx', 'txt', 'html', 'htm'] },
      { name: 'Tutti i file', extensions: ['*'] }
    ]
  });
  if (canceled || !filePaths[0]) return { canceled: true };
  const filePath = filePaths[0];
  return { canceled: false, name: path.basename(filePath), extension: path.extname(filePath).slice(1).toLowerCase(), data: new Uint8Array(await readFile(filePath)) };
});

ipcMain.handle('studio-documenti:save', async (_event, { data, suggestedName }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Salva documento',
    defaultPath: suggestedName || 'documento.docx',
    filters: [{ name: 'Documento Word', extensions: ['docx'] }]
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

