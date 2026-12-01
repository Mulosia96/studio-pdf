import JSZip from 'jszip';
import { columnName, evaluateFormula, FUNCTION_NAMES_IT, parseAddress } from './formula.js';

const esc = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const lname = (node) => node?.localName || node?.nodeName?.split(':').pop() || '';
const all = (node, name) => Array.from(node?.getElementsByTagName?.('*') || []).filter((item) => lname(item) === name);
const first = (node, name) => all(node, name)[0] || null;

const FUNCTION_NAMES_EN_BY_IT = Object.freeze(Object.fromEntries(
  Object.entries(FUNCTION_NAMES_IT).map(([english, italian]) => [italian.toLocaleUpperCase('it-IT'), english])
));

function rewriteFormulaNames(expression, direction) {
  const source = String(expression ?? '').replace(/^=/, '');
  let output = '';
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (character === '"' || character === "'") {
      const quote = character;
      output += character;
      index++;
      while (index < source.length) {
        const quoted = source[index];
        output += quoted;
        index++;
        if (quoted === quote) {
          if (source[index] === quote) {
            output += source[index];
            index++;
          } else break;
        }
      }
      continue;
    }

    const numberPattern = direction === 'local' ? /^(?:\d+(?:\.\d*)?|\.\d+)/ : /^(?:\d+(?:,\d*)?|,\d+)/;
    const number = numberPattern.exec(source.slice(index))?.[0];
    if (number) {
      output += direction === 'local' ? number.replaceAll('.', ',') : number.replaceAll(',', '.');
      index += number.length;
      continue;
    }

    const token = /^[\p{L}_][\p{L}\p{N}_.]*/u.exec(source.slice(index))?.[0];
    if (token) {
      const normalized = token.toLocaleUpperCase('it-IT');
      let next = index + token.length;
      while (/\s/.test(source[next] || '')) next++;
      if (source[next] === '(' || ['TRUE', 'FALSE', 'VERO', 'FALSO'].includes(normalized)) {
        if (direction === 'local') {
          output += normalized === 'TRUE' ? 'VERO' : normalized === 'FALSE' ? 'FALSO' : (FUNCTION_NAMES_IT[normalized] || token);
        } else {
          output += normalized === 'VERO' ? 'TRUE' : normalized === 'FALSO' ? 'FALSE' : (FUNCTION_NAMES_EN_BY_IT[normalized] || token);
        }
      } else output += token;
      index += token.length;
      continue;
    }

    output += direction === 'local' && character === ',' ? ';' : direction === 'office' && character === ';' ? ',' : character;
    index++;
  }
  return output;
}

export function fromOfficeFormula(expression) {
  return rewriteFormulaNames(expression, 'local');
}

export function toOfficeFormula(expression) {
  return rewriteFormulaNames(expression, 'office');
}

function parseXml(text) {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('Il file Excel contiene XML non valido.');
  return xml;
}

function normalizeTarget(target) {
  const parts = target.startsWith('/') ? target.slice(1).split('/') : ['xl', ...target.split('/')];
  const path = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') path.pop(); else path.push(part);
  }
  return path.join('/');
}

function readStyles(text) {
  if (!text) return [];
  const xml = parseXml(text);
  const fontsRoot = first(xml, 'fonts');
  const fonts = Array.from(fontsRoot?.children || []).filter((node) => lname(node) === 'font').map((font) => ({
    bold: Boolean(first(font, 'b')),
    italic: Boolean(first(font, 'i')),
    fontFamily: first(font, 'name')?.getAttribute('val') || '',
    fontSize: Number(first(font, 'sz')?.getAttribute('val') || 0) || undefined,
    color: first(font, 'color')?.getAttribute('rgb') ? '#' + first(font, 'color').getAttribute('rgb').slice(-6) : ''
  }));
  const fillsRoot = first(xml, 'fills');
  const fills = Array.from(fillsRoot?.children || []).filter((node) => lname(node) === 'fill').map((fill) => {
    const color = first(fill, 'fgColor')?.getAttribute('rgb') || '';
    return color.length >= 6 ? '#' + color.slice(-6) : '';
  });
  const formats = new Map(all(xml, 'numFmt').map((node) => [Number(node.getAttribute('numFmtId')), node.getAttribute('formatCode') || '']));
  const xfs = first(xml, 'cellXfs');
  return Array.from(xfs?.children || []).filter((node) => lname(node) === 'xf').map((xf) => {
    const id = Number(xf.getAttribute('numFmtId') || 0);
    const code = formats.get(id) || '';
    let format = 'general';
    if ([9, 10].includes(id) || code.includes('%')) format = 'percent';
    else if ([2, 4].includes(id) || /#,##0/.test(code)) format = code.includes('€') || code.includes('$') ? 'currency' : 'number';
    if (code.includes('€') || code.includes('$')) format = 'currency';
    const alignment = first(xf, 'alignment');
    return {
      ...(fonts[Number(xf.getAttribute('fontId') || 0)] || {}),
      fill: fills[Number(xf.getAttribute('fillId') || 0)] || '', format,
      align: alignment?.getAttribute('horizontal') || ''
    };
  });
}

function readSharedStrings(text) {
  return text ? all(parseXml(text), 'si').map((item) => all(item, 't').map((node) => node.textContent || '').join('')) : [];
}

function cellValue(cell, strings) {
  const type = cell.getAttribute('t') || '';
  const value = first(cell, 'v')?.textContent ?? '';
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'inlineStr') return all(cell, 't').map((node) => node.textContent || '').join('');
  if (type === 'b') return value === '1';
  if (type === 'str' || type === 'e') return value;
  if (value === '') return '';
  const number = Number(value);
  return Number.isFinite(number) ? number : value;
}


export function inspectXlsxConversion({ worksheetXmls = [], workbookXml = '', files = [], skippedCellCount = 0 } = {}) {
  const warnings = new Set();
  const worksheetFeatures = [
    ['autoFilter', 'filtri automatici'], ['conditionalFormatting', 'formattazione condizionale'],
    ['dataValidations', 'convalida dati'], ['mergeCells', 'celle unite'], ['hyperlinks', 'collegamenti nelle celle'],
    ['tableParts', 'tabelle Excel'], ['drawing', 'grafici o immagini'], ['sheetProtection', 'protezione dei fogli'],
    ['extLst', 'estensioni specifiche di Excel']
  ];
  for (const xml of worksheetXmls) {
    for (const [element, label] of worksheetFeatures) {
      if (new RegExp(`<(?:(?:[\\w.-]+):)?${element}(?:\\s|/?>)`, 'i').test(xml)) warnings.add(label);
    }
  }
  if (/<(?:(?:[\w.-]+):)?definedNames(?:\s|\/?>)/i.test(workbookXml)) warnings.add('intervalli denominati');
  if (/<(?:(?:[\w.-]+):)?externalReferences(?:\s|\/?>)/i.test(workbookXml)) warnings.add('collegamenti a cartelle esterne');
  const paths = files.map((path) => path.toLocaleLowerCase('en-US'));
  if (paths.some((path) => /^xl\/(?:pivottables|pivotcache)\//.test(path))) warnings.add('tabelle pivot');
  if (paths.some((path) => /^xl\/charts\/chart\d+\.xml$/.test(path))) warnings.add('grafici Excel');
  if (paths.some((path) => /^xl\/tables\/table\d+\.xml$/.test(path))) warnings.add('definizioni di tabelle Excel');
  if (paths.some((path) => /^xl\/externallinks\//.test(path))) warnings.add('collegamenti a cartelle esterne');
  if (paths.some((path) => /^xl\/comments\d*\.xml$/.test(path) || /^xl\/threadedcomments\//.test(path))) warnings.add('commenti nelle celle');
  if (paths.some((path) => /(?:^|\/)vbaproject\.bin$/.test(path))) warnings.add('macro VBA');
  if (skippedCellCount > 0) warnings.add(`${skippedCellCount} celle oltre il limite importabile di 1.000 righe e 120 colonne`);
  return [...warnings];
}

export async function readXlsx(file) {
  const zip = await JSZip.loadAsync(file);
  const workbookFile = zip.file('xl/workbook.xml');
  const relationsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!workbookFile || !relationsFile) throw new Error('Il file non contiene una cartella di lavoro XLSX valida.');
  const workbookXml = await workbookFile.async('text');
  const workbook = parseXml(workbookXml);
  const relations = parseXml(await relationsFile.async('text'));
  const targets = new Map(all(relations, 'Relationship').map((node) => [node.getAttribute('Id'), normalizeTarget(node.getAttribute('Target') || '')]));
  const strings = readSharedStrings(await zip.file('xl/sharedStrings.xml')?.async('text'));
  const styles = readStyles(await zip.file('xl/styles.xml')?.async('text'));
  const sheets = [];
  const worksheetXmls = [];
  let skippedCellCount = 0;
  for (const node of all(workbook, 'sheet')) {
    const relation = node.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || node.getAttribute('r:id') || node.getAttribute('id');
    const target = targets.get(relation);
    if (!target || !zip.file(target)) continue;
    const worksheetXml = await zip.file(target).async('text');
    worksheetXmls.push(worksheetXml);
    const xml = parseXml(worksheetXml);
    const cells = {};
    let maxRow = 1, maxColumn = 1;
    for (const cell of all(xml, 'c')) {
      const address = cell.getAttribute('r');
      const point = parseAddress(address);
      if (!point) continue;
      if (point.row > 1000 || point.column > 120) { skippedCellCount += 1; continue; }
      const formula = first(cell, 'f');
      cells[address.toUpperCase()] = {
        raw: formula ? '=' + fromOfficeFormula(formula.textContent || '') : cellValue(cell, strings),
        style: styles[Number(cell.getAttribute('s') || 0)] || {}
      };
      maxRow = Math.max(maxRow, point.row);
      maxColumn = Math.max(maxColumn, point.column);
    }
    sheets.push({ name: node.getAttribute('name') || 'Foglio' + (sheets.length + 1), cells, rows: Math.max(30, maxRow), cols: Math.max(12, maxColumn) });
  }
  if (!sheets.length) throw new Error('Il file XLSX non contiene fogli leggibili.');
  const conversionWarnings = inspectXlsxConversion({ worksheetXmls, workbookXml, files: Object.keys(zip.files), skippedCellCount });
  return { name: file.name.replace(/\.[^.]+$/, ''), sheets, active: 0, conversionWarnings };
}

function styleKey(style = {}) {
  return JSON.stringify([
    Boolean(style.bold), Boolean(style.italic), String(style.fontFamily || ''), Number(style.fontSize) || 0,
    String(style.color || '').toUpperCase(), String(style.fill || '').toUpperCase(),
    String(style.align || ''), style.format || 'general'
  ]);
}

function makeStyles(sheets) {
  const ids = new Map([[styleKey({}), 0]]);
  for (const sheet of sheets) {
    for (const cell of Object.values(sheet.cells || {})) {
      const style = cell.style || {};
      if (!style.bold && !style.italic && !style.fontFamily && !style.fontSize && !style.color && !style.fill && !style.align && (!style.format || style.format === 'general')) continue;
      const key = styleKey(style);
      if (!ids.has(key)) ids.set(key, ids.size);
    }
  }
  const keys = [...ids.keys()].map((key) => JSON.parse(key));
  const fills = [...new Set(keys.map((key) => key[5]).filter(Boolean))];
  const fontKeys = [...new Map(keys.slice(1).map((key) => {
    const value = JSON.stringify(key.slice(0, 5)); return [value, key.slice(0, 5)];
  })).keys()];
  const fontsIndex = new Map(fontKeys.map((key, index) => [key, index + 1]));
  const xfs = keys.map((key, index) => {
    if (index === 0) return '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
    const [bold, italic, fontFamily, fontSize, color, fill, align, format] = key;
    const fontKey = JSON.stringify(key.slice(0, 5));
    const parts = [
      'numFmtId="' + (format === 'percent' ? 10 : format === 'currency' ? 164 : format === 'number' ? 4 : 0) + '"',
      'fontId="' + (bold || italic || fontFamily || fontSize || color ? fontsIndex.get(fontKey) || 0 : 0) + '"',
      'fillId="' + (fill ? 2 + fills.indexOf(fill) : 0) + '"',
      'borderId="0"', 'xfId="0"'
    ];
    if (bold || italic || fontFamily || fontSize || color) parts.push('applyFont="1"');
    if (fill) parts.push('applyFill="1"');
    if (format !== 'general') parts.push('applyNumberFormat="1"');
    if (align) parts.push('applyAlignment="1"');
    const alignment = align ? '<alignment horizontal="' + esc(align) + '"/>' : '';
    return '<xf ' + parts.join(' ') + '>' + alignment + '</xf>';
  }).join('');
  const fonts = '<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font>' + fontKeys.map((key) => {
    const [bold, italic, fontFamily, fontSize, color] = JSON.parse(key);
    return '<font>' + (bold ? '<b/>' : '') + (italic ? '<i/>' : '') + '<sz val="' + (fontSize || 11) + '"/>' + (color ? '<color rgb="FF' + esc(color.replace('#', '')) + '"/>' : '<color theme="1"/>') + '<name val="' + esc(fontFamily || 'Calibri') + '"/><family val="2"/></font>';
  }).join('');
  const fillEntries = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', ...fills.map((color) => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + color.replace('#', '') + '"/><bgColor indexed="64"/></patternFill></fill>')].join('');
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;€&quot; #,##0.00"/></numFmts><fonts count="' + (fontKeys.length + 1) + '">' + fonts + '</fonts><fills count="' + (2 + fills.length) + '">' + fillEntries + '</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + keys.length + '">' + xfs + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return { xml, ids };
}

function makeCell(address, cell, sheet, styleIds) {
  const style = cell.style || {};
  const styleId = styleIds.get(styleKey(style));
  const styleAttr = styleId && styleId !== 0 ? ' s="' + styleId + '"' : '';
  const raw = String(cell.raw ?? '');
  if (raw.startsWith('=')) {
    const result = evaluateFormula(raw, sheet);
    const officeFormula = esc(toOfficeFormula(raw.slice(1)));
    if (typeof result === 'number' && Number.isFinite(result)) return '<c r="' + address + '"' + styleAttr + '><f>' + officeFormula + '</f><v>' + result + '</v></c>';
    if (typeof result === 'boolean') return '<c r="' + address + '" t="b"' + styleAttr + '><f>' + officeFormula + '</f><v>' + (result ? '1' : '0') + '</v></c>';
    return '<c r="' + address + '" t="str"' + styleAttr + '><f>' + officeFormula + '</f><v>' + esc(result) + '</v></c>';
  }
  if (typeof cell.raw === 'number' || (raw.trim() !== '' && Number.isFinite(Number(raw)))) return '<c r="' + address + '"' + styleAttr + '><v>' + Number(cell.raw) + '</v></c>';
  if (typeof cell.raw === 'boolean') return '<c r="' + address + '" t="b"' + styleAttr + '><v>' + (cell.raw ? 1 : 0) + '</v></c>';
  if (!raw) return '<c r="' + address + '"' + styleAttr + '/>';
  return '<c r="' + address + '" t="inlineStr"' + styleAttr + '><is><t xml:space="preserve">' + esc(raw) + '</t></is></c>';
}

function makeSheet(sheet, styleIds) {
  const addresses = Object.keys(sheet.cells || {});
  const points = addresses.map(parseAddress).filter(Boolean);
  const maxRow = points.reduce((max, point) => Math.max(max, point.row), Math.max(1, sheet.rows || 1));
  const maxColumn = points.reduce((max, point) => Math.max(max, point.column), Math.max(1, sheet.cols || 1));
  const rows = new Map();
  for (const [address, cell] of Object.entries(sheet.cells || {})) {
    const point = parseAddress(address);
    if (!point || point.row > 1000 || point.column > 120) continue;
    if (!rows.has(point.row)) rows.set(point.row, []);
    rows.get(point.row).push({ address, cell, column: point.column });
  }
  const data = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([row, cells]) => '<row r="' + row + '">' + cells.sort((a, b) => a.column - b.column).map(({ address, cell }) => makeCell(address, cell, sheet, styleIds)).join('') + '</row>').join('');
  const dimension = 'A1:' + columnName(maxColumn) + maxRow;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="' + dimension + '"/><sheetViews><sheetView workbookViewId="0"><selection activeCell="A1" sqref="A1"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><sheetData>' + data + '</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
}

export async function writeXlsx(workbook) {
  const zip = new JSZip();
  const sheets = workbook.sheets?.length ? workbook.sheets : [{ name: 'Foglio1', cells: {}, rows: 40, cols: 18 }];
  const { xml: stylesXml, ids } = makeStyles(sheets);
  const sheetOverrides = sheets.map((_sheet, index) => '<Override PartName="/xl/worksheets/sheet' + (index + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('');
  const sheetEntries = sheets.map((sheet, index) => '<sheet name="' + esc((sheet.name || 'Foglio' + (index + 1)).slice(0, 31)) + '" sheetId="' + (index + 1) + '" r:id="rId' + (index + 1) + '"/>').join('');
  const relations = sheets.map((_sheet, index) => '<Relationship Id="rId' + (index + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (index + 1) + '.xml"/>').join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>';
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + sheetOverrides + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
  zip.folder('_rels').file('.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.folder('xl').file('workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>' + sheetEntries + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
  zip.folder('xl').folder('_rels').file('workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + relations + '</Relationships>');
  zip.folder('xl').file('styles.xml', stylesXml);
  sheets.forEach((sheet, index) => zip.folder('xl').folder('worksheets').file('sheet' + (index + 1) + '.xml', makeSheet(sheet, ids)));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export function parseCsv(text, filename = 'Importazione') {
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], value = '', quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted && char === '"' && text[index + 1] === '"') { value += '"'; index++; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === delimiter) { row.push(value); value = ''; }
    else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && text[index + 1] === '\n') index++;
      row.push(value); rows.push(row); row = []; value = '';
    } else value += char;
  }
  row.push(value);
  if (row.some((item) => item !== '') || !rows.length) rows.push(row);
  const cells = {};
  let maxColumn = 1;
  rows.forEach((items, rowIndex) => items.forEach((item, columnIndex) => {
    const address = columnName(columnIndex + 1) + (rowIndex + 1);
    if (item !== '') {
      const num = Number(item.replace(',', '.'));
      cells[address] = { raw: item.trim() !== '' && Number.isFinite(num) ? num : item, style: {} };
    }
    maxColumn = Math.max(maxColumn, columnIndex + 1);
  }));
  return { name: filename.replace(/\.[^.]+$/, ''), active: 0, sheets: [{ name: 'Foglio1', cells, rows: Math.max(30, rows.length), cols: Math.max(12, maxColumn) }] };
}

export function writeCsv(sheet) {
  const cells = sheet.cells || {};
  const points = Object.keys(cells).map(parseAddress).filter(Boolean);
  const rows = points.reduce((max, point) => Math.max(max, point.row), 1);
  const cols = points.reduce((max, point) => Math.max(max, point.column), 1);
  const quote = (value) => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[\u0000-\u0020\uFEFF]*[=+\-@]/u.test(text)) text = "'" + text;
    return /[",\r\n;]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  };
  const lines = [];
  for (let row = 1; row <= rows; row++) {
    const values = [];
    for (let column = 1; column <= cols; column++) {
      const address = columnName(column) + row;
      const cell = cells[address];
      const value = cell?.raw?.startsWith?.('=') ? evaluateFormula(cell.raw, sheet) : cell?.raw ?? '';
      values.push(quote(value));
    }
    lines.push(values.join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}
