const { app, BrowserWindow } = require('electron');
const http = require('node:http');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const repositoryRoot = path.resolve(__dirname, '../..');
const draftStorePath = path.join(repositoryRoot, 'packages', 'studio-core', 'src', 'local-draft-store.js');
const userDataPath = path.join(os.tmpdir(), `studio-indexeddb-smoke-${process.pid}`);
fsSync.mkdirSync(userDataPath, { recursive: true });
app.setPath('userData', userDataPath);

const page = `<!doctype html>
<html lang="it">
<head><meta charset="utf-8"><title>Studio IndexedDB smoke</title></head>
<body><script type="module">
  import { createLocalDraftStore } from '/local-draft-store.js';

  async function run() {
    if (!globalThis.indexedDB) throw new Error('IndexedDB non è disponibile nel renderer Chromium.');
    const store = createLocalDraftStore({ product: 'smoke-indexeddb', legacyKey: null });
    const first = await store.save({ title: 'Bozza', text: 'Prima versione' }, { title: 'Bozza reale' });
    const id = first.documentId;
    const second = await store.save({ documentId: id, title: 'Bozza', text: 'Seconda versione' }, { title: 'Bozza reale' });

    const recent = await store.listRecent();
    const historyBeforeRestore = await store.listHistory(id);
    if (recent.length !== 1) throw new Error('Attesa una bozza recente, trovate ' + recent.length + '.');
    if (historyBeforeRestore.length !== 1 || historyBeforeRestore[0].content.text !== 'Prima versione') {
      throw new Error('La revisione precedente non è stata archiviata correttamente in IndexedDB.');
    }

    const restored = await store.restoreHistory(id, historyBeforeRestore[0].revision);
    const reopened = await store.load(id);
    const historyAfterRestore = await store.listHistory(id);
    if (restored?.text !== 'Prima versione' || reopened?.text !== 'Prima versione') {
      throw new Error('La bozza ripristinata non è stata salvata e riaperta correttamente.');
    }
    if (historyAfterRestore.length !== 2) throw new Error('Il ripristino non ha conservato entrambe le versioni precedenti.');

    if (first.backend !== 'indexedDB' || second.backend !== 'indexedDB') throw new Error('Il salvataggio non ha usato IndexedDB.');
    return { backend: second.backend, revisions: historyAfterRestore.map((item) => item.revision), restoredText: reopened.text };
  }

  window.__studioIndexedDbSmoke = run().then(
    (result) => ({ ok: true, result }),
    (error) => ({ ok: false, error: error?.stack || String(error) })
  );
</script></body></html>`;

let server;
let windowInstance;
let pollTimer;
let finished = false;

function finish(code, message) {
  if (finished) return;
  finished = true;
  clearInterval(pollTimer);
  if (message) (code === 0 ? console.log : console.error)(message);
  windowInstance?.destroy();
  server?.close();
  fsSync.rmSync(userDataPath, { recursive: true, force: true });
  app.exit(code);
}

app.whenReady().then(async () => {
  server = http.createServer(async (request, response) => {
    try {
      if (request.url === '/') {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        response.end(page);
        return;
      }
      if (request.url === '/local-draft-store.js') {
        response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        response.end(await fs.readFile(draftStorePath));
        return;
      }
      response.writeHead(404);
      response.end('Not found');
    } catch (error) {
      response.writeHead(500);
      response.end(String(error));
    }
  });

  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    windowInstance = new BrowserWindow({
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    windowInstance.loadURL(`http://127.0.0.1:${address.port}/`);

    const deadline = Date.now() + 15000;
    pollTimer = setInterval(async () => {
      if (Date.now() > deadline) return finish(1, 'Timeout durante la verifica di IndexedDB.');
      try {
        const status = await windowInstance.webContents.executeJavaScript(
          'window.__studioIndexedDbSmoke ? window.__studioIndexedDbSmoke : null'
        );
        if (!status) return;
        if (!status.ok) return finish(1, status.error);
        finish(0, `IndexedDB Chromium OK: ${JSON.stringify(status.result)}`);
      } catch (error) {
        finish(1, error?.stack || String(error));
      }
    }, 100);
  });
}).catch((error) => finish(1, error?.stack || String(error)));

app.on('window-all-closed', () => {
  if (!finished) finish(1, 'La finestra di test si è chiusa prima della verifica.');
});

