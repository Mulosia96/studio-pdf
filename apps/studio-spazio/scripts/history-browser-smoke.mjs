import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const appRoot = join(repoRoot, "apps", "studio-spazio");
const electron = process.env.ELECTRON_BINARY || join(appRoot, "node_modules", ".bin", "electron");
const userData = await mkdtemp(join(tmpdir(), "studio-spazio-history-"));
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
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${userData}`,
  "."
], { cwd: appRoot, stdio: ["ignore", "ignore", "pipe"] });
let stderr = "";
child.stderr.setEncoding("utf8");
child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-6000); });

let socket;
try {
  let target;
  const startupDeadline = Date.now() + 60000;
  while (Date.now() < startupDeadline) {
    if (child.exitCode !== null) throw new Error(`Electron è terminato con codice ${child.exitCode}.`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      target = targets.find(item => item.type === "page");
      if (target?.webSocketDebuggerUrl) break;
    } catch { /* Attende l'avvio del renderer Electron. */ }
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
    const { resolve: resolveRequest, reject: rejectRequest } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) rejectRequest(new Error(message.error.message));
    else resolveRequest(message);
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
    const result = response.result?.result;
    if (response.result?.exceptionDetails) {
      throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text);
    }
    return result?.value;
  };

  let ready = false;
  const appDeadline = Date.now() + 30000;
  while (!ready && Date.now() < appDeadline) {
    ready = await evaluate("Boolean(window.spazioLocal && document.querySelector('#history-button'))").catch(() => false);
    if (!ready) await delay(150);
  }
  assert.equal(ready, true, "Studio Spazio deve esporre IndexedDB e il pulsante Cronologia");
  const smokeId = `history-smoke-${process.pid}`;
  const result = await evaluate(`(async () => {
    const api = window.spazioLocal;
    const id = ${JSON.stringify(smokeId)};
    const launch = document.querySelector(".studio-launch-screen");
    if (launch) launch.hidden = true;
    const now = new Date().toISOString();
    await api.save("notes", { id, title: "Versione A", body: "prima", created: now, updated: now });
    await api.save("notes", { id, title: "Versione B", body: "dopo", created: now, updated: new Date().toISOString() });
    const versions = await api.listHistory();
    const previous = versions.find(version => version.content.notes.some(note => note.id === id && note.title === "Versione A"));
    if (!previous) throw new Error("Snapshot precedente non trovato in IndexedDB.");
    window.confirm = () => true;
    document.querySelector("#history-button").click();
    let restoreButton;
    for (let attempt = 0; attempt < 40 && !restoreButton; attempt++) {
      restoreButton = [...document.querySelectorAll("[data-history-restore]")].find(button => button.dataset.historyRestore === previous.id);
      if (!restoreButton) await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!restoreButton) throw new Error("La versione non appare nel pannello Cronologia.");
    restoreButton.click();
    let note;
    for (let attempt = 0; attempt < 60; attempt++) {
      note = (await api.all("notes")).find(item => item.id === id);
      if (note?.title === "Versione A" && !document.querySelector("#history-dialog").open) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const finalHistory = await api.listHistory();
    return {
      restoredTitle: note?.title,
      currentVersionKept: finalHistory.some(version => version.content.notes.some(item => item.id === id && item.title === "Versione B")),
      dialogClosed: !document.querySelector("#history-dialog").open
    };
  })()`);
  assert.equal(result?.restoredTitle, "Versione A", "Il ripristino deve ripristinare il contenuto precedente.");
  assert.equal(result?.currentVersionKept, true, "Prima del ripristino va conservata la versione corrente.");
  assert.equal(result?.dialogClosed, true, "Il pannello deve chiudersi dopo il ripristino.");
  console.log("Studio Spazio IndexedDB browser smoke: passed");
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
