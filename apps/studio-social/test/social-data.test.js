import assert from 'node:assert/strict';
import test from 'node:test';
import { escapeCsvCell, escapeIcsText, parseCsv } from '../src/renderer/src/social-data.js';

test('protegge celle CSV con virgolette e delimitatori', () => {
  assert.equal(escapeCsvCell('Una "novità"; oggi'), '"Una ""novità""; oggi"');
  assert.equal(escapeCsvCell(null), '""');
});

test('importa CSV con BOM, righe Windows, virgolettati e righe vuote', () => {
  const csv = '\uFEFFTITOLO;TESTO;CANALE\r\n"Post; uno";"Prima riga\r\nseconda con ""citazione"", ok";Instagram\r\n\r\n';
  assert.deepEqual(parseCsv(csv), [
    ['TITOLO', 'TESTO', 'CANALE'],
    ['Post; uno', 'Prima riga\r\nseconda con "citazione", ok', 'Instagram']
  ]);
});

test('accetta delimitatori a virgola e valori vuoti', () => {
  assert.deepEqual(parseCsv('title,caption\n"Post 1",""\nPost 2,testo'), [
    ['title', 'caption'], ['Post 1', ''], ['Post 2', 'testo']
  ]);
  assert.deepEqual(parseCsv(''), []);
});

test('segnala un campo CSV con virgolette non chiuse', () => {
  assert.throws(() => parseCsv('titolo;testo\nPost;"testo senza fine'), /virgolette non chiuse/);
});

test('esegue l’escape ICS di backslash, separatori e ritorni a capo', () => {
  assert.equal(escapeIcsText('A\\B;C,D\r\nE'), 'A\\\\B\\;C\\,D\\nE');
  assert.equal(escapeIcsText(null), '');
});
