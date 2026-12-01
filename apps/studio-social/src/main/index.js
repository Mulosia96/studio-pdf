import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'

function createWindow() {
  const window = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1050,
    minHeight: 700,
    backgroundColor: '#f5f7f9',
    title: 'Studio Social',
    webPreferences: {
      preload: path.join(import.meta.dirname, `../preload/index.${app.isPackaged ? 'cjs' : 'js'}`),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  window.setMenuBarVisibility(false)
  if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'))
}

ipcMain.handle('studio-social:save-file', async (_event, { content, fileName, extension }) => {
  const ext = extension || fileName?.split('.').pop()?.toLowerCase() || 'json'
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Esporta da Studio Social',
    defaultPath: fileName || 'studio-social.json',
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  })
  if (canceled || !filePath) return { canceled: true }
  await writeFile(filePath, content)
  return { canceled: false, filePath }
})

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
