import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { exportPptx } from "../src/renderer/src/pptx.js";
import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const appRoot = join(repoRoot, "apps", "studio-presentazioni");
const electron = process.env.ELECTRON_BINARY || join(appRoot, "node_modules", ".bin", "electron");
const rendererIndex = join(appRoot, "out", "renderer", "index.html");
const originalMarker = "PPTX_ORIGINAL_MARKER";
const editedMarker = "PPTX_EDITED_MARKER";
const secondSlideMarker = "PPTX_SECOND_SLIDE_MARKER";
const imageData = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const fixtureBlob = await exportPptx({
  name: "pptx-ui-fixture",
  width: 10,
  height: 7.5,
  slides: [
    { id: "slide-1", background: "#ffffff", notes: "", objects: [
    { id: "text-1", type: "text", text: originalMarker, x: 10, y: 15, w: 65, h: 20, fontSize: 32, color: "#172235", fill: "#ffffff", transparent: true, align: "left" },
    { id: "shape-1", type: "shape", shape: "ellipse", x: 78, y: 30, w: 12, h: 22, fontSize: 24, color: "#3478f6", fill: "#dce8fa", transparent: false, align: "center" },
    { id: "image-1", type: "image", data: imageData, alt: "Fixture PNG", x: 70, y: 65, w: 12, h: 15 }
    ] },
    { id: "slide-2", background: "#eaf2ff", notes: "", objects: [
      { id: "text-2", type: "text", text: secondSlideMarker, x: 12, y: 18, w: 70, h: 20, fontSize: 28, color: "#172235", fill: "#ffffff", transparent: true, align: "left" }
    ] }
  ]
});
const fixture = Buffer.from(await fixtureBlob.arrayBuffer());
const userData = await mkdtemp(join(tmpdir(), "studio-pptx-ui-smoke-"));
await writeFile(join(userData, "pptx-ui-fixture.pptx"), fixture);
const runnerRoot = join(userData, "runner");
await mkdir(runnerRoot, { recursive: true });
await writeFile(join(runnerRoot, "package.json"), JSON.stringify({
  name: "studio-presentazioni-ui-smoke",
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
    await send("DOM.setFileInputFiles", { files: [filePath], nodeId: inputNode.result.nodeId });
    await evaluate("document.querySelector(" + JSON.stringify(selector) + ").dispatchEvent(new Event('change', { bubbles: true }))");
  };


  let ready = false;
  const readyDeadline = Date.now() + 30000;
  while (!ready && Date.now() < readyDeadline) {
    ready = await evaluate("document.readyState === 'complete' && Boolean(document.querySelector('#pptxInput') && document.querySelector('#slideStage .slide-object'))").catch(() => false);
    if (!ready) await delay(150);
  }
  assert.equal(ready, true, "Studio Presentazioni deve caricare l'editor e l'input PPTX.");

  const expression = [
    "(async () => {",
    "  const original = " + JSON.stringify(originalMarker) + ";",
    "  const edited = " + JSON.stringify(editedMarker) + ";",
    "  const stage = document.querySelector('#slideStage');",
    "  let importedText = '';",
    "  let objectNode = null;",
    "  for (let attempt = 0; attempt < 300; attempt++) {",
    "    objectNode = stage.querySelector('.slide-object.text');",
    "    importedText = objectNode?.innerText ?? '';",
    "    if (importedText.includes(original)) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  if (!importedText.includes(original)) return { importTimedOut: true, readyState: document.readyState, slideText: stage.innerText, toast: document.querySelector('#toast')?.textContent, lastToast: window.__lastPptxToast || '', changeCount: window.__pptxChangeCount || 0, inputType: document.querySelector('#pptxInput')?.type || '', inputFiles: Array.from(document.querySelector('#pptxInput')?.files || [], file => ({ name: file.name, size: file.size })), status: document.querySelector('#statusMessage')?.textContent || '' };",
    "  const stageBounds = stage.getBoundingClientRect();",
    "  objectNode.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));",
    "  const textInput = document.querySelector('#objectText');",
    "  if (textInput.disabled) throw new Error('La selezione dell’oggetto non ha attivato l’inspector del testo.');",
    "  textInput.value = edited;",
    "  textInput.dispatchEvent(new Event('input', { bubbles: true }));",
    "  const afterEdit = stage.querySelector('.slide-object.text')?.innerText ?? '';",
    "  const importedShapeCount = stage.querySelectorAll('.slide-object.shape').length;",
    "  const importedImageCount = stage.querySelectorAll('.slide-object.image').length;",
    "  const importedSlideCount = document.querySelectorAll('#slideList .slide-card').length;",
    "  window.confirm = () => true;",
    "  const nativeClick = HTMLAnchorElement.prototype.click;",
    "  HTMLAnchorElement.prototype.click = function() {",
    "    if (this.download && this.download.toLowerCase().endsWith('.pptx')) {",
    "      window.__pptxDownload = { name: this.download };",
    "      fetch(this.href).then(response => response.arrayBuffer()).then(buffer => {",
    "        const content = new Uint8Array(buffer);",
    "        let binary = '';",
    "        for (let offset = 0; offset < content.length; offset += 0x8000) binary += String.fromCharCode(...content.subarray(offset, offset + 0x8000));",
    "        window.__pptxDownload.base64 = btoa(binary);",
    "      }).catch(error => { window.__pptxDownload.error = error.message; });",
    "      return;",
    "    }",
    "    nativeClick.call(this);",
    "  };",
    "  document.querySelector('#exportButton').click();",
    "  for (let attempt = 0; attempt < 120; attempt++) {",
    "    if (window.__pptxDownload?.base64 || window.__pptxDownload?.error) break;",
    "    await new Promise(resolve => setTimeout(resolve, 100));",
    "  }",
    "  if (window.__pptxDownload?.error) throw new Error(window.__pptxDownload.error);",
    "  if (!window.__pptxDownload?.base64) throw new Error('Il pulsante Esporta PPTX non ha prodotto un file scaricabile.');",
    "  return { importedText, afterEdit, importedShapeCount, importedImageCount, importedSlideCount, stageRatio: stageBounds.width / stageBounds.height, changeCount: window.__pptxChangeCount, fileName: window.__pptxDownload.name, pptxBase64: window.__pptxDownload.base64 };",
    "})()"
  ].join("\n");

  await send("DOM.enable");
  const documentNode = await send("DOM.getDocument", { depth: -1 });
  const inputNode = await send("DOM.querySelector", { nodeId: documentNode.result.root.nodeId, selector: "#pptxInput" });
  if (!inputNode.result.nodeId) throw new Error("Input PPTX non trovato nel renderer.");
  await evaluate("(() => { const toast = document.querySelector('#toast'); new MutationObserver(() => { const message = toast?.textContent?.trim(); if (message) window.__lastPptxToast = message; }).observe(toast, { childList: true, characterData: true, subtree: true }); window.__pptxChangeCount = 0; document.querySelector('#pptxInput').addEventListener('change', () => { window.__pptxChangeCount += 1; }); })()");
  await send("DOM.setFileInputFiles", { files: [join(userData, "pptx-ui-fixture.pptx")], nodeId: inputNode.result.nodeId });
  if (!await evaluate("window.__pptxChangeCount")) {
    await evaluate("document.querySelector('#pptxInput').dispatchEvent(new Event('change', { bubbles: true }))");
  }

  const result = await evaluate(expression);
  if (result?.importTimedOut) throw new Error("Diagnostica import PPTX: " + JSON.stringify(result));
  assert.ok(result?.importedText.includes(originalMarker), "Il PPTX deve essere importato nella slide.");
  assert.ok(result?.afterEdit.includes(editedMarker), "Il testo della slide deve poter essere modificato dall’inspector.");
  assert.equal(result?.importedShapeCount, 1, "La forma deve essere importata nella slide.");
  assert.equal(result?.importedImageCount, 1, "L’immagine PNG deve essere importata nella slide.");
  assert.equal(result?.importedSlideCount, 2, "La presentazione deve importare entrambe le slide.");
  assert.ok(Math.abs(result?.stageRatio - 4 / 3) < 0.02, "L’area di modifica deve mostrare il rapporto 4:3 importato.");
  assert.equal(result?.changeCount, 1, "La selezione del file deve attivare un solo import PPTX.");
  assert.equal(result?.fileName, "pptx-ui-fixture.pptx", "L’export deve mantenere il nome del file.");
  const exported = Buffer.from(result.pptxBase64, "base64");
  const zip = await JSZip.loadAsync(exported);
  const presentationXml = await zip.file("ppt/presentation.xml")?.async("text");
  assert.match(presentationXml || "", /<p:sldSz cx="9144000" cy="6858000"\/>/, "L’export UI deve conservare il formato slide 4:3.");
  const slideXml = await zip.file("ppt/slides/slide1.xml")?.async("text");
  const secondSlideXml = await zip.file("ppt/slides/slide2.xml")?.async("text");
  assert.ok(slideXml, "L’export deve contenere la prima diapositiva PPTX.");
  assert.ok(secondSlideXml, "L’export deve contenere la seconda diapositiva PPTX.");
  const slide = new DOMParser().parseFromString(slideXml, "application/xml");
  const text = Array.from(slide.getElementsByTagNameNS("http://schemas.openxmlformats.org/drawingml/2006/main", "t")).map(node => node.textContent).join("\n");
  assert.ok(text.includes(editedMarker), "Il PPTX esportato deve contenere il testo modificato.");
  assert.ok(slide.getElementsByTagNameNS("http://schemas.openxmlformats.org/presentationml/2006/main", "sp").length >= 2, "La forma e il testo devono essere esportati.");
  assert.equal(slide.getElementsByTagNameNS("http://schemas.openxmlformats.org/presentationml/2006/main", "pic").length, 1, "L’immagine deve essere esportata nel PPTX.");
  assert.ok(!text.includes(originalMarker), "L’export non deve riportare la versione originale.");
  assert.ok(secondSlideXml.includes(secondSlideMarker), "La seconda diapositiva deve conservare il proprio testo.");
  assert.match(secondSlideXml, /<a:srgbClr val="EAF2FF"\/>/, "La seconda diapositiva deve conservare il proprio sfondo.");
  await evaluate("(() => { const field = document.querySelector('#objectText'); field.value = 'BEFORE_REIMPORT_MARKER'; field.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
  const exportedPath = join(userData, "pptx-ui-exported.pptx");
  await writeFile(exportedPath, exported);
  await reimportFile("#pptxInput", exportedPath);
  const reopenedText = await evaluate("(async () => { const marker = " + JSON.stringify(editedMarker) + "; for (let attempt = 0; attempt < 120; attempt++) { const text = document.querySelector('#slideStage .slide-object.text')?.innerText || ''; if (text.includes(marker)) return text; await new Promise(resolve => setTimeout(resolve, 100)); } return ''; })()");
  assert.ok(reopenedText.includes(editedMarker), "Il PPTX esportato deve riaprirsi in Studio con il testo modificato.");
  const reopenedShapeCount = await evaluate("document.querySelectorAll(\'#slideStage .slide-object.shape\').length");
  const reopenedImageCount = await evaluate("document.querySelectorAll(\'#slideStage .slide-object.image\').length");
  assert.equal(reopenedShapeCount, 1, "La forma deve sopravvivere al round-trip UI.");
  assert.equal(reopenedImageCount, 1, "L’immagine deve sopravvivere al round-trip UI.");
  const reopenedSlideCount = await evaluate("document.querySelectorAll('#slideList .slide-card').length");
  assert.equal(reopenedSlideCount, 2, "Entrambe le slide devono sopravvivere al round-trip UI.");
  await evaluate("document.querySelectorAll('#slideList .slide-card')[1]?.click()");
  const reopenedSecondSlideText = await evaluate("document.querySelector('#slideStage .slide-object.text')?.innerText || ''");
  assert.ok(reopenedSecondSlideText.includes(secondSlideMarker), "La seconda slide deve riaprirsi con il testo originale.");
  await evaluate("(() => { const toast = document.querySelector('#toast'); new MutationObserver(() => { const message = toast?.textContent?.trim(); if (message) window.__officePptxToast = message; }).observe(toast, { childList: true, characterData: true, subtree: true }); window.__officePptxToast = ''; })()");
  await reimportFile("#pptxInput", join(repoRoot, "test", "fixtures", "office-samples", "openxml-2d-area-chart.pptx"));
  const officeSample = await evaluate("(async () => { for (let attempt = 0; attempt < 120; attempt++) { const slides = document.querySelectorAll('#slideList .slide-card').length; if (slides === 3 && window.__officePptxToast) return { slides, toast: window.__officePptxToast }; await new Promise(resolve => setTimeout(resolve, 100)); } return { slides: document.querySelectorAll('#slideList .slide-card').length, toast: window.__officePptxToast || '' }; })()");
  assert.equal(officeSample.slides, 3, "Il campione PPTX Strict deve aprirsi nell’interfaccia con tutte e tre le slide.");
  assert.match(officeSample.toast, /grafici sono importati come immagini statiche/i, "L’interfaccia deve indicare che i grafici vengono importati come immagini.");
  const officeStageRatio = await evaluate("(() => { const stage = document.querySelector('#slideStage').getBoundingClientRect(); return stage.width / stage.height; })()");
  assert.ok(Math.abs(officeStageRatio - 4 / 3) < 0.02, "L’area di modifica del campione Office deve conservare il rapporto 4:3.");
  const chartView = await evaluate("(() => { const images = Array.from(document.querySelectorAll('#slideStage .slide-object.image img')); return { count: images.length, src: images[0]?.getAttribute('src') || '', alt: images[0]?.alt || '' }; })()");
  assert.equal(chartView.count, 1, "La prima slide del campione deve mostrare il grafico importato.");
  assert.match(chartView.src, /^data:image\/svg\+xml;base64,/);
  assert.match(chartView.alt, /Series 1.*Series 2/);
  if (process.env.STUDIO_OFFICE_ROUNDTRIP_DIR) {
    const sampleExport = await evaluate("(async () => { window.__pptxDownload = null; window.confirm = () => true; document.querySelector('#exportButton').click(); for (let attempt = 0; attempt < 120; attempt++) { if (window.__pptxDownload?.base64 || window.__pptxDownload?.error) break; await new Promise(resolve => setTimeout(resolve, 100)); } return window.__pptxDownload || null; })()");
    if (!sampleExport?.base64) throw new Error("Export del campione PPTX non riuscito: " + JSON.stringify(sampleExport));
    const sampleArchive = await JSZip.loadAsync(Buffer.from(sampleExport.base64, "base64"));
    const svgImages = Object.keys(sampleArchive.files).filter(path => /^ppt\/media\/.*\.svg$/i.test(path));
    assert.equal(svgImages.length, 3, "L’export UI deve includere il grafico SVG di ogni diapositiva.");
    const samplePresentation = await sampleArchive.file("ppt/presentation.xml")?.async("text");
    assert.match(samplePresentation || "", /<p:sldSz cx="9144000" cy="6858000"\/>/, "L’export del campione Office deve conservare il formato 4:3.");
    const contentTypes = await sampleArchive.file("[Content_Types].xml")?.async("text");
    assert.match(contentTypes || "", /Extension="svg" ContentType="image\/svg\+xml"/);
    await mkdir(process.env.STUDIO_OFFICE_ROUNDTRIP_DIR, { recursive: true });
    await writeFile(join(process.env.STUDIO_OFFICE_ROUNDTRIP_DIR, "openxml-2d-area-chart-studio.pptx"), Buffer.from(sampleExport.base64, "base64"));
  }
  console.log("Studio Presentazioni PPTX UI round-trip: passed");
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
