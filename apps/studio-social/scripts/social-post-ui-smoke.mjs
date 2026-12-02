import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const appRoot = join(repoRoot, 'apps', 'studio-social')
const electron = process.env.ELECTRON_BINARY || join(appRoot, 'node_modules', '.bin', 'electron')
const rendererIndex = join(appRoot, 'out', 'renderer', 'index.html')
const userData = await mkdtemp(join(tmpdir(), 'studio-social-ui-smoke-'))
const runnerRoot = join(userData, 'runner')
await mkdir(runnerRoot, { recursive: true })
await writeFile(join(runnerRoot, 'package.json'), JSON.stringify({
  name: 'studio-social-ui-smoke', version: '1.0.0', private: true, main: 'main.cjs'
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
    const snapshot = await evaluate("({ title: document.title, readyState: document.readyState, launch: Boolean(document.querySelector('.studio-launch-screen')), workspace: document.querySelector('#workspaceName')?.textContent, errors: document.body?.innerText?.slice(0, 400) })").catch(error => ({ error: error.message }))
    throw new Error(`${message} Stato renderer: ${JSON.stringify({ snapshot, runtimeErrors })}`)
  }

  await waitFor("document.readyState === 'complete' && Boolean(document.querySelector('.studio-launch-screen input'))", 'Studio Social non ha caricato la schermata iniziale.')
  const workspaceName = 'Smoke Social Aurora'
  await evaluate(`document.querySelector('.studio-launch-screen input').value = ${JSON.stringify(workspaceName)}; [...document.querySelectorAll('.studio-launch-action')].find(button => button.innerText.includes('Prova la versione demo'))?.click()`)
  await waitFor("document.querySelector('.studio-launch-screen')?.hidden === true && document.querySelector('#workspaceName')?.textContent.includes('Smoke Social Aurora')", 'Non è stato possibile iniziare il workspace demo con il nome scelto.')

  await evaluate("document.querySelector('#newPostButton').click()")
  await waitFor("document.querySelector('#postDialog')?.open === true", 'Il comando Nuovo contenuto non ha aperto l’editor.')
  const scheduledAt = await evaluate("(() => { const date = new Date(Date.now() + 48 * 60 * 60 * 1000); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) })()")
  await evaluate(`(() => {
    const set = (selector, value) => { const field = document.querySelector(selector); field.value = value; field.dispatchEvent(new Event('input', { bubbles: true })); field.dispatchEvent(new Event('change', { bubbles: true })); };
    set('#postTitle', 'Smoke locale · post pianificato');
    set('#postCaption', 'Test del calendario editoriale locale.');
    const channel = document.querySelector('[name="channels"][value="instagram"]'); channel.checked = true; channel.dispatchEvent(new Event('change', { bubbles: true }));
    set('#postStatus', 'scheduled');
    set('#postDate', ${JSON.stringify(scheduledAt)});
    document.querySelector('#postForm').requestSubmit();
  })()`)
  await waitFor("[...document.querySelectorAll('#viewRoot .post-row')].some(row => row.textContent.includes('Smoke locale · post pianificato') && row.textContent.includes('Pianificato'))", 'Il post pianificato non è comparso nel riepilogo.')
  await waitFor("document.querySelector('#saveState')?.textContent.includes('Salvato localmente')", 'La bozza pianificata non è stata salvata nel dispositivo.')

  await evaluate("document.querySelector('.nav-link[data-view=" + JSON.stringify('calendar') + "]').click()")
  await waitFor("[...document.querySelectorAll('#viewRoot .calendar-event')].some(event => event.title.includes('Smoke locale · post pianificato'))", 'Il post salvato non è comparso nel calendario.')
  const eventTitle = await evaluate("[...document.querySelectorAll('#viewRoot .calendar-event')].find(event => event.title.includes('Smoke locale · post pianificato'))?.title")
  assert.ok(eventTitle.includes('Smoke locale · post pianificato'), 'Il calendario deve conservare il titolo del post locale.')
  console.log('Studio Social UI: nome workspace, creazione post, salvataggio e calendario superati.')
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
