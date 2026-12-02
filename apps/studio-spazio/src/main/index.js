import { app, BrowserWindow, Menu, MenuItem, session } from 'electron'
import path from 'node:path'
import { attachItalianSpellcheckerMenu, configureItalianSpellchecker } from '../../../../packages/studio-core/src/electron-spellchecker.js'

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#f3f5f7',
    title: 'Spazio',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.js'),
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

app.whenReady().then(() => {
  configureItalianSpellchecker(session.defaultSession, process.platform)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

