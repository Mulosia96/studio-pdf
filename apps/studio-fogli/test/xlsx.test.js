import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { fromOfficeFormula, toOfficeFormula, writeCsv, writeXlsx } from '../src/renderer/src/xlsx.js';

test('importa le formule XLSX con i nomi italiani', () => {
  assert.equal(
    fromOfficeFormula('SUM(A1,B1)+IF(B1>0,TRUE,FALSE)'),
    'SOMMA(A1,B1)+SE(B1>0,VERO,FALSO)'
  );
});

test('esporta i nomi italiani con la sintassi standard XLSX', () => {
  assert.equal(
    toOfficeFormula('SOMMA(A1;B1)+SE(B1>0;VERO;FALSO)'),
    'SUM(A1,B1)+IF(B1>0,TRUE,FALSE)'
  );
});

test('non riscrive il testo tra virgolette durante la conversione', () => {
  assert.equal(toOfficeFormula('CONCAT("SOMMA(";A1)'), 'CONCAT("SOMMA(",A1)');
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
