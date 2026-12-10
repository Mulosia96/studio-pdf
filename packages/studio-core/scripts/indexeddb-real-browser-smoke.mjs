import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const electron = process.env.ELECTRON_BINARY || join(repoRoot, "apps", "studio-documenti", "node_modules", ".bin", "electron");
const storeModule = await readFile(join(repoRoot, "packages", "studio-core", "src", "local-draft-store.js"), "utf8");
const profile = await mkdtemp(join(tmpdir(), "studio-core-indexeddb-smoke-"));
const runner = join(profile, "runner");
await mkdir(runner, { recursive: true });
await writeFile(join(runner, "package.json"), JSON.stringify({
  name: "studio-core-indexeddb-smoke",
  version: "1.0.0",
  private: true,
  main: "main.cjs"
}), "utf8");
await writeFile(join(runner, "local-draft-store.js"), storeModule, "utf8");

const page = [
  "<!doctype html>",
  "<meta charset=\"utf-8\">",
  "<title>Studio Core IndexedDB smoke</title>",
  "<script type=\"module\">",
  "import { createLocalDraftStore } from './local-draft-store.js';",
  "window.__idbSmoke = { state: 'started' };",
  "const url = new URL(location.href);",
  "const product = url.searchParams.get('product') || 'documenti';",
  "const documentId = url.searchParams.get('document') || 'draft-' + Date.now();",
  "const store = createLocalDraftStore({ product });",
  "(async () => {",
  "  if (url.searchParams.get('verify') !== '1') {",
  "    const first = await store.save({ documentId, body: 'version-one' }, { title: 'Bozza IndexedDB' });",
  "    const second = await store.save({ documentId, body: 'version-two' }, { title: 'Bozza IndexedDB' });",
  "    const peerDocumentId = documentId + '-fogli';",
  "    await createLocalDraftStore({ product: 'fogli' }).save({ documentId: peerDocumentId, cells: [['dato']] }, { title: 'Foglio IndexedDB' });",
  "    url.searchParams.set('product', product);",
  "    url.searchParams.set('document', documentId);",
  "    url.searchParams.set('verify', '1');",
  "    url.searchParams.set('firstBackend', first.backend);",
  "    url.searchParams.set('secondBackend', second.backend);",
  "    location.replace(url.href);",
  "    return;",
  "  }",
  "  const active = await store.loadActive();",
  "  const current = await store.load(documentId);",
  "  const history = await store.listHistory(documentId);",
  "  const recent = await store.listRecent();",
  "  const restored = await store.restoreHistory(documentId, 1);",
  "  const afterRestore = await store.load(documentId);",
  "  const suiteRecent = await store.listSuiteRecent();",
  "  const peerDocumentId = documentId + '-fogli';",
  "  window.__idbSmoke = {",
  "    ok: true,",
  "    firstBackend: url.searchParams.get('firstBackend'),",
  "    secondBackend: url.searchParams.get('secondBackend'),",
  "    activeBody: active?.body,",
  "    currentBody: current?.body,",
  "    historyRevisions: history.map(record => Number(record.revision)),",
  "    recentCount: recent.length,",
  "    suiteRecentCount: suiteRecent.length,",
  "    suiteHasDocumenti: suiteRecent.some(record => record.product === product && record.documentId === documentId),",
  "    suiteHasFogli: suiteRecent.some(record => record.product === 'fogli' && record.documentId === peerDocumentId),",
  "    suiteMetadataOnly: suiteRecent.every(record => !Object.hasOwn(record, 'content')),",
  "    restoredBody: restored?.body,",
  "    afterRestoreBody: afterRestore?.body",
  "  };",
  "})().catch(error => { window.__idbSmoke = { error: error.stack || error.message }; });",
  "</script>"
].join("\n");
await writeFile(join(runner, "index.html"), page, "utf8");
const mainSource = [
  "const { app, BrowserWindow } = require('electron');",
  "const page = " + JSON.stringify(join(runner, "index.html")) + ";",
  "app.whenReady().then(async () => {",
  "  const window = new BrowserWindow({ width: 800, height: 600, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });",
  "  await window.loadFile(page);",
  "});",
  "app.on('window-all-closed', () => app.quit());"
].join("\n") + "\n";
await writeFile(join(runner, "main.cjs"), mainSource, "utf8");

const portProbe = createServer();
await new Promise((resolveListen, reject) => {
  portProbe.once("error", reject);
  portProbe.listen(0, "127.0.0.1", resolveListen);
});
const port = portProbe.address().port;
await new Promise((resolveClose, reject) => portProbe.close(error => error ? reject(error) : resolveClose()));

const child = spawn(electron, [
  "--no-sandbox",
  "--disable-gpu",
  "--remote-debugging-port=" + port,
  "--user-data-dir=" + profile,
  runner
], { cwd: runner, stdio: ["ignore", "ignore", "pipe"] });
let stderr = "";
child.stderr.setEncoding("utf8");
child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-6000); });
let socket;

try {
  let target;
  const startupDeadline = Date.now() + 60000;
  while (Date.now() < startupDeadline) {
    if (child.exitCode !== null) throw new Error("Electron è terminato con codice " + child.exitCode + ".");
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/list");
      const targets = await response.json();
      target = targets.find(item => item.type === "page");
      if (target?.webSocketDebuggerUrl) break;
    } catch { /* Attende l'avvio del renderer. */ }
    await delay(250);
  }
  if (!target?.webSocketDebuggerUrl) throw new Error("Renderer Electron non disponibile entro 60 secondi.");

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolveOpen, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timeout apertura DevTools Protocol.")), 10000);
    socket.addEventListener("open", () => { clearTimeout(timeout); resolveOpen(); }, { once: true });
    socket.addEventListener("error", () => { clearTimeout(timeout); reject(new Error("Connessione DevTools Protocol fallita.")); }, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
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
  await send("Runtime.enable");
  const evaluate = async expression => {
    const response = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    });
    if (response.result?.exceptionDetails) {
      throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text);
    }
    return response.result?.result?.value;
  };

  let result;
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    result = await evaluate("window.__idbSmoke || null").catch(() => null);
    if (result?.ok || result?.error) break;
    await delay(200);
  }
  if (result?.error) throw new Error(result.error);
  assert.equal(result?.ok, true, "Il browser deve completare il ciclo IndexedDB dopo il ricaricamento.");
  assert.equal(result.firstBackend, "indexedDB", "Il primo salvataggio deve usare IndexedDB reale.");
  assert.equal(result.secondBackend, "indexedDB", "La seconda revisione deve usare IndexedDB reale.");
  assert.equal(result.activeBody, "version-two", "La bozza attiva deve sopravvivere al ricaricamento.");
  assert.equal(result.currentBody, "version-two", "Il contenuto corrente deve sopravvivere al ricaricamento.");
  assert.ok(result.historyRevisions.includes(1), "La cronologia deve conservare la prima revisione.");
  assert.equal(result.recentCount, 1, "Il catalogo deve ritrovare la bozza dopo il ricaricamento.");
  assert.equal(result.suiteRecentCount, 2, "Il catalogo multi-prodotto deve riunire le due bozze recenti.");
  assert.equal(result.suiteHasDocumenti, true, "Il catalogo deve includere la bozza Documenti.");
  assert.equal(result.suiteHasFogli, true, "Il catalogo deve includere la bozza Fogli.");
  assert.equal(result.suiteMetadataOnly, true, "Il catalogo condiviso non deve esporre i contenuti.");
  assert.equal(result.restoredBody, "version-one", "Il ripristino deve restituire la prima revisione.");
  assert.equal(result.afterRestoreBody, "version-one", "La revisione ripristinata deve diventare la bozza attiva.");
  console.log("Studio Core IndexedDB browser smoke: passed");
} catch (error) {
  console.error(stderr);
  throw error;
} finally {
  socket?.close();
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise(resolveExit => child.once("exit", resolveExit));
    child.kill("SIGTERM");
    await Promise.race([exited, delay(5000)]);
    if (child.exitCode === null && child.signalCode === null) {
      const forcedExit = new Promise(resolveExit => child.once("exit", resolveExit));
      child.kill("SIGKILL");
      await forcedExit;
    }
  }
  await delay(250);
  await rm(profile, { recursive: true, force: true });
}
