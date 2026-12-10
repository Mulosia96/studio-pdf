import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const appRoot = join(repositoryRoot, 'apps', 'studio-fogli');
const rendererRoot = resolve(process.env.STUDIO_FOGLI_RENDERER_ROOT || join(appRoot, 'out', 'renderer'));
const electronExecutable = process.platform === 'win32' ? 'electron.exe' : 'electron';
const electronCandidates = [
  join(appRoot, 'node_modules', 'electron', 'dist', electronExecutable),
  join(repositoryRoot, 'node_modules', 'electron', 'dist', electronExecutable)
];
const electron = process.env.ELECTRON_BINARY || electronCandidates.find(candidate => existsSync(candidate));
if (!electron) throw new Error(`Electron non trovato. Percorsi controllati: ${electronCandidates.join(', ')}`);
const smokeTempRoot = resolve(process.env.STUDIO_SMOKE_TMP || tmpdir());
await mkdir(smokeTempRoot, { recursive: true });
const userData = await mkdtemp(join(smokeTempRoot, 'studio-offline-shell-smoke-'));
const runnerRoot = join(userData, 'runner');
await mkdir(runnerRoot, { recursive: true });

const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm', '.woff': 'font/woff', '.woff2': 'font/woff2'
};
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || '/', 'http://127.0.0.1');
    const requestedPath = decodeURIComponent(url.pathname);
    let filePath = resolve(rendererRoot, `.${requestedPath}`);
    if (filePath === rendererRoot) filePath = join(rendererRoot, 'index.html');
    const relativePath = relative(rendererRoot, filePath);
    if (relativePath.startsWith('..' + sep) || relativePath === '..') {
      response.writeHead(403).end();
      return;
    }
    const body = await readFile(filePath);
    response.writeHead(200, { 'Content-Type': mimeTypes[extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Cache-Control': 'no-store' }).end('Not found');
  }
});
await new Promise((resolveListen, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolveListen);
});
const port = server.address().port;
const startUrl = `http://127.0.0.1:${port}/`;

const runnerMain = [
  "const { app, BrowserWindow, session } = require('electron');",
  `const startUrl = ${JSON.stringify(startUrl)};`,
  "app.whenReady().then(async () => {",
  "  session.defaultSession.serviceWorkers.on('console-message', (_event, details) => console.error('SERVICE_WORKER_CONSOLE', JSON.stringify(details)));",
  "  session.defaultSession.serviceWorkers.on('registration-completed', (_event, details) => console.log('SERVICE_WORKER_REGISTERED', JSON.stringify(details)));",
  "  const window = new BrowserWindow({ width: 1280, height: 900, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });",
  "  window.webContents.setUserAgent('Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36');",
  "  await window.loadURL(startUrl);",
  "});",
  "app.on('window-all-closed', () => app.quit());"
].join('\n') + '\n';
await writeFile(join(runnerRoot, 'package.json'), JSON.stringify({ name: 'studio-offline-shell-smoke', version: '1.0.0', private: true, main: 'main.cjs' }), 'utf8');
await writeFile(join(runnerRoot, 'main.cjs'), runnerMain, 'utf8');

const portProbe = createServer();
await new Promise((resolveListen, reject) => {
  portProbe.once('error', reject);
  portProbe.listen(0, '127.0.0.1', resolveListen);
});
const debugPort = portProbe.address().port;
await new Promise((resolveClose, reject) => portProbe.close(error => error ? reject(error) : resolveClose()));

const child = spawn(electron, ['--no-sandbox', '--disable-gpu', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userData}`, runnerRoot], { cwd: runnerRoot, stdio: ['ignore', 'ignore', 'pipe'] });
let stderr = '';
let spawnError;
child.on('error', error => { spawnError = error; });
child.stderr.setEncoding('utf8');
child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
let socket;

try {
  let target;
  const startupDeadline = Date.now() + 60000;
  while (Date.now() < startupDeadline) {
    if (spawnError) throw new Error(`Avvio Electron non riuscito: ${spawnError.message}`);
    if (child.exitCode !== null) throw new Error(`Electron è terminato con codice ${child.exitCode}.`);
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      target = (await response.json()).find(item => item.type === 'page');
      if (target?.webSocketDebuggerUrl) break;
    } catch { /* Attende l'avvio del renderer. */ }
    await delay(250);
  }
  if (!target?.webSocketDebuggerUrl) throw new Error('Renderer Electron non disponibile entro 60 secondi.');

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolveOpen, reject) => {
    const timeout = setTimeout(() => reject(new Error('Timeout apertura DevTools Protocol.')), 10000);
    socket.addEventListener('open', () => { clearTimeout(timeout); resolveOpen(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Connessione DevTools Protocol fallita.')); }, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(String(event.data));
    if (!message.id || !pending.has(message.id)) return;
    const entry = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message);
  });
  const send = (method, params = {}) => new Promise((resolveRequest, rejectRequest) => {
    const id = ++nextId;
    pending.set(id, { resolve: resolveRequest, reject: rejectRequest });
    socket.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  const evaluate = async expression => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text);
    return response.result?.result?.value;
  };
  const waitFor = async expression => {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      try {
        const result = await evaluate(expression);
        if (result) return result;
      } catch { /* Il renderer può ricreare il contesto durante un ricaricamento. */ }
      await delay(100);
    }
    return false;
  };
  const registrationReady = await evaluate(`(async () => {
    for (let attempt = 0; attempt < 300; attempt++) {
      if (document.readyState === 'complete' && document.querySelector('#gridHost')) {
        try {
          const registration = await navigator.serviceWorker.getRegistration();
          if (registration?.active) return { active: true };
        } catch (error) {
          return { error: error.message, href: location.href, title: document.title };
        }
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const registration = await navigator.serviceWorker.getRegistration().catch(error => ({ error: error.message }));
    return {
      active: false, href: location.href, title: document.title,
      registration: registration && { scope: registration.scope, installing: registration.installing?.state, waiting: registration.waiting?.state, activeState: registration.active?.state }
    };
  })()`);
  assert.equal(registrationReady?.active, true, `Studio Fogli deve registrare il service worker e precache il guscio web: ${JSON.stringify(registrationReady)}`);

  const beforeControlledReload = await evaluate('performance.timeOrigin');
  await send('Page.reload');
  const controlled = await waitFor(`performance.timeOrigin !== ${beforeControlledReload} && Boolean(document.querySelector('#gridHost [data-address="A1"]') && navigator.serviceWorker.controller)`);
  assert.equal(controlled, true, 'Il service worker deve controllare una visita successiva.');

  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0, connectionType: 'none' });
  const beforeOfflineReload = await evaluate('performance.timeOrigin');
  await send('Page.reload');
  const offline = await waitFor(`performance.timeOrigin !== ${beforeOfflineReload} && document.querySelector('#gridHost [data-address="A1"]') && navigator.serviceWorker.controller ? { loaded: true, title: document.title } : null`);
  assert.equal(offline?.loaded, true, 'Foglio deve riaprirsi offline usando pagina e risorse in cache.');
  assert.equal(offline?.title, 'Studio Fogli', 'L’editor deve essere interattivo dopo il caricamento offline.');

  const saved = await evaluate(`(async () => {
    const marker = 'OFFLINE_LOCAL_EDIT_MARKER';
    const formula = document.querySelector('#formulaInput');
    formula.value = marker;
    formula.dispatchEvent(new Event('input', { bubbles: true }));
    formula.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    for (let attempt = 0; attempt < 150; attempt++) {
      const status = document.querySelector('#statusMessage')?.textContent || '';
      const cell = document.querySelector('#gridHost [data-address=A1]')?.value || '';
      if (cell === marker && status.includes('Salvato')) return { cell, status };
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return { cell: document.querySelector('#gridHost [data-address=A1]')?.value || '', status: document.querySelector('#statusMessage')?.textContent || '' };
  })()`);
  assert.equal(saved?.cell, 'OFFLINE_LOCAL_EDIT_MARKER', 'Studio Fogli deve consentire modifiche offline.');
  assert.ok(saved?.status.includes('Salvato'), 'La modifica offline deve restare salvata localmente.');
  console.log('Studio web offline shell browser smoke: passed');
} catch (error) {
  console.error(stderr);
  throw error;
} finally {
  socket?.close();
  if (!spawnError && child.exitCode === null && child.signalCode === null) {
    const exited = new Promise(resolveExit => child.once('exit', resolveExit));
    child.kill('SIGTERM');
    await Promise.race([exited, delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) {
      const forcedExit = new Promise(resolveExit => child.once('exit', resolveExit));
      child.kill('SIGKILL');
      await forcedExit;
    }
  }
  await new Promise(resolveClose => server.close(resolveClose));
  await rm(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
}
