import './style.css';
import '../../../../../packages/studio-core/src/studio-ui.css';
import { columnName, displayValue, evaluateFormula, normalizeAddress, parseAddress } from './formula.js';
import { parseCsv, readXlsx, writeCsv, writeXlsx } from './xlsx.js';
import { installTutorial } from './tutorial.js';
import { createLocalDraftStore } from '../../../../../packages/studio-core/src/local-draft-store.js';

const $ = (selector) => document.querySelector(selector);
const ROWS = 40;
const COLS = 18;
const storageKey = 'studio-fogli:workbook:v1';
const draftStore = createLocalDraftStore({ product: 'fogli', legacyKey: storageKey });
if (location.hostname.endsWith('chatgpt.site')) {
  const brandLink = document.querySelector('.brand');
  brandLink.href = '/';
  brandLink.title = 'Torna alla dashboard Studio Suite';
}
const state = await draftStore.loadActive(loadState());
state.documentId ||= crypto.randomUUID();
let selectedAddress = 'A1';
let selectionAnchor = 'A1';
let pointerSelection = null;
let preserveSelectionOnFocus = false;
let selectionCommitPending = false;
let past = [];
let future = [];
let toastTimer;
let draftSaveTimer = null;
let pendingDraftSave = null;
let inFlightDraftSave = Promise.resolve();

const els = {
  workbookName: $('#workbookName'), sheetList: $('#sheetList'), gridHost: $('#gridHost'),
  address: $('#cellAddress'), formula: $('#formulaInput'), fileInput: $('#fileInput'),
  status: $('#statusMessage'), summary: $('#selectionSummary'), dimensions: $('#sheetDimensions'),
  bold: $('#boldButton'), fill: $('#fillColor'), format: $('#numberFormat'),
  toast: $('#toast'), chartDialog: $('#chartDialog'), chartPreview: $('#chartPreview')
};
let formatPainter = null;

function starterState() {
  return {
    documentId: crypto.randomUUID(),
    name: 'Pianificazione',
    active: 0,
    sheets: [{
      name: 'Budget', rows: ROWS, cols: COLS,
      cells: {
        A1: { raw: 'Voce', style: { bold: true, fill: '#E4F4EC' } },
        B1: { raw: 'Pianificato', style: { bold: true, fill: '#E4F4EC' } },
        C1: { raw: 'Spesa', style: { bold: true, fill: '#E4F4EC' } },
        D1: { raw: 'Residuo', style: { bold: true, fill: '#E4F4EC' } },
        A2: { raw: 'Software', style: {} }, B2: { raw: 140, style: { format: 'currency' } }, C2: { raw: 88, style: { format: 'currency' } }, D2: { raw: '=B2-C2', style: { format: 'currency' } },
        A3: { raw: 'Materiali', style: {} }, B3: { raw: 220, style: { format: 'currency' } }, C3: { raw: 164, style: { format: 'currency' } }, D3: { raw: '=B3-C3', style: { format: 'currency' } },
        A4: { raw: 'Trasferte', style: {} }, B4: { raw: 180, style: { format: 'currency' } }, C4: { raw: 92, style: { format: 'currency' } }, D4: { raw: '=B4-C4', style: { format: 'currency' } },
        A5: { raw: 'Totale', style: { bold: true, fill: '#E4F4EC' } }, B5: { raw: '=SUM(B2:B4)', style: { bold: true, fill: '#E4F4EC', format: 'currency' } }, C5: { raw: '=SUM(C2:C4)', style: { bold: true, fill: '#E4F4EC', format: 'currency' } }, D5: { raw: '=SUM(D2:D4)', style: { bold: true, fill: '#E4F4EC', format: 'currency' } }
      }
    }]
  };
}

function loadState() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    if (value?.sheets?.length) return value;
  } catch { /* Un draft corrotto non blocca la creazione di un nuovo foglio. */ }
  return starterState();
}

const activeSheet = () => state.sheets[state.active] || state.sheets[0];
const getCell = (address, sheet = activeSheet()) => sheet.cells[address] || { raw: '', style: {} };
const setStatus = (message) => { els.status.textContent = message; };

function persist() {
  state.documentId ||= crypto.randomUUID();
  pendingDraftSave = structuredClone(state);
  setStatus('Salvataggio locale…');
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(flushDraftSave, 180);
}

function flushDraftSave() {
  clearTimeout(draftSaveTimer);
  draftSaveTimer = null;
  if (!pendingDraftSave) return inFlightDraftSave;
  const snapshot = pendingDraftSave;
  pendingDraftSave = null;
  const savePromise = draftStore.save(snapshot, { title: snapshot.name }).then((record) => {
    const time = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date(record.savedAt));
    if (state.documentId === snapshot.documentId) setStatus(`Salvato sul dispositivo · salvataggio ${record.revision} · ${time}`);
    return record;
  }).catch((error) => { setStatus(error.message || 'Salvataggio non riuscito. Esporta una copia.'); });
  inFlightDraftSave = savePromise;
  return savePromise;
}

function applyPageLayout() {
  const layout = activeSheet().pageLayout || { size: 'A4', orientation: 'portrait', margin: 12 };
  $('#pageSize').value = layout.size;
  $('#pageOrientation').value = layout.orientation;
  $('#pageMargin').value = String(layout.margin);
}

function printActiveSheet() {
  const size = ['A4', 'A3', 'Letter'].includes($('#pageSize').value) ? $('#pageSize').value : 'A4';
  const orientation = $('#pageOrientation').value === 'landscape' ? 'landscape' : 'portrait';
  const margin = Math.max(5, Math.min(35, Number($('#pageMargin').value) || 12));
  remember();
  const sheet = activeSheet();
  const previousDimensions = { rows: sheet.rows || ROWS, cols: sheet.cols || COLS };
  const populated = Object.entries(sheet.cells || {}).map(([address, cell]) => ({ point: parseAddress(address), cell })).filter(({ point, cell }) => point && String(cell.raw ?? '') !== '');
  sheet.rows = Math.max(1, ...populated.map(({ point }) => point.row));
  sheet.cols = Math.max(1, ...populated.map(({ point }) => point.column));
  sheet.pageLayout = { size, orientation, margin };
  let style = document.getElementById('activePrintLayout');
  if (!style) { style = document.createElement('style'); style.id = 'activePrintLayout'; document.head.append(style); }
  style.textContent = `@media print { @page { size: ${size} ${orientation}; margin: ${margin}mm; } }`;
  persist();
  $('#pageLayoutDialog').close();
  const restoreGrid = () => {
    sheet.rows = previousDimensions.rows;
    sheet.cols = previousDimensions.cols;
    renderGrid();
    persist();
    window.removeEventListener('afterprint', restoreGrid);
  };
  window.addEventListener('afterprint', restoreGrid, { once: true });
  renderGrid();
  window.print();
}

function flash(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('visible');
  toastTimer = setTimeout(() => els.toast.classList.remove('visible'), 2300);
}

function normalizedInput(raw) {
  const value = String(raw ?? '');
  if (!value) return '';
  if (value.startsWith('=') || value.startsWith("'")) return value.startsWith("'") ? value.slice(1) : value;
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
  const candidate = value.trim().replace(',', '.');
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(candidate)) return Number(candidate);
  return value;
}

function remember() {
  past.push(JSON.stringify(state));
  if (past.length > 50) past.shift();
  future = [];
}

function commitCell(address, value, shouldRemember = true, preserveSelection = false) {
  const sheet = activeSheet();
  const normalized = normalizeAddress(address);
  if (!normalized) return;
  if (shouldRemember) remember();
  const old = sheet.cells[normalized] || { raw: '', style: {} };
  const raw = normalizedInput(value);
  if (raw === '' && !Object.keys(old.style || {}).length) delete sheet.cells[normalized];
  else sheet.cells[normalized] = { raw, style: { ...(old.style || {}) } };
  if (!preserveSelection) {
    selectedAddress = normalized;
    selectionAnchor = normalized;
  } else {
    selectionCommitPending = true;
  }
  persist();
  if (!preserveSelection) renderGrid();
  updateFormulaBar();
}

function selectionBounds() {
  const active = parseAddress(selectedAddress), anchor = parseAddress(selectionAnchor);
  if (!active || !anchor) return null;
  return {
    top: Math.min(active.row, anchor.row), bottom: Math.max(active.row, anchor.row),
    left: Math.min(active.column, anchor.column), right: Math.max(active.column, anchor.column)
  };
}

function selectionLabel() {
  const bounds = selectionBounds();
  if (!bounds) return 'Cella ' + selectedAddress;
  if (selectionAnchor === selectedAddress) return 'Cella ' + selectedAddress;
  const first = columnName(bounds.left) + bounds.top;
  const last = columnName(bounds.right) + bounds.bottom;
  return 'Intervallo ' + first + ':' + last;
}

function updateSelectionPresentation() {
  const bounds = selectionBounds();
  els.gridHost.querySelectorAll('.grid td[data-row][data-column]').forEach((td) => {
    const row = Number(td.dataset.row), column = Number(td.dataset.column);
    const inRange = bounds && row >= bounds.top && row <= bounds.bottom && column >= bounds.left && column <= bounds.right;
    td.classList.toggle('range-selected', Boolean(inRange));
    td.classList.toggle('selected', td.querySelector('.cell-input')?.dataset.address === selectedAddress);
    if (inRange) td.setAttribute('aria-selected', 'true'); else td.removeAttribute('aria-selected');
  });
}

function selectAddress(address, { extend = false, focus = false } = {}) {
  const normalized = normalizeAddress(address);
  if (!normalized) return;
  if (!extend) selectionAnchor = normalized;
  selectedAddress = normalized;
  updateSelectionPresentation();
  updateFormulaBar();
  if (focus) focusAddress(normalized, extend);
}

function focusAddress(address, preserveAnchor = false) {
  const input = els.gridHost.querySelector(`[data-address="${address}"]`);
  if (!input) return;
  input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  preserveSelectionOnFocus = preserveAnchor;
  input.focus({ preventScroll: true });
  preserveSelectionOnFocus = false;
  if (selectionCommitPending) {
    selectionCommitPending = false;
    renderGrid();
    focusAddress(address, true);
  }
}

function extendSelection(direction, toEdge = false) {
  const point = parseAddress(selectedAddress), sheet = activeSheet();
  if (!point) return;
  const next = { ...point };
  if (direction === 'ArrowLeft') next.column = toEdge ? 1 : Math.max(1, point.column - 1);
  if (direction === 'ArrowRight') next.column = toEdge ? sheet.cols : Math.min(sheet.cols, point.column + 1);
  if (direction === 'ArrowUp') next.row = toEdge ? 1 : Math.max(1, point.row - 1);
  if (direction === 'ArrowDown') next.row = toEdge ? sheet.rows : Math.min(sheet.rows, point.row + 1);
  const address = columnName(next.column) + next.row;
  selectAddress(address, { extend: true, focus: true });
}

function updateFormulaBar() {
  const cell = getCell(selectedAddress);
  els.address.value = selectedAddress;
  els.formula.value = cell.raw ?? '';
  els.bold.classList.toggle('active', Boolean(cell.style?.bold));
  els.format.value = cell.style?.format || 'general';
  els.fill.value = /^#[0-9A-F]{6}$/i.test(cell.style?.fill || '') ? cell.style.fill : '#e4f4ec';
  els.summary.textContent = selectionLabel();
  els.summary.classList.toggle('has-range', selectionAnchor !== selectedAddress);
}

function renderSheets() {
  els.sheetList.replaceChildren();
  state.sheets.forEach((sheet, index) => {
    const button = document.createElement('button');
    button.className = 'sheet-tab' + (index === state.active ? ' active' : '');
    button.type = 'button';
    button.innerHTML = '<span class="sheet-dot"></span><span></span><small></small>';
    button.children[1].textContent = sheet.name;
    button.children[2].textContent = Object.keys(sheet.cells || {}).length + ' celle';
    button.addEventListener('click', () => { state.active = index; selectedAddress = 'A1'; selectionAnchor = 'A1'; persist(); render(); });
    button.addEventListener('dblclick', () => {
      const proposed = prompt('Nome del foglio', sheet.name);
      if (!proposed?.trim()) return;
      remember();
      sheet.name = proposed.trim().slice(0, 31);
      persist();
      renderSheets();
    });
    els.sheetList.append(button);
  });
}

function renderGrid() {
  const sheet = activeSheet();
  const filterSelect = $('#filterColumn');
  const selectedFilter = filterSelect.value || 'A';
  const filterChoices = Array.from({ length: Math.max(18, Math.min(sheet.cols || 18, 120)) }, (_, index) => {
    const name = columnName(index + 1);
    return `<option value="${name}">Colonna ${name}</option>`;
  }).join('');
  if (filterSelect.innerHTML !== filterChoices) filterSelect.innerHTML = filterChoices;
  if ([...filterSelect.options].some((option) => option.value === selectedFilter)) filterSelect.value = selectedFilter;
  const table = document.createElement('table');
  table.className = 'grid';
  table.setAttribute('role', 'grid');
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const corner = document.createElement('th');
  corner.className = 'corner';
  headerRow.append(corner);
  for (let column = 1; column <= sheet.cols; column++) {
    const th = document.createElement('th');
    th.className = 'col-head';
    th.textContent = columnName(column);
    headerRow.append(th);
  }
  thead.append(headerRow);
  table.append(thead);
  const tbody = document.createElement('tbody');
  for (let row = 1; row <= sheet.rows; row++) {
    const query = $('#filterQuery').value.trim().toLocaleLowerCase('it');
    const filterColumn = $('#filterColumn').value || 'A';
    const filterValue = String(displayValue(sheet.cells[filterColumn + row] || { raw: '' }, sheet)).toLocaleLowerCase('it');
    if (row > 1 && query && !filterValue.includes(query)) continue;
    const tr = document.createElement('tr');
    const heading = document.createElement('th');
    heading.className = 'row-head';
    heading.textContent = String(row);
    tr.append(heading);
    for (let column = 1; column <= sheet.cols; column++) {
      const address = columnName(column) + row;
      const cell = sheet.cells[address] || { raw: '', style: {} };
      const td = document.createElement('td');
      td.dataset.row = String(row);
      td.dataset.column = String(column);
      if (address === selectedAddress) td.classList.add('selected');
      if (cell.style?.bold) td.classList.add('bold-cell');
      if (cell.style?.fill) td.style.backgroundColor = cell.style.fill;
      if (cell.style?.conditionalFill && Number(displayValue(cell, sheet)) <= Number(cell.style?.conditionalThreshold)) td.style.backgroundColor = cell.style.conditionalFill;
      const conditional = (sheet.conditionalRules || []).find((rule) => rule.column === column && Number.isFinite(Number(displayValue(cell, sheet)))
        && (rule.operator === 'gt' ? Number(displayValue(cell, sheet)) > rule.threshold : Number(displayValue(cell, sheet)) < rule.threshold));
      if (conditional) td.style.backgroundColor = conditional.fill;
      const input = document.createElement('input');
      input.className = 'cell-input';
      input.dataset.address = address;
      input.setAttribute('aria-label', address + ' ' + displayValue(cell, sheet));
      input.value = displayValue(cell, sheet);
      input.spellcheck = true;
      input.style.fontFamily = cell.style?.fontFamily || 'inherit';
      input.style.fontSize = cell.style?.fontSize ? `${cell.style.fontSize}px` : 'inherit';
      input.style.fontStyle = cell.style?.italic ? 'italic' : 'normal';
      input.style.color = cell.style?.color || '';
      input.style.textAlign = cell.style?.align || 'inherit';
      if (cell.style?.hyperlink) { input.style.textDecoration = 'underline'; input.style.color = '#72b5ff'; input.title = `Collegamento: ${cell.style.hyperlink} · Ctrl/Cmd+clic per aprire`; }
      if (cell.comment) input.title = [input.title, cell.comment].filter(Boolean).join('\nNota: ');
      input.addEventListener('focus', () => {
        selectedAddress = address;
        if (!preserveSelectionOnFocus) selectionAnchor = address;
        updateFormulaBar();
        updateSelectionPresentation();
        input.classList.toggle('formula-error', input.value.startsWith('#'));
        if (formatPainter) {
          remember();
          sheet.cells[address] = { raw: cell.raw ?? '', style: { ...(cell.style || {}), ...formatPainter } };
          formatPainter = null;
          $('#copyFormatButton').classList.remove('active');
          persist();
          renderGrid();
          els.gridHost.querySelector(`[data-address="${address}"]`)?.focus();
        }
      });
      td.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        if ((event.ctrlKey || event.metaKey) && cell.style?.hyperlink) return;
        event.preventDefault();
        const extend = event.shiftKey;
        if (!extend) selectionAnchor = address;
        selectedAddress = address;
        pointerSelection = { pointerId: event.pointerId, address };
        try { td.setPointerCapture(event.pointerId); } catch { /* Il browser può aver già annullato questo puntatore. */ }
        updateSelectionPresentation();
        updateFormulaBar();
      });
      input.addEventListener('click', (event) => {
        if ((event.ctrlKey || event.metaKey) && cell.style?.hyperlink) window.open(cell.style.hyperlink, '_blank', 'noopener,noreferrer');
      });
      input.addEventListener('dblclick', () => { input.value = String(cell.raw ?? ''); input.select(); });
      input.addEventListener('change', () => commitCell(address, input.value, true, Boolean(pointerSelection) || preserveSelectionOnFocus));
      input.addEventListener('keydown', (event) => {
        const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
        if (event.shiftKey && arrows.includes(event.key)) {
          event.preventDefault();
          extendSelection(event.key, event.ctrlKey || event.metaKey);
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          commitCell(address, input.value);
          const point = parseAddress(address);
          const next = event.key === 'Enter'
            ? columnName(point.column) + Math.min(sheet.rows, point.row + 1)
            : columnName(Math.min(sheet.cols, point.column + 1)) + point.row;
          table.querySelector('[data-address="' + next + '"]')?.focus();
        } else if (event.key === 'Escape') {
          input.value = displayValue(getCell(address), sheet);
          input.blur();
        }
      });
      td.append(input);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  els.gridHost.replaceChildren(table);
  updateSelectionPresentation();
  for (const object of sheet.objects || []) {
    const node = object.type === 'image' ? document.createElement('img') : document.createElement('div');
    node.className = 'sheet-object';
    if (object.type === 'image') { node.src = object.src; node.alt = object.name || 'Immagine nel foglio'; node.style.width = `${object.width || 160}px`; node.style.height = 'auto'; }
    else { node.classList.add('sheet-shape'); node.textContent = object.text || 'Forma'; node.style.width = `${object.width || 110}px`; node.style.height = `${object.height || 70}px`; node.style.borderColor = object.color || '#69b997'; node.style.color = object.color || '#69b997'; }
    node.style.left = `${object.x || 48}px`; node.style.top = `${object.y || 50}px`;
    node.title = 'Trascina per riposizionare';
    node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      const originX = event.clientX, originY = event.clientY, startX = Number(object.x) || 48, startY = Number(object.y) || 50;
      node.setPointerCapture(event.pointerId);
      const move = (moveEvent) => { object.x = Math.max(0, startX + moveEvent.clientX - originX); object.y = Math.max(0, startY + moveEvent.clientY - originY); node.style.left = `${object.x}px`; node.style.top = `${object.y}px`; };
      const end = () => { node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', end); persist(); };
      node.addEventListener('pointermove', move); node.addEventListener('pointerup', end, { once: true });
    });
    els.gridHost.append(node);
  }
  els.dimensions.textContent = sheet.rows + ' righe × ' + sheet.cols + ' colonne';
  updateFormulaBar();
}

document.addEventListener('pointermove', (event) => {
  if (!pointerSelection || pointerSelection.pointerId !== event.pointerId || !(event.buttons & 1)) return;
  const input = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.cell-input[data-address]');
  if (!input || input.dataset.address === pointerSelection.address) return;
  pointerSelection.address = input.dataset.address;
  selectedAddress = input.dataset.address;
  updateSelectionPresentation();
  updateFormulaBar();
});

function finishPointerSelection(event) {
  if (!pointerSelection || pointerSelection.pointerId !== event.pointerId) return;
  const address = pointerSelection.address;
  selectAddress(address, { extend: true });
  focusAddress(address, true);
  pointerSelection = null;
}

document.addEventListener('pointerup', finishPointerSelection);
document.addEventListener('pointercancel', finishPointerSelection);

function render() {
  els.workbookName.value = state.name || 'Pianificazione';
  renderSheets();
  renderGrid();
}

function applyStyle(patch) {
  const sheet = activeSheet();
  const cell = getCell(selectedAddress, sheet);
  remember();
  sheet.cells[selectedAddress] = { raw: cell.raw ?? '', style: { ...(cell.style || {}), ...patch } };
  persist();
  renderGrid();
}

function setCellComment() {
  const sheet = activeSheet(), cell = getCell(selectedAddress, sheet);
  const comment = prompt('Nota o commento per la cella', cell.comment || '');
  if (comment === null) return;
  remember();
  sheet.cells[selectedAddress] = { ...cell, comment: comment.trim(), style: { ...(cell.style || {}) } };
  persist(); renderGrid();
}

function removeDuplicates() {
  const sheet = activeSheet();
  const seen = new Set(); const remove = [];
  for (let row = 2; row <= sheet.rows; row++) {
    const values = Array.from({ length: sheet.cols }, (_, index) => sheet.cells[columnName(index + 1) + row]?.raw ?? '');
    if (values.every((value) => value === '')) continue;
    const key = JSON.stringify(values);
    if (seen.has(key)) remove.push(row); else seen.add(key);
  }
  if (!remove.length) return flash('Non ho trovato righe duplicate.');
  if (!confirm(`Rimuovere ${remove.length} riga duplicate?`)) return;
  remember();
  for (const row of remove.reverse()) {
    for (let current = row; current < sheet.rows; current++) {
      for (let column = 1; column <= sheet.cols; column++) {
        const from = columnName(column) + (current + 1), to = columnName(column) + current;
        if (sheet.cells[from]) sheet.cells[to] = sheet.cells[from]; else delete sheet.cells[to];
      }
    }
    for (let column = 1; column <= sheet.cols; column++) delete sheet.cells[columnName(column) + sheet.rows];
    sheet.rows--;
  }
  persist(); renderGrid(); flash(`Rimosse ${remove.length} righe duplicate.`);
}

function findCell() {
  const query = $('#findQuery').value.trim().toLocaleLowerCase('it');
  if (!query) return flash('Scrivi il testo da cercare.');
  const sheet = activeSheet();
  const addresses = Object.keys(sheet.cells).sort((a, b) => { const x = parseAddress(a), y = parseAddress(b); return x.row - y.row || x.column - y.column; });
  const match = addresses.find((address) => String(displayValue(sheet.cells[address], sheet)).toLocaleLowerCase('it').includes(query));
  if (!match) return flash('Nessuna corrispondenza nel foglio.');
  selectedAddress = match; selectionAnchor = match; $('#filterQuery').value = ''; renderGrid(); els.gridHost.querySelector(`[data-address="${match}"]`)?.focus();
  flash(`Trovato in ${match}.`);
}

function applyConditionalFormat() {
  const point = parseAddress(selectedAddress);
  const threshold = Number(prompt(`Evidenzia le celle della colonna ${columnName(point.column)} inferiori a`, '100'));
  if (!Number.isFinite(threshold)) return;
  const fill = prompt('Colore esadecimale (es. #FFE2DE)', '#FFE2DE');
  if (!/^#[0-9a-f]{6}$/i.test(fill || '')) return flash('Inserisci un colore esadecimale valido.');
  remember();
  const sheet = activeSheet();
  sheet.conditionalRules ||= [];
  sheet.conditionalRules = sheet.conditionalRules.filter((rule) => rule.column !== point.column);
  sheet.conditionalRules.push({ column: point.column, operator: 'lt', threshold, fill });
  persist(); renderGrid();
}

function makePivotSummary() {
  const source = activeSheet();
  const groups = new Map();
  for (let row = 2; row <= source.rows; row++) {
    const key = String(source.cells['A' + row]?.raw ?? '').trim();
    const value = Number(String(source.cells['B' + row]?.raw ?? '').startsWith('=') ? evaluateFormula(source.cells['B' + row].raw, source) : source.cells['B' + row]?.raw);
    if (!key || !Number.isFinite(value)) continue;
    groups.set(key, (groups.get(key) || 0) + value);
  }
  if (!groups.size) return flash('Per il riepilogo servono categorie in A e numeri in B.');
  addSheet();
  const target = activeSheet();
  target.name = (source.name + ' · Riepilogo').slice(0, 31);
  target.cells = { A1: { raw: 'Categoria', style: { bold: true, fill: '#E4F4EC' } }, B1: { raw: 'Somma', style: { bold: true, fill: '#E4F4EC' } } };
  [...groups.entries()].forEach(([name, value], index) => { target.cells['A' + (index + 2)] = { raw: name, style: {} }; target.cells['B' + (index + 2)] = { raw: value, style: { format: 'number' } }; });
  target.rows = Math.max(ROWS, groups.size + 1); persist(); render(); flash('Creato un riepilogo pivot per categoria.');
}

function addVisualObject(type, data = {}) {
  const sheet = activeSheet(); sheet.objects ||= [];
  sheet.objects.push({ id: crypto.randomUUID(), type, x: 48, y: 50, ...data });
  persist(); renderGrid();
}

function addSheet() {
  remember();
  let number = state.sheets.length + 1;
  let name = 'Foglio' + number;
  while (state.sheets.some((sheet) => sheet.name.toLowerCase() === name.toLowerCase())) name = 'Foglio' + (++number);
  state.sheets.push({ name, rows: ROWS, cols: COLS, cells: {} });
  state.active = state.sheets.length - 1;
  selectedAddress = 'A1';
  selectionAnchor = 'A1';
  persist();
  render();
}

function undo() {
  if (!past.length) return flash('Non ci sono altre modifiche da annullare.');
  future.push(JSON.stringify(state));
  Object.assign(state, JSON.parse(past.pop()));
  persist();
  render();
}

function redo() {
  if (!future.length) return flash('Non ci sono modifiche da ripetere.');
  past.push(JSON.stringify(state));
  Object.assign(state, JSON.parse(future.pop()));
  persist();
  render();
}

async function saveBytes(bytes, filename, extension, mime) {
  if (window.studioFogli?.saveFile) {
    const result = await window.studioFogli.saveFile(bytes, filename, extension);
    if (!result.canceled) flash('File salvato.');
    return;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function exportXlsx() {
  try {
    const bytes = await writeXlsx(state);
    const name = (state.name || 'cartella-di-lavoro').replace(/[\\/:*?"<>|]/g, '-') + '.xlsx';
    await saveBytes(bytes, name, 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    setStatus('Cartella di lavoro XLSX esportata.');
  } catch (error) { flash('Esportazione non riuscita: ' + (error.message || 'errore XLSX')); }
}

async function exportCsv() {
  try {
    const bytes = new TextEncoder().encode(writeCsv(activeSheet()));
    const name = (activeSheet().name || 'foglio').replace(/[\\/:*?"<>|]/g, '-') + '.csv';
    await saveBytes(bytes, name, 'csv', 'text/csv;charset=utf-8');
    setStatus('Foglio CSV esportato.');
  } catch (error) { flash('Esportazione non riuscita: ' + (error.message || 'errore CSV')); }
}

async function openWorkbook(file) {
  try {
    await flushDraftSave();
    const extension = file.name.split('.').pop().toLowerCase();
    const result = extension === 'csv' ? parseCsv(await file.text(), file.name) : await readXlsx(file);
    remember();
    state.name = result.name || file.name.replace(/\.[^.]+$/, '');
    state.documentId = crypto.randomUUID();
    state.sheets = result.sheets;
    state.active = result.active || 0;
    selectedAddress = 'A1';
    selectionAnchor = 'A1';
    persist();
    render();
    flash('Cartella di lavoro aperta.');
  } catch (error) { flash(error.message || 'Il file non è leggibile.'); }
  finally { els.fileInput.value = ''; }
}

function addFunction(name) {
  const point = parseAddress(selectedAddress);
  if (!point) return;
  const from = columnName(point.column) + '1';
  const to = columnName(point.column) + Math.max(1, point.row - 1);
  commitCell(selectedAddress, name === 'SUM' ? '=SUM(' + from + ':' + to + ')' : '=AVERAGE(' + from + ':' + to + ')');
}

function escapeText(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function makeChart() {
  const sheet = activeSheet();
  const points = Object.keys(sheet.cells).map((address) => ({ point: parseAddress(address) })).filter((item) => item.point);
  const usedRows = points.reduce((max, item) => Math.max(max, item.point.row), 0);
  const usedCols = points.reduce((max, item) => Math.max(max, item.point.column), 0);
  const data = [];
  for (let row = 2; row <= Math.min(usedRows, 22); row++) {
    const label = sheet.cells['A' + row]?.raw ?? row;
    const raw = sheet.cells['B' + row]?.raw;
    const value = raw == null ? NaN : Number(String(raw).startsWith('=') ? evaluateFormula(raw, sheet) : raw);
    if (Number.isFinite(value)) data.push({ label: String(label).slice(0, 14), value });
  }
  if (!data.length || usedCols < 2) return flash('Inserisci etichette in A e numeri in B per creare un grafico.');
  const width = 500, height = 260, base = 220, max = Math.max(1, ...data.map((item) => item.value));
  const type = $('#chartType').value;
  const palette = ['#72d5a4', '#75a9ff', '#f5ba6b', '#d68cff', '#ff8181', '#64d1d8', '#bdcf63', '#f08ab4'];
  let content = '';
  if (type === 'pie' || type === 'doughnut') {
    const positive = data.filter((item) => item.value > 0);
    const total = positive.reduce((sum, item) => sum + item.value, 0);
    if (!positive.length || total <= 0) return flash('Per il grafico a torta servono valori positivi.');
    let angle = -Math.PI / 2;
    content = positive.map((item, index) => {
      const next = angle + item.value / total * Math.PI * 2;
      const x1 = 175 + 90 * Math.cos(angle), y1 = 126 + 90 * Math.sin(angle);
      const x2 = 175 + 90 * Math.cos(next), y2 = 126 + 90 * Math.sin(next);
      const large = next - angle > Math.PI ? 1 : 0;
      const path = `<path d="M 175 126 L ${x1.toFixed(1)} ${y1.toFixed(1)} A 90 90 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="${palette[index % palette.length]}"/>`;
      angle = next;
      return path + `<rect x="300" y="${32 + index * 24}" width="12" height="12" rx="3" fill="${palette[index % palette.length]}"/><text x="320" y="${42 + index * 24}" fill="#dce8f2" font-size="11">${escapeText(item.label)} (${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 }).format(item.value)})</text>`;
    }).join('');
    if (type === 'doughnut') content += '<circle cx="175" cy="126" r="44" fill="#161d27"/>';
  } else if (type === 'line') {
    const points = data.map((item, index) => ({ x: 58 + (data.length === 1 ? 0 : index * 382 / (data.length - 1)), y: 198 - item.value / max * 142 }));
    content = '<line x1="48" y1="200" x2="466" y2="200" stroke="#405065"/><polyline fill="none" stroke="#72d5a4" stroke-width="3" points="' + points.map((point) => `${point.x},${point.y}`).join(' ') + '"/>' + points.map((point, index) => `<circle cx="${point.x}" cy="${point.y}" r="4" fill="#72d5a4"/><text x="${point.x}" y="218" text-anchor="middle" fill="#9aa8ba" font-size="9">${escapeText(data[index].label)}</text>`).join('');
  } else if (type === 'bar') {
    const barHeight = Math.max(8, Math.min(22, 170 / data.length));
    content = data.map((item, index) => {
      const y = 28 + index * (barHeight + 5), barWidth = item.value / max * 320;
      return `<text x="46" y="${y + barHeight - 2}" text-anchor="end" fill="#9aa8ba" font-size="10">${escapeText(item.label)}</text><rect x="54" y="${y}" width="${barWidth}" height="${barHeight}" rx="4" fill="${palette[index % palette.length]}"/><text x="${62 + barWidth}" y="${y + barHeight - 2}" fill="#dce8f2" font-size="9">${escapeText(String(item.value))}</text>`;
    }).join('');
  } else {
    const barWidth = Math.max(14, Math.min(38, 360 / data.length));
    const gap = Math.max(6, Math.min(20, (370 - data.length * barWidth) / Math.max(1, data.length)));
    content = data.map((item, index) => {
      const x = 62 + index * (barWidth + gap), barHeight = Math.max(3, item.value / max * 158);
      return `<rect x="${x}" y="${base - barHeight}" width="${barWidth}" height="${barHeight}" rx="4" fill="${palette[index % palette.length]}"/><text x="${x + barWidth / 2}" y="${base + 16}" text-anchor="middle" fill="#9aa8ba" font-size="10">${escapeText(item.label)}</text><text x="${x + barWidth / 2}" y="${base - barHeight - 7}" text-anchor="middle" fill="#dce8f2" font-size="9">${escapeText(String(item.value))}</text>`;
    }).join('');
    content = '<line x1="54" y1="' + base + '" x2="475" y2="' + base + '" stroke="#405065"/><line x1="54" y1="30" x2="54" y2="' + base + '" stroke="#405065"/>' + content;
  }
  els.chartPreview.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Grafico ${type}">${content}</svg>`;
  if (!els.chartDialog.open) els.chartDialog.showModal();
}

function showFormulaCatalog() {
  const groups = {
    'Matematica': ['SUM', 'PRODUCT', 'ABS', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'TRUNC', 'MOD', 'INT', 'SIGN', 'CEILING', 'FLOOR', 'SQRT', 'POWER', 'EXP', 'LOG', 'LN', 'LOG10', 'PI', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2', 'RADIANS', 'DEGREES', 'GCD', 'LCM'],
    'Statistiche': ['AVERAGE', 'COUNT', 'COUNTA', 'COUNTBLANK', 'MIN', 'MAX', 'MEDIAN', 'LARGE', 'SMALL', 'COUNTIF', 'COUNTIFS', 'SUMIF', 'SUMIFS', 'AVERAGEIF', 'MAXIFS', 'MINIFS', 'SUMPRODUCT'],
    'Logica': ['IF', 'IFERROR', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE'],
    'Ricerca': ['VLOOKUP', 'HLOOKUP', 'INDEX', 'MATCH'],
    'Testo': ['LEN', 'LEFT', 'RIGHT', 'MID', 'LOWER', 'UPPER', 'PROPER', 'TRIM', 'CONCAT', 'CONCATENATE', 'TEXTJOIN', 'SUBSTITUTE', 'REPLACE', 'FIND', 'SEARCH', 'EXACT', 'VALUE'],
    'Date e orari': ['TODAY', 'NOW', 'DATE', 'YEAR', 'MONTH', 'DAY', 'WEEKDAY', 'EOMONTH', 'TIME', 'TIMEVALUE']
  };
  $('#formulaCatalog').innerHTML = Object.entries(groups).map(([group, names]) => `<section><h3>${group}</h3><div>${names.map((name) => `<button type="button" data-formula="${name}">${name}</button>`).join('')}</div></section>`).join('');
  if (!$('#formulaDialog').open) $('#formulaDialog').showModal();
}

$('#newButton').addEventListener('click', () => {
  if (!confirm('Creare una nuova cartella di lavoro? La bozza corrente resta salvata in locale.')) return;
  remember();
  Object.assign(state, starterState());
  selectedAddress = 'A1';
  selectionAnchor = 'A1';
  persist();
  render();
});
$('#pageLayoutButton').addEventListener('click', () => { applyPageLayout(); $('#pageLayoutDialog').showModal(); });
$('#printSheetButton').addEventListener('click', printActiveSheet);
$('#openButton').addEventListener('click', () => els.fileInput.click());
$('#fileInput').addEventListener('change', () => { if (els.fileInput.files[0]) openWorkbook(els.fileInput.files[0]); });
$('#xlsxButton').addEventListener('click', exportXlsx);
$('#csvButton').addEventListener('click', exportCsv);
$('#addSheet').addEventListener('click', addSheet);
$('#undoButton').addEventListener('click', undo);
$('#redoButton').addEventListener('click', redo);
$('#boldButton').addEventListener('click', () => applyStyle({ bold: !getCell(selectedAddress).style?.bold }));
$('#italicButton').addEventListener('click', () => applyStyle({ italic: !getCell(selectedAddress).style?.italic }));
$('#fillColor').addEventListener('input', (event) => applyStyle({ fill: event.target.value.toUpperCase() }));
$('#textColor').addEventListener('input', (event) => applyStyle({ color: event.target.value.toUpperCase() }));
$('#fontFamily').addEventListener('change', (event) => applyStyle({ fontFamily: event.target.value.replaceAll('"', '') }));
$('#fontSize').addEventListener('change', (event) => applyStyle({ fontSize: Number(event.target.value) }));
$('#cellAlignment').addEventListener('change', (event) => applyStyle({ align: event.target.value }));
$('#numberFormat').addEventListener('change', (event) => applyStyle({ format: event.target.value }));
$('#copyFormatButton').addEventListener('click', () => {
  formatPainter = { ...(getCell(selectedAddress).style || {}) };
  $('#copyFormatButton').classList.toggle('active', Boolean(formatPainter));
  flash('Formato copiato. Seleziona la cella di destinazione.');
});
$('#filterQuery').addEventListener('input', renderGrid);
$('#filterColumn').addEventListener('change', renderGrid);
$('#findButton').addEventListener('click', findCell);
$('#findQuery').addEventListener('keydown', (event) => { if (event.key === 'Enter') findCell(); });
$('#conditionalButton').addEventListener('click', applyConditionalFormat);
$('#removeDuplicatesButton').addEventListener('click', removeDuplicates);
$('#hyperlinkButton').addEventListener('click', () => {
  const url = prompt('Indirizzo web https:// o mailto:');
  if (!url) return;
  if (!/^(https?:\/\/|mailto:)/i.test(url)) return flash('Il collegamento deve iniziare con https:// o mailto:.');
  const cell = getCell(selectedAddress); remember(); activeSheet().cells[selectedAddress] = { ...cell, style: { ...(cell.style || {}), hyperlink: url } }; persist(); renderGrid();
});
$('#commentButton').addEventListener('click', setCellComment);
$('#visualButton').addEventListener('click', () => {
  const choice = (prompt('Inserisci forma o simbolo: rettangolo, ellisse, triangolo, freccia, stella oppure un’icona Unicode', 'rettangolo') || '').trim();
  if (!choice) return;
  const shape = ['rettangolo', 'ellisse', 'triangolo'].includes(choice.toLocaleLowerCase('it'));
  addVisualObject('shape', { text: shape ? choice : choice.slice(0, 12), shape: shape ? choice.toLocaleLowerCase('it') : 'label' });
});
$('#imageButton').addEventListener('click', () => $('#imageInput').click());
$('#imageInput').addEventListener('change', () => {
  const file = $('#imageInput').files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => addVisualObject('image', { src: String(reader.result), name: file.name });
  reader.onerror = () => flash('Non riesco a leggere questo file immagine.');
  reader.readAsDataURL(file); $('#imageInput').value = '';
});
$('#pivotButton').addEventListener('click', makePivotSummary);
$('#sumButton').addEventListener('click', () => addFunction('SUM'));
$('#averageButton').addEventListener('click', () => addFunction('AVERAGE'));
$('#addRowButton').addEventListener('click', () => { remember(); activeSheet().rows = Math.min(1000, activeSheet().rows + 1); persist(); renderGrid(); });
$('#addColumnButton').addEventListener('click', () => { remember(); activeSheet().cols = Math.min(120, activeSheet().cols + 1); persist(); renderGrid(); });
$('#chartButton').addEventListener('click', makeChart);
$('#chartType').addEventListener('change', () => { if (els.chartDialog.open) makeChart(); });
$('#formulaHelpButton').addEventListener('click', showFormulaCatalog);
$('#formulaCatalog').addEventListener('click', (event) => {
  const functionButton = event.target.closest('[data-formula]');
  if (!functionButton) return;
  els.formula.value = '=' + functionButton.dataset.formula + '(';
  $('#formulaDialog').close();
  els.formula.focus();
  els.formula.setSelectionRange(els.formula.value.length, els.formula.value.length);
});
$('#workbookName').addEventListener('change', () => { state.name = els.workbookName.value.trim() || 'Cartella di lavoro'; persist(); });
els.formula.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  commitCell(selectedAddress, els.formula.value);
  els.gridHost.querySelector('[data-address="' + selectedAddress + '"]')?.focus();
});
els.address.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  const address = normalizeAddress(els.address.value);
  if (!address) return flash('Indirizzo cella non valido.');
  selectedAddress = address;
  selectionAnchor = address;
  const point = parseAddress(address), sheet = activeSheet();
  sheet.rows = Math.max(sheet.rows, Math.min(1000, point.row));
  sheet.cols = Math.max(sheet.cols, Math.min(120, point.column));
  renderGrid();
  els.gridHost.querySelector('[data-address="' + address + '"]')?.focus();
});
document.addEventListener('keydown', (event) => {
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier && event.key.toLowerCase() === 's') { event.preventDefault(); exportXlsx(); }
  if (modifier && event.key.toLowerCase() === 'o') { event.preventDefault(); els.fileInput.click(); }
});
window.addEventListener('pagehide', flushDraftSave);
render();
installTutorial('Studio Fogli', [
  'Inserisci i dati nella griglia; usa il campo fx per formule e riferimenti come =SUM(B2:B8).',
  'Seleziona le celle con un clic o trascinando. Usa Maiusc + freccia per estendere la selezione e Ctrl/Cmd + Maiusc + freccia per arrivare al bordo del foglio.',
  'Seleziona una cella per formattare carattere, colore, allineamento e formato numero. Copia formato applica lo stile a una cella successiva.',
  'Filtra la colonna scelta, cerca nel foglio, aggiungi note, collegamenti, immagini o forme e rimuovi righe duplicate.',
  'Il riepilogo pivot crea una nuova tabella di somme per categoria prendendo le categorie dalla colonna A e i numeri dalla B.',
  'Esporta in XLSX o CSV. Le formule supportate sono incrementali e la compatibilità XLSX dipende dalle funzioni del file.'
]);
