import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const appRoot = join(repoRoot, 'apps', 'studio-immagini')
const electron = process.env.ELECTRON_BINARY || join(appRoot, 'node_modules', '.bin', 'electron')
const rendererIndex = join(appRoot, 'out', 'renderer', 'index.html')
const userData = await mkdtemp(join(tmpdir(), 'studio-immagini-ui-smoke-'))
const runnerRoot = join(userData, 'runner')
await mkdir(runnerRoot, { recursive: true })
await writeFile(join(runnerRoot, 'package.json'), JSON.stringify({
  name: 'studio-immagini-ui-smoke', version: '1.0.0', private: true, main: 'main.cjs'
}), 'utf8')
await writeFile(join(runnerRoot, 'main.cjs'), [
  "const { app, BrowserWindow } = require('electron');",
  `const rendererPath = ${JSON.stringify(rendererIndex)};`,
  "app.whenReady().then(async () => {",
  "  const window = new BrowserWindow({ width: 1440, height: 960, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });",
  "  await window.loadFile(rendererPath);",
  "});",
  "app.on('window-all-closed', () => app.quit());"
].join('\n') + '\n', 'utf8')

const portProbe = createServer()
await new Promise((resolveListen, reject) => {
  portProbe.once('error', reject)
  portProbe.listen(0, '127.0.0.1', resolveListen)
})
const port = portProbe.address().port
await new Promise((resolveClose, reject) => portProbe.close(error => error ? reject(error) : resolveClose()))

const child = spawn(electron, [
  '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`,
  `--user-data-dir=${userData}`, runnerRoot
], { cwd: runnerRoot, stdio: ['ignore', 'ignore', 'pipe'] })
let stderr = ''
child.stderr.setEncoding('utf8')
child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000) })
let socket

try {
  let target
  const startupDeadline = Date.now() + 60000
  while (Date.now() < startupDeadline) {
    if (child.exitCode !== null) throw new Error(`Electron è terminato con codice ${child.exitCode}.`)
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`)
      target = (await response.json()).find(item => item.type === 'page')
      if (target?.webSocketDebuggerUrl) break
    } catch { /* Attende l'avvio del renderer. */ }
    await delay(250)
  }
  if (!target?.webSocketDebuggerUrl) throw new Error('Renderer Electron non disponibile entro 60 secondi.')

  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolveOpen, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timeout apertura DevTools Protocol.')), 10000)
    socket.addEventListener('open', () => { clearTimeout(timeout); resolveOpen() }, { once: true })
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Connessione DevTools Protocol fallita.')) }, { once: true })
  })

  let nextId = 0
  const pending = new Map()
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
    if (!message.id || !pending.has(message.id)) return
    const entry = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) entry.reject(new Error(message.error.message))
    else entry.resolve(message)
  })
  const send = (method, params = {}) => new Promise((resolveRequest, rejectRequest) => {
    const id = ++nextId
    pending.set(id, { resolve: resolveRequest, reject: rejectRequest })
    socket.send(JSON.stringify({ id, method, params }))
  })
  await send('Runtime.enable')
  await send('Page.enable')

  const evaluate = async expression => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
    if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text)
    return response.result?.result?.value
  }
  const waitFor = async (expression, message) => {
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      if (await evaluate(expression).catch(() => false)) return
      await delay(100)
    }
    throw new Error(message)
  }

  await waitFor("document.readyState === 'complete' && Boolean(document.querySelector('.studio-launch-screen'))", 'La schermata iniziale di Studio Immagini non è stata caricata.')
  await evaluate("[...document.querySelectorAll('.studio-launch-action')].find(button => button.innerText.includes('Nuova tela vuota'))?.click()")
  await waitFor("document.querySelector('#layerList')?.children.length === 1 && !document.querySelector('#exportButton')?.disabled", 'La nuova tela vuota non è diventata modificabile.')

  await evaluate("document.querySelector('#addShapeButton').click(); document.querySelector('[data-shape-kind=rect]').click()")
  await waitFor("document.querySelector('#layerList')?.children.length === 2", 'Aggiungi forme non ha inserito il rettangolo nel progetto.')
  const samplePoint = await evaluate("(() => { const canvas = document.querySelector('#imageCanvas').getBoundingClientRect(); return { x: canvas.left + canvas.width / 2, y: canvas.top + canvas.height / 2 } })()")

  await evaluate("document.querySelector('[data-tool=eyedropper]').click()")
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: samplePoint.x, y: samplePoint.y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: samplePoint.x, y: samplePoint.y, button: 'left', clickCount: 1 })
  await waitFor("document.querySelector('#brushColorInput')?.value === '#4c91a9'", 'Il contagocce non ha campionato il colore della forma visibile.')

  await evaluate([
    "const format = document.querySelector('#exportFormat');",
    "format.value = 'image/svg+xml'; format.dispatchEvent(new Event('change', { bubbles: true }));",
    "const nativeClick = HTMLAnchorElement.prototype.click;",
    "HTMLAnchorElement.prototype.click = function() {",
    "  if (this.download?.endsWith('.svg')) {",
    "    window.__imageSmokeExport = { name: this.download };",
    "    fetch(this.href).then(response => response.text()).then(svg => { window.__imageSmokeExport.svg = svg; }).catch(error => { window.__imageSmokeExport.error = error.message; });",
    "    return;",
    "  }",
    "  nativeClick.call(this);",
    "};",
    "document.querySelector('#exportButton').click();"
  ].join('\n'))
  await waitFor("Boolean(window.__imageSmokeExport?.svg || window.__imageSmokeExport?.error)", 'Studio Immagini non ha preparato l’export SVG.')
  const exported = await evaluate('window.__imageSmokeExport')
  assert.equal(exported.error, undefined, `Download SVG non riuscito: ${exported.error}`)
  assert.ok(exported.name.endsWith('.svg'), 'L’export deve mantenere l’estensione SVG.')
  assert.match(exported.svg, /<rect\b/, 'Il rettangolo deve restare un oggetto vettoriale nell’export SVG.')
  console.log('Studio Immagini UI: tela, forma, contagocce ed export SVG superati.')
} catch (error) {
  console.error(stderr)
  throw error
} finally {
  socket?.close()
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise(resolveExit => child.once('exit', resolveExit))
    child.kill('SIGTERM')
    await Promise.race([exited, delay(5000)])
    if (child.exitCode === null && child.signalCode === null) {
      const forcedExit = new Promise(resolveExit => child.once('exit', resolveExit))
      child.kill('SIGKILL')
      await forcedExit
    }
  }
  await delay(250)
  await rm(userData, { recursive: true, force: true })
}
