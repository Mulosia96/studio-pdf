import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const appRoot = join(repoRoot, 'apps', 'studio-video')
const electron = process.env.ELECTRON_BINARY || join(appRoot, 'node_modules', '.bin', 'electron')
const rendererIndex = join(appRoot, 'out', 'renderer', 'index.html')
const userData = await mkdtemp(join(tmpdir(), 'studio-video-audio-smoke-'))
const audioPath = join(userData, 'studio-audio-smoke.wav')
const runnerRoot = join(userData, 'runner')

function makeWaveFile() {
  const sampleRate = 8000
  const sampleCount = sampleRate
  const pcmSize = sampleCount * 2
  const bytes = Buffer.alloc(44 + pcmSize)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(36 + pcmSize, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(sampleRate, 24)
  bytes.writeUInt32LE(sampleRate * 2, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(pcmSize, 40)
  for (let index = 0; index < sampleCount; index += 1) {
    bytes.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * index / sampleRate) * 4000), 44 + index * 2)
  }
  return bytes
}

await writeFile(audioPath, makeWaveFile())
await mkdir(runnerRoot, { recursive: true })
await writeFile(join(runnerRoot, 'package.json'), JSON.stringify({
  name: 'studio-video-audio-ui-smoke', version: '1.0.0', private: true, main: 'main.cjs'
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
  const runtimeErrors = []
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
    if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text)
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
    const deadline = Date.now() + 20000
    while (Date.now() < deadline) {
      if (await evaluate(expression).catch(() => false)) return
      await delay(100)
    }
    const snapshot = await evaluate("({ title: document.title, readyState: document.readyState, location: location.href, hasAudioInput: Boolean(document.querySelector('#audioInput')), hasLaunchScreen: Boolean(document.querySelector('.studio-launch-screen')), body: document.body?.innerText?.slice(0, 500) })").catch(error => ({ error: error.message }))
    throw new Error(`${message} Stato renderer: ${JSON.stringify({ snapshot, runtimeErrors })}`)
  }

  await waitFor("document.readyState === 'complete' && Boolean(document.querySelector('#audioInput') && document.querySelector('.studio-launch-screen'))", 'Studio Video non ha caricato il pannello multimediale.')
  await evaluate("document.querySelector('.studio-launch-resume')?.click()")
  await waitFor("document.querySelector('.studio-launch-screen')?.hidden === true", 'Non è stato possibile aprire la timeline del progetto.')
  await evaluate([
    "window.__audioInputOpened = false;",
    "const nativeClick = HTMLInputElement.prototype.click;",
    "HTMLInputElement.prototype.click = function() {",
    "  if (this.id === 'audioInput') { window.__audioInputOpened = true; return; }",
    "  nativeClick.call(this);",
    "};",
    "document.querySelector('#laneImportAudioButton').click();"
  ].join('\n'))
  await waitFor('window.__audioInputOpened === true', 'Il pulsante della traccia non apre il selettore audio.')

  await send('DOM.enable')
  const documentNode = await send('DOM.getDocument', { depth: -1 })
  const inputNode = await send('DOM.querySelector', { nodeId: documentNode.result.root.nodeId, selector: '#audioInput' })
  assert.ok(inputNode.result.nodeId, 'L’input audio deve essere disponibile nel renderer.')
  await send('DOM.setFileInputFiles', { files: [audioPath], nodeId: inputNode.result.nodeId })
  await waitFor("document.querySelector('#audioTrack .audio-clip')?.textContent.includes('studio-audio-smoke.wav')", 'Il file WAV importato non è comparso nella timeline audio.')
  const imported = await evaluate("({ mediaCount: document.querySelector('#mediaCount').textContent, audioCount: document.querySelectorAll('#audioTrack .audio-clip').length, summary: document.querySelector('#timelineSummary').textContent })")
  assert.equal(imported.mediaCount, '1 file', 'L’audio deve essere disponibile anche nel pannello Media.')
  assert.equal(imported.audioCount, 1, 'L’importazione audio deve creare una clip sulla traccia dedicata.')
  assert.match(imported.summary, /00:00:01/, 'La durata del progetto deve includere l’audio importato.')

  await evaluate("document.querySelector('#audioTrack .audio-clip').click()")
  await waitFor("document.querySelector('#inspectorContent').textContent.includes('Traccia audio')", 'La selezione della clip non ha aperto le proprietà audio.')
  await evaluate("const volume = document.querySelector('#inspectorContent .volume-range'); volume.value = '35'; volume.dispatchEvent(new Event('input', { bubbles: true }))")
  const volume = await evaluate("document.querySelector('#inspectorContent .range-value')?.textContent")
  assert.equal(volume, '35%', 'Il controllo volume deve aggiornarsi per la clip selezionata.')
  console.log('Studio Video UI: import audio, traccia timeline e volume superati.')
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
