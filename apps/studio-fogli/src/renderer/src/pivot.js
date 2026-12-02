function columnName(number) {
  let name = '';
  for (let value = Number(number); value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name;
  }
  return name;
}

const aggregationLabels = {
  sum: 'Somma',
  count: 'Conteggio',
  countUnique: 'Valori univoci',
  average: 'Media',
  min: 'Minimo',
  max: 'Massimo'
};

export function buildPivotCells({ range, rowColumn, columnColumn = 0, valueColumn, filterColumn = 0, filterValue, aggregation = 'sum', readValue }) {
  if (!range || typeof readValue !== 'function' || !rowColumn || !valueColumn) {
    return { cells: {}, rows: 0, cols: 0, hasData: false };
  }
  const header = (column) => String(readValue(column, range.top) ?? '').trim() || `Colonna ${columnName(column)}`;
  const rowHeader = header(rowColumn), valueHeader = header(valueColumn);
  const columnHeader = columnColumn ? header(columnColumn) : '';
  const groups = new Map(), columnKeys = new Set();
  const filterActive = Boolean(filterColumn) && filterValue !== undefined && filterValue !== null;
  for (let row = range.top + 1; row <= range.bottom; row += 1) {
    const rowValue = readValue(rowColumn, row);
    const colValue = columnColumn ? readValue(columnColumn, row) : '';
    const value = readValue(valueColumn, row);
    if (filterActive && String(readValue(filterColumn, row) ?? '').trim() !== String(filterValue).trim()) continue;
    const rowKey = String(rowValue ?? '').trim() || '(vuoto)';
    const colKey = String(colValue ?? '').trim() || '(vuoto)';
    if ([rowValue, colValue, value].every((item) => item == null || String(item).trim() === '')) continue;
    if (!groups.has(rowKey)) groups.set(rowKey, new Map());
    const byColumn = groups.get(rowKey);
    if (!byColumn.has(colKey)) byColumn.set(colKey, []);
    if (value != null && String(value).trim() !== '') byColumn.get(colKey).push(value);
    if (columnColumn) columnKeys.add(colKey);
  }
  const sortedColumns = [...columnKeys].sort((a, b) => a.localeCompare(b, 'it', { numeric: true }));
  const aggregate = (values) => {
    const items = (values || []).filter((value) => value != null && String(value).trim() !== '');
    if (aggregation === 'count') return items.length;
    if (aggregation === 'countUnique') return new Set(items.map((value) => String(value).trim())).size;
    const numbers = items.map((value) => typeof value === 'number' ? value : Number(String(value).replace(',', '.'))).filter(Number.isFinite);
    if (!numbers.length) return '';
    if (aggregation === 'average') return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
    if (aggregation === 'min') return Math.min(...numbers);
    if (aggregation === 'max') return Math.max(...numbers);
    return numbers.reduce((sum, value) => sum + value, 0);
  };
  const labels = columnColumn ? sortedColumns : [valueHeader];
  const cells = { A1: { raw: columnColumn ? `${rowHeader} · ${columnHeader}` : rowHeader, style: { bold: true, fill: '#DDEFE5' } } };
  labels.forEach((label, index) => {
    const valueLabel = aggregationLabels[aggregation] || aggregationLabels.sum;
    cells[columnName(index + 2) + '1'] = {
      raw: columnColumn ? label : `${valueLabel} di ${valueHeader}`,
      style: { bold: true, fill: '#DDEFE5' }
    };
  });
  const totalColumn = columnName(labels.length + 2);
  if (columnColumn) cells[totalColumn + '1'] = { raw: 'Totale complessivo', style: { bold: true, fill: '#DDEFE5' } };
  const rowKeys = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'it', { numeric: true }));
  const valuesByColumn = new Map(labels.map((label) => [label, []]));
  const allValues = [];
  rowKeys.forEach((key, index) => {
    const row = index + 2;
    cells[`A${row}`] = { raw: key, style: {} };
    labels.forEach((columnKey, valueIndex) => {
      const sourceValues = groups.get(key).get(columnColumn ? columnKey : '(vuoto)') || [];
      cells[columnName(valueIndex + 2) + row] = { raw: aggregate(sourceValues), style: { format: 'number' } };
      valuesByColumn.get(columnKey).push(...sourceValues);
      allValues.push(...sourceValues);
    });
    if (columnColumn) {
      const rowValues = [...groups.get(key).values()].flat();
      cells[totalColumn + row] = { raw: aggregate(rowValues), style: { bold: true, format: 'number' } };
    }
  });
  const totalRow = rowKeys.length + 2;
  cells[`A${totalRow}`] = { raw: 'Totale complessivo', style: { bold: true, fill: '#E8F4ED' } };
  if (columnColumn) {
    labels.forEach((label, index) => {
      cells[columnName(index + 2) + totalRow] = { raw: aggregate(valuesByColumn.get(label)), style: { bold: true, fill: '#E8F4ED', format: 'number' } };
    });
    cells[totalColumn + totalRow] = { raw: aggregate(allValues), style: { bold: true, fill: '#E8F4ED', format: 'number' } };
  } else {
    cells[`B${totalRow}`] = { raw: aggregate(allValues), style: { bold: true, fill: '#E8F4ED', format: 'number' } };
  }
  let rows = 1, cols = 1;
  for (const address of Object.keys(cells)) {
    const match = /^([A-Z]+)(\d+)$/.exec(address);
    if (!match) continue;
    rows = Math.max(rows, Number(match[2]));
    let col = 0;
    for (const letter of match[1]) col = col * 26 + letter.charCodeAt(0) - 64;
    cols = Math.max(cols, col);
  }
  return { cells, rows, cols, hasData: groups.size > 0 };
}
