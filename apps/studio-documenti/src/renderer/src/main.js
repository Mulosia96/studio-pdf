import mammoth from 'mammoth';
import { Document, HeadingLevel, ImageRun, PageBreak, PageOrientation, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';

const $ = (selector) => document.querySelector(selector);
const ui = {
  editor: $('#editor'), paper: $('#paper'), paperScroll: $('#paperScroll'), title: $('#docTitle'), savedState: $('#savedState'), savedDot: $('#savedDot'), status: $('#statusMessage'), toast: $('#toast'),
  documentInput: $('#documentInput'), imageInput: $('#imageInput'), outline: $('#outlineList'), wordCount: $('#wordCount'), charCount: $('#charCount'), statusWords: $('#statusWords'),
  pageSize: $('#pageSize'), orientation: $('#orientation'), pageMargins: $('#pageMargins'), pageLabel: $('#pageLabel'), summaryPage: $('#summaryPage'), summaryOrientation: $('#summaryOrientation'), zoomSlider: $('#zoomSlider'), zoomLabel: $('#zoomLabel')
};

const STORAGE_KEY = 'studio-documenti-draft-v1';
const allowedTags = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'SUB', 'SUP', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'IMG', 'A', 'BR', 'BLOCKQUOTE', 'DIV', 'SPAN', 'FONT', 'HR']);
let activeFileName = '';
let savedRange = null;
let saveTimer = null;
let toastTimer = null;

function notify(message, tone = 'normal') {
  ui.toast.textContent = message;
  ui.toast.dataset.tone = tone;
  ui.toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('visible'), 3000);
}

function setStatus(message) { ui.status.textContent = message; }
function safeTitle() { return (ui.title.value.trim() || 'Documento senza titolo').replace(/[<>:"/\\|?*]+/g, '-').slice(0, 90); }

function sanitizeHTML(html) {
  const parsed = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = parsed.body.firstElementChild;
  const walk = (parent) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.COMMENT_NODE) { node.remove(); continue; }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (!allowedTags.has(node.tagName)) {
        walk(node);
        node.replaceWith(...node.childNodes);
        continue;
      }
      for (const attr of [...node.attributes]) {
        const keep = node.tagName === 'IMG' && ['src', 'alt', 'width', 'height', 'style'].includes(attr.name)
          || node.tagName === 'A' && ['href', 'title'].includes(attr.name)
          || node.tagName === 'FONT' && ['color', 'face', 'size'].includes(attr.name)
          || node.tagName === 'DIV' && attr.name === 'class' && node.classList.contains('page-break')
          || ['style', 'colspan', 'rowspan', 'start'].includes(attr.name);
        if (!keep || attr.name.toLowerCase().startsWith('on')) node.removeAttribute(attr.name);
      }
      if (node.tagName === 'IMG') {
        const src = node.getAttribute('src') || '';
        if (!/^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,/i.test(src) && !src.startsWith('blob:')) node.remove();
        else { node.setAttribute('draggable', 'false'); node.setAttribute('alt', node.getAttribute('alt') || 'Immagine'); }
      }
      if (node.tagName === 'A') {
        const href = node.getAttribute('href') || '';
        if (!/^(https?:|mailto:|#)/i.test(href)) node.removeAttribute('href');
      }
      if (node.hasAttribute('style')) {
        const declarations = node.getAttribute('style').split(';').map((part) => part.trim()).filter((part) => /^(text-align|color|background-color|font-family|font-size|font-weight|font-style|text-decoration|width|height|vertical-align)\s*:/i.test(part));
        if (declarations.length) node.setAttribute('style', declarations.join('; ')); else node.removeAttribute('style');
      }
      walk(node);
    }
  };
  walk(root);
  return root.innerHTML;
}

function rememberSelection() {
  const selection = window.getSelection();
  if (selection?.rangeCount && ui.editor.contains(selection.anchorNode)) savedRange = selection.getRangeAt(0).cloneRange();
}

function restoreSelection() {
  if (!savedRange) { ui.editor.focus(); return; }
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(savedRange);
  ui.editor.focus();
}

function insertHTML(html) {
  restoreSelection();
  document.execCommand('insertHTML', false, html);
  rememberSelection();
  editorChanged();
}

function countWords() {
  const text = ui.editor.innerText.replace(/\u00a0/g, ' ').trim();
  const words = text ? text.match(/[\p{L}\p{N}]+(?:[’'\-][\p{L}\p{N}]+)*/gu) || [] : [];
  ui.wordCount.textContent = words.length.toLocaleString('it-IT');
  ui.statusWords.textContent = `${words.length.toLocaleString('it-IT')} parole`;
  ui.charCount.textContent = text.length.toLocaleString('it-IT');
}

function refreshOutline() {
  const headings = [...ui.editor.querySelectorAll('h1,h2,h3')];
  if (!headings.length) {
    ui.outline.innerHTML = '<div class="outline-empty">I titoli del documento compariranno qui.</div>';
    return;
  }
  ui.outline.replaceChildren(...headings.map((heading, index) => {
    if (!heading.id) heading.id = `studio-heading-${index}-${Math.random().toString(16).slice(2, 6)}`;
    const button = document.createElement('button');
    button.className = `outline-entry ${heading.tagName.toLowerCase()}`;
    button.textContent = heading.innerText || `Titolo ${index + 1}`;
    button.addEventListener('click', () => heading.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    return button;
  }));
}

function persistDraft() {
  const draft = { title: ui.title.value, html: ui.editor.innerHTML, pageSize: ui.pageSize.value, orientation: ui.orientation.value, margins: ui.pageMargins.value, savedAt: Date.now() };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(draft)); } catch { /* Storage can be disabled or full. */ }
  ui.savedState.textContent = 'Bozza salvata in locale';
  ui.savedDot.classList.remove('dirty');
}

function editorChanged() {
  ui.savedState.textContent = 'Modifiche in salvataggio…';
  ui.savedDot.classList.add('dirty');
  countWords();
  refreshOutline();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistDraft, 450);
}

function updatePage() {
  const page = ui.pageSize.value;
  const orientation = ui.orientation.value;
  ui.paper.dataset.page = page.toLowerCase();
  ui.paper.dataset.orientation = orientation;
  ui.paper.dataset.margins = ui.pageMargins.value;
  const orientationLabel = orientation === 'portrait' ? 'Verticale' : 'Orizzontale';
  ui.pageLabel.textContent = `Pagina ${page} · ${orientationLabel}`;
  ui.summaryPage.textContent = page;
  ui.summaryOrientation.textContent = orientationLabel;
  persistDraft();
}

function applyZoom() {
  const zoom = Number(ui.zoomSlider.value);
  ui.paper.style.setProperty('--paper-zoom', `${zoom / 100}`);
  ui.zoomLabel.textContent = `${zoom}%`;
}

function setEditorHTML(html) {
  const clean = sanitizeHTML(html);
  ui.editor.innerHTML = clean || '<p><br></p>';
  ui.editor.focus();
  editorChanged();
  setStatus('Documento aperto. Controlla l’impaginazione prima di condividerlo.');
}

function htmlFromText(text) {
  return text.split(/\r?\n/).map((line) => `<p>${line ? line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') : '<br>'}</p>`).join('');
}

async function openBrowserFile(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (extension === 'docx') {
    const bytes = await file.arrayBuffer();
    const result = await mammoth.convertToHtml({ arrayBuffer: bytes }, { externalFileAccess: false, includeEmbeddedStyleMap: false });
    setEditorHTML(result.value);
    if (result.messages.length) notify(`Documento aperto con ${result.messages.length} avvisi di conversione.`, 'warning');
  } else if (extension === 'txt') setEditorHTML(htmlFromText(await file.text()));
  else setEditorHTML(await file.text());
  activeFileName = file.name;
  ui.title.value = file.name.replace(/\.[^.]+$/, '') || 'Documento senza titolo';
  $('#projectLabel')?.replaceChildren(document.createTextNode(activeFileName));
  persistDraft();
}

async function openDocument() {
  if (window.studioDocumenti) {
    try {
      const result = await window.studioDocumenti.open();
      if (result.canceled) return;
      const blob = new Blob([result.data]);
      await openBrowserFile(new File([blob], result.name, { type: result.extension === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain' }));
      return;
    } catch (error) {
      notify(`Non riesco ad aprire il documento: ${error.message}`, 'error');
      return;
    }
  }
  ui.documentInput.click();
}

function colorValue(value) {
  const match = value?.match(/^#?([0-9a-f]{6})$/i);
  return match ? match[1].toUpperCase() : null;
}

function styleForNode(node, inherited = {}) {
  const next = { ...inherited };
  const tag = node.nodeType === Node.ELEMENT_NODE ? node.tagName : '';
  if (tag === 'B' || tag === 'STRONG') next.bold = true;
  if (tag === 'I' || tag === 'EM') next.italics = true;
  if (tag === 'U') next.underline = {};
  if (tag === 'S' || tag === 'DEL') next.strike = true;
  if (tag === 'SUB') next.subScript = true;
  if (tag === 'SUP') next.superScript = true;
  if (tag === 'MARK') next.highlight = 'yellow';
  if (tag === 'FONT') {
    const sizes = { '1': 14, '2': 17, '3': 20, '4': 24, '5': 32, '6': 48, '7': 72 };
    if (node.getAttribute('color')) next.color = colorValue(node.getAttribute('color')) || next.color;
    if (node.getAttribute('face')) next.font = node.getAttribute('face').split(',')[0].replaceAll('"', '').trim();
    if (node.getAttribute('size')) next.size = sizes[node.getAttribute('size')] || next.size;
  }
  if (tag === 'SPAN' && node.style) {
    if (node.style.color) next.color = colorValue(node.style.color) || next.color;
    if (node.style.backgroundColor) next.highlight = colorValue(node.style.backgroundColor) || next.highlight;
    if (node.style.fontFamily) next.font = node.style.fontFamily.replaceAll('"', '').split(',')[0].trim();
    if (node.style.fontSize) next.size = Math.max(16, Math.min(72, Math.round(parseFloat(node.style.fontSize) * 1.5)));
    if (node.style.fontWeight === 'bold' || Number(node.style.fontWeight) >= 600) next.bold = true;
    if (node.style.fontStyle === 'italic') next.italics = true;
    if (node.style.textDecorationLine.includes('underline')) next.underline = {};
    if (node.style.textDecorationLine.includes('line-through')) next.strike = true;
  }
  return next;
}

async function imageRun(img) {
  if (!img.src) return null;
  let blob;
  try {
    const response = await fetch(img.src);
    blob = await response.blob();
  } catch { return null; }
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 540 / bitmap.width, 700 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) return null;
  return new ImageRun({ type: 'png', data: new Uint8Array(await png.arrayBuffer()), transformation: { width: canvas.width, height: canvas.height } });
}

async function inlineChildren(node, inherited = {}) {
  const children = [];
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      if (child.textContent) children.push(new TextRun({ text: child.textContent, ...inherited }));
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    if (child.tagName === 'BR') { children.push(new TextRun({ break: 1 })); continue; }
    if (child.tagName === 'IMG') {
      const run = await imageRun(child);
      if (run) children.push(run);
      continue;
    }
    children.push(...await inlineChildren(child, styleForNode(child, inherited)));
  }
  return children.length ? children : [new TextRun('')];
}

function alignmentFor(node) {
  const align = node.style?.textAlign || getComputedStyle(node).textAlign;
  return ({ left: 'left', center: 'center', right: 'right', justify: 'both' })[align] || 'left';
}

async function blockChildren(container, depth = 0) {
  const blocks = [];
  for (const node of container.children) {
    const tag = node.tagName;
    if (tag === 'UL' || tag === 'OL') {
      for (const li of node.children) {
        const runs = await inlineChildren(li);
        if (tag === 'UL') blocks.push(new Paragraph({ children: runs, bullet: { level: Math.min(depth, 2) }, spacing: { after: 100 } }));
        else {
          const number = [...node.children].indexOf(li) + 1;
          blocks.push(new Paragraph({ children: [new TextRun({ text: `${number}. `, bold: false }), ...runs], indent: { left: 360 }, spacing: { after: 100 } }));
        }
      }
      continue;
    }
    if (tag === 'TABLE') {
      const rows = [...node.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr')];
      const tableRows = [];
      for (const [rowIndex, row] of rows.entries()) {
        const cells = [];
        for (const cell of row.children) {
          const runs = await inlineChildren(cell);
          const isHeader = cell.tagName === 'TH' || rowIndex === 0 && node.tHead;
          cells.push(new TableCell({
            children: [new Paragraph({ children: runs, spacing: { after: 60 } })],
            shading: isHeader ? { fill: 'EEF2F8', type: 'clear' } : undefined,
            margins: { top: 90, bottom: 90, left: 120, right: 120 }
          }));
        }
        if (cells.length) tableRows.push(new TableRow({ children: cells }));
      }
      if (tableRows.length) blocks.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: tableRows }));
      continue;
    }
    if (tag === 'DIV' && node.classList.contains('page-break')) {
      blocks.push(new Paragraph({ children: [new PageBreak()] }));
      continue;
    }
    if (['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'DIV'].includes(tag)) {
      const runs = await inlineChildren(node);
      const heading = ({ H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3 })[tag];
      const quote = tag === 'BLOCKQUOTE';
      blocks.push(new Paragraph({
        children: runs,
        heading,
        alignment: alignmentFor(node),
        indent: quote ? { left: 500 } : undefined,
        border: quote ? { left: { color: '7D72D8', size: 16, style: 'single', space: 8 } } : undefined,
        spacing: { before: heading ? 160 : 0, after: heading ? 100 : 150, line: 276 }
      }));
      continue;
    }
    if (tag === 'IMG') {
      const run = await imageRun(node);
      if (run) blocks.push(new Paragraph({ children: [run], alignment: 'center', spacing: { before: 100, after: 160 } }));
    }
  }
  return blocks.length ? blocks : [new Paragraph('')];
}

function pageDimensions() {
  const sizes = { A4: [11906, 16838], Letter: [12240, 15840], Legal: [12240, 20160] };
  const [portraitWidth, portraitHeight] = sizes[ui.pageSize.value] || sizes.A4;
  const landscape = ui.orientation.value === 'landscape';
  const width = landscape ? portraitHeight : portraitWidth;
  const height = landscape ? portraitWidth : portraitHeight;
  const marginSet = { normal: 1440, narrow: 720, wide: 2160 };
  const margin = marginSet[ui.pageMargins.value] || 1440;
  return { width, height, orientation: landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT, margin: { top: margin, bottom: margin, left: margin, right: margin } };
}

async function createDocxBlob() {
  const children = await blockChildren(ui.editor);
  const doc = new Document({
    creator: 'Studio Documenti',
    title: safeTitle(),
    description: 'Documento creato con Studio Documenti',
    sections: [{ properties: { page: pageDimensions() }, children }],
    styles: { default: { document: { run: { font: 'Arial', size: 24, color: '202938' }, paragraph: { spacing: { after: 150, line: 276 } } } } }
  });
  return Packer.toBlob(doc);
}

async function saveDocument() {
  try {
    setStatus('Preparazione del file DOCX…');
    const blob = await createDocxBlob();
    const filename = `${safeTitle()}.docx`;
    if (window.studioDocumenti) {
      const result = await window.studioDocumenti.save(new Uint8Array(await blob.arrayBuffer()), filename);
      if (result.canceled) { setStatus('Salvataggio annullato.'); return; }
      activeFileName = result.filePath.split(/[\\/]/).pop();
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    }
    setStatus('Documento DOCX salvato.');
    ui.savedState.textContent = 'DOCX esportato';
    ui.savedDot.classList.remove('dirty');
    notify('Documento esportato in formato DOCX.');
  } catch (error) {
    console.error(error);
    setStatus('Esportazione non riuscita.');
    notify(`Non riesco a creare il DOCX: ${error.message}`, 'error');
  }
}

function insertImageFile(file) {
  if (!file?.type.startsWith('image/')) { notify('Scegli un file immagine valido.', 'error'); return; }
  const reader = new FileReader();
  reader.onload = () => insertHTML(`<img src="${reader.result}" alt="${file.name.replace(/[<>"&]/g, '')}" style="max-width:100%;height:auto" />`);
  reader.readAsDataURL(file);
}

function runCommand(command, value = null) {
  ui.editor.focus();
  document.execCommand(command, false, value);
  editorChanged();
}

function insertTable() {
  const rows = Math.max(1, Math.min(12, Number(prompt('Quante righe? (1–12)', '3')) || 3));
  const cols = Math.max(1, Math.min(8, Number(prompt('Quante colonne? (1–8)', '3')) || 3));
  let html = '<table><tbody>';
  for (let r = 0; r < rows; r++) {
    html += '<tr>';
    for (let c = 0; c < cols; c++) html += r === 0 ? '<th><br></th>' : '<td><br></td>';
    html += '</tr>';
  }
  html += '</tbody></table><p><br></p>';
  insertHTML(html);
}

function updateSelection() { rememberSelection(); }

$('#openButton').addEventListener('click', openDocument);
$('#saveButton').addEventListener('click', saveDocument);
$('#newButton').addEventListener('click', () => {
  if (!confirm('Vuoi creare un nuovo documento? La bozza attuale resterà nel salvataggio locale.')) return;
  ui.title.value = 'Documento senza titolo';
  activeFileName = '';
  setEditorHTML('<h1>Nuovo documento</h1><p>Inizia a scrivere qui…</p>');
  ui.editor.focus();
});
ui.documentInput.addEventListener('change', async (event) => {
  const [file] = event.target.files || [];
  if (file) { try { await openBrowserFile(file); } catch (error) { notify(`Non riesco ad aprire il file: ${error.message}`, 'error'); } }
  event.target.value = '';
});
ui.imageInput.addEventListener('change', (event) => { insertImageFile(event.target.files?.[0]); event.target.value = ''; });
$('#insertImageButton').addEventListener('click', () => { rememberSelection(); ui.imageInput.click(); });
$('#insertTableButton').addEventListener('click', insertTable);
$('#insertLinkButton').addEventListener('click', () => {
  const url = prompt('Indirizzo del collegamento (https://…)');
  if (url && /^(https?:|mailto:)/i.test(url)) runCommand('createLink', url);
  else if (url) notify('Inserisci un link che inizi con https:// o mailto:.', 'warning');
});
$('#insertPageBreakButton').addEventListener('click', () => insertHTML('<div class="page-break" contenteditable="false"><span>Interruzione pagina</span></div><p><br></p>'));
$('#insertDateButton').addEventListener('click', () => insertHTML(`<span>${new Intl.DateTimeFormat('it-IT', { dateStyle: 'long' }).format(new Date())}</span>`));
$('#printButton').addEventListener('click', () => window.print());
$('#printAction').addEventListener('click', () => window.print());
$('#undoButton').addEventListener('click', () => runCommand('undo'));
$('#redoButton').addEventListener('click', () => runCommand('redo'));
$('#outdentButton').addEventListener('click', () => runCommand('outdent'));
$('#indentButton').addEventListener('click', () => runCommand('indent'));
$('#clearFormatButton').addEventListener('click', () => runCommand('removeFormat'));
$('#textColor').addEventListener('input', (event) => runCommand('foreColor', event.target.value));
$('#highlightColor').addEventListener('input', (event) => {
  ui.editor.focus();
  const command = document.queryCommandSupported('hiliteColor') ? 'hiliteColor' : 'backColor';
  document.execCommand(command, false, event.target.value);
  editorChanged();
});
$('#fontFamily').addEventListener('change', (event) => runCommand('fontName', event.target.value.replaceAll("'", '')));
$('#fontSize').addEventListener('change', (event) => runCommand('fontSize', event.target.value));
$('#blockStyle').addEventListener('change', (event) => runCommand('formatBlock', `<${event.target.value}>`));
$('#zoomOut').addEventListener('click', () => { ui.zoomSlider.value = String(Math.max(65, Number(ui.zoomSlider.value) - 5)); applyZoom(); });
$('#zoomIn').addEventListener('click', () => { ui.zoomSlider.value = String(Math.min(125, Number(ui.zoomSlider.value) + 5)); applyZoom(); });
ui.zoomSlider.addEventListener('input', applyZoom);
$('#focusMode').addEventListener('click', () => document.body.classList.toggle('focus-mode'));
$('#outlineAction').addEventListener('click', () => document.querySelector('.side-panel').classList.toggle('collapsed'));
$('#outlineRefresh').addEventListener('click', refreshOutline);
for (const select of [ui.pageSize, ui.orientation, ui.pageMargins]) select.addEventListener('change', updatePage);
for (const button of document.querySelectorAll('[data-command]')) button.addEventListener('mousedown', (event) => event.preventDefault());
for (const button of document.querySelectorAll('[data-command]')) button.addEventListener('click', () => runCommand(button.dataset.command));
for (const button of document.querySelectorAll('.ribbon-tab')) button.addEventListener('click', () => {
  document.querySelectorAll('.ribbon-tab').forEach((tab) => tab.classList.toggle('active', tab === button));
  $('#homeTools').classList.toggle('hidden', button.dataset.tab !== 'home');
  $('#insertTools').classList.toggle('hidden', button.dataset.tab !== 'insert');
  $('#layoutTools').classList.toggle('hidden', button.dataset.tab !== 'layout');
});

ui.editor.addEventListener('input', editorChanged);
ui.editor.addEventListener('keyup', updateSelection);
ui.editor.addEventListener('mouseup', updateSelection);
ui.editor.addEventListener('paste', (event) => {
  const image = [...(event.clipboardData?.items || [])].find((item) => item.type.startsWith('image/'));
  if (image) { event.preventDefault(); insertImageFile(image.getAsFile()); }
});
ui.editor.addEventListener('dragover', (event) => { if ([...(event.dataTransfer?.items || [])].some((item) => item.kind === 'file' && item.type.startsWith('image/'))) event.preventDefault(); });
ui.editor.addEventListener('drop', (event) => {
  const file = [...(event.dataTransfer?.files || [])].find((item) => item.type.startsWith('image/'));
  if (file) { event.preventDefault(); insertImageFile(file); }
});
ui.title.addEventListener('input', editorChanged);
document.addEventListener('selectionchange', updateSelection);
document.addEventListener('keydown', (event) => {
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.key.toLowerCase() === 's') { event.preventDefault(); saveDocument(); }
  if (mod && event.key.toLowerCase() === 'o') { event.preventDefault(); openDocument(); }
  if (mod && event.key.toLowerCase() === 'b') { event.preventDefault(); runCommand('bold'); }
  if (mod && event.key.toLowerCase() === 'i') { event.preventDefault(); runCommand('italic'); }
  if (mod && event.key.toLowerCase() === 'u') { event.preventDefault(); runCommand('underline'); }
});

try {
  const draft = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  if (draft?.html) {
    ui.title.value = draft.title || 'Documento senza titolo';
    ui.editor.innerHTML = sanitizeHTML(draft.html);
    ui.pageSize.value = draft.pageSize || 'A4';
    ui.orientation.value = draft.orientation || 'portrait';
    ui.pageMargins.value = draft.margins || 'normal';
  }
} catch { /* A damaged draft should not prevent creating a new document. */ }
document.execCommand('styleWithCSS', false, true);
updatePage();
applyZoom();
countWords();
refreshOutline();
setStatus('I tuoi contenuti restano sul dispositivo.');

