import { app, BrowserWindow, Menu, MenuItem, session } from 'electron'
import path from 'node:path'
import { attachItalianSpellcheckerMenu, configureItalianSpellchecker } from '../../../../packages/studio-core/src/electron-spellchecker.js'
function createWindow() {
  const window = new BrowserWindow({ width: 1500, height: 980, minWidth: 1050, minHeight: 700, backgroundColor: '#f4f5f8', title: 'Design Studio', webPreferences: { preload: path.join(import.meta.dirname, '../preload/index.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true } })
  attachItalianSpellcheckerMenu(window.webContents, { Menu, MenuItem, session: window.webContents.session, window })
  window.setMenuBarVisibility(false)
  if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'))
}
app.whenReady().then(() => { configureItalianSpellchecker(session.defaultSession, process.platform); createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() }) })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
