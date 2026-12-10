import { app, BrowserWindow, dialog, ipcMain, Menu, MenuItem, safeStorage, session } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { attachItalianSpellcheckerMenu, configureItalianSpellchecker } from '../../../../packages/studio-core/src/electron-spellchecker.js'
import { registerSecureSyncCredentialHandlers } from '../../../../packages/studio-core/src/electron-sync-credentials.js'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
let mainWindow
registerSecureSyncCredentialHandlers({ app, safeStorage, ipcMain, BrowserWindow, product: 'immagini' })

function isTrustedFrame(frame) {
  return Boolean(mainWindow && frame && frame === mainWindow.webContents.mainFrame)
}

function registerImageHandlers() {
  ipcMain.handle('images:open', async (event) => {
    if (!isTrustedFrame(event.senderFrame)) return { canceled: true }
    const selection = await dialog.showOpenDialog(mainWindow, {
      title: 'Apri immagine', properties: ['openFile'],
      filters: [
        { name: 'Immagini', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg', 'avif', 'heic', 'heif', 'ico'] },
        { name: 'Tutti i file', extensions: ['*'] }
      ]
    })
    if (selection.canceled || !selection.filePaths[0]) return { canceled: true }
    const filePath = selection.filePaths[0]
    const bytes = await readFile(filePath)
    if (bytes.byteLength > 100 * 1024 * 1024) return { canceled: false, error: 'L’immagine supera il limite di 100 MB.' }
    return {
      canceled: false,
      file: {
        name: path.basename(filePath), size: bytes.byteLength,
        type: mimeFromExtension(path.extname(filePath)),
        bytes: new Uint8Array(bytes)
      }
    }
  })

  ipcMain.handle('images:save', async (event, payload) => {
    if (!isTrustedFrame(event.senderFrame)) throw new Error('Richiesta non autorizzata.')
    const bytes = payload?.bytes
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) throw new Error('I dati immagine non sono validi.')
    const mimeType = String(payload?.mimeType || '')
    const extension = ({
      'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
      'image/bmp': 'bmp', 'image/svg+xml': 'svg'
    })[mimeType]
    if (!extension) throw new Error('Formato di esportazione non supportato.')
    const defaultName = String(payload?.defaultName || `immagine.${extension}`).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Esporta immagine', defaultPath: path.join(app.getPath('pictures'), defaultName),
      buttonLabel: 'Esporta', filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
    })
    if (result.canceled || !result.filePath) return { canceled: true }
    const output = bytes instanceof Uint8Array ? Buffer.from(bytes) : Buffer.from(new Uint8Array(bytes))
    await writeFile(result.filePath, output)
    return { canceled: false, path: result.filePath }
  })
}

function mimeFromExtension(extension) {
  return ({
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
    '.svg': 'image/svg+xml', '.avif': 'image/avif', '.heic': 'image/heic', '.heif': 'image/heic', '.ico': 'image/x-icon'
  })[extension.toLowerCase()] || 'application/octet-stream'
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1540, height: 960, minWidth: 1100, minHeight: 740,
    backgroundColor: '#f2f4f6', title: 'Studio Immagini', show: false,
    webPreferences: {
      preload: path.join(currentDir, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, spellcheck: true
    }
  })
  attachItalianSpellcheckerMenu(mainWindow.webContents, { Menu, MenuItem, session: mainWindow.webContents.session, window: mainWindow })
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const rendererUrl = process.env.ELECTRON_RENDERER_URL
    const isDev = Boolean(rendererUrl && targetUrl.startsWith(rendererUrl))
    let isPackaged = false
    if (!rendererUrl && targetUrl.startsWith('file://')) {
      try { isPackaged = path.resolve(fileURLToPath(targetUrl)) === path.resolve(currentDir, '../renderer/index.html') } catch { isPackaged = false }
    }
    if (!isDev && !isPackaged) event.preventDefault()
  })
  if (process.env.ELECTRON_RENDERER_URL) mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else mainWindow.loadFile(path.join(currentDir, '../renderer/index.html'))
  mainWindow.on('closed', () => { mainWindow = undefined })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.studio.immagini.desktop')
  configureItalianSpellchecker(session.defaultSession, process.platform)
  registerImageHandlers()
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })

