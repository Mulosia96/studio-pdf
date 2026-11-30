import { columnName, displayValue, evaluateFormula, normalizeAddress, parseAddress } from './formula.js';
import { parseCsv, readXlsx, writeCsv, writeXlsx } from './xlsx.js';

const $ = (selector) => document.querySelector(selector);
const ROWS = 40;
const COLS = 18;
const storageKey = 'studio-fogli:workbook:v1';
if (location.hostname.endsWith('chatgpt.site')) {
  const brandLink = document.querySelector('.brand');
  brandLink.href = '/';
  brandLink.title = 'Torna alla dashboard Studio Suite';
}
const state = loadState();
let selectedAddress = 'A1';
let past = [];
let future = [];
let toastTimer;

const els = {
  workbookName: $('#workbookName'), sheetList: $('#sheetList'), gridHost: $('#gridHost'),
  address: $('#cellAddress'), formula: $('#formulaInput'), fileInput: $('#fileInput'),
  status: $('#statusMessage'), summary: $('#selectionSummary'), dimensions: $('#sheetDimensions'),
  bold: $('#boldButton'), fill: $('#fillColor'), format: $('#numberFormat'),
  toast: $('#toast'), chartDialog: $('#chartDialog'), chartPreview: $('#chartPreview')
};

function starterState() {
  return {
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
  localStorage.setItem(storageKey, JSON.stringify(state));
  setStatus('Salvato sul dispositivo · ' + new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date()));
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

function commitCell(address, value, shouldRemember = true) {
  const sheet = activeSheet();
  const normalized = normalizeAddress(address);
  if (!normalized) return;
  if (shouldRemember) remember();
  const old = sheet.cells[normalized] || { raw: '', style: {} };
  const raw = normalizedInput(value);
  if (raw === '' && !Object.keys(old.style || {}).length) delete sheet.cells[normalized];
  else sheet.cells[normalized] = { raw, style: { ...(old.style || {}) } };
  selectedAddress = normalized;
  persist();
  renderGrid();
  updateFormulaBar();
}

function updateFormulaBar() {
  const cell = getCell(selectedAddress);
  els.address.value = selectedAddress;
  els.formula.value = cell.raw ?? '';
  els.bold.classList.toggle('active', Boolean(cell.style?.bold));
  els.format.value = cell.style?.format || 'general';
  els.fill.value = /^#[0-9A-F]{6}$/i.test(cell.style?.fill || '') ? cell.style.fill : '#e4f4ec';
  els.summary.textContent = 'Cella ' + selectedAddress;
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
    button.addEventListener('click', () => { state.active = index; selectedAddress = 'A1'; persist(); render(); });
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
    const tr = document.createElement('tr');
    const heading = document.createElement('th');
    heading.className = 'row-head';
    heading.textContent = String(row);
    tr.append(heading);
    for (let column = 1; column <= sheet.cols; column++) {
      const address = columnName(column) + row;
      const cell = sheet.cells[address] || { raw: '', style: {} };
      const td = document.createElement('td');
      if (address === selectedAddress) td.classList.add('selected');
      if (cell.style?.bold) td.classList.add('bold-cell');
      if (cell.style?.fill) td.style.backgroundColor = cell.style.fill;
      const input = document.createElement('input');
      input.className = 'cell-input';
      input.dataset.address = address;
      input.setAttribute('aria-label', address + ' ' + displayValue(cell, sheet));
      input.value = displayValue(cell, sheet);
      input.spellcheck = false;
      input.addEventListener('focus', () => {
        selectedAddress = address;
        updateFormulaBar();
        table.querySelectorAll('.selected').forEach((node) => node.classList.remove('selected'));
        td.classList.add('selected');
        input.classList.toggle('formula-error', input.value.startsWith('#'));
      });
      input.addEventListener('dblclick', () => { input.value = String(cell.raw ?? ''); input.select(); });
      input.addEventListener('change', () => commitCell(address, input.value));
      input.addEventListener('keydown', (event) => {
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
  els.dimensions.textContent = sheet.rows + ' righe × ' + sheet.cols + ' colonne';
  updateFormulaBar();
}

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

function addSheet() {
  remember();
  let number = state.sheets.length + 1;
  let name = 'Foglio' + number;
  while (state.sheets.some((sheet) => sheet.name.toLowerCase() === name.toLowerCase())) name = 'Foglio' + (++number);
  state.sheets.push({ name, rows: ROWS, cols: COLS, cells: {} });
  state.active = state.sheets.length - 1;
  selectedAddress = 'A1';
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
    const extension = file.name.split('.').pop().toLowerCase();
    const result = extension === 'csv' ? parseCsv(await file.text(), file.name) : await readXlsx(file);
    remember();
    state.name = result.name || file.name.replace(/\.[^.]+$/, '');
    state.sheets = result.sheets;
    state.active = result.active || 0;
    selectedAddress = 'A1';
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
  const width = 500, height = 220, base = 182, max = Math.max(1, ...data.map((item) => item.value));
  const barWidth = Math.max(14, Math.min(38, 360 / data.length));
  const gap = Math.max(6, Math.min(20, (370 - data.length * barWidth) / Math.max(1, data.length)));
  const bars = data.map((item, index) => {
    const x = 62 + index * (barWidth + gap);
    const barHeight = Math.max(3, item.value / max * 138);
    return '<rect x="' + x + '" y="' + (base - barHeight) + '" width="' + barWidth + '" height="' + barHeight + '" rx="4" fill="#72d5a4"/><text x="' + (x + barWidth / 2) + '" y="' + (base + 16) + '" text-anchor="middle" fill="#9aa8ba" font-size="10">' + escapeText(item.label) + '</text><text x="' + (x + barWidth / 2) + '" y="' + (base - barHeight - 7) + '" text-anchor="middle" fill="#dce8f2" font-size="9">' + escapeText(new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 }).format(item.value)) + '</text>';
  }).join('');
  els.chartPreview.innerHTML = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Grafico a colonne"><line x1="54" y1="' + base + '" x2="475" y2="' + base + '" stroke="#405065"/><line x1="54" y1="30" x2="54" y2="' + base + '" stroke="#405065"/>' + bars + '</svg>';
  els.chartDialog.showModal();
}

$('#newButton').addEventListener('click', () => {
  if (!confirm('Creare una nuova cartella di lavoro? La bozza corrente resta salvata in locale.')) return;
  remember();
  Object.assign(state, starterState());
  selectedAddress = 'A1';
  persist();
  render();
});
$('#openButton').addEventListener('click', () => els.fileInput.click());
$('#fileInput').addEventListener('change', () => { if (els.fileInput.files[0]) openWorkbook(els.fileInput.files[0]); });
$('#xlsxButton').addEventListener('click', exportXlsx);
$('#csvButton').addEventListener('click', exportCsv);
$('#addSheet').addEventListener('click', addSheet);
$('#undoButton').addEventListener('click', undo);
$('#redoButton').addEventListener('click', redo);
$('#boldButton').addEventListener('click', () => applyStyle({ bold: !getCell(selectedAddress).style?.bold }));
$('#fillColor').addEventListener('input', (event) => applyStyle({ fill: event.target.value.toUpperCase() }));
$('#numberFormat').addEventListener('change', (event) => applyStyle({ format: event.target.value }));
$('#sumButton').addEventListener('click', () => addFunction('SUM'));
$('#averageButton').addEventListener('click', () => addFunction('AVERAGE'));
$('#addRowButton').addEventListener('click', () => { remember(); activeSheet().rows = Math.min(1000, activeSheet().rows + 1); persist(); renderGrid(); });
$('#addColumnButton').addEventListener('click', () => { remember(); activeSheet().cols = Math.min(120, activeSheet().cols + 1); persist(); renderGrid(); });
$('#chartButton').addEventListener('click', makeChart);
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
window.addEventListener('beforeunload', persist);
render();

