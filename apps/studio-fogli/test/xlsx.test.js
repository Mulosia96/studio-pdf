import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
        A1: { raw: 'Voce', style: { bold: true, italic: true, fontFamily: 'Aptos', fontSize: 14, color: '#123456', fill: '#FFF2CC', align: 'center' } },
        A2: { raw: 'Totale' },
        B2: { raw: 10, style: { format: 'currency' } },
        C2: { raw: '=SOMMA(B2;5)' },
        D2: { raw: 0.25, style: { format: 'percent' } }
      }
    }]
  };
  const bytes = await writeXlsx(source);
  const imported = await readXlsx(new File([bytes], 'Fixture.xlsx'));
  const cells = imported.sheets[0].cells;

  assert.equal(imported.sheets[0].name, 'Dati');
  assert.equal(cells.A1.raw, 'Voce');
  assert.equal(cells.A1.style.bold, true);
  assert.equal(cells.A1.style.italic, true);
  assert.equal(cells.A1.style.fontFamily, 'Aptos');
  assert.equal(cells.A1.style.fontSize, 14);
  assert.equal(cells.A1.style.color, '#123456');
  assert.equal(cells.A1.style.fill, '#FFF2CC');
  assert.equal(cells.A1.style.align, 'center');
  assert.equal(cells.B2.raw, 10);
  assert.equal(cells.B2.style.format, 'currency');
  assert.equal(cells.C2.raw, '=SOMMA(B2;5)');
  assert.equal(cells.D2.raw, 0.25);
  assert.equal(cells.D2.style.format, 'percent');
  assert.deepEqual(imported.conversionWarnings, []);
});

test('importa stringhe condivise e rich text nel formato OOXML standard', async () => {
  const bytes = await writeXlsx({
    sheets: [{ name: 'Dati', cells: { A1: { raw: 'Studio Excel' } } }]
  });
  const archive = await JSZip.loadAsync(bytes);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  const sheetXml = await archive.file(sheetPath).async('text');
  archive.file(sheetPath, sheetXml.replace(
    '<c r="A1" t="inlineStr"><is><t xml:space="preserve">Studio Excel</t></is></c>',
    '<c r="A1" t="s"><v>0</v></c>'
  ));
  const relationsPath = 'xl/_rels/workbook.xml.rels';
  const relations = await archive.file(relationsPath).async('text');
  archive.file(relationsPath, relations.replace('</Relationships>', '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>'));
  const contentTypes = await archive.file('[Content_Types].xml').async('text');
  archive.file('[Content_Types].xml', contentTypes.replace('</Types>', '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'));
  archive.file('xl/sharedStrings.xml', '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="1" uniqueCount="1"><si><r><t>Studio </t></r><r><t>Excel</t></r></si></sst>');

  const fixture = await archive.generateAsync({ type: 'uint8array' });
  const imported = await readXlsx(new File([fixture], 'SharedStrings.xlsx'));
  assert.equal(imported.sheets[0].cells.A1.raw, 'Studio Excel');
  assert.deepEqual(imported.conversionWarnings, []);
});

test('importa il campione XLSX MIT con fogli e parti avanzate rilevate', async () => {
  const bytes = await readFile(new URL('../../../test/fixtures/office-samples/microsoft-sales-template.xlsx', import.meta.url));
  const imported = await readXlsx(new File([bytes], 'SalesTemplate.xlsx'));

  assert.deepEqual(imported.sheets.map((sheet) => sheet.name), ['Template', 'Output', 'Sheet1']);
  assert.ok(imported.sheets.some((sheet) => Object.keys(sheet.cells).length > 0));
  assert.match(imported.conversionWarnings.join(' '), /formattazione condizionale/);
  assert.match(imported.conversionWarnings.join(' '), /tabelle Excel/);
  assert.match(imported.conversionWarnings.join(' '), /grafici o immagini/);
  assert.equal(imported.sheets[1].cells.B4.style.fill, '#4472C4', 'La riga intestazione della tabella deve mantenere il colore del tema Office.');
  assert.equal(imported.sheets[1].cells.B4.style.color, '#FFFFFF', 'Il testo dell’intestazione tabella deve restare leggibile sul colore di riempimento.');
  assert.equal(imported.sheets[1].cells.B4.style.bold, true, 'L’intestazione tabella deve restare in grassetto.');
  assert.equal(imported.sheets[1].cells.B5.style.fill, '#D9E1F2', 'La prima riga dati della tabella deve usare la tinta osservata in Excel.');
  assert.equal(imported.sheets[1].cells.B6.style.fill, '', 'L’alternanza della tabella deve lasciare chiara la seconda riga dati.');
  assert.equal(imported.sheets[1].cells.C9.style.fill, '#F8696B', 'Il minimo della scala colore deve mantenere il colore iniziale della regola.');
  assert.equal(imported.sheets[1].cells.C7.style.fill, '#63BE7B', 'Il massimo della scala colore deve mantenere il colore finale della regola.');
  assert.ok(imported.conversionWarnings.includes('intestazione e bande TableStyleMedium2 applicate come formattazione statica'));
  assert.ok(imported.conversionWarnings.includes('scale colore RGB applicate come formattazione statica'));
  assert.deepEqual(imported.conversionWarnings.slice(0, 2), [
    'intestazione e bande TableStyleMedium2 applicate come formattazione statica',
    'scale colore RGB applicate come formattazione statica'
  ], 'L’interfaccia deve mostrare subito che i due risultati visivi sono statici.');
  const exported = await writeXlsx(imported);
  const reopened = await readXlsx(new File([exported], 'SalesTemplateRoundtrip.xlsx'));
  assert.equal(reopened.sheets[1].cells.B4.style.fill, '#4472C4', 'Il colore intestazione deve sopravvivere all’export XLSX.');
  assert.equal(reopened.sheets[1].cells.B5.style.fill, '#D9E1F2', 'La banda tabella deve sopravvivere all’export XLSX.');
  assert.equal(reopened.sheets[1].cells.C9.style.fill, '#F8696B', 'Il colore minimo deve sopravvivere all’export XLSX.');
  assert.equal(reopened.sheets[1].cells.C7.style.fill, '#63BE7B', 'Il colore massimo deve sopravvivere all’export XLSX.');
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
