import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const appRoot = join(repoRoot, "apps", "studio-presentazioni");
const electron = process.env.ELECTRON_BINARY || join(appRoot, "node_modules", ".bin", "electron");
const rendererIndex = join(appRoot, "out", "renderer", "index.html");
const recoveryMarker = "PPTX_STORAGE_ERROR_RECOVERY_MARKER";

const userData = await mkdtemp(join(tmpdir(), "studio-xlsx-ui-smoke-"));
const runnerRoot = join(userData, "runner");
await mkdir(runnerRoot, { recursive: true });
await writeFile(join(runnerRoot, "package.json"), JSON.stringify({
  name: "studio-presentazioni-storage-error-ui-smoke",
  version: "1.0.0",
  private: true,
  main: "main.cjs"
}), "utf8");
const runnerMain = [
  "const { app, BrowserWindow } = require('electron');",
  "const rendererPath = " + JSON.stringify(rendererIndex) + ";",
  "app.whenReady().then(async () => {",
  "  const window = new BrowserWindow({ width: 1280, height: 900, show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });",
  "  await window.loadFile(rendererPath);",
  "});",
  "app.on('window-all-closed', () => app.quit());"
].join("\n") + "\n";
await writeFile(join(runnerRoot, "main.cjs"), runnerMain, "utf8");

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
  "--user-data-dir=" + userData,
  runnerRoot
], { cwd: runnerRoot, stdio: ["ignore", "ignore", "pipe"] });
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
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: [
      "Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });",
      "Object.defineProperty(Storage.prototype, 'setItem', { configurable: true, value: function() { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); } });"
    ].join("\n")
  });
  await send("Page.reload");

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
  const reimportFile = async (selector, filePath) => {
    await send("DOM.enable");
    const documentNode = await send("DOM.getDocument", { depth: -1 });
    const inputNode = await send("DOM.querySelector", { nodeId: documentNode.result.root.nodeId, selector });
    if (!inputNode.result.nodeId) throw new Error("Input file non trovato per la riapertura in Studio.");
    await send("DOM.setFileInputFiles", { files: [filePath], nodeId: inputNode.result.nodeId });
    await evaluate("document.querySelector(" + JSON.stringify(selector) + ").dispatchEvent(new Event('change', { bubbles: true }))");
  };


  let ready = false;
  const readyDeadline = Date.now() + 30000;
  while (!ready && Date.now() < readyDeadline) {
    ready = await evaluate("document.readyState === 'complete' && Boolean(document.querySelector('#pptxInput') && document.querySelector('#slideStage'))").catch(() => false);
    if (!ready) await delay(150);
  }
  assert.equal(ready, true, "Studio Presentazioni deve caricare l'editor dopo aver disattivato entrambi i salvataggi locali.");

  const expression = [
    "(async () => {",
    "  const marker = " + JSON.stringify(recoveryMarker) + ";",
    "  const expected = 'Il salvataggio locale non è riuscito. Esporta una copia del documento.';",
    "  const launch = document.querySelector('.studio-launch-screen');",
    "  if (launch) launch.hidden = true;",
    "  document.querySelector('#addTextButton').click();",
    "  const objectText = document.querySelector('#objectText');",
    "  if (objectText.disabled) throw new Error('L’aggiunta di testo non ha selezionato l’oggetto.');",
    "  objectText.value = marker;",
    "  objectText.dispatchEvent(new Event('input', { bubbles: true }));",
    "  let status = '';",
    "  for (let attempt = 0; attempt < 120; attempt++) {",
    "    status = document.querySelector('#statusMessage')?.textContent || '';",
    "    if (status === expected) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  window.confirm = () => true;",
    "  const nativeClick = HTMLAnchorElement.prototype.click;",
    "  HTMLAnchorElement.prototype.click = function() {",
    "    if (this.download && this.download.toLowerCase().endsWith('.pptx')) {",
    "      window.__recoveryDownload = { name: this.download };",
    "      fetch(this.href).then(response => response.arrayBuffer()).then(buffer => {",
    "        const content = new Uint8Array(buffer);",
    "        let binary = '';",
    "        for (let offset = 0; offset < content.length; offset += 0x8000) binary += String.fromCharCode(...content.subarray(offset, offset + 0x8000));",
    "        window.__recoveryDownload.base64 = btoa(binary);",
    "      }).catch(error => { window.__recoveryDownload.error = error.message; });",
    "      return;",
    "    }",
    "    nativeClick.call(this);",
    "  };",
    "  document.querySelector('#exportButton').click();",
    "  for (let attempt = 0; attempt < 120; attempt++) {",
    "    if (window.__recoveryDownload?.base64 || window.__recoveryDownload?.error) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  if (window.__recoveryDownload?.error) throw new Error(window.__recoveryDownload.error);",
    "  if (!window.__recoveryDownload?.base64) throw new Error('L’export manuale PPTX non ha prodotto un file.');",
    "  return { expected, status, fileName: window.__recoveryDownload.name, pptxBase64: window.__recoveryDownload.base64 };",
    "})()"
  ].join("\n");

  const result = await evaluate(expression);
  assert.equal(result?.status, result?.expected, "Studio Presentazioni deve mostrare il messaggio di recupero per il salvataggio locale.");
  assert.ok(result?.fileName.endsWith(".pptx"), "Deve restare possibile esportare una copia PPTX.");
  const exported = Buffer.from(result.pptxBase64, "base64");
  const zip = await JSZip.loadAsync(exported);
  const slideXml = await zip.file("ppt/slides/slide1.xml")?.async("text");
  assert.ok(slideXml?.includes(recoveryMarker), "La copia PPTX deve contenere la modifica non salvata localmente.");
  console.log("Studio Presentazioni storage failure recovery UI: passed");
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
  await rm(userData, { recursive: true, force: true });
}
