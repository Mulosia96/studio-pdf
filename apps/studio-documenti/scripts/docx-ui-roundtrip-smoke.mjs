import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Document, HeadingLevel, ImageRun, PageOrientation, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import mammoth from "mammoth";
import JSZip from "jszip";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const appRoot = join(repoRoot, "apps", "studio-documenti");
const electron = process.env.ELECTRON_BINARY || join(appRoot, "node_modules", ".bin", "electron");
const rendererIndex = join(appRoot, "out", "renderer", "index.html");
const originalMarker = "DOCX_ORIGINAL_MARKER";
const editedMarker = "DOCX_EDITED_MARKER";
const headingMarker = "DOCX_HEADING_MARKER";
const listMarker = "DOCX_LIST_ITEM_MARKER";
const secondListMarker = "DOCX_SECOND_LIST_ITEM_MARKER";
const tableMarker = "DOCX_TABLE_CELL_MARKER";
const officeHeading = "This text is formatted using the Heading 1 paragraph style.";
const officeAnchorParagraph = "This paragraph is here to demonstrate the text wrap setting of the shape at right. The shape is set to square text wrapping and positioned relative to the right and bottom page margins. To preserve relative position settings in the OOXML when working with a graphic that uses text wrapping, include the paragraph where the graphic is anchored in your selection. Select the shape in this example to see its anchor position.";
const fixtureImage = await readFile(join(repoRoot, "examples", "Logo_demo.png"));
const fixture = await Packer.toBuffer(new Document({
  sections: [{ properties: { page: {
    size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
    margin: { top: 720, right: 720, bottom: 720, left: 720 }
  } }, children: [
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(headingMarker)] }),
    new Paragraph({ children: [new TextRun(originalMarker)] }),
    new Paragraph({ text: listMarker, bullet: { level: 0 } }),
    new Paragraph({ text: secondListMarker, bullet: { level: 0 } }),
    new Paragraph({ children: [new ImageRun({ type: "png", data: fixtureImage, transformation: { width: 24, height: 24 } })] }),
    new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph({ children: [new TextRun(tableMarker)] })] })] })] })
  ] }]
}));
const userData = await mkdtemp(join(tmpdir(), "studio-docx-ui-smoke-"));
await writeFile(join(userData, "docx-ui-fixture.docx"), fixture);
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
  const reimportFile = async (selector, filePath, expectedText) => {
    await send("DOM.enable");
    const documentNode = await send("DOM.getDocument", { depth: -1 });
    const inputNode = await send("DOM.querySelector", { nodeId: documentNode.result.root.nodeId, selector });
    if (!inputNode.result.nodeId) throw new Error("Input file non trovato per la riapertura in Studio.");
    await evaluate("(() => { window.__docxChangeCount = 0; document.querySelector(" + JSON.stringify(selector) + ").addEventListener('change', () => { window.__docxChangeCount += 1; }); })()");
    await send("DOM.setFileInputFiles", { files: [filePath], nodeId: inputNode.result.nodeId });
    const changeObserved = await evaluate("(async () => { for (let attempt = 0; attempt < 30; attempt++) { if (window.__docxChangeCount) return true; await new Promise(resolve => setTimeout(resolve, 20)); } return false; })()");
    if (!changeObserved) {
      await evaluate("document.querySelector(" + JSON.stringify(selector) + ").dispatchEvent(new Event('change', { bubbles: true }))");
    }
    const loaded = await evaluate("(async () => { const marker = " + JSON.stringify(expectedText) + "; for (let attempt = 0; attempt < 120; attempt++) { const editor = document.querySelector('#editor'); const status = document.querySelector('#statusMessage')?.textContent || ''; if ((editor?.innerText || '').includes(marker) && /DOCX aperto|Documento aperto/.test(status)) return true; await new Promise(resolve => setTimeout(resolve, 100)); } return false; })()");
    if (!loaded) {
      const state = await evaluate("(() => ({ status: document.querySelector('#statusMessage')?.textContent || '', text: (document.querySelector('#editor')?.innerText || '').slice(0, 300), changes: window.__docxChangeCount }))()");
      throw new Error("Il file DOCX non è terminato di aprirsi nell’editor: " + basename(filePath) + " " + JSON.stringify(state));
    }
  };


  let ready = false;
  const readyDeadline = Date.now() + 30000;
  while (!ready && Date.now() < readyDeadline) {
    ready = await evaluate("document.readyState === 'complete' && Boolean(document.querySelector('#documentInput') && document.querySelector('#editor'))").catch(() => false);
    if (!ready) await delay(150);
  }
  assert.equal(ready, true, "Studio Documenti deve caricare l'editor e l'input DOCX.");

  const expression = [
    "(async () => {",
    "  const original = " + JSON.stringify(originalMarker) + ";",
    "  const edited = " + JSON.stringify(editedMarker) + ";",
    "  const heading = " + JSON.stringify(headingMarker) + ";",
    "  const listItem = " + JSON.stringify(listMarker) + ";",
    "  const secondListItem = " + JSON.stringify(secondListMarker) + ";",
    "  const tableMarker = " + JSON.stringify(tableMarker) + ";",
    "  const launch = document.querySelector('.studio-launch-screen');",
    "  if (launch) launch.hidden = true;",
    "  const input = document.querySelector('#documentInput');",

    "  const editor = document.querySelector('#editor');",
    "  let imported = false;",
    "  for (let attempt = 0; attempt < 120; attempt++) {",
    "    imported = editor.innerText.includes(heading) && editor.innerText.includes(original) && editor.innerText.includes(listItem) && editor.innerText.includes(secondListItem) && editor.innerText.includes(tableMarker) && editor.querySelector('img');",
    "    if (imported) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  if (!imported) return { importTimedOut: true, readyState: document.readyState, editorText: editor.innerText, imageCount: editor.querySelectorAll('img').length, status: document.querySelector('#statusMessage')?.textContent, toast: document.querySelector('#toast')?.textContent, fileCount: input.files?.length };",
    "  const beforeEdit = editor.innerText;",
    "  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);",
    "  let changed = false;",
    "  while (walker.nextNode()) {",
    "    if (walker.currentNode.nodeValue.includes(original)) {",
    "      walker.currentNode.nodeValue = walker.currentNode.nodeValue.replace(original, edited);",
    "      changed = true;",
    "      break;",
    "    }",
    "  }",
    "  if (!changed) throw new Error('Il testo importato non è modificabile nel renderer.');",
    "  editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: edited }));",
    "  const afterEdit = editor.innerText;",
    "  window.__docxConfirmCalls = 0;",
    "  window.confirm = () => { window.__docxConfirmCalls += 1; return true; };",
    "  const nativeClick = HTMLAnchorElement.prototype.click;",
    "  HTMLAnchorElement.prototype.click = function() {",
    "    if (this.download && this.download.toLowerCase().endsWith('.docx')) {",
    "      window.__docxDownload = { name: this.download };",
    "      fetch(this.href).then(response => response.arrayBuffer()).then(buffer => {",
    "        const content = new Uint8Array(buffer);",
    "        let binary = '';",
    "        for (let offset = 0; offset < content.length; offset += 0x8000) binary += String.fromCharCode(...content.subarray(offset, offset + 0x8000));",
    "        window.__docxDownload.base64 = btoa(binary);",
    "      }).catch(error => { window.__docxDownload.error = error.message; });",
    "      return;",
    "    }",
    "    nativeClick.call(this);",
    "  };",
    "  document.querySelector('#saveButton').click();",
    "  for (let attempt = 0; attempt < 120; attempt++) {",
    "    if (window.__docxDownload?.base64 || window.__docxDownload?.error) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  if (window.__docxDownload?.error) throw new Error(window.__docxDownload.error);",
    "  if (!window.__docxDownload?.base64) throw new Error('Il pulsante Salva DOCX non ha prodotto un file scaricabile: ' + JSON.stringify({ download: window.__docxDownload || null, confirmations: window.__docxConfirmCalls, status: document.querySelector('#statusMessage')?.textContent, toast: document.querySelector('#toast')?.textContent, editorText: document.querySelector('#editor')?.innerText.slice(0, 180) }));",
    "  return { importedText: beforeEdit, afterEdit, confirmationCalls: window.__docxConfirmCalls, pageSize: document.querySelector('#pageSize').value, orientation: document.querySelector('#orientation').value, margins: document.querySelector('#pageMargins').value, fileName: window.__docxDownload.name, docxBase64: window.__docxDownload.base64 };",
    "})()"
  ].join("\n");

  await reimportFile("#documentInput", join(userData, "docx-ui-fixture.docx"), originalMarker);
  const result = await evaluate(expression);
  if (result?.importTimedOut) throw new Error("Diagnostica import DOCX: " + JSON.stringify(result));
  assert.ok(result?.importedText.includes(originalMarker), "Il DOCX deve essere importato nell’editor.");
  assert.ok(result?.importedText.includes(headingMarker), "Il titolo DOCX deve essere importato nell’editor.");
  assert.ok(result?.importedText.includes(listMarker), "L’elenco DOCX deve essere importato nell’editor.");
  assert.ok(result?.importedText.includes(secondListMarker), "Il secondo elemento DOCX deve essere importato nell’editor.");
  assert.ok(result?.importedText.includes(tableMarker), "La tabella DOCX deve essere importata nell’editor.");
  assert.equal(result?.pageSize, "A4", "Il formato A4 deve essere riconosciuto dal DOCX.");
  assert.equal(result?.orientation, "landscape", "L’orientamento orizzontale deve essere riconosciuto dal DOCX.");
  assert.equal(result?.margins, "narrow", "I margini stretti devono essere riconosciuti dal DOCX.");
  assert.ok(result?.afterEdit.includes(editedMarker), "Il testo importato deve poter essere modificato nell’interfaccia.");
  assert.equal(result?.confirmationCalls, 1, "L’esportazione DOCX importata deve mostrare l’avviso di conversione.");
  assert.equal(result?.fileName, "docx-ui-fixture.docx", "Il pulsante Salva deve avviare l’export DOCX.");
  const exported = Buffer.from(result.docxBase64, "base64");
  const exportedHtml = await mammoth.convertToHtml({ buffer: exported }, { externalFileAccess: false });
  const extracted = await mammoth.extractRawText({ buffer: exported });
  assert.ok(extracted.value.includes(editedMarker), "Il DOCX esportato deve contenere il testo modificato.");
  assert.ok(exportedHtml.value.includes(headingMarker), "Il titolo deve sopravvivere al round-trip DOCX.");
  assert.ok(/<h1\b[^>]*>[\s\S]*?DOCX_HEADING_MARKER[\s\S]*?<\/h1>/.test(exportedHtml.value), "Il titolo deve mantenere la struttura di intestazione.");
  assert.ok(exportedHtml.value.includes(listMarker), "L’elemento dell’elenco deve sopravvivere al round-trip DOCX.");
  assert.ok(/<ul>[\s\S]*DOCX_LIST_ITEM_MARKER[\s\S]*DOCX_SECOND_LIST_ITEM_MARKER[\s\S]*<\/ul>/.test(exportedHtml.value), "Gli elementi puntati adiacenti devono restare nello stesso elenco DOCX.");
  assert.match(exportedHtml.value, /<img\b/, "L’immagine DOCX deve sopravvivere all’esportazione.");
  assert.ok(extracted.value.includes(tableMarker), "La tabella DOCX deve sopravvivere all’export.");
  assert.ok(!extracted.value.includes(originalMarker), "L’export non deve riportare la versione originale.");
  await evaluate("(() => { const editor = document.querySelector('#editor'); editor.textContent = 'BEFORE_REIMPORT_MARKER'; editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'BEFORE_REIMPORT_MARKER' })); return true; })()");
  const exportedPath = join(userData, "docx-ui-exported.docx");
  await writeFile(exportedPath, exported);
  await reimportFile("#documentInput", exportedPath, editedMarker);
  const reopened = await evaluate("(async () => { const marker = " + JSON.stringify(editedMarker) + "; for (let attempt = 0; attempt < 120; attempt++) { const editor = document.querySelector('#editor'); const text = editor?.innerText || ''; if (text.includes(marker)) return { text, pageSize: document.querySelector('#pageSize').value, orientation: document.querySelector('#orientation').value, margins: document.querySelector('#pageMargins').value }; await new Promise(resolve => setTimeout(resolve, 100)); } return { text: '' }; })()");
  assert.ok(reopened.text.includes(editedMarker), "Il DOCX esportato deve riaprirsi in Studio con la modifica salvata.");
  assert.ok(reopened.text.includes(headingMarker), "Il titolo DOCX esportato deve riaprirsi in Studio.");
  assert.ok(reopened.text.includes(listMarker), "L’elenco DOCX esportato deve riaprirsi in Studio.");
  assert.ok(reopened.text.includes(secondListMarker), "Il secondo elemento DOCX esportato deve riaprirsi in Studio.");
  assert.ok(reopened.text.includes(tableMarker), "La tabella DOCX deve riaprirsi in Studio.");
  assert.equal(reopened.pageSize, "A4", "Il formato pagina deve sopravvivere al round-trip UI.");
  assert.equal(reopened.orientation, "landscape", "L’orientamento deve sopravvivere al round-trip UI.");
  assert.equal(reopened.margins, "narrow", "I margini devono sopravvivere al round-trip UI.");
  const officeSamplePath = join(repoRoot, "test", "fixtures", "office-samples", "microsoft-sample-rich-content.docx");
  await reimportFile("#documentInput", officeSamplePath, officeHeading);
  const officeSample = await evaluate("(() => { const editor = document.querySelector('#editor'); return { project: document.querySelector('#projectLabel')?.textContent || '', text: editor?.innerText || '', hasMarker: (editor?.innerText || '').includes('This text has formatting directly applied'), headings: editor?.querySelectorAll('h1,h2,h3').length || 0, images: editor?.querySelectorAll('img').length || 0, tables: editor?.querySelectorAll('table').length || 0 }; })()");
  assert.equal(officeSample.hasMarker, true, "Il campione Office DOCX deve aprirsi nell’editor. Diagnostica: " + JSON.stringify(officeSample));
  assert.ok(officeSample.headings > 0, "Le intestazioni del campione Office devono restare riconoscibili.");
  assert.ok(officeSample.images > 0, "Le immagini del campione Office devono essere importate.");
  assert.ok(officeSample.tables > 0, "Le tabelle del campione Office devono essere importate.");
  assert.ok(officeSample.text.includes(officeHeading), "Il testo del titolo Word deve restare nell’editor.");
  assert.ok(officeSample.text.includes(officeAnchorParagraph), "Il testo ancorato alla forma deve restare nell’editor.");
  const photoMetrics = await evaluate("(() => { const image = document.querySelector('#editor img'); if (!image) return null; const rect = image.getBoundingClientRect(); const style = getComputedStyle(image); return { style: image.getAttribute('style'), widthAttribute: image.getAttribute('width'), heightAttribute: image.getAttribute('height'), naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, renderedWidth: rect.width, renderedHeight: rect.height, computedWidth: style.width, computedHeight: style.height }; })()");
  assert.ok(photoMetrics?.computedWidth && photoMetrics?.computedHeight, "La foto deve avere dimensioni di impaginazione misurabili.");
  const conversionCheck = await evaluate("(async () => { window.__docxConversionWarning = ''; window.confirm = (message) => { window.__docxConversionWarning = message; return false; }; document.querySelector('#saveButton').click(); for (let attempt = 0; attempt < 100; attempt++) { if (window.__docxConversionWarning) break; await new Promise(resolve => setTimeout(resolve, 50)); } return { warning: window.__docxConversionWarning, status: document.querySelector('#statusMessage')?.textContent, editorClass: document.querySelector('#editor')?.className }; })()");
  assert.match(conversionCheck.warning, /grafici|diagrammi|oggetti incorporati/i, "Prima di esportare il campione Office deve avvisare degli oggetti complessi non conservati. Diagnostica: " + JSON.stringify(conversionCheck));
  const sampleExport = await evaluate("(async () => { window.__docxDownload = null; window.confirm = () => true; document.querySelector('#saveButton').click(); for (let attempt = 0; attempt < 120; attempt++) { if (window.__docxDownload?.base64 || window.__docxDownload?.error) break; await new Promise(resolve => setTimeout(resolve, 100)); } return window.__docxDownload || null; })()");
  if (!sampleExport?.base64) throw new Error("Export del campione DOCX non riuscito: " + JSON.stringify(sampleExport));
  const sampleExportBytes = Buffer.from(sampleExport.base64, "base64");
  const sampleExportText = await mammoth.extractRawText({ buffer: sampleExportBytes });
  const sampleExportHtml = await mammoth.convertToHtml({ buffer: sampleExportBytes }, { externalFileAccess: false });
  assert.ok(sampleExportText.value.includes(officeHeading), "Il titolo del campione deve sopravvivere all’export DOCX. Testo: " + JSON.stringify(sampleExportText.value));
  assert.ok(sampleExportText.value.includes(officeAnchorParagraph), "Il testo ancorato alla forma deve sopravvivere all’export DOCX.");
  assert.match(sampleExportHtml.value, /<h1\b[^>]*>[\s\S]*?This text is formatted using the Heading 1 paragraph style\.[\s\S]*?<\/h1>/, "L’esportazione deve conservare il titolo Word come intestazione.");
  const sampleArchive = await JSZip.loadAsync(sampleExportBytes);
  const sampleDocumentXml = await sampleArchive.file("word/document.xml")?.async("text");
  const exportedPhoto = /<wp:extent\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(sampleDocumentXml || "");
  assert.ok(exportedPhoto, "La foto deve sopravvivere all’export DOCX.");
  const expectedWidth = Math.round((Number.parseFloat(photoMetrics.computedWidth) || photoMetrics.renderedWidth) * 9525);
  const expectedHeight = Math.round((Number.parseFloat(photoMetrics.computedHeight) || photoMetrics.renderedHeight) * 9525);
  assert.ok(Math.abs(Number(exportedPhoto[1]) - expectedWidth) <= 9525, "L’export deve conservare la larghezza di impaginazione della foto sorgente.");
  assert.ok(Math.abs(Number(exportedPhoto[2]) - expectedHeight) <= 9525, "L’export deve conservare l’altezza di impaginazione della foto sorgente.");
  if (process.env.STUDIO_OFFICE_ROUNDTRIP_DIR) {
    await mkdir(process.env.STUDIO_OFFICE_ROUNDTRIP_DIR, { recursive: true });
    await writeFile(join(process.env.STUDIO_OFFICE_ROUNDTRIP_DIR, "microsoft-sample-rich-content-studio.docx"), sampleExportBytes);
  }
  console.log("Studio Documenti DOCX UI round-trip: passed");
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

