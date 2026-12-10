import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const appRoot = join(repoRoot, "apps", "studio-spazio");
const electronCandidates = process.env.ELECTRON_BINARY ? [process.env.ELECTRON_BINARY] : process.platform === "win32"
  ? [join(appRoot, "node_modules", "electron", "dist", "electron.exe"), join(repoRoot, "node_modules", "electron", "dist", "electron.exe"), join(appRoot, "node_modules", ".bin", "electron.cmd"), join(repoRoot, "node_modules", ".bin", "electron.cmd")]
  : [join(appRoot, "node_modules", ".bin", "electron"), join(repoRoot, "node_modules", ".bin", "electron")];
const electron = electronCandidates.find(existsSync) || electronCandidates[0];
if (!electron || !existsSync(electron)) throw new Error("Electron non è installato. Esegui pnpm install o imposta ELECTRON_BINARY.");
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

  const waitUntil = async (expression, message, timeout = 10000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await evaluate(expression).catch(() => false)) return;
      await delay(100);
    }
    throw new Error(message);
  };

  const click = async selector => {
    const clicked = await evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) return false; element.click(); return true; })()`);
    assert.equal(clicked, true, `Elemento non trovato: ${selector}`);
  };

  const setValue = async (selector, value) => {
    const updated = await evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); if (!element) return false; element.value = ${JSON.stringify(value)}; element.dispatchEvent(new Event("input", { bubbles: true })); element.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
    assert.equal(updated, true, `Campo non trovato: ${selector}`);
  };

  let ready = false;
  const appDeadline = Date.now() + 30000;
  while (!ready && Date.now() < appDeadline) {
    ready = await evaluate("Boolean(window.spazioLocal && document.querySelector('#history-button'))").catch(() => false);
    if (!ready) await delay(150);
  }
  assert.equal(ready, true, "Studio Spazio deve esporre IndexedDB e il pulsante Cronologia");
  const smokeId = `history-smoke-${process.pid}`;

  await evaluate(`(() => {
    const input = document.querySelector(".studio-launch-screen input");
    const button = [...document.querySelectorAll(".studio-launch-screen button")].find(item => item.textContent.includes("Crea il tuo spazio"));
    if (!input || !button) throw new Error("La schermata di avvio non espone il flusso per creare uno spazio.");
    input.value = "Spazio test";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    button.click();
  })()`);
  await waitUntil("document.querySelector('.studio-launch-screen')?.hidden === true", "La schermata di avvio non si è chiusa.");

  await click('.content [data-action="note"]');
  await waitUntil("document.querySelector('#entry-dialog')?.open && document.querySelector('#f-body')", "Il modulo per il nuovo appunto non si è aperto.");
  await setValue("#f-title", `Appunto smoke ${process.pid}`);
  await evaluate(`(() => { const editor = document.querySelector("#f-body"); editor.innerHTML = "<p>Contenuto di verifica locale.</p>"; editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "x" })); })()`);
  await click('#entry-form button[type="submit"]');
  await waitUntil(`!document.querySelector('#entry-dialog')?.open && document.body.innerText.includes(${JSON.stringify(`Appunto smoke ${process.pid}`)})`, "L’appunto non è stato salvato e mostrato nella home.");

  await click('.sidebar [data-view="progetti"]');
  await click('.content [data-action="project"]');
  await waitUntil("document.querySelector('#entry-dialog')?.open && document.querySelector('#f-project-description')", "Il modulo per il nuovo progetto non si è aperto.");
  await setValue("#f-title", `Progetto smoke ${process.pid}`);
  await setValue("#f-project-description", "Progetto locale per verificare Kanban, date e timer.");
  await click('#entry-form button[type="submit"]');
  await waitUntil(`!document.querySelector('#entry-dialog')?.open && (await window.spazioLocal.all('projects')).some(item => item.title === ${JSON.stringify(`Progetto smoke ${process.pid}`)})`, "Il progetto non è stato salvato.");
  const projectId = await evaluate(`(await window.spazioLocal.all("projects")).find(item => item.title === ${JSON.stringify(`Progetto smoke ${process.pid}`)}).id`);

  await click('.sidebar [data-view="attivita"]');
  await click('.content [data-action="task"]');
  await waitUntil("document.querySelector('#entry-dialog')?.open && document.querySelector('#f-due')", "Il modulo per la nuova attività non si è aperto.");
  await setValue("#f-title", `Attività smoke ${process.pid}`);
  await setValue("#f-project", projectId);
  await evaluate(`(() => { const start = new Date(); const end = new Date(start.getTime() + 2 * 86400000); const iso = date => { const y = date.getFullYear(), m = String(date.getMonth()+1).padStart(2,"0"), d = String(date.getDate()).padStart(2,"0"); return y+"-"+m+"-"+d; }; const a = document.querySelector("#f-start-date"), b = document.querySelector("#f-due"); a.value = iso(start); b.value = iso(end); a.dispatchEvent(new Event("change", { bubbles:true })); b.dispatchEvent(new Event("change", { bubbles:true })); })()`);
  await click('#entry-form button[type="submit"]');
  await waitUntil(`!document.querySelector('#entry-dialog')?.open && (await window.spazioLocal.all('tasks')).some(item => item.title === ${JSON.stringify(`Attività smoke ${process.pid}`)})`, "L’attività non è stata salvata.");
  const taskId = await evaluate(`(await window.spazioLocal.all("tasks")).find(item => item.title === ${JSON.stringify(`Attività smoke ${process.pid}`)}).id`);

  await click('.sidebar [data-view="bacheca"]');
  await waitUntil(`Boolean(document.querySelector('[data-kanban-card="${taskId}"]'))`, "La nuova attività non appare nella bacheca.");
  await setValue(`[data-task-status="${taskId}"]`, "in-progress");
  await waitUntil(`(await window.spazioLocal.all("tasks")).find(item => item.id === ${JSON.stringify(taskId)})?.status === "in-progress"`, "Lo stato Kanban non è stato aggiornato.");
  await click(`[data-kanban-card="${taskId}"] [data-toggle-timer]`);
  await waitUntil(`Boolean((await window.spazioLocal.all("tasks")).find(item => item.id === ${JSON.stringify(taskId)})?.timerStartedAt)`, "Il timer attività non è partito.");
  await delay(1100);
  await click(`[data-kanban-card="${taskId}"] [data-toggle-timer]`);
  await waitUntil(`(await window.spazioLocal.all("timeEntries")).some(item => item.taskId === ${JSON.stringify(taskId)} && item.durationMs > 0)`, "La sessione di tempo non è stata salvata.");

  await click('.sidebar [data-view="progetti"]');
  await waitUntil(`Boolean(document.querySelector('.gantt-row') && document.body.innerText.includes(${JSON.stringify(`Progetto smoke ${process.pid}`)}))`, "Il Gantt del progetto non mostra l’attività pianificata.");

  await click('.sidebar [data-view="calendario"]');
  await waitUntil("Boolean(document.querySelector('.content [data-action=event]'))", "Il calendario non si è aperto.");
  await click('.content [data-action="event"]');
  await waitUntil("document.querySelector('#entry-dialog')?.open && document.querySelector('#f-start-date')", "Il modulo per il nuovo evento non si è aperto.");
  await setValue("#f-title", `Evento smoke ${process.pid}`);
  await click('#entry-form button[type="submit"]');
  await waitUntil(`!document.querySelector('#entry-dialog')?.open && (await window.spazioLocal.all('events')).some(item => item.title === ${JSON.stringify(`Evento smoke ${process.pid}`)})`, "L’evento non è stato salvato.");

  await send("Page.reload");
  await waitUntil("Boolean(window.spazioLocal && document.querySelector('#history-button'))", "Studio Spazio non è ripartito dopo il ricaricamento.");
  const persisted = await evaluate(`(async () => ({
    note: (await window.spazioLocal.all("notes")).some(item => item.title === ${JSON.stringify(`Appunto smoke ${process.pid}`)}),
    task: (await window.spazioLocal.all("tasks")).some(item => item.title === ${JSON.stringify(`Attività smoke ${process.pid}`)}),
    project: (await window.spazioLocal.all("projects")).some(item => item.title === ${JSON.stringify(`Progetto smoke ${process.pid}`)}),
    timeEntry: (await window.spazioLocal.all("timeEntries")).some(item => item.taskId === ${JSON.stringify(taskId)} && item.durationMs > 0),
    event: (await window.spazioLocal.all("events")).some(item => item.title === ${JSON.stringify(`Evento smoke ${process.pid}`)}),
    profile: localStorage.getItem("spazio-profile-name")
  }))()`);
  assert.deepEqual(persisted, { note: true, task: true, project: true, timeEntry: true, event: true, profile: "Spazio test" }, "Dati e profilo devono restare disponibili dopo il riavvio del renderer.");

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
  console.log("Studio Spazio UI smoke: avvio, appunti, progetti, Kanban, timer, calendario, persistenza e cronologia superati.");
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
