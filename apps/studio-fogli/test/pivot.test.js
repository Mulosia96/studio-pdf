import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import JSZip from 'jszip';
import { evaluateFormula } from '../src/renderer/src/formula.js';
import { fromOfficeFormula, inspectXlsxConversion, readXlsx, toOfficeFormula, writeCsv, writeXlsx } from '../src/renderer/src/xlsx.js';

globalThis.DOMParser = class extends XmlDomParser {
  parseFromString(...args) {
    const document = super.parseFromString(...args);
    document.querySelector ??= () => null;
    for (const element of Array.from(document.getElementsByTagName('*'))) {
      if (!('children' in element)) {
        Object.defineProperty(element, 'children', {
          get() { return Array.from(this.childNodes || []).filter((node) => node.nodeType === 1); }
        });
      }
    }
    return document;
  }
};

test('importa le formule XLSX con i nomi italiani', () => {
  assert.equal(
    fromOfficeFormula('SUM(A1,B1)+IF(B1>0,TRUE,FALSE)'),
    'SOMMA(A1;B1)+SE(B1>0;VERO;FALSO)'
  );
});

test('importa e valuta formule italiane con virgola decimale e punto e virgola', () => {
  const formula = fromOfficeFormula('SUM(1.5,2.5)+IF(TRUE,FALSE,0.25)');
  assert.equal(formula, 'SOMMA(1,5;2,5)+SE(VERO;FALSO;0,25)');
  assert.equal(evaluateFormula('=' + formula, { cells: {} }), 4);
});

test('esporta i nomi italiani con la sintassi standard XLSX', () => {
  assert.equal(
    toOfficeFormula('SOMMA(A1;B1)+SE(B1>0;VERO;FALSO)'),
    'SUM(A1,B1)+IF(B1>0,TRUE,FALSE)'
  );
});

test('esporta separatori e decimali nella sintassi standard XLSX', () => {
  assert.equal(
    toOfficeFormula('SOMMA(1,5;2,5)+SE(VERO;FALSO;0,25)'),
    'SUM(1.5,2.5)+IF(TRUE,FALSE,0.25)'
  );
});

test('non riscrive il testo tra virgolette durante la conversione', () => {
  assert.equal(toOfficeFormula('CONCAT("SOMMA(";A1)'), 'CONCAT("SOMMA(",A1)');
});

test('segnala le parti XLSX che andrebbero perse nella ricostruzione', () => {
  const warnings = inspectXlsxConversion({
    worksheetXmls: ['<worksheet><autoFilter/><conditionalFormatting/><mergeCells/><hyperlinks/></worksheet>'],
    workbookXml: '<workbook><definedNames/><externalReferences/></workbook>',
    files: ['xl/pivotCache/pivotCacheDefinition1.xml', 'xl/charts/chart1.xml', 'xl/comments1.xml'],
    skippedCellCount: 2
  });

  assert.deepEqual(warnings, [
    'filtri automatici', 'formattazione condizionale', 'celle unite', 'collegamenti nelle celle',
    'intervalli denominati', 'collegamenti a cartelle esterne', 'tabelle pivot', 'grafici Excel',
    'commenti nelle celle', '2 celle oltre il limite importabile di 1.000 righe e 120 colonne'
  ]);
});

test('scrive nel file XLSX formule standard e il numero corretto di font', async () => {
  const bytes = await writeXlsx({
    sheets: [{
      name: 'Dati',
      cells: {
        A1: { raw: 2, style: { fontFamily: 'Aptos' } },
        A2: { raw: 3, style: { fontFamily: 'Inter' } },
        B1: { raw: '=SOMMA(A1;A2)' }
      }
    }]
  });
  const zip = await JSZip.loadAsync(bytes);
  const worksheet = await zip.file('xl/worksheets/sheet1.xml').async('text');
  const styles = await zip.file('xl/styles.xml').async('text');

  assert.match(worksheet, /<f>SUM\(A1,A2\)<\/f><v>5<\/v>/);
  const declaredFonts = Number(styles.match(/<fonts count="(\d+)"/)[1]);
  const actualFonts = [...styles.matchAll(/<font>/g)].length;
  assert.equal(declaredFonts, actualFonts);
  assert.equal(declaredFonts, 3);
});

test('riapre una fixture XLSX esportata con valori, formule e formattazione', async () => {
  const source = {
    name: 'Fixture',
    active: 0,
    sheets: [{
      name: 'Dati',
      rows: 4,
      cols: 3,
      cells: {
        A1: { raw: 'Voce', style: { bold: true, fontFamily: 'Aptos', color: '#123456' } },
        A2: { raw: 'Totale' },
        B2: { raw: 10 },
        C2: { raw: '=SOMMA(B2;5)' }
      }
    }]
  };
  const bytes = await writeXlsx(source);
  const imported = await readXlsx(new File([bytes], 'Fixture.xlsx'));
  const cells = imported.sheets[0].cells;

  assert.equal(imported.sheets[0].name, 'Dati');
  assert.equal(cells.A1.raw, 'Voce');
  assert.equal(cells.A1.style.bold, true);
  assert.equal(cells.A1.style.fontFamily, 'Aptos');
  assert.equal(cells.A1.style.color, '#123456');
  assert.equal(cells.B2.raw, 10);
  assert.equal(cells.C2.raw, '=SOMMA(B2;5)');
  assert.deepEqual(imported.conversionWarnings, []);
});

test('protegge il CSV da formule importate mantenendo i numeri negativi', () => {
  const csv = writeCsv({ cells: {
    A1: { raw: '+1+1' },
    A2: { raw: '-2+3' },
    A3: { raw: '@SUM(A1)' },
    A4: { raw: '  =1+1' },
    A5: { raw: -12 }
  } }).replace(/^\uFEFF/, '');

  assert.equal(csv, "'+1+1\r\n'-2+3\r\n'@SUM(A1)\r\n'  =1+1\r\n-12");
});

test('propaga gli avvisi di conversione quando importa contenuti XLSX non supportati', async () => {
  const blob = await writeXlsx({
    name: 'Avvisi',
    active: 0,
    sheets: [{ name: 'Dati', rows: 2, cols: 2, cells: { A1: { raw: 'Voce' }, B1: { raw: 'Valore' }, A2: { raw: 'Totale' }, B2: { raw: 10 } } }]
  });
  const archive = await JSZip.loadAsync(blob);
  const worksheetPath = 'xl/worksheets/sheet1.xml';
  const worksheet = await archive.file(worksheetPath).async('text');
  archive.file(worksheetPath, worksheet.replace('</worksheet>', '<autoFilter ref="A1:B2"/></worksheet>'));
  archive.file('xl/charts/chart1.xml', '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>');

  const fixture = await archive.generateAsync({ type: 'uint8array' });
  const imported = await readXlsx(new File([fixture], 'Avvisi.xlsx'));
  assert.ok(imported.conversionWarnings.includes('filtri automatici'));
  assert.ok(imported.conversionWarnings.includes('grafici Excel'));
});
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPivotCells } from '../src/renderer/src/pivot.js';

test('raggruppa i dati per riga e colonna e aggiorna i totali', () => {
  const values = {
    A1: 'Categoria', B1: 'Area', C1: 'Importo',
    A2: 'A', B2: 'Nord', C2: 10,
    A3: 'A', B3: 'Sud', C3: 5,
    A4: 'B', B4: 'Nord', C4: 8
  };
  const readValue = (column, row) => values[`${String.fromCharCode(64 + column)}${row}`] ?? '';
  const config = { range: { top: 1, bottom: 4, left: 1, right: 3 }, rowColumn: 1, columnColumn: 2, valueColumn: 3, aggregation: 'sum', readValue };
  const first = buildPivotCells(config);

  assert.equal(first.cells.A1.raw, 'Categoria · Area');
  assert.equal(first.cells.B1.raw, 'Nord');
  assert.equal(first.cells.C1.raw, 'Sud');
  assert.equal(first.cells.D1.raw, 'Totale complessivo');
  assert.equal(first.cells.B2.raw, 10);
  assert.equal(first.cells.C2.raw, 5);
  assert.equal(first.cells.D2.raw, 15);
  assert.equal(first.cells.B3.raw, 8);
  assert.equal(first.cells.D3.raw, 8);
  assert.equal(first.cells.D4.raw, 23);
  assert.equal(first.rows, 4);
  assert.equal(first.cols, 4);

  values.A5 = 'A'; values.B5 = 'Nord'; values.C5 = 2;
  const refreshed = buildPivotCells({ ...config, range: { ...config.range, bottom: 5 } });
  assert.equal(refreshed.cells.B2.raw, 12);
  assert.equal(refreshed.cells.D2.raw, 17);
  assert.equal(refreshed.cells.D5.raw, 25);
});

test('calcola conteggi e segnala un intervallo senza righe utilizzabili', () => {
  const values = { A1: 'Gruppo', B1: 'Voce', A2: 'A', B2: 'x', A3: 'A', B3: '' };
  const readValue = (column, row) => values[`${String.fromCharCode(64 + column)}${row}`] ?? '';
  const counted = buildPivotCells({
    range: { top: 1, bottom: 3, left: 1, right: 2 }, rowColumn: 1, valueColumn: 2, aggregation: 'count', readValue
  });
  assert.equal(counted.cells.B2.raw, 1);
  assert.equal(counted.cells.B3.raw, 1);
  const empty = buildPivotCells({
    range: { top: 1, bottom: 1, left: 1, right: 2 }, rowColumn: 1, valueColumn: 2, aggregation: 'sum', readValue
  });
  assert.equal(empty.hasData, false);
});
