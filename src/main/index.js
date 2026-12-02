import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { registerSecureSyncCredentialHandlers } from '../../packages/studio-core/src/electron-sync-credentials.js'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
let mainWindow
const openedOriginalPaths = new Set()
registerSecureSyncCredentialHandlers({ app, safeStorage, ipcMain, BrowserWindow, product: 'pdf' })

function pathKey(filePath) {
  const resolved = path.resolve(filePath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function isTrustedFrame(frame) {
  return Boolean(mainWindow && frame && frame === mainWindow.webContents.mainFrame)
}

function registerPdfHandlers() {
  ipcMain.handle('pdf:open-files', async (event) => {
    if (!isTrustedFrame(event.senderFrame)) return { canceled: true, files: [] }

    const selection = await dialog.showOpenDialog(mainWindow, {
      title: 'Apri PDF',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Documenti PDF', extensions: ['pdf'] }]
    })

    if (selection.canceled || selection.filePaths.length === 0) {
      return { canceled: true, files: [] }
    }

    const files = []
    for (const filePath of selection.filePaths) {
      try {
        const contents = await readFile(filePath)
        openedOriginalPaths.add(pathKey(filePath))
        files.push({
          name: path.basename(filePath),
          bytes: new Uint8Array(contents)
        })
      } catch (error) {
        files.push({ name: path.basename(filePath), error: error.message })
      }
    }

    return { canceled: false, files }
  })

  ipcMain.handle('pdf:open-image-file', async (event) => {
    if (!isTrustedFrame(event.senderFrame)) return { canceled: true }

    const selection = await dialog.showOpenDialog(mainWindow, {
      title: 'Scegli un’immagine',
      properties: ['openFile'],
      filters: [
        { name: 'Immagini', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'svg', 'avif', 'heic', 'heif', 'ico'] },
        { name: 'Tutti i file', extensions: ['*'] }
      ]
    })
    if (selection.canceled || !selection.filePaths[0]) return { canceled: true }

    const filePath = selection.filePaths[0]
    const contents = await readFile(filePath)
    if (contents.byteLength > 100 * 1024 * 1024) {
      return { canceled: false, error: 'Scegli un’immagine più piccola di 100 MB.' }
    }
    const extension = path.extname(filePath).toLowerCase()
    const mimeType = ({
      '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
      '.webp': 'image/webp', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
      '.svg': 'image/svg+xml', '.avif': 'image/avif', '.heic': 'image/heic', '.heif': 'image/heif',
      '.ico': 'image/x-icon'
    })[extension] || 'application/octet-stream'
    return {
      canceled: false,
      file: { name: path.basename(filePath), mimeType, size: contents.byteLength, bytes: new Uint8Array(contents) }
    }
  })

  ipcMain.handle('pdf:save-copy', async (event, payload) => {
    if (!isTrustedFrame(event.senderFrame)) {
      throw new Error('Richiesta non autorizzata.')
    }

    const bytes = payload?.bytes
    if (!(bytes instanceof Uint8Array) && !(bytes instanceof ArrayBuffer)) {
      throw new Error('Il PDF da salvare non contiene dati validi.')
    }

    const defaultName = String(payload?.defaultName || 'documento-modificato.pdf')
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    let result
    while (true) {
      result = await dialog.showSaveDialog(mainWindow, {
        title: 'Esporta copia PDF',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        buttonLabel: 'Esporta',
        filters: [{ name: 'Documento PDF', extensions: ['pdf'] }]
      })

      if (result.canceled || !result.filePath) return { canceled: true }
      if (!openedOriginalPaths.has(pathKey(result.filePath))) break

      await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Scegli un altro percorso',
        message: 'Questo è uno dei PDF originali aperti. Scegli un altro nome o una cartella per non sovrascriverlo.',
        buttons: ['OK']
      })
    }

    const output = bytes instanceof Uint8Array ? Buffer.from(bytes) : Buffer.from(new Uint8Array(bytes))
    await writeFile(result.filePath, output)
    return { canceled: false, path: result.filePath }
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#f4f6f8',
    title: 'Studio PDF',
    show: false,
    webPreferences: {
      preload: path.join(currentDir, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const rendererUrl = process.env.ELECTRON_RENDERER_URL
    const isDevRenderer = Boolean(rendererUrl && targetUrl.startsWith(rendererUrl))
    let isPackagedRenderer = false
    if (!rendererUrl && targetUrl.startsWith('file://')) {
      try {
        isPackagedRenderer = path.resolve(fileURLToPath(targetUrl)) === path.resolve(currentDir, '../renderer/index.html')
      } catch {
        isPackagedRenderer = false
      }
    }
    if (!isDevRenderer && !isPackagedRenderer) event.preventDefault()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(path.join(currentDir, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = undefined
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.studiopdf.desktop')
  registerPdfHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
