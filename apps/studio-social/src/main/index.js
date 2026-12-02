import { app, BrowserWindow, dialog, ipcMain, Menu, MenuItem, safeStorage, session } from 'electron'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'
import { attachItalianSpellcheckerMenu, configureItalianSpellchecker } from '../../../../packages/studio-core/src/electron-spellchecker.js'
import { registerSecureSyncCredentialHandlers } from '../../../../packages/studio-core/src/electron-sync-credentials.js'

registerSecureSyncCredentialHandlers({ app, safeStorage, ipcMain, BrowserWindow, product: 'social' })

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
      sandbox: true,
      spellcheck: true
    }
  })
  attachItalianSpellcheckerMenu(window.webContents, { Menu, MenuItem, session: window.webContents.session, window })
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
  configureItalianSpellchecker(session.defaultSession, process.platform)
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

