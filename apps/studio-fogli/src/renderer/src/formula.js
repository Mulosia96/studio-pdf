const ADDRESS = /^([A-Z]{1,3})(\d+)$/i;

export function columnIndex(letters) {
  return [...letters.toUpperCase()].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0);
}

export function columnName(index) {
  let value = index;
  let name = '';
  while (value > 0) {
    value--;
    name = String.fromCharCode(65 + value % 26) + name;
    value = Math.floor(value / 26);
  }
  return name;
}

export function parseAddress(address) {
  const match = ADDRESS.exec(String(address).replaceAll('$', '').trim());
  if (!match) return null;
  return { column: columnIndex(match[1]), row: Number(match[2]) };
}

export function normalizeAddress(address) {
  const point = parseAddress(address);
  return point ? columnName(point.column) + point.row : null;
}

function tokenize(source) {
  const tokens = [];
  let index = 0;
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|("(?:[^"]|"")*")|(\$?[A-Z]{1,3}\$?\d+)|([A-Z_][A-Z0-9_]*)|(<=|>=|<>|[+\-*/^&=<>():,;]))/iy;
  while (index < source.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) throw new Error('#VALUE!');
    index = pattern.lastIndex;
    if (match[1]) tokens.push({ type: 'number', value: Number(match[1]) });
    else if (match[2]) tokens.push({ type: 'string', value: match[2].slice(1, -1).replaceAll('""', '"') });
    else if (match[3]) tokens.push({ type: 'cell', value: match[3].replaceAll('$', '').toUpperCase() });
    else if (match[4]) tokens.push({ type: 'name', value: match[4].toUpperCase() });
    else tokens.push({ type: 'op', value: match[5] });
  }
  return tokens;
}

const flatten = (values) => values.flat(Infinity);

function numberValue(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value == null || value === '') return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

function compare(left, right, operator) {
  const a = typeof left === 'string' && typeof right === 'string' ? left.toLocaleLowerCase() : numberValue(left);
  const b = typeof left === 'string' && typeof right === 'string' ? right.toLocaleLowerCase() : numberValue(right);
  if (operator === '=') return a === b;
  if (operator === '<>') return a !== b;
  if (operator === '<') return a < b;
  if (operator === '>') return a > b;
  if (operator === '<=') return a <= b;
  return a >= b;
}

export function evaluateFormula(raw, sheet, stack = new Set()) {
  if (typeof raw !== 'string' || !raw.startsWith('=')) return raw;
  try {
    const tokens = tokenize(raw.slice(1));
    let cursor = 0;
    const peek = () => tokens[cursor];
    const eat = (value) => {
      if (peek()?.value === value) { cursor++; return true; }
      return false;
    };
    const expand = (start, end) => {
      const a = parseAddress(start), b = parseAddress(end);
      if (!a || !b) return '#REF!';
      const top = Math.min(a.row, b.row), bottom = Math.max(a.row, b.row);
      const left = Math.min(a.column, b.column), right = Math.max(a.column, b.column);
      if ((bottom - top + 1) * (right - left + 1) > 5000) return '#VALUE!';
      const cells = [];
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) cells.push(resolve(columnName(column) + row));
      }
      return cells;
    };
    const resolve = (address) => {
      if (stack.has(address)) return '#CYCLE!';
      const cell = sheet.cells?.[address];
      if (!cell) return 0;
      const value = cell.raw ?? '';
      if (!String(value).startsWith('=')) return value === '' ? 0 : value;
      const next = new Set(stack);
      next.add(address);
      return evaluateFormula(value, sheet, next);
    };
    const primary = () => {
      if (eat('(')) {
        const value = comparison();
        if (!eat(')')) throw new Error('#VALUE!');
        return value;
      }
      const token = peek();
      if (!token) throw new Error('#VALUE!');
      cursor++;
      if (token.type === 'number' || token.type === 'string') return token.value;
      if (token.type === 'cell') {
        if (eat(':')) {
          const end = peek();
          if (end?.type !== 'cell') throw new Error('#VALUE!');
          cursor++;
          return expand(token.value, end.value);
        }
        return resolve(token.value);
      }
      if (token.type === 'name') {
        if (token.value === 'TRUE') return true;
        if (token.value === 'FALSE') return false;
        if (!eat('(')) throw new Error('#NAME?');
        const args = [];
        if (!eat(')')) {
          do { args.push(comparison()); } while (eat(',') || eat(';'));
          if (!eat(')')) throw new Error('#VALUE!');
        }
        return callFunction(token.value, args);
      }
      throw new Error('#VALUE!');
    };
    const unary = () => {
      if (eat('+')) return numberValue(unary());
      if (eat('-')) return -numberValue(unary());
      return primary();
    };
    const power = () => {
      let value = unary();
      if (eat('^')) value = Math.pow(numberValue(value), numberValue(power()));
      return value;
    };
    const multiply = () => {
      let value = power();
      while (peek()?.value === '*' || peek()?.value === '/') {
        const operator = tokens[cursor++].value;
        const right = numberValue(power());
        const left = numberValue(value);
        value = operator === '/' && right === 0 ? '#DIV/0!' : operator === '*' ? left * right : left / right;
      }
      return value;
    };
    const add = () => {
      let value = multiply();
      while (peek()?.value === '+' || peek()?.value === '-') {
        const operator = tokens[cursor++].value;
        const right = numberValue(multiply()), left = numberValue(value);
        value = operator === '+' ? left + right : left - right;
      }
      return value;
    };
    const concat = () => {
      let value = add();
      while (eat('&')) value = String(value ?? '') + String(add() ?? '');
      return value;
    };
    const comparison = () => {
      let value = concat();
      while (['=', '<>', '<', '>', '<=', '>='].includes(peek()?.value)) {
        const operator = tokens[cursor++].value;
        value = compare(value, concat(), operator);
      }
      return value;
    };
    const result = comparison();
    if (cursor !== tokens.length) return '#VALUE!';
    if (typeof result === 'number' && !Number.isFinite(result)) return '#NUM!';
    return result;
  } catch (error) {
    return String(error.message || '#VALUE!');
  }
}

function callFunction(name, args) {
  const values = flatten(args);
  const error = values.find((value) => typeof value === 'string' && value.startsWith('#'));
  if (error) return error;
  const numbers = values.map(numberValue).filter(Number.isFinite);
  switch (name) {
    case 'SUM': return numbers.reduce((sum, value) => sum + value, 0);
    case 'AVERAGE': return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : '#DIV/0!';
    case 'COUNT': return values.filter((value) => value !== '' && Number.isFinite(numberValue(value))).length;
    case 'COUNTA': return values.filter((value) => value !== '' && value != null).length;
    case 'MIN': return numbers.length ? Math.min(...numbers) : 0;
    case 'MAX': return numbers.length ? Math.max(...numbers) : 0;
    case 'ABS': return Math.abs(numberValue(args[0]));
    case 'ROUND': {
      const scale = 10 ** Math.max(0, Math.min(10, numberValue(args[1] ?? 0)));
      return Math.round(numberValue(args[0]) * scale) / scale;
    }
    case 'IF': return args[0] ? args[1] ?? true : args[2] ?? false;
    case 'CONCAT': return values.join('');
    default: return '#NAME?';
  }
}

export function displayValue(cell, sheet) {
  if (!cell) return '';
  const value = String(cell.raw ?? '').startsWith('=') ? evaluateFormula(cell.raw, sheet) : cell.raw;
  if (typeof value === 'string' && value.startsWith('#')) return value;
  const number = Number(value);
  if (value !== '' && value != null && Number.isFinite(number)) {
    if (cell.style?.format === 'percent') return new Intl.NumberFormat('it-IT', { style: 'percent', maximumFractionDigits: 2 }).format(number);
    if (cell.style?.format === 'currency') return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(number);
    if (cell.style?.format === 'number') return new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(number);
  }
  return value == null ? '' : String(value);
}

