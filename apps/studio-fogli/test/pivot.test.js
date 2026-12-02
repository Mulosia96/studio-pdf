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
  assert.equal(refreshed.cells.D4.raw, 25);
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

test('filtra i dati sorgente e calcola i valori univoci', () => {
  const values = {
    A1: 'Gruppo', B1: 'Area', C1: 'Importo', D1: 'Cliente',
    A2: 'A', B2: 'Nord', C2: 10, D2: 'Alba',
    A3: 'A', B3: 'Sud', C3: 5, D3: 'Alba',
    A4: 'B', B4: 'Nord', C4: 8, D4: 'Boreale',
    A5: 'B', B5: 'Nord', C5: 2, D5: 'Boreale'
  };
  const readValue = (column, row) => values[`${String.fromCharCode(64 + column)}${row}`] ?? '';
  const filtered = buildPivotCells({
    range: { top: 1, bottom: 5, left: 1, right: 4 }, rowColumn: 1, valueColumn: 3,
    filterColumn: 2, filterValue: 'Nord', aggregation: 'sum', readValue
  });
  assert.equal(filtered.cells.B2.raw, 10);
  assert.equal(filtered.cells.B3.raw, 10);
  assert.equal(filtered.cells.B4.raw, 20);

  const unique = buildPivotCells({
    range: { top: 1, bottom: 5, left: 1, right: 4 }, rowColumn: 1, valueColumn: 4,
    aggregation: 'countUnique', readValue
  });
  assert.equal(unique.cells.B2.raw, 1);
  assert.equal(unique.cells.B3.raw, 1);
  assert.equal(unique.cells.B4.raw, 2);
});
