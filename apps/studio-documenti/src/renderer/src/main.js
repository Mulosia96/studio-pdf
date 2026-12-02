import './style.css';
import '../../../../../packages/studio-core/src/draft-sync-ui.css';
import '../../../../../packages/studio-core/src/studio-ui.css';
import { installLaunchScreen } from '../../../../../packages/studio-core/src/launch-screen.js';
import { installProofreading } from '../../../../../packages/studio-core/src/proofreading.js';
import mammoth from 'mammoth';
import { renderAsync as renderDocxPreview } from 'docx-preview';
import { createDocxPageProperties, docxExportWarning, inspectDocxRoundTrip, readDocxPageSettings } from './docx-roundtrip.js';
import { AlignmentType, Bookmark, Document, ExternalHyperlink, Footer, Header, HeadingLevel, ImageRun, InternalHyperlink, PageBreak, PageNumber, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { installTutorial } from './tutorial.js';
import { createLocalDraftStore } from '../../../../../packages/studio-core/src/local-draft-store.js';
import { installDraftHistoryUI } from '../../../../../packages/studio-core/src/draft-history-ui.js';
import { installDraftSyncUI } from '../../../../../packages/studio-core/src/draft-sync-ui.js';

const $ = (selector) => document.querySelector(selector);
installProofreading();
const ui = {
  editor: $('#editor'), paper: $('#paper'), paperScroll: $('#paperScroll'), title: $('#docTitle'), savedState: $('#savedState'), savedDot: $('#savedDot'), status: $('#statusMessage'), toast: $('#toast'),
  documentInput: $('#documentInput'), imageInput: $('#imageInput'), outline: $('#outlineList'), wordCount: $('#wordCount'), charCount: $('#charCount'), statusWords: $('#statusWords'),
  pageSize: $('#pageSize'), orientation: $('#orientation'), pageMargins: $('#pageMargins'), pageLabel: $('#pageLabel'), summaryPage: $('#summaryPage'), summaryOrientation: $('#summaryOrientation'), zoomSlider: $('#zoomSlider'), zoomLabel: $('#zoomLabel'),
  lineSpacing: $('#lineSpacing'), headerText: $('#headerText'), footerText: $('#footerText'), pageNumbers: $('#pageNumbers'), findDialog: $('#findDialog'), findQuery: $('#findQuery'), replaceQuery: $('#replaceQuery'), caseSensitive: $('#caseSensitive'), findCount: $('#findCount')
};

const STORAGE_KEY = 'studio-documenti-draft-v1';
const draftStore = createLocalDraftStore({ product: 'documenti', legacyKey: STORAGE_KEY });
const allowedTags = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'INS', 'SUB', 'SUP', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'IMG', 'A', 'BR', 'BLOCKQUOTE', 'DIV', 'SECTION', 'HEADER', 'FOOTER', 'ARTICLE', 'ASIDE', 'MAIN', 'DL', 'DT', 'DD', 'SPAN', 'FONT', 'HR']);
let activeFileName = '';
let activeDocumentId = crypto.randomUUID();
let isImportedDocx = false;
let docxImportWarnings = [];
let savedRange = null;
let saveTimer = null;
let toastTimer = null;
let draftSyncUI = null;

function notify(message, tone = 'normal') {
  ui.toast.textContent = message;
  ui.toast.dataset.tone = tone;
  ui.toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ui.toast.classList.remove('visible'), 3000);
}

function setStatus(message) { ui.status.textContent = message; }
function safeTitle() { return (ui.title.value.trim() || 'Documento senza titolo').replace(/[<>:"/\\|?*]+/g, '-').slice(0, 90); }

function syncPrintDecorations() {
  const header = $('#printHeader');
  const footer = $('#printFooter');
  const headerText = ui.headerText.value.trim();
  const footerText = ui.footerText.value.trim();
  header.textContent = headerText;
  header.hidden = !headerText;
  $('#printFooterText').textContent = footerText;
  $('#printPageNumber').hidden = true;
  ui.paper.classList.toggle('print-numbered', ui.pageNumbers.checked);
  footer.hidden = !footerText && !ui.pageNumbers.checked;
  ui.paper.classList.toggle('docx-imported', ui.editor.classList.contains('docx-imported'));
}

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
          || attr.name === 'class' && node.classList.length > 0 && [...node.classList].every((name) => name === 'generated-toc' || /^toc-level-[123]$/.test(name) || ['studio-docx', 'studio-text-box', 'studio-footnotes', 'studio-shape', 'studio-icon'].includes(name) || name.startsWith('studio-docx-'))
          || attr.name === 'id' && /^studio-heading-[\w-]+$/.test(attr.value)
          || attr.name === 'id' && /^studio-footnote-\d+$/.test(attr.value)
          || attr.name === 'data-studio-toc' && attr.value === 'true'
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
        const safeStyle = /^(text-align|color|background-color|font-family|font-size|font-weight|font-style|text-decoration(?:-line)?|width|height|max-width|min-width|min-height|vertical-align|line-height|margin(?:-top|-bottom|-left|-right)?|padding(?:-top|-bottom|-left|-right)?|border(?:-(?:top|bottom|left|right))?(?:-(?:width|style|color))?|border-collapse|table-layout|white-space|list-style-type|break-before|break-after|page-break-before|page-break-after|display|position|top|left|right|bottom|float|object-fit)\s*:/i;
        const declarations = node.getAttribute('style').split(';').map((part) => part.trim()).filter((part) => safeStyle.test(part) && !/(?:url\s*\(|expression\s*\(|javascript:)/i.test(part));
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
  const headings = [...ui.editor.querySelectorAll('h1,h2,h3,p')].filter((heading) => headingLevel(heading) > 0);
  if (!headings.length) {
    ui.outline.innerHTML = '<div class="outline-empty">I titoli del documento compariranno qui.</div>';
    return;
  }
  ui.outline.replaceChildren(...headings.map((heading, index) => {
    if (!heading.id) heading.id = `studio-heading-${index}-${Math.random().toString(16).slice(2, 6)}`;
    const button = document.createElement('button');
    const level = headingLevel(heading);
    button.className = `outline-entry h${level}`;
    button.textContent = heading.innerText || `Titolo ${index + 1}`;
    button.addEventListener('click', () => heading.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    return button;
  }));
}

function headingLevel(node) {
  const semantic = Number(node.tagName?.match(/^H([1-3])$/)?.[1] || 0);
  if (semantic) return semantic;
  if (!ui.editor.classList.contains('docx-imported') || node.tagName !== 'P') return 0;
  const css = getComputedStyle(node);
  const size = Number.parseFloat(css.fontSize) || 16;
  const bold = css.fontWeight === 'bold' || Number(css.fontWeight) >= 600;
  if (size >= 26) return 1;
  if (size >= 20) return 2;
  if (size >= 18 && bold) return 3;
  return 0;
}

async function persistDraft() {
  const draft = { documentId: activeDocumentId, title: ui.title.value, html: ui.editor.innerHTML, pageSize: ui.pageSize.value, orientation: ui.orientation.value, margins: ui.pageMargins.value, lineSpacing: ui.lineSpacing.value, header: ui.headerText.value, footer: ui.footerText.value, pageNumbers: ui.pageNumbers.checked, docxSource: isImportedDocx, docxWarnings: docxImportWarnings, savedAt: Date.now() };
  try {
    const record = await draftStore.save(draft, { title: draft.title });
    ui.savedState.textContent = `Salvato sul dispositivo · salvataggio ${record.revision}`;
    ui.savedDot.classList.remove('dirty');
    draftSyncUI?.notifyLocalSave(record);
    return record;
  } catch (error) {
    ui.savedState.textContent = error.message || 'Salvataggio locale non riuscito. Esporta una copia.';
  }
}

function applyHistoryDocumentDraft(draft) {
  activeDocumentId = draft.documentId || activeDocumentId;
  activeFileName = '';
  isImportedDocx = Boolean(draft.docxSource);
  docxImportWarnings = Array.isArray(draft.docxWarnings) ? draft.docxWarnings : [];
  ui.title.value = draft.title || 'Documento senza titolo';
  ui.editor.innerHTML = sanitizeHTML(draft.html || '<p><br></p>');
  ui.pageSize.value = draft.pageSize || 'A4';
  ui.orientation.value = draft.orientation || 'portrait';
  ui.pageMargins.value = draft.margins || 'normal';
  ui.lineSpacing.value = draft.lineSpacing || '1.15';
  ui.headerText.value = draft.header || '';
  ui.footerText.value = draft.footer || '';
  ui.pageNumbers.checked = Boolean(draft.pageNumbers);
  syncPrintDecorations();
  updatePage();
  applyZoom();
  countWords();
  refreshOutline();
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
  ui.paper.classList.remove('docx-imported');
  ui.editor.classList.remove('docx-imported');
  $('#docxImportStyle').textContent = '';
  ui.editor.innerHTML = clean || '<p><br></p>';
  ui.editor.focus();
  editorChanged();
  setStatus('Documento aperto. Controlla l’impaginazione prima di condividerlo.');
}

function safePreviewStyles(styleRoot) {
  return [...styleRoot.querySelectorAll('style')]
    .map((style) => style.textContent.replace(/@import\b[^;]*;?/gi, '').replace(/url\s*\([^)]*\)/gi, 'none').replace(/expression\s*\([^)]*\)/gi, 'none'))
    .join('\n');
}

function normalizeDocxInlineFlow(parent) {
  const containers = new Set(['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'ASIDE']);
  const blocks = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'BLOCKQUOTE', 'HEADER', 'FOOTER', 'HR', 'IMG', 'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'ASIDE']);
  for (const child of [...parent.children]) {
    if (containers.has(child.tagName)) normalizeDocxInlineFlow(child);
  }

  const output = [];
  let inlineRun = [];
  const flushInlineRun = () => {
    if (!inlineRun.length) return;
    const paragraph = document.createElement('p');
    paragraph.append(...inlineRun);
    output.push(paragraph);
    inlineRun = [];
  };

  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent.trim() || inlineRun.length) inlineRun.push(node);
      continue;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) continue;
    if (!blocks.has(node.tagName)) {
      inlineRun.push(node);
      continue;
    }
    flushInlineRun();
    output.push(node);
  }
  flushInlineRun();
  if (output.length) parent.replaceChildren(...output);
}

function applyDocxSemanticStructure(renderedBody, semanticHtml) {
  normalizeDocxInlineFlow(renderedBody);
  const parsed = new DOMParser().parseFromString(`<div>${semanticHtml}</div>`, 'text/html');
  const semanticRoot = parsed.body.firstElementChild;
  const records = [];
  let nextListId = 0;
  const collect = (parent) => {
    for (const node of parent.children) {
      if (/^H[1-6]$/.test(node.tagName)) records.push({ text: normalizeDocxText(node), tag: node.tagName });
      else if (node.tagName === 'UL' || node.tagName === 'OL') {
        const listId = ++nextListId;
        for (const item of node.children) {
          if (item.tagName !== 'LI') continue;
          records.push({ text: normalizeDocxText(item), tag: node.tagName, listId });
        }
        collect(node);
      } else {
        collect(node);
      }
    }
  };
  collect(semanticRoot);
  const recordsByText = new Map();
  for (const record of records) {
    if (!record.text) continue;
    const matches = recordsByText.get(record.text) || [];
    matches.push(record);
    recordsByText.set(record.text, matches);
  }

  let activeList = null;
  for (const paragraph of renderedBody.querySelectorAll('p')) {
    if (paragraph.closest('[class*="header"], [class*="footer"]')) continue;
    const key = normalizeDocxText(paragraph);
    const record = recordsByText.get(key)?.shift();
    if (!record) { activeList = null; continue; }
    if (/^H[1-6]$/.test(record.tag)) {
      const heading = document.createElement(record.tag.toLowerCase());
      for (const attribute of paragraph.attributes) heading.setAttribute(attribute.name, attribute.value);
      heading.innerHTML = paragraph.innerHTML;
      paragraph.replaceWith(heading);
      activeList = null;
      continue;
    }

    const item = document.createElement('li');
    for (const attribute of paragraph.attributes) item.setAttribute(attribute.name, attribute.value);
    item.innerHTML = paragraph.innerHTML;
    const contiguous = activeList
      && activeList.tag === record.tag
      && activeList.listId === record.listId
      && activeList.parent === paragraph.parentElement
      && paragraph.previousElementSibling === activeList.element;
    if (contiguous) {
      activeList.element.append(item);
      paragraph.remove();
    } else {
      const list = document.createElement(record.tag.toLowerCase());
      paragraph.replaceWith(list);
      list.append(item);
      activeList = { tag: record.tag, listId: record.listId, parent: list.parentElement, element: list };
    }
  }
}

function normalizeDocxText(node) {
  return (node.innerText || node.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function htmlFromText(text) {
  return text.split(/\r?\n/).map((line) => `<p>${line ? line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') : '<br>'}</p>`).join('');
}

async function openBrowserFile(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  clearTimeout(saveTimer);
  await persistDraft();
  activeDocumentId = crypto.randomUUID();
  isImportedDocx = false;
  docxImportWarnings = [];
  ui.headerText.value = '';
  ui.footerText.value = '';
  ui.pageNumbers.checked = false;
  ui.pageSize.value = 'A4';
  ui.orientation.value = 'portrait';
  ui.pageMargins.value = 'normal';
  if (extension === 'docx') {
    const bytes = await file.arrayBuffer();
    try {
      const renderedBody = document.createElement('div');
      const renderedStyles = document.createElement('div');
      const parsedDocx = await renderDocxPreview(bytes, renderedBody, renderedStyles, {
        className: 'studio-docx', useBase64URL: true, renderHeaders: true, renderFooters: true,
        renderFootnotes: true, renderEndnotes: true, renderComments: true, renderChanges: false,
        renderAltChunks: false, ignoreFonts: true
      });
      if (!renderedBody.innerHTML.trim()) throw new Error('Il file DOCX non contiene pagine visualizzabili.');
      const header = renderedBody.querySelector('[class*="header"]');
      const footer = renderedBody.querySelector('[class*="footer"]');
      ui.headerText.value = (header?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 120);
      ui.footerText.value = (footer?.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 120).replace(/\b\d+\b/g, '').trim();
      ui.pageNumbers.checked = false;
      const pageSettings = await readDocxPageSettings(parsedDocx);
      if (pageSettings.pageSize) ui.pageSize.value = pageSettings.pageSize;
      if (pageSettings.orientation) ui.orientation.value = pageSettings.orientation;
      if (pageSettings.margins) ui.pageMargins.value = pageSettings.margins;
      $('#docxImportStyle').textContent = safePreviewStyles(renderedStyles);
      const semanticDocx = await mammoth.convertToHtml({ arrayBuffer: bytes }, { externalFileAccess: false, includeEmbeddedStyleMap: false });
      if (!semanticDocx.value.trim()) throw new Error('Il documento DOCX non contiene testo convertibile.');
      ui.paper.classList.add('docx-imported');
      ui.editor.classList.add('docx-imported');
      ui.editor.innerHTML = sanitizeHTML(renderedBody.innerHTML);
      applyDocxSemanticStructure(ui.editor, semanticDocx.value);
      docxImportWarnings = [...new Set([
        ...(await inspectDocxRoundTrip(parsedDocx)),
        ...semanticDocx.messages.map((entry) => entry.message).filter(Boolean)
      ])];
      syncPrintDecorations();
      ui.editor.focus();
      editorChanged();
      setStatus('DOCX aperto in modalità impaginata e modificabile. Salva una copia per esportare le modifiche.');
      notify('Impaginazione, immagini, note e intestazioni importate. Verifica il risultato prima dell’invio.');
    } catch (previewError) {
      const result = await mammoth.convertToHtml({ arrayBuffer: bytes }, { externalFileAccess: false, includeEmbeddedStyleMap: false });
      setEditorHTML(result.value);
      docxImportWarnings = result.messages.map((entry) => entry.message).filter(Boolean);
      notify(`Apertura in modalità compatibile: ${previewError.message}`, 'warning');
      if (result.messages.length) notify(`Documento aperto con ${result.messages.length} avvisi di conversione.`, 'warning');
    }
  } else if (extension === 'txt') setEditorHTML(htmlFromText(await file.text()));
  else setEditorHTML(await file.text());
  activeFileName = file.name;
  isImportedDocx = extension === 'docx';
  ui.title.value = file.name.replace(/\.[^.]+$/, '') || 'Documento senza titolo';
  syncPrintDecorations();
  $('#projectLabel')?.replaceChildren(document.createTextNode(activeFileName));
  if (isImportedDocx) {
    const detected = docxImportWarnings.slice(0, 3).join(' ');
    notify('DOCX aperto. Al momento dell’esportazione verrà ricostruito e potrebbero variare struttura o impaginazione.' + (detected ? ' ' + detected : ''), 'warning');
  }
  updatePage();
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
  const hex = value?.match(/^#?([0-9a-f]{6})$/i);
  if (hex) return hex[1].toUpperCase();
  const rgb = value?.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (!rgb || Number(rgb[4] ?? 1) === 0) return null;
  return rgb.slice(1, 4).map((channel) => Math.max(0, Math.min(255, Number(channel))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function styleForNode(node, inherited = {}) {
  const next = { ...inherited };
  const tag = node.nodeType === Node.ELEMENT_NODE ? node.tagName : '';
  const css = node.nodeType === Node.ELEMENT_NODE ? getComputedStyle(node) : null;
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
  if (css) {
    const color = colorValue(css.color);
    const highlight = colorValue(css.backgroundColor);
    if (color) next.color = color;
    if (highlight) next.highlight = highlight;
    if (css.fontFamily) next.font = css.fontFamily.replaceAll('"', '').split(',')[0].trim();
    if (css.fontSize && Number.parseFloat(css.fontSize) > 0) next.size = Math.max(12, Math.min(144, Math.round(parseFloat(css.fontSize) * 1.5)));
    if (css.fontWeight === 'bold' || Number(css.fontWeight) >= 600) next.bold = true;
    if (css.fontStyle === 'italic') next.italics = true;
    if (css.textDecorationLine.includes('underline')) next.underline = {};
    if (css.textDecorationLine.includes('line-through')) next.strike = true;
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
  const imageStyle = getComputedStyle(img);
  const bounds = img.getBoundingClientRect();
  const displayWidth = Number.parseFloat(imageStyle.width) || bounds.width || canvas.width;
  const displayHeight = Number.parseFloat(imageStyle.height) || bounds.height || canvas.height;
  return new ImageRun({ type: 'png', data: new Uint8Array(await png.arrayBuffer()), transformation: { width: Math.max(1, Math.round(displayWidth)), height: Math.max(1, Math.round(displayHeight)) } });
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
    if (child.tagName === 'A') {
      const linkRuns = await inlineChildren(child, styleForNode(child, inherited));
      const href = child.getAttribute('href') || '';
      if (href.startsWith('#')) children.push(new InternalHyperlink({ anchor: href.slice(1), children: linkRuns }));
      else if (/^(https?:|mailto:)/i.test(href)) children.push(new ExternalHyperlink({ link: href, children: linkRuns }));
      else children.push(...linkRuns);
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
    if (node.className && /(?:^|\s)studio-docx-(?:header|footer)(?:\s|$)/.test(String(node.className))) continue;
    if (['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'ASIDE'].includes(tag) && !node.classList.contains('page-break')) {
      blocks.push(...await blockChildren(node, depth));
      continue;
    }
    if (tag === 'HEADER' || tag === 'FOOTER') continue;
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
      const runs = await inlineChildren(node, styleForNode(node));
      const level = headingLevel(node);
      const heading = ({ 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3 })[level];
      const quote = tag === 'BLOCKQUOTE';
      const css = getComputedStyle(node);
      const fontPixels = Number.parseFloat(css.fontSize) || 16;
      const lineHeight = Number.parseFloat(css.lineHeight);
      const lineRatio = Number.isFinite(lineHeight) && fontPixels ? lineHeight / fontPixels : Number(ui.lineSpacing.value || 1.15);
      const bookmarkId = node.id && /^studio-heading-[\w-]+$/.test(node.id) ? node.id : null;
      const paragraphRuns = bookmarkId ? [new Bookmark({ id: bookmarkId, children: runs })] : runs;
      blocks.push(new Paragraph({
        children: paragraphRuns,
        heading,
        alignment: alignmentFor(node),
        indent: quote ? { left: 500 } : undefined,
        border: quote ? { left: { color: '7D72D8', size: 16, style: 'single', space: 8 } } : undefined,
        spacing: {
          before: heading ? 160 : Math.max(0, Math.round((Number.parseFloat(css.marginTop) || 0) * 15)),
          after: heading ? 100 : Math.max(0, Math.round((Number.parseFloat(css.marginBottom) || 10) * 15)),
          line: Math.max(240, Math.min(720, Math.round(lineRatio * 240)))
        }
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
  return createDocxPageProperties(ui.pageSize.value, ui.orientation.value, ui.pageMargins.value);
}

async function createDocxBlob() {
  const children = await blockChildren(ui.editor);
  const headerText = ui.headerText.value.trim();
  const footerText = ui.footerText.value.trim();
  const header = headerText ? new Header({ children: [new Paragraph({ children: [new TextRun(headerText)] })] }) : undefined;
  const footerChildren = [];
  if (footerText) footerChildren.push(new TextRun(footerText));
  if (ui.pageNumbers.checked) {
    if (footerChildren.length) footerChildren.push(new TextRun(' · Pagina '));
    footerChildren.push(PageNumber.CURRENT);
  }
  const footer = footerChildren.length ? new Footer({ children: [new Paragraph({ children: footerChildren, alignment: AlignmentType.RIGHT })] }) : undefined;
  const doc = new Document({
    creator: 'Studio Documenti',
    title: safeTitle(),
    description: 'Documento creato con Studio Documenti',
    sections: [{ properties: { page: pageDimensions() }, headers: header ? { default: header } : undefined, footers: footer ? { default: footer } : undefined, children }],
    styles: { default: { document: { run: { font: 'Arial', size: 24, color: '202938' }, paragraph: { spacing: { after: 150, line: 276 } } } } }
  });
  return Packer.toBlob(doc);
}

async function saveDocument() {
  if (isImportedDocx && !window.confirm(docxExportWarning(docxImportWarnings))) return;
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
    isImportedDocx = false;
    docxImportWarnings = [];
    void persistDraft();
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
  restoreSelection();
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

function insertTextBox() {
  insertHTML('<div class="studio-text-box"><p>Scrivi qui il testo della casella</p></div><p><br></p>');
}

function insertShape() {
  const kind = (prompt('Scegli una forma: rettangolo, cerchio, triangolo, freccia', 'rettangolo') || '').toLocaleLowerCase('it');
  const shapes = {
    rettangolo: '<span class="studio-shape" style="display:inline-block;min-width:90px;min-height:40px;border:2px solid #5b65b8;background:#f0f1ff;padding:5px">Forma</span>',
    cerchio: '<span class="studio-shape" style="display:inline-flex;width:70px;height:70px;border:2px solid #5b65b8;border-radius:50%;align-items:center;justify-content:center;background:#f0f1ff">Cerchio</span>',
    triangolo: '<span class="studio-shape" style="display:inline-block;color:#5b65b8;font-size:48px">▲</span>',
    freccia: '<span class="studio-shape" style="display:inline-block;color:#5b65b8;font-size:32px">➜</span>'
  };
  if (shapes[kind]) insertHTML(`${shapes[kind]}&nbsp;`);
  else if (kind) notify('Scegli rettangolo, cerchio, triangolo o freccia.', 'warning');
}

function insertIcon() {
  const icons = ['★', '✓', '→', '✉', '☎', '⌂', '♥', '⚑', '⚙', '♬', '☀', '✦'];
  const icon = prompt(`Scegli un’icona: ${icons.join(' ')}`, '✦');
  if (icon && icons.includes(icon.trim())) insertHTML(`<span class="studio-icon" style="font-size:22px;color:#5b65b8">${icon.trim()}</span>`);
  else if (icon) notify('Scegli uno dei simboli elencati.', 'warning');
}

function insertFootnote() {
  const note = prompt('Testo della nota a piè di pagina');
  if (!note?.trim()) return;
  const number = ui.editor.querySelectorAll('.studio-footnotes li').length + 1;
  insertHTML(`<sup>[${number}]</sup>`);
  let list = ui.editor.querySelector('.studio-footnotes');
  if (!list) {
    list = document.createElement('div');
    list.className = 'studio-footnotes';
    ui.editor.append(list);
  }
  const entry = document.createElement('p');
  entry.id = `studio-footnote-${number}`;
  entry.innerHTML = `<sup>${number}.</sup> ${note.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}`;
  list.append(entry);
  editorChanged();
}

function applyLineSpacing(value) {
  restoreSelection();
  const range = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0) : null;
  const blocks = [...ui.editor.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th')];
  let targets = range ? blocks.filter((node) => { try { return range.intersectsNode(node); } catch { return false; } }) : [];
  if (!targets.length && range?.startContainer) {
    const block = (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement)?.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th');
    if (block && ui.editor.contains(block)) targets = [block];
  }
  targets.forEach((node) => { node.style.lineHeight = String(value); });
  editorChanged();
}

function searchTextMap() {
  const walker = document.createTreeWalker(ui.editor, NodeFilter.SHOW_TEXT, {
    acceptNode(node) { return node.parentElement?.closest('[contenteditable="false"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }
  });
  const spans = [];
  let text = '';
  let lastBlock = null;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.textContent) continue;
    const block = node.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th') || null;
    if (text && block !== lastBlock) text += '\n';
    const start = text.length;
    text += node.textContent;
    spans.push({ node, start, end: text.length });
    lastBlock = block;
  }
  return { text, spans };
}

function searchMatches(map = searchTextMap()) {
  const needle = ui.findQuery.value;
  if (!needle) return { map, matches: [] };
  const sensitive = ui.caseSensitive.checked;
  const haystack = sensitive ? map.text : map.text.toLocaleLowerCase();
  const query = sensitive ? needle : needle.toLocaleLowerCase();
  const matches = [];
  let cursor = 0;
  while (cursor <= haystack.length - query.length) {
    const index = haystack.indexOf(query, cursor);
    if (index < 0) break;
    matches.push({ start: index, end: index + query.length });
    cursor = index + Math.max(1, query.length);
  }
  return { map, matches };
}

function rangeForMatch(map, match) {
  const start = map.spans.find((span) => match.start >= span.start && match.start < span.end);
  const end = map.spans.find((span) => match.end > span.start && match.end <= span.end);
  if (!start || !end) return null;
  const range = document.createRange();
  range.setStart(start.node, match.start - start.start);
  range.setEnd(end.node, match.end - end.start);
  return range;
}

let activeMatchIndex = -1;
function updateFindCount() {
  const { matches } = searchMatches();
  if (!ui.findQuery.value) ui.findCount.textContent = 'Inserisci un testo da cercare.';
  else if (!matches.length) ui.findCount.textContent = 'Nessun risultato.';
  else ui.findCount.textContent = `${matches.length} ${matches.length === 1 ? 'risultato' : 'risultati'}${activeMatchIndex >= 0 ? ` · ${Math.min(activeMatchIndex + 1, matches.length)} di ${matches.length}` : ''}`;
  return matches;
}

function moveFindSelection(direction = 1) {
  const { map, matches } = searchMatches();
  if (!matches.length) { activeMatchIndex = -1; updateFindCount(); return; }
  activeMatchIndex = activeMatchIndex < 0 ? direction > 0 ? 0 : matches.length - 1 : (activeMatchIndex + direction + matches.length) % matches.length;
  const range = rangeForMatch(map, matches[activeMatchIndex]);
  if (!range) return;
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  rememberSelection();
  range.startContainer.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  updateFindCount();
}

function openFindDialog() {
  if (!ui.findDialog.open) ui.findDialog.showModal();
  ui.findQuery.focus();
  ui.findQuery.select();
  updateFindCount();
}

function replaceCurrentMatch() {
  if (activeMatchIndex < 0) moveFindSelection(1);
  const { map, matches } = searchMatches();
  const match = matches[activeMatchIndex];
  const range = match && rangeForMatch(map, match);
  if (!range) { notify('Nessun testo da sostituire.', 'warning'); return; }
  const replacement = document.createTextNode(ui.replaceQuery.value);
  range.deleteContents();
  range.insertNode(replacement);
  range.setStartAfter(replacement);
  range.collapse(true);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  activeMatchIndex = -1;
  rememberSelection();
  editorChanged();
  updateFindCount();
}

function replaceEveryMatch() {
  const { map, matches } = searchMatches();
  if (!matches.length) { updateFindCount(); return; }
  for (const match of [...matches].reverse()) {
    const range = rangeForMatch(map, match);
    if (!range) continue;
    range.deleteContents();
    range.insertNode(document.createTextNode(ui.replaceQuery.value));
  }
  activeMatchIndex = -1;
  editorChanged();
  updateFindCount();
  notify(`${matches.length} ${matches.length === 1 ? 'sostituzione eseguita' : 'sostituzioni eseguite'}.`);
}

function tocMarkup() {
  const headings = [...ui.editor.querySelectorAll('h1,h2,h3,p')].filter((node) => headingLevel(node) > 0);
  if (!headings.length) return '';
  return `<p><strong>Indice</strong></p><ol>${headings.map((node, index) => {
    if (!node.id) node.id = `studio-heading-${index}-${Math.random().toString(16).slice(2, 7)}`;
    const level = headingLevel(node);
    const label = (node.innerText || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `<li class="toc-level-${level}"><a href="#${node.id}">${label}</a></li>`;
  }).join('')}</ol>`;
}

function insertTableOfContents() {
  const html = tocMarkup();
  if (!html) { notify('Aggiungi almeno un titolo per creare l’indice.', 'warning'); return; }
  insertHTML(`<div class="generated-toc" data-studio-toc="true">${html}</div><p><br></p>`);
}

function updateTableOfContents() {
  const toc = ui.editor.querySelector('[data-studio-toc="true"]');
  const html = tocMarkup();
  if (!toc) { notify('Non c’è un indice da aggiornare.', 'warning'); return; }
  if (!html) { notify('Aggiungi almeno un titolo per aggiornare l’indice.', 'warning'); return; }
  toc.innerHTML = html;
  editorChanged();
  notify('Indice aggiornato.');
}

function updateSelection() { rememberSelection(); }

$('#openButton').addEventListener('click', openDocument);
$('#saveButton').addEventListener('click', saveDocument);
async function beginDocument(title, html) {
  clearTimeout(saveTimer);
  await persistDraft();
  ui.title.value = title;
  activeDocumentId = crypto.randomUUID();
  isImportedDocx = false;
  docxImportWarnings = [];
  activeFileName = '';
  ui.headerText.value = '';
  ui.footerText.value = '';
  ui.pageNumbers.checked = false;
  ui.pageSize.value = 'A4';
  ui.orientation.value = 'portrait';
  ui.pageMargins.value = 'normal';
  syncPrintDecorations();
  setEditorHTML(html);
  updatePage();
  ui.editor.focus();
  return true;
}
$('#newButton').addEventListener('click', async () => {
  if (!confirm('Vuoi creare un nuovo documento? La bozza attuale resterà salvata in locale.')) return;
  await beginDocument('Documento senza titolo', '<h1>Nuovo documento</h1><p>Inizia a scrivere qui…</p>');
});
ui.documentInput.addEventListener('change', async (event) => {
  const [file] = event.target.files || [];
  if (file) { try { await openBrowserFile(file); } catch (error) { notify(`Non riesco ad aprire il file: ${error.message}`, 'error'); } }
  event.target.value = '';
});
ui.imageInput.addEventListener('change', (event) => { insertImageFile(event.target.files?.[0]); event.target.value = ''; });
$('#insertImageButton').addEventListener('click', () => { rememberSelection(); ui.imageInput.click(); });
$('#insertTableButton').addEventListener('click', insertTable);
$('#insertTextBoxButton').addEventListener('click', insertTextBox);
$('#insertShapeButton').addEventListener('click', insertShape);
$('#insertIconButton').addEventListener('click', insertIcon);
$('#insertFootnoteButton').addEventListener('click', insertFootnote);
$('#insertLinkButton').addEventListener('click', () => {
  const url = prompt('Indirizzo del collegamento (https://…)');
  if (url && /^(https?:|mailto:)/i.test(url)) runCommand('createLink', url);
  else if (url) notify('Inserisci un link che inizi con https:// o mailto:.', 'warning');
});
$('#insertPageBreakButton').addEventListener('click', () => insertHTML('<div class="page-break" contenteditable="false"><span>Interruzione pagina</span></div><p><br></p>'));
$('#insertDateButton').addEventListener('click', () => insertHTML(`<span>${new Intl.DateTimeFormat('it-IT', { dateStyle: 'long' }).format(new Date())}</span>`));
$('#insertTocButton').addEventListener('click', insertTableOfContents);
$('#updateTocButton').addEventListener('click', updateTableOfContents);
$('#printButton').addEventListener('click', () => window.print());
$('#printAction').addEventListener('click', () => window.print());
$('#undoButton').addEventListener('click', () => runCommand('undo'));
$('#redoButton').addEventListener('click', () => runCommand('redo'));
$('#outdentButton').addEventListener('click', () => runCommand('outdent'));
$('#indentButton').addEventListener('click', () => runCommand('indent'));
$('#clearFormatButton').addEventListener('click', () => runCommand('removeFormat'));
$('#textColor').addEventListener('input', (event) => runCommand('foreColor', event.target.value));
$('#highlightColor').addEventListener('input', (event) => {
  restoreSelection();
  ui.editor.focus();
  const command = document.queryCommandSupported('hiliteColor') ? 'hiliteColor' : 'backColor';
  document.execCommand(command, false, event.target.value);
  editorChanged();
});
$('#fontFamily').addEventListener('change', (event) => runCommand('fontName', event.target.value.replaceAll("'", '')));
$('#fontSize').addEventListener('change', (event) => runCommand('fontSize', event.target.value));
$('#blockStyle').addEventListener('change', (event) => runCommand('formatBlock', `<${event.target.value}>`));
ui.lineSpacing.addEventListener('change', (event) => applyLineSpacing(Number(event.target.value)));
for (const input of [ui.headerText, ui.footerText]) input.addEventListener('input', () => { syncPrintDecorations(); editorChanged(); });
ui.pageNumbers.addEventListener('change', () => { syncPrintDecorations(); editorChanged(); });
$('#findButton').addEventListener('click', openFindDialog);
$('#findNext').addEventListener('click', () => moveFindSelection(1));
$('#findPrevious').addEventListener('click', () => moveFindSelection(-1));
$('#replaceOne').addEventListener('click', replaceCurrentMatch);
$('#replaceAll').addEventListener('click', replaceEveryMatch);
ui.findQuery.addEventListener('input', () => { activeMatchIndex = -1; updateFindCount(); });
ui.caseSensitive.addEventListener('change', () => { activeMatchIndex = -1; updateFindCount(); });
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
  if (mod && event.key.toLowerCase() === 'h') { event.preventDefault(); openFindDialog(); }
});

const draft = await draftStore.loadActive(null);
if (draft?.html) {
  activeDocumentId = draft.documentId || activeDocumentId;
  isImportedDocx = Boolean(draft.docxSource);
  docxImportWarnings = Array.isArray(draft.docxWarnings) ? draft.docxWarnings : [];
  ui.title.value = draft.title || 'Documento senza titolo';
  ui.editor.innerHTML = sanitizeHTML(draft.html);
  ui.pageSize.value = draft.pageSize || 'A4';
  ui.orientation.value = draft.orientation || 'portrait';
  ui.pageMargins.value = draft.margins || 'normal';
  ui.lineSpacing.value = draft.lineSpacing || '1.15';
  ui.headerText.value = draft.header || '';
  ui.footerText.value = draft.footer || '';
  ui.pageNumbers.checked = Boolean(draft.pageNumbers);
}
installDraftHistoryUI({
  store: draftStore,
  productLabel: 'Documenti',
  getDocumentId: () => activeDocumentId,
  getTitle: () => ui.title.value,
  onRestore: applyHistoryDocumentDraft,
  setStatus
});
draftSyncUI = installDraftSyncUI({
  store: draftStore,
  product: 'documenti',
  getDocumentId: () => activeDocumentId,
  flushLocalSave: async () => { clearTimeout(saveTimer); return persistDraft(); },
  onDocumentLoaded: (loaded) => { applyHistoryDocumentDraft(loaded); documentLaunch.close(); },
  onStatus: (message) => setStatus(message)
});
syncPrintDecorations();
document.execCommand('styleWithCSS', false, true);
updatePage();
applyZoom();
countWords();
window.addEventListener('pagehide', () => { clearTimeout(saveTimer); void persistDraft(); });
refreshOutline();
setStatus('I tuoi contenuti restano sul dispositivo.');
const documentLaunch = installLaunchScreen({
  id: 'documents', title: 'Cosa vuoi scrivere?',
  description: 'Apri un DOCX, inizia con una pagina vuota o scegli una struttura già pronta.',
  actions: [
    { title: 'Apri un documento', description: 'Carica un file DOCX dal dispositivo', icon: '↑', primary: true, run: openDocument },
    { title: 'Guarda la versione demo', description: 'Apri un esempio commentato', icon: '✦', run: () => beginDocument('Documento demo', '<h1>Una buona idea, organizzata</h1><p>Questo esempio mostra una struttura semplice che puoi riutilizzare e modificare.</p><h2>Obiettivo</h2><p>Descrivi il risultato che vuoi ottenere e a chi è rivolto.</p><h2>Prossimi passi</h2><ol><li>Raccogli le informazioni principali.</li><li>Definisci le attività e le responsabilità.</li><li>Condividi una versione da rivedere.</li></ol><p><em>Modifica il testo, poi salva una copia in DOCX o PDF.</em></p>') },
    { title: 'Documento vuoto', description: 'Apri una pagina e comincia a scrivere', icon: '+', run: () => beginDocument('Documento senza titolo', '<h1>Nuovo documento</h1><p>Inizia a scrivere qui…</p>') }
  ],
  templates: [
    { title: 'Lettera', description: 'Corrispondenza professionale', icon: '✉', run: () => beginDocument('Lettera', '<p>[Città], [data]</p><p><strong>[Nome destinatario]</strong><br>[Azienda]<br>[Indirizzo]</p><p>Oggetto: <strong>[Inserisci l’oggetto]</strong></p><p>Gentile [Nome],</p><p>scrivo per [descrivi in una frase il motivo della lettera].</p><p>[Aggiungi i dettagli e le informazioni utili.]</p><p>Cordiali saluti,<br><strong>[Il tuo nome]</strong></p>') },
    { title: 'Verbale riunione', description: 'Decisioni, responsabili e scadenze', icon: '☷', run: () => beginDocument('Verbale riunione', '<h1>Verbale riunione</h1><p><strong>Data:</strong> [data] &nbsp; <strong>Partecipanti:</strong> [nomi]</p><h2>Obiettivo</h2><p>[Perché ci siamo riuniti]</p><h2>Punti discussi</h2><ul><li>[Punto e contesto]</li><li>[Punto e contesto]</li></ul><h2>Decisioni</h2><ul><li>[Decisione e motivazione]</li></ul><h2>Azioni</h2><p>[Attività] · [Responsabile] · [Scadenza]</p>') },
    { title: 'Relazione breve', description: 'Sintesi, analisi e raccomandazioni', icon: '▤', run: () => beginDocument('Relazione breve', '<h1>[Titolo della relazione]</h1><p><strong>Autore:</strong> [nome] &nbsp; <strong>Data:</strong> [data]</p><h2>Sintesi</h2><p>Riassumi in poche righe il tema, i risultati principali e la raccomandazione.</p><h2>Contesto</h2><p>Descrivi il problema, le persone coinvolte e le informazioni disponibili.</p><h2>Risultati</h2><ul><li>[Risultato 1]</li><li>[Risultato 2]</li></ul><h2>Raccomandazioni</h2><p>[Prossima azione consigliata e motivo]</p>') }
  ]
});
installTutorial('Studio Documenti', [
  'Scrivi nell’area centrale e seleziona una porzione per applicare font, colore, evidenziatore o allineamento.',
  'Apri Inserisci per aggiungere immagini, tabelle, collegamenti, interruzioni di pagina e indice.',
  'Apri Layout per scegliere formato, orientamento e margini; numero pagina e intestazione si impostano da Inserisci.',
  'Le parole sottolineate dipendono dal dizionario di sistema. Esporta con Salva DOCX o Stampa / PDF.'
]);
