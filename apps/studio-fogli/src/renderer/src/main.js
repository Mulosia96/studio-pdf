import './style.css';
import '../../../../../packages/studio-core/src/draft-sync-ui.css';
import '../../../../../packages/studio-core/src/studio-ui.css';
import { canonicalFunctionName, columnName, displayValue, evaluateFormula, FUNCTION_NAMES_IT, normalizeAddress, parseAddress } from './formula.js';
import { parseCsv, readXlsx, writeCsv, writeXlsx } from './xlsx.js';
import { installTutorial } from './tutorial.js';
import { createLocalDraftStore } from '../../../../../packages/studio-core/src/local-draft-store.js';
import { installDraftSyncUI } from '../../../../../packages/studio-core/src/draft-sync-ui.js';
import { buildPivotCells } from './pivot.js';
import { installLaunchScreen } from '../../../../../packages/studio-core/src/launch-screen.js';
import { installProofreading } from '../../../../../packages/studio-core/src/proofreading.js';

const $ = (selector) => document.querySelector(selector);
installProofreading();
const ROWS = 40;
const COLS = 18;
const FORMULA_FUNCTIONS_EN = [
  'SUM', 'AVERAGE', 'AVERAGEA', 'COUNT', 'COUNTA', 'COUNTBLANK', 'MIN', 'MAX', 'MEDIAN', 'LARGE', 'SMALL', 'SUMSQ', 'STDEV.S', 'STDEV.P', 'VAR.S', 'VAR.P', 'RANK.EQ', 'PERCENTILE.INC', 'QUARTILE.INC', 'MODE.SNGL', 'COUNTIF', 'COUNTIFS', 'SUMIF', 'SUMIFS', 'AVERAGEIF', 'MAXIFS', 'MINIFS', 'SUMPRODUCT',
  'IF', 'IFERROR', 'IFNA', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'ISERROR', 'ISERR', 'ISNA', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'ISNONTEXT', 'ISEVEN', 'ISODD', 'NA', 'VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'XMATCH', 'INDEX', 'MATCH',
  'LEN', 'LEFT', 'RIGHT', 'MID', 'LOWER', 'UPPER', 'PROPER', 'TRIM', 'CONCAT', 'CONCATENATE', 'TEXTJOIN', 'SUBSTITUTE', 'REPLACE', 'FIND', 'SEARCH', 'EXACT', 'VALUE',
  'ABS', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'TRUNC', 'MOD', 'INT', 'SIGN', 'CEILING', 'FLOOR', 'SQRT', 'POWER', 'EXP', 'LOG', 'LN', 'LOG10', 'PI', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2', 'RADIANS', 'DEGREES', 'GCD', 'LCM',
  'TODAY', 'NOW', 'DATE', 'YEAR', 'MONTH', 'DAY', 'WEEKDAY', 'EOMONTH', 'TIME', 'TIMEVALUE', 'PMT', 'PV', 'FV', 'NPER'
];
const FORMULA_FUNCTIONS = [...new Set(FORMULA_FUNCTIONS_EN.map((name) => FUNCTION_NAMES_IT[name] || name))];
const storageKey = 'studio-fogli:workbook:v1';
const draftStore = createLocalDraftStore({ product: 'fogli', legacyKey: storageKey });
if (location.hostname.endsWith('chatgpt.site')) {
  const brandLink = document.querySelector('.brand');
  brandLink.href = '/';
  brandLink.title = 'Torna alla dashboard Studio Suite';
}
const state = await draftStore.loadActive(loadState());
state.documentId ||= crypto.randomUUID();
state.conversionWarnings ||= [];
let selectedAddress = 'A1';
let selectionAnchor = 'A1';
let pointerSelection = null;
let preserveSelectionOnFocus = false;
let selectionCommitPending = false;
let past = [];
let future = [];
let toastTimer;
let draftSaveTimer = null;
let pivotRefreshTimer = null;
const pendingPivotSources = new Set();
let pendingDraftSave = null;
let inFlightDraftSave = Promise.resolve();
let draftSyncUI = null;

const els = {
  workbookName: $('#workbookName'), sheetList: $('#sheetList'), gridHost: $('#gridHost'),
  address: $('#cellAddress'), formula: $('#formulaInput'), fileInput: $('#fileInput'),
  status: $('#statusMessage'), summary: $('#selectionSummary'), dimensions: $('#sheetDimensions'),
  bold: $('#boldButton'), fill: $('#fillColor'), format: $('#numberFormat'),
  toast: $('#toast'), chartDialog: $('#chartDialog'), chartPreview: $('#chartPreview'),
  suggestions: $('#formulaSuggestions'), pivotDialog: $('#pivotDialog')
};
let formatPainter = null;
let formulaSuggestionInput = null;
let formulaSuggestionIndex = 0;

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
        A5: { raw: 'Totale', style: { bold: true, fill: '#E4F4EC' } }, B5: { raw: '=SOMMA(B2:B4)', style: { bold: true, fill: '#E4F4EC', format: 'currency' } }, C5: { raw: '=SOMMA(C2:C4)', style: { bold: true, fill: '#E4F4EC', format: 'currency' } }, D5: { raw: '=SOMMA(D2:D4)', style: { bold: true, fill: '#E4F4EC', format: 'currency' } }
      }
    }]
  };
}

function blankWorkbookState(name = 'Cartella senza titolo') {
  return { documentId: crypto.randomUUID(), name, active: 0, sheets: [{ name: 'Foglio1', rows: ROWS, cols: COLS, cells: {} }] };
}

function tableWorkbook(name, headers, rows, sheetName = 'Dati') {
  const cells = {};
  headers.forEach((value, column) => { cells[`${columnName(column + 1)}1`] = { raw: value, style: { bold: true, fill: '#E4F4EC' } }; });
  rows.forEach((row, rowIndex) => row.forEach((value, column) => {
    const header = String(headers[column] || '').toLocaleLowerCase('it');
    const style = typeof value === 'number' && /budget|spesa|importo|prezzo|costo/.test(header) ? { format: 'currency' } : {};
    cells[`${columnName(column + 1)}${rowIndex + 2}`] = { raw: value, style };
  }));
  return { documentId: crypto.randomUUID(), name, active: 0, sheets: [{ name: sheetName, rows: ROWS, cols: COLS, cells }] };
}

function applyWorkbook(workbook, { persistChanges = true } = {}) {
  Object.assign(state, structuredClone(workbook));
  state.conversionWarnings = workbook.conversionWarnings || [];
  selectedAddress = 'A1';
  selectionAnchor = 'A1';
  if (persistChanges) persist();
  render();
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
    draftSyncUI?.notifyLocalSave(record);
    return record;
  }).catch((error) => { setStatus(error.message || 'Salvataggio non riuscito. Esporta una copia.'); });
  inFlightDraftSave = savePromise;
  return savePromise;
}


async function openVersionHistory() {
  await flushDraftSave();
  const dialog = $('#historyDialog');
  const list = $('#historyList');
  list.replaceChildren();
  const versions = await draftStore.listHistory(state.documentId);
  if (!versions.length) {
    const empty = document.createElement('p');
    empty.className = 'history-empty';
    empty.textContent = 'Le versioni precedenti compariranno dopo il prossimo salvataggio.';
    list.append(empty);
  }
  for (const version of versions) {
    const entry = document.createElement('article');
    entry.className = 'history-entry';
    const details = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = version.title || state.name || 'Senza titolo';
    const date = document.createElement('span');
    const savedAt = new Date(version.savedAt);
    date.textContent = `Revisione ${version.revision} · ${Number.isNaN(savedAt.getTime()) ? 'data non disponibile' : new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' }).format(savedAt)}`;
    details.append(title, date);
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'button quiet';
    restore.textContent = 'Ripristina';
    restore.addEventListener('click', async () => {
      if (!confirm(`Ripristinare la revisione ${version.revision}? La versione corrente verrà conservata.`)) return;
      try {
        const workbook = await draftStore.restoreHistory(state.documentId, version.revision);
        if (!workbook) throw new Error('Questa versione non è più disponibile.');
        dialog.close();
        applyWorkbook(workbook, { persistChanges: false });
        setStatus(`Revisione ${version.revision} ripristinata. La versione precedente è stata conservata.`);
      } catch (error) {
        flash(error.message || 'Ripristino della versione non riuscito.');
      }
    });
    entry.append(details, restore);
    list.append(entry);
  }
  if (!dialog.open) dialog.showModal();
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
  let value = String(raw ?? '');
  if (!value) return '';
  if (value.startsWith('+') && !/^\+\d+(?:[.,]\d+)?$/.test(value.trim())) value = '=' + value.slice(1);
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
  if (sheet.pivotSource) return flash('Questo riepilogo è calcolato: modifica i dati nel foglio di origine.');
  const normalized = normalizeAddress(address);
  if (!normalized) return;
  if (shouldRemember) remember();
  const old = sheet.cells[normalized] || { raw: '', style: {} };
  const raw = normalizedInput(value);
  if (raw === '' && !Object.keys(old.style || {}).length) delete sheet.cells[normalized];
  else sheet.cells[normalized] = { raw, style: { ...(old.style || {}) } };
  schedulePivotRefresh(sheet.name);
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

const formulaDescriptions = {
  SUM: 'Somma valori', AVERAGE: 'Calcola la media', IF: 'Verifica una condizione', IFERROR: 'Gestisce gli errori',
  COUNT: 'Conta i numeri', COUNTA: 'Conta le celle non vuote', COUNTIF: 'Conta con criterio', SUMIF: 'Somma con criterio',
  VLOOKUP: 'Ricerca verticale', HLOOKUP: 'Ricerca orizzontale', INDEX: 'Restituisce un valore da un intervallo',
  MATCH: 'Trova la posizione di un valore', MAX: 'Valore massimo', MIN: 'Valore minimo', ROUND: 'Arrotonda un numero',
  TODAY: 'Data di oggi', NOW: 'Data e ora correnti', CONCAT: 'Unisce testi'
};

function hideFormulaSuggestions() {
  if (formulaSuggestionInput) {
    formulaSuggestionInput.removeAttribute('aria-activedescendant');
    formulaSuggestionInput.setAttribute('aria-expanded', 'false');
  }
  formulaSuggestionInput = null;
  formulaSuggestionIndex = 0;
  els.suggestions.hidden = true;
  els.suggestions.replaceChildren();
}

function acceptFormulaSuggestion(input, name) {
  const match = /^([=+])\s*/.exec(input.value);
  if (!match) return hideFormulaSuggestions();
  input.value = `${match[1]}${name}(`;
  if (input.classList.contains('cell-input')) input.dataset.editing = 'true';
  hideFormulaSuggestions();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function setFormulaSuggestionHighlight() {
  const options = [...els.suggestions.querySelectorAll('[data-formula-suggestion]')];
  options.forEach((option, index) => {
    const active = index === formulaSuggestionIndex;
    option.classList.toggle('active', active);
    option.setAttribute('aria-selected', String(active));
  });
  if (formulaSuggestionInput && options[formulaSuggestionIndex]) formulaSuggestionInput.setAttribute('aria-activedescendant', options[formulaSuggestionIndex].id);
}

function moveFormulaSuggestion(direction) {
  const options = els.suggestions.querySelectorAll('[data-formula-suggestion]');
  if (!options.length) return;
  formulaSuggestionIndex = (formulaSuggestionIndex + direction + options.length) % options.length;
  setFormulaSuggestionHighlight();
}

function showFormulaSuggestions(input) {
  const match = /^([=+])\s*([\p{L}_][\p{L}\p{N}_.]*)?$/u.exec(input.value);
  if (!match) {
    if (formulaSuggestionInput === input) hideFormulaSuggestions();
    return;
  }
  const prefix = (match[2] || '').toLocaleUpperCase('it-IT');
  const options = FORMULA_FUNCTIONS.filter((name) => name.startsWith(prefix)).slice(0, 8);
  if (!options.length) {
    hideFormulaSuggestions();
    return;
  }

  formulaSuggestionInput = input;
  formulaSuggestionIndex = 0;
  els.suggestions.replaceChildren();
  const heading = document.createElement('div');
  heading.className = 'formula-suggestions-heading';
  heading.textContent = 'Funzioni · Tab per inserire';
  els.suggestions.append(heading);
  options.forEach((name, index) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'formula-suggestion' + (index === 0 ? ' active' : '');
    option.id = `formula-suggestion-${index}`;
    option.dataset.formulaSuggestion = name;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', String(index === 0));
    const functionName = document.createElement('strong');
    functionName.textContent = name;
    const description = document.createElement('small');
    description.textContent = formulaDescriptions[canonicalFunctionName(name)] || 'Inserisci funzione';
    option.append(functionName, description);
    option.addEventListener('mousedown', (event) => event.preventDefault());
    option.addEventListener('click', () => acceptFormulaSuggestion(input, name));
    els.suggestions.append(option);
  });
  const rect = input.getBoundingClientRect();
  const width = Math.min(310, window.innerWidth - 16);
  els.suggestions.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;
  els.suggestions.style.top = `${Math.max(8, Math.min(rect.bottom + 5, window.innerHeight - 250))}px`;
  els.suggestions.style.width = `${width}px`;
  els.suggestions.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-activedescendant', 'formula-suggestion-0');
  els.suggestions.setAttribute('role', 'listbox');
}

function moveActiveCell(direction, toEdge = false) {
  const point = parseAddress(selectedAddress), sheet = activeSheet();
  if (!point) return;
  const next = { ...point };
  if (direction === 'ArrowLeft') next.column = toEdge ? 1 : Math.max(1, point.column - 1);
  if (direction === 'ArrowRight') next.column = toEdge ? sheet.cols : Math.min(sheet.cols, point.column + 1);
  if (direction === 'ArrowUp') next.row = toEdge ? 1 : Math.max(1, point.row - 1);
  if (direction === 'ArrowDown') next.row = toEdge ? sheet.rows : Math.min(sheet.rows, point.row + 1);
  selectAddress(columnName(next.column) + next.row, { focus: true });
}

function parsePivotRange(value) {
  const parts = String(value || '').split(':').map(normalizeAddress);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const start = parseAddress(parts[0]), end = parseAddress(parts[1]);
  const top = Math.min(start.row, end.row), bottom = Math.max(start.row, end.row);
  const left = Math.min(start.column, end.column), right = Math.max(start.column, end.column);
  if (bottom - top > 999 || right - left > 119) return null;
  return { top, bottom, left, right };
}

function pivotUsedRange(sheet) {
  const points = Object.entries(sheet.cells || {}).filter(([, cell]) => String(cell.raw ?? '') !== '').map(([address]) => parseAddress(address)).filter(Boolean);
  if (!points.length) return { top: 1, bottom: 1, left: 1, right: 1 };
  return {
    top: Math.min(...points.map((point) => point.row)), bottom: Math.max(...points.map((point) => point.row)),
    left: Math.min(...points.map((point) => point.column)), right: Math.max(...points.map((point) => point.column))
  };
}

function pivotValue(sheet, address) {
  const cell = getCell(address, sheet);
  return typeof cell.raw === 'string' && cell.raw.startsWith('=') ? evaluateFormula(cell.raw, sheet) : cell.raw;
}

function refreshPivotFields() {
  const range = parsePivotRange($('#pivotSourceRange').value);
  const rowField = $('#pivotRowField'), columnField = $('#pivotColumnField'), valueField = $('#pivotValueField'), filterField = $('#pivotFilterField');
  const previous = { row: rowField.value, column: columnField.value, value: valueField.value, filter: filterField.value };
  rowField.replaceChildren(); columnField.replaceChildren(); valueField.replaceChildren(); filterField.replaceChildren();
  const none = document.createElement('option'); none.value = ''; none.textContent = 'Nessuno'; columnField.append(none);
  const noFilter = document.createElement('option'); noFilter.value = ''; noFilter.textContent = 'Nessuno'; filterField.append(noFilter);
  if (!range) { $('#pivotMessage').textContent = 'Intervallo non valido. Usa una forma come A1:D20.'; return; }
  for (let column = range.left; column <= range.right; column++) {
    const header = String(pivotValue(activeSheet(), columnName(column) + range.top) ?? '').trim() || `Colonna ${columnName(column)}`;
    for (const select of [rowField, columnField, valueField, filterField]) {
      const option = document.createElement('option'); option.value = String(column); option.textContent = `${header} (${columnName(column)})`; select.append(option);
    }
  }
  const fields = [...rowField.options];
  rowField.value = fields.some((option) => option.value === previous.row) ? previous.row : fields[0]?.value || '';
  columnField.value = [...columnField.options].some((option) => option.value === previous.column) ? previous.column : '';
  const numericColumn = [...rowField.options].find((option) => [...Array(Math.max(0, range.bottom - range.top))].some((_, index) => {
    const value = Number(pivotValue(activeSheet(), columnName(Number(option.value)) + (range.top + index + 1)));
    return Number.isFinite(value) && String(pivotValue(activeSheet(), columnName(Number(option.value)) + (range.top + index + 1))).trim() !== '';
  }));
  valueField.value = [...valueField.options].some((option) => option.value === previous.value)
    ? previous.value : (numericColumn?.value || fields.at(-1)?.value || '');
  filterField.value = [...filterField.options].some((option) => option.value === previous.filter) ? previous.filter : '';
  refreshPivotFilterValues();
  $('#pivotMessage').textContent = range.bottom > range.top ? `${range.bottom - range.top} righe di dati · intestazioni alla riga ${range.top}` : 'L’intervallo deve includere intestazioni e almeno una riga di dati.';
}

function refreshPivotFilterValues() {
  const range = parsePivotRange($('#pivotSourceRange').value);
  const filterColumn = Number($('#pivotFilterField').value) || 0;
  const filterValue = $('#pivotFilterValue');
  const previous = filterValue.value;
  const all = document.createElement('option'); all.value = '__all__'; all.textContent = 'Tutti';
  filterValue.replaceChildren(all);
  filterValue.disabled = !range || !filterColumn;
  if (!range || !filterColumn) return;
  const values = new Set();
  for (let row = range.top + 1; row <= range.bottom; row++) {
    values.add(String(pivotValue(activeSheet(), columnName(filterColumn) + row) ?? '').trim());
  }
  for (const value of [...values].sort((a, b) => a.localeCompare(b, 'it', { numeric: true }))) {
    const option = document.createElement('option');
    option.value = JSON.stringify(value);
    option.textContent = value || '(vuoto)';
    filterValue.append(option);
  }
  filterValue.value = [...filterValue.options].some((option) => option.value === previous) ? previous : '__all__';
}

function openPivotDialog() {
  const selected = selectionBounds();
  const range = selected && selectionAnchor !== selectedAddress ? selected : pivotUsedRange(activeSheet());
  $('#pivotSourceRange').value = `${columnName(range.left)}${range.top}:${columnName(range.right)}${range.bottom}`;
  refreshPivotFields();
  els.pivotDialog.showModal();
}

function buildPivotForSource(source, config) {
  const range = parsePivotRange(config.range);
  if (!range || range.bottom <= range.top) return null;
  return buildPivotCells({
    range,
    rowColumn: Number(config.rowField),
    columnColumn: Number(config.columnField) || 0,
    valueColumn: Number(config.valueField),
    filterColumn: Number(config.filterColumn) || 0,
    filterValue: config.filterValue,
    aggregation: config.aggregation,
    readValue: (column, row) => pivotValue(source, columnName(column) + row)
  });
}

function rebuildPivotTablesForSource(sourceName, visited = new Set()) {
  if (visited.has(sourceName)) return 0;
  visited.add(sourceName);
  const source = state.sheets.find((sheet) => sheet.name === sourceName);
  if (!source) return 0;
  let updated = 0;
  for (const pivotSheet of state.sheets) {
    if (pivotSheet.pivotSource?.sheet !== sourceName) continue;
    const result = buildPivotForSource(source, pivotSheet.pivotSource);
    if (!result) continue;
    pivotSheet.cells = result.cells;
    pivotSheet.rows = Math.max(ROWS, result.rows);
    pivotSheet.cols = Math.max(COLS, result.cols);
    updated += 1;
    updated += rebuildPivotTablesForSource(pivotSheet.name, visited);
  }
  return updated;
}

function flushPivotRefresh() {
  clearTimeout(pivotRefreshTimer);
  pivotRefreshTimer = null;
  let updated = 0;
  for (const sourceName of pendingPivotSources) updated += rebuildPivotTablesForSource(sourceName);
  pendingPivotSources.clear();
  if (!updated) return 0;
  if (activeSheet().pivotSource) renderGrid();
  persist();
  return updated;
}

function schedulePivotRefresh(sourceName) {
  pendingPivotSources.add(sourceName);
  clearTimeout(pivotRefreshTimer);
  pivotRefreshTimer = setTimeout(() => {
    if (flushPivotRefresh()) flash('Riepiloghi pivot aggiornati dai dati di origine.');
  }, 100);
}

function createPivotTable() {
  const source = activeSheet();
  const range = parsePivotRange($('#pivotSourceRange').value);
  if (!range || range.bottom <= range.top) return flash('Seleziona un intervallo valido con intestazioni e almeno una riga di dati.');
  const filterColumn = Number($('#pivotFilterField').value) || 0;
  let filterValue = null;
  if (filterColumn && $('#pivotFilterValue').value !== '__all__') {
    try { filterValue = JSON.parse($('#pivotFilterValue').value); }
    catch { return flash('Seleziona un valore filtro valido.'); }
  }
  const config = {
    sheet: source.name,
    range: $('#pivotSourceRange').value,
    rowField: Number($('#pivotRowField').value),
    columnField: Number($('#pivotColumnField').value) || 0,
    valueField: Number($('#pivotValueField').value),
    filterColumn,
    filterValue,
    aggregation: $('#pivotAggregation').value
  };
  if (!config.rowField || !config.valueField || config.rowField === config.valueField
    || (config.columnField && (config.columnField === config.rowField || config.columnField === config.valueField))) {
    return flash('Scegli campi distinti per righe, colonne e valori.');
  }
  const result = buildPivotForSource(source, config);
  if (!result?.hasData) return flash('Non ci sono righe di dati utilizzabili nell’intervallo.');
  remember();
  let name = `${source.name} Pivot`.slice(0, 31), serial = 2;
  while (state.sheets.some((sheet) => sheet.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'))) {
    const suffix = ` Pivot ${serial++}`;
    name = `${source.name.slice(0, 31 - suffix.length)}${suffix}`;
  }
  state.sheets.push({
    name,
    rows: Math.max(ROWS, result.rows),
    cols: Math.max(COLS, result.cols),
    cells: result.cells,
    pivotSource: config
  });
  state.active = state.sheets.length - 1;
  selectedAddress = 'A1'; selectionAnchor = 'A1';
  els.pivotDialog.close();
  persist(); render(); flash('Tabella pivot creata; si aggiorna quando cambiano i dati sorgente.');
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
  els.formula.readOnly = Boolean(sheet.pivotSource);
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
      input.dataset.editing = 'false';
      input.readOnly = Boolean(sheet.pivotSource);
      if (sheet.pivotSource) input.title = 'Riepilogo calcolato: modifica i dati nel foglio di origine.';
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
        if (input.dataset.editing !== 'true') input.dataset.editing = 'false';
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
      input.addEventListener('input', () => {
        input.dataset.editing = 'true';
        showFormulaSuggestions(input);
      });
      input.addEventListener('dblclick', () => { input.dataset.editing = 'true'; input.value = String(cell.raw ?? ''); input.select(); });
      input.addEventListener('change', () => commitCell(address, input.value, true, Boolean(pointerSelection) || preserveSelectionOnFocus));
      input.addEventListener('keydown', (event) => {
        const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
        const suggestionsOpen = formulaSuggestionInput === input && !els.suggestions.hidden;
        if (suggestionsOpen && event.key === 'ArrowDown') { event.preventDefault(); moveFormulaSuggestion(1); return; }
        if (suggestionsOpen && event.key === 'ArrowUp') { event.preventDefault(); moveFormulaSuggestion(-1); return; }
        if (suggestionsOpen && event.key === 'Tab') {
          event.preventDefault();
          const option = els.suggestions.querySelectorAll('[data-formula-suggestion]')[formulaSuggestionIndex];
          if (option) acceptFormulaSuggestion(input, option.dataset.formulaSuggestion);
          return;
        }
        if (suggestionsOpen && event.key === 'Escape') { event.preventDefault(); hideFormulaSuggestions(); return; }
        const editing = input.dataset.editing === 'true';
        if (!editing && event.key === 'F2') {
          event.preventDefault(); input.dataset.editing = 'true'; input.focus(); input.setSelectionRange(input.value.length, input.value.length); return;
        }
        if (!editing && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length === 1) {
          event.preventDefault(); input.value = event.key; input.dataset.editing = 'true';
          input.dispatchEvent(new Event('input', { bubbles: true })); input.setSelectionRange(input.value.length, input.value.length); return;
        }
        if (!editing && (event.key === 'Backspace' || event.key === 'Delete')) {
          event.preventDefault(); input.value = ''; input.dataset.editing = 'true';
          input.dispatchEvent(new Event('input', { bubbles: true })); return;
        }
        if (!editing && event.shiftKey && arrows.includes(event.key)) {
          event.preventDefault();
          extendSelection(event.key, event.ctrlKey || event.metaKey);
          return;
        }
        if (!editing && arrows.includes(event.key)) {
          event.preventDefault();
          moveActiveCell(event.key, event.ctrlKey || event.metaKey);
          return;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          event.preventDefault();
          commitCell(address, input.value);
          const point = parseAddress(address);
          const next = event.key === 'Enter'
            ? columnName(point.column) + Math.max(1, Math.min(sheet.rows, point.row + (event.shiftKey ? -1 : 1)))
            : columnName(Math.max(1, Math.min(sheet.cols, point.column + (event.shiftKey ? -1 : 1)))) + point.row;
          els.gridHost.querySelector('[data-address="' + next + '"]')?.focus();
        } else if (event.key === 'Escape') {
          input.value = displayValue(getCell(address), sheet);
          input.dataset.editing = 'false';
          hideFormulaSuggestions();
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
  schedulePivotRefresh(sheet.name);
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
    const warnings = state.conversionWarnings || [];
    if (warnings.length) {
      const summary = warnings.join('; ');
      const approved = confirm(`Questa cartella contiene elementi che Studio non mantiene nell'export XLSX: ${summary}.\\n\\nLa copia esportata potrebbe perdere questi dati. Conserva l'originale e continua solo se vuoi procedere con la conversione.`);
      if (!approved) return;
    }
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
    state.conversionWarnings = result.conversionWarnings || [];
    selectedAddress = 'A1';
    selectionAnchor = 'A1';
    persist();
    render();
    flash(result.conversionWarnings?.length
      ? `Aperta con ${result.conversionWarnings.length} avvisi: ${result.conversionWarnings.slice(0, 2).join('; ')}. Verifica prima di esportare.`
      : 'Cartella di lavoro aperta.');
  } catch (error) { flash(error.message || 'Il file non è leggibile.'); }
  finally { els.fileInput.value = ''; }
}

function addFunction(name) {
  const point = parseAddress(selectedAddress);
  if (!point) return;
  const from = columnName(point.column) + '1';
  const to = columnName(point.column) + Math.max(1, point.row - 1);
  const localized = FUNCTION_NAMES_IT[name] || name;
  commitCell(selectedAddress, `=${localized}(${from}:${to})`);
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
    'Logica': ['IF', 'IFERROR', 'IFNA', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'ISERROR', 'ISERR', 'ISNA', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'ISNONTEXT', 'ISEVEN', 'ISODD', 'NA'],
    'Ricerca': ['VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'XMATCH', 'INDEX', 'MATCH'],
    'Testo': ['LEN', 'LEFT', 'RIGHT', 'MID', 'LOWER', 'UPPER', 'PROPER', 'TRIM', 'CONCAT', 'CONCATENATE', 'TEXTJOIN', 'SUBSTITUTE', 'REPLACE', 'FIND', 'SEARCH', 'EXACT', 'VALUE'],
    'Date e orari': ['TODAY', 'NOW', 'DATE', 'YEAR', 'MONTH', 'DAY', 'WEEKDAY', 'EOMONTH', 'TIME', 'TIMEVALUE']
  };
  $('#formulaCatalog').innerHTML = Object.entries(groups).map(([group, names]) => `<section><h3>${group}</h3><div>${names.map((name) => { const localized = FUNCTION_NAMES_IT[name] || name; return `<button type="button" data-formula="${localized}">${localized}</button>`; }).join('')}</div></section>`).join('');
  if (!$('#formulaDialog').open) $('#formulaDialog').showModal();
}

$('#newButton').addEventListener('click', () => {
  if (!confirm('Creare una nuova cartella di lavoro? La bozza corrente resta salvata in locale.')) return;
  remember();
  applyWorkbook(blankWorkbookState());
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
$('#historyButton').addEventListener('click', () => { void openVersionHistory(); });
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
$('#pivotButton').addEventListener('click', openPivotDialog);
$('#pivotSourceRange').addEventListener('change', refreshPivotFields);
$('#pivotSourceRange').addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); refreshPivotFields(); } });
$('#pivotFilterField').addEventListener('change', refreshPivotFilterValues);
$('#pivotCreateButton').addEventListener('click', createPivotTable);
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
  if (formulaSuggestionInput === els.formula && !els.suggestions.hidden && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault(); moveFormulaSuggestion(event.key === 'ArrowDown' ? 1 : -1); return;
  }
  if (formulaSuggestionInput === els.formula && !els.suggestions.hidden && event.key === 'Tab') {
    event.preventDefault();
    const option = els.suggestions.querySelectorAll('[data-formula-suggestion]')[formulaSuggestionIndex];
    if (option) acceptFormulaSuggestion(els.formula, option.dataset.formulaSuggestion);
    return;
  }
  if (formulaSuggestionInput === els.formula && !els.suggestions.hidden && event.key === 'Escape') { hideFormulaSuggestions(); return; }
  if (event.key !== 'Enter') return;
  event.preventDefault();
  commitCell(selectedAddress, els.formula.value);
  els.gridHost.querySelector('[data-address="' + selectedAddress + '"]')?.focus();
});
els.formula.addEventListener('input', () => showFormulaSuggestions(els.formula));
document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('#formulaSuggestions') && event.target !== formulaSuggestionInput) hideFormulaSuggestions();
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
window.addEventListener('pagehide', () => { flushPivotRefresh(); void flushDraftSave(); });
render();
const sheetLaunch = installLaunchScreen({
  id: 'sheets', title: 'Che cosa vuoi organizzare?',
  description: 'Apri un file, prova un foglio di esempio o crea una cartella di lavoro da zero.',
  actions: [
    { title: 'Apri un foglio', description: 'Carica un file XLSX o CSV', icon: '↑', primary: true, run: () => els.fileInput.click() },
    { title: 'Prova la demo', description: 'Esplora formule e budget di esempio', icon: '✦', run: () => applyWorkbook(starterState()) },
    { title: 'Nuova cartella vuota', description: 'Parti da celle vuote', icon: '+', run: () => applyWorkbook(blankWorkbookState()) }
  ],
  templates: [
    { title: 'Budget mensile', description: 'Entrate, spese e saldo', icon: '€', run: () => {
      const workbook = tableWorkbook('Budget mensile', ['Voce', 'Budget', 'Spesa', 'Residuo'], [['Casa', 900, 0, ''], ['Trasporti', 120, 0, ''], ['Alimentari', 300, 0, ''], ['Salute', 80, 0, '']]);
      for (let row = 2; row <= 5; row += 1) workbook.sheets[0].cells[`D${row}`] = { raw: `=B${row}-C${row}`, style: { format: 'currency' } };
      workbook.sheets[0].cells.A6 = { raw: 'Totale', style: { bold: true, fill: '#E4F4EC' } };
      for (const column of ['B', 'C', 'D']) workbook.sheets[0].cells[`${column}6`] = { raw: `=SOMMA(${column}2:${column}5)`, style: { bold: true, fill: '#E4F4EC', format: 'currency' } };
      return applyWorkbook(workbook);
    } },
    { title: 'Attività di progetto', description: 'Responsabili e scadenze', icon: '✓', run: () => applyWorkbook(tableWorkbook('Attività di progetto', ['Attività', 'Responsabile', 'Stato', 'Scadenza'], [['Definire obiettivo', '', 'Da fare', ''], ['Raccogliere requisiti', '', 'Da fare', ''], ['Condividere il piano', '', 'Da fare', '']])) },
    { title: 'Inventario', description: 'Quantità e scorte minime', icon: '▦', run: () => applyWorkbook(tableWorkbook('Inventario', ['Articolo', 'Categoria', 'Quantità', 'Scorta minima'], [['Prodotto A', 'Materiali', 24, 5], ['Prodotto B', 'Confezioni', 12, 4], ['Prodotto C', 'Accessori', 8, 3]])) }
  ]
});
draftSyncUI = installDraftSyncUI({
  store: draftStore,
  product: 'fogli',
  getDocumentId: () => state.documentId,
  flushLocalSave: flushDraftSave,
  onDocumentLoaded: (loaded) => { applyWorkbook(loaded, { persistChanges: false }); sheetLaunch.close(); },
  onStatus: setStatus,
  beforeSelector: '#xlsxButton'
});
installTutorial('Studio Fogli', [
  'Inserisci i dati nella griglia; usa il campo fx per formule e riferimenti come =SOMMA(B2:B8).',
  'Seleziona le celle con un clic o trascinando. Usa le frecce per spostarti; Maiusc + freccia estende la selezione e Ctrl/Cmd + Maiusc + freccia la estende fino al bordo del foglio.',
  'Inizia una formula con = o + e digita il nome: scegli un suggerimento con il mouse, Tab o le frecce su/giù.',
  'Seleziona una cella per formattare carattere, colore, allineamento e formato numero. Copia formato applica lo stile a una cella successiva.',
  'Filtra la colonna scelta, cerca nel foglio, aggiungi note, collegamenti, immagini o forme e rimuovi righe duplicate.',
  'Tabella pivot crea un riepilogo configurabile: scegli intervallo, campo riga, campo colonna, campo valore, filtro e aggregazione.',
  'Esporta in XLSX o CSV. Le formule supportate sono incrementali e la compatibilità XLSX dipende dalle funzioni del file.'
]);
