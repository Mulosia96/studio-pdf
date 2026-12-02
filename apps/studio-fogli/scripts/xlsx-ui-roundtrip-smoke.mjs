import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { writeXlsx } from "../src/renderer/src/xlsx.js";
import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const appRoot = join(repoRoot, "apps", "studio-fogli");
const electron = process.env.ELECTRON_BINARY || join(appRoot, "node_modules", ".bin", "electron");
const rendererIndex = join(appRoot, "out", "renderer", "index.html");
const originalMarker = "XLSX_ORIGINAL_MARKER";
const editedMarker = "XLSX_EDITED_MARKER";
const fixture = Buffer.from(await writeXlsx({
  name: "xlsx-ui-fixture", active: 0, conversionWarnings: [],
  sheets: [
    { name: "Dati", rows: 3, cols: 3, cells: {
      A1: { raw: originalMarker, style: { bold: true, italic: true, fontFamily: "Arial", fontSize: 14, color: "#123456", fill: "#FFF2CC", align: "center" } },
      A2: { raw: "2", style: {} }, B2: { raw: "3", style: {} },
      C2: { raw: "=SOMMA(A2:B2)", style: {} }
    } },
    { name: "Note", rows: 2, cols: 2, cells: { A1: { raw: "XLSX_SECOND_SHEET", style: {} } } }
  ]
}));
const fixtureBase64 = fixture.toString("base64");
const userData = await mkdtemp(join(tmpdir(), "studio-xlsx-ui-smoke-"));
await writeFile(join(userData, "xlsx-ui-fixture.xlsx"), fixture);
const runnerRoot = join(userData, "runner");
await mkdir(runnerRoot, { recursive: true });
await writeFile(join(runnerRoot, "package.json"), JSON.stringify({
  name: "studio-documenti-ui-smoke",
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
    await evaluate("(() => { window.__xlsxChangeCount = 0; document.querySelector(" + JSON.stringify(selector) + ").addEventListener('change', () => { window.__xlsxChangeCount += 1; }); })()");
    await send("DOM.setFileInputFiles", { files: [filePath], nodeId: inputNode.result.nodeId });
    if (!await evaluate("window.__xlsxChangeCount")) {
      await evaluate("document.querySelector(" + JSON.stringify(selector) + ").dispatchEvent(new Event('change', { bubbles: true }))");
    }
  };


  let ready = false;
  const readyDeadline = Date.now() + 30000;
  while (!ready && Date.now() < readyDeadline) {
    ready = await evaluate("document.readyState === 'complete' && Boolean(document.querySelector('#fileInput') && document.querySelector('#gridHost [data-address]'))").catch(() => false);
    if (!ready) await delay(150);
  }
  assert.equal(ready, true, "Studio Fogli deve caricare la griglia e l'input XLSX.");

  const expression = [
    "(async () => {",
    "  const original = " + JSON.stringify(originalMarker) + ";",
    "  const edited = " + JSON.stringify(editedMarker) + ";",
    "  const grid = document.querySelector('#gridHost');",
    "  let importedValue = null;",
    "  for (let attempt = 0; attempt < 120; attempt++) {",
    "    importedValue = grid.querySelector('[data-address=\"A1\"]')?.value ?? null;",
    "    if (importedValue === original) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  if (importedValue !== original) return { importTimedOut: true, readyState: document.readyState, gridText: grid.innerText.slice(0, 180), status: document.querySelector('#statusMessage')?.textContent, toast: document.querySelector('#toast')?.textContent };",
    "  const formula = document.querySelector('#formulaInput');",
    "  formula.value = edited;",
    "  formula.dispatchEvent(new Event('input', { bubbles: true }));",
    "  formula.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));",
    "  await new Promise(resolve => setTimeout(resolve, 150));",
    "  const afterEdit = grid.querySelector('[data-address=\"A1\"]')?.value ?? '';",
    "  const importedCell = grid.querySelector('[data-address=A1]')?.closest('td');",
    "  const boldImported = importedCell?.classList.contains('bold-cell') || false;",
    "  const italicImported = grid.querySelector('[data-address=A1]')?.style.fontStyle === 'italic';",
    "  const fillImported = importedCell?.style.backgroundColor === 'rgb(255, 242, 204)';",
    "  const importedSheetCount = document.querySelector('#sheetList')?.children.length || 0;",
    "  window.confirm = () => true;",
    "  const nativeClick = HTMLAnchorElement.prototype.click;",
    "  HTMLAnchorElement.prototype.click = function() {",
    "    if (this.download && this.download.toLowerCase().endsWith('.xlsx')) {",
    "      window.__xlsxDownload = { name: this.download };",
    "      fetch(this.href).then(response => response.arrayBuffer()).then(buffer => {",
    "        const content = new Uint8Array(buffer);",
    "        let binary = '';",
    "        for (let offset = 0; offset < content.length; offset += 0x8000) binary += String.fromCharCode(...content.subarray(offset, offset + 0x8000));",
    "        window.__xlsxDownload.base64 = btoa(binary);",
    "      }).catch(error => { window.__xlsxDownload.error = error.message; });",
    "      return;",
    "    }",
    "    nativeClick.call(this);",
    "  };",
    "  document.querySelector('#xlsxButton').click();",
    "  for (let attempt = 0; attempt < 120; attempt++) {",
    "    if (window.__xlsxDownload?.base64 || window.__xlsxDownload?.error) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  if (window.__xlsxDownload?.error) throw new Error(window.__xlsxDownload.error);",
    "  if (!window.__xlsxDownload?.base64) throw new Error('Il pulsante Esporta XLSX non ha prodotto un file scaricabile.');",
    "  return { importedValue, afterEdit, boldImported, italicImported, fillImported, importedSheetCount, fileName: window.__xlsxDownload.name, xlsxBase64: window.__xlsxDownload.base64 };",
    "})()"
  ].join("\n");

  await send("DOM.enable");
  const documentNode = await send("DOM.getDocument", { depth: -1 });
  const inputNode = await send("DOM.querySelector", { nodeId: documentNode.result.root.nodeId, selector: "#fileInput" });
  if (!inputNode.result.nodeId) throw new Error("Input file XLSX non trovato nel renderer.");
  await evaluate("(() => { window.__xlsxChangeCount = 0; document.querySelector('#fileInput').addEventListener('change', () => { window.__xlsxChangeCount += 1; }); })()");
  await send("DOM.setFileInputFiles", { files: [join(userData, "xlsx-ui-fixture.xlsx")], nodeId: inputNode.result.nodeId });
  if (!await evaluate("window.__xlsxChangeCount")) {
    await evaluate("document.querySelector('#fileInput').dispatchEvent(new Event('change', { bubbles: true }))");
  }

  const result = await evaluate(expression);
  if (result?.importTimedOut) throw new Error("Diagnostica import XLSX: " + JSON.stringify(result));
  assert.equal(result?.importedValue, originalMarker, "Il file XLSX deve essere importato nella griglia.");
  assert.equal(result?.afterEdit, editedMarker, "Il valore deve poter essere modificato nella barra della formula.");
  assert.equal(result?.boldImported, true, "Il grassetto deve essere visibile dopo l’import.");
  assert.equal(result?.italicImported, true, "Il corsivo deve essere visibile dopo l’import.");
  assert.equal(result?.fillImported, true, "Il colore di riempimento deve essere visibile dopo l’import.");
  assert.equal(result?.importedSheetCount, 2, "Il file deve importare entrambi i fogli.");
  assert.equal(result?.fileName, "xlsx-ui-fixture.xlsx", "Il pulsante Esporta XLSX deve produrre il file corretto.");
  const exported = Buffer.from(result.xlsxBase64, "base64");
  const zip = await JSZip.loadAsync(exported);
  const worksheetXml = await zip.file("xl/worksheets/sheet1.xml")?.async("text");
  assert.ok(worksheetXml, "L’export deve contenere il primo foglio XLSX.");
  const worksheet = new DOMParser().parseFromString(worksheetXml, "application/xml");
  const workbookXml = await zip.file("xl/workbook.xml")?.async("text");
  const workbook = new DOMParser().parseFromString(workbookXml, "application/xml");
  assert.equal(workbook.getElementsByTagName("sheet").length, 2, "L’export deve contenere entrambi i fogli.");
  const stylesXml = await zip.file("xl/styles.xml")?.async("text");
  const styles = new DOMParser().parseFromString(stylesXml, "application/xml");
  assert.ok(styles.getElementsByTagName("b").length > 0, "L’export deve conservare il grassetto.");
  const cell = address => Array.from(worksheet.getElementsByTagName("c")).find(item => item.getAttribute("r") === address);
  assert.equal(cell("A1")?.getElementsByTagName("t")[0]?.textContent, editedMarker, "L’XLSX esportato deve contenere il valore modificato dopo la riapertura del pacchetto.");
  assert.equal(cell("C2")?.getElementsByTagName("f")[0]?.textContent, "SUM(A2:B2)", "L’export deve mantenere la formula nel formato OOXML.");
  assert.equal(cell("C2")?.getElementsByTagName("v")[0]?.textContent, "5", "L’export deve conservare il valore calcolato della formula.");
  await evaluate("(() => { const formula = document.querySelector('#formulaInput'); formula.value = 'BEFORE_REIMPORT_MARKER'; formula.dispatchEvent(new Event('input', { bubbles: true })); formula.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true; })()");
  const exportedPath = join(userData, "xlsx-ui-exported.xlsx");
  await writeFile(exportedPath, exported);
  await reimportFile("#fileInput", exportedPath);
  const reopenedValue = await evaluate("(async () => { const marker = " + JSON.stringify(editedMarker) + "; for (let attempt = 0; attempt < 120; attempt++) { const value = document.querySelector('#gridHost [data-address=\\\"A1\\\"]')?.value || ''; if (value === marker) return value; await new Promise(resolve => setTimeout(resolve, 100)); } return ''; })()");
  assert.equal(reopenedValue, editedMarker, "L’XLSX esportato deve riaprirsi in Studio con il valore modificato.");
  const reopenedBold = await evaluate("document.querySelector(\'#gridHost [data-address=A1]\')?.closest(\'td\')?.classList.contains(\'bold-cell\') || false");
  const reopenedSheetCount = await evaluate("document.querySelector(\'#sheetList\')?.children.length || 0");
  assert.equal(reopenedBold, true, "Il grassetto deve sopravvivere al round-trip UI.");
  assert.equal(reopenedSheetCount, 2, "Entrambi i fogli devono riaprirsi in Studio.");
  const reopenedFormulaValue = await evaluate("document.querySelector('#gridHost [data-address=C2]')?.value || ''");
  const reopenedFormula = await evaluate("document.querySelector('#formulaInput')?.value || ''");
  assert.equal(reopenedFormulaValue, "5", "Il valore calcolato deve sopravvivere al round-trip UI.");
  assert.equal(reopenedFormula, editedMarker, "La barra della formula deve mantenere la cella modificata selezionata dopo la riapertura.");
  await evaluate("(() => { const toast = document.querySelector('#toast'); new MutationObserver(() => { const message = toast?.textContent?.trim(); if (message) window.__officeXlsxToast = message; }).observe(toast, { childList: true, characterData: true, subtree: true }); window.__officeXlsxToast = ''; })()");
  await reimportFile("#fileInput", join(repoRoot, "test", "fixtures", "office-samples", "microsoft-sales-template.xlsx"));
  const officeSample = await evaluate("(async () => { const readSheets = () => Array.from(document.querySelectorAll('#sheetList .sheet-tab'), tab => tab.children[1]?.textContent.trim() || ''); for (let attempt = 0; attempt < 120; attempt++) { const sheets = readSheets(); if (sheets.length === 3 && window.__officeXlsxToast) return { sheets, toast: window.__officeXlsxToast }; await new Promise(resolve => setTimeout(resolve, 100)); } return { sheets: readSheets(), toast: window.__officeXlsxToast || '' }; })()");
  assert.deepEqual(officeSample.sheets, ["Template", "Output", "Sheet1"], "Il campione Office XLSX deve aprirsi nell’interfaccia con tutti e tre i fogli.");
  assert.match(officeSample.toast, /avvisi|Verifica prima di esportare/i, "L’interfaccia deve segnalare le parti avanzate del campione Office.");
  const officeVisualStyles = await evaluate("(() => { document.querySelectorAll('#sheetList .sheet-tab')[1]?.click(); const fill = address => document.querySelector('#gridHost [data-address=\\\"' + address + '\\\"]')?.closest('td')?.style.backgroundColor || ''; return { header: fill('B4'), stripe: fill('B5'), plain: fill('B6'), low: fill('C9'), high: fill('C7') }; })()");
  assert.deepEqual(officeVisualStyles, { header: "rgb(68, 114, 196)", stripe: "rgb(217, 225, 242)", plain: "", low: "rgb(248, 105, 107)", high: "rgb(99, 190, 123)" }, "L’intestazione, le bande tabella e la scala colore devono corrispondere al campione Excel nella griglia Studio.");
  const conversionWarning = await evaluate("(async () => { window.__officeXlsxExportWarning = ''; window.confirm = message => { window.__officeXlsxExportWarning = message; return false; }; document.querySelector('#xlsxButton').click(); for (let attempt = 0; attempt < 100; attempt++) { if (window.__officeXlsxExportWarning) break; await new Promise(resolve => setTimeout(resolve, 50)); } return window.__officeXlsxExportWarning; })()");
  assert.match(conversionWarning, /formattazione condizionale|tabelle Excel|grafici/i, "Prima di esportare il campione XLSX la UI deve mostrare i dettagli della conversione.");
  if (process.env.STUDIO_OFFICE_ROUNDTRIP_DIR) {
    const sampleExport = await evaluate("(async () => { window.__xlsxDownload = null; window.confirm = () => true; document.querySelector('#xlsxButton').click(); for (let attempt = 0; attempt < 120; attempt++) { if (window.__xlsxDownload?.base64 || window.__xlsxDownload?.error) break; await new Promise(resolve => setTimeout(resolve, 100)); } return window.__xlsxDownload || null; })()");
    if (!sampleExport?.base64) throw new Error("Export del campione XLSX non riuscito: " + JSON.stringify(sampleExport));
    const exportedArchive = await JSZip.loadAsync(Buffer.from(sampleExport.base64, "base64"));
    const exportedStyles = await exportedArchive.file("xl/styles.xml")?.async("text");
    for (const color of ["FF4472C4", "FFD9E1F2", "FFF8696B", "FF63BE7B"]) {
      assert.ok(exportedStyles?.includes('rgb="' + color + '"'), "L’export deve includere il colore statico " + color + ".");
    }
    await mkdir(process.env.STUDIO_OFFICE_ROUNDTRIP_DIR, { recursive: true });
    await writeFile(join(process.env.STUDIO_OFFICE_ROUNDTRIP_DIR, "studio-roundtrip.xlsx"), Buffer.from(sampleExport.base64, "base64"));
  }
  console.log("Studio Fogli XLSX UI round-trip: passed");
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
