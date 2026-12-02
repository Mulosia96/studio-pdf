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

export const FUNCTION_NAMES_IT = Object.freeze({
  SUM: 'SOMMA', PRODUCT: 'PRODOTTO', AVERAGE: 'MEDIA', COUNT: 'CONTA.NUMERI', COUNTA: 'CONTA.VALORI', COUNTBLANK: 'CONTA.VUOTE',
  MIN: 'MIN', MAX: 'MAX', MEDIAN: 'MEDIANA', LARGE: 'GRANDE', SMALL: 'PICCOLO', SUMSQ: 'SOMMA.Q', AVERAGEA: 'MEDIA.VALORI',
  'STDEV.S': 'DEV.ST.C', 'STDEV.P': 'DEV.ST.P', 'VAR.S': 'VAR.C', 'VAR.P': 'VAR.P', 'RANK.EQ': 'RANGO.UG',
  'PERCENTILE.INC': 'INC.PERCENTILE', 'QUARTILE.INC': 'INC.QUARTILE', 'MODE.SNGL': 'MODA.SNGL',
  PMT: 'RATA', PV: 'VA', FV: 'VAL.FUT', NPER: 'NUM.RATE',
  COUNTIF: 'CONTA.SE', COUNTIFS: 'CONTA.PIÙ.SE',
  SUMIF: 'SOMMA.SE', SUMIFS: 'SOMMA.PIÙ.SE', AVERAGEIF: 'MEDIA.SE', AVERAGEIFS: 'MEDIA.PIÙ.SE', MAXIFS: 'MAX.PIÙ.SE', MINIFS: 'MIN.PIÙ.SE', SUMPRODUCT: 'MATR.SOMMA.PRODOTTO',
  IF: 'SE', IFERROR: 'SE.ERRORE', IFNA: 'SE.ND', AND: 'E', OR: 'O', NOT: 'NON', TRUE: 'VERO', FALSE: 'FALSO',
  ISERROR: 'VAL.ERRORE', ISERR: 'VAL.ERR', ISNA: 'VAL.NON.DISP', ISNUMBER: 'VAL.NUMERO', ISTEXT: 'VAL.TESTO', ISLOGICAL: 'VAL.LOGICO', ISNONTEXT: 'VAL.NON.TESTO', ISEVEN: 'VAL.PARI', ISODD: 'VAL.DISPARI', NA: 'NON.DISP',
  LOOKUP: 'CERCA', VLOOKUP: 'CERCA.VERT', HLOOKUP: 'CERCA.ORIZZ', XLOOKUP: 'CERCA.X', XMATCH: 'CONFRONTA.X', INDEX: 'INDICE', MATCH: 'CONFRONTA',
  LEN: 'LUNGHEZZA', LEFT: 'SINISTRA', RIGHT: 'DESTRA', MID: 'STRINGA.ESTRAI', LOWER: 'MINUSC', UPPER: 'MAIUSC', PROPER: 'MAIUSC.INIZ',
  TRIM: 'ANNULLA.SPAZI', CONCAT: 'CONCAT', CONCATENATE: 'CONCATENA', TEXTJOIN: 'TESTO.UNISCI', SUBSTITUTE: 'SOSTITUISCI', REPLACE: 'RIMPIAZZA', FIND: 'TROVA', SEARCH: 'RICERCA', EXACT: 'IDENTICO', VALUE: 'VALORE',
  ABS: 'ASS', ROUND: 'ARROTONDA', ROUNDUP: 'ARROTONDA.PER.ECC', ROUNDDOWN: 'ARROTONDA.PER.DIF', TRUNC: 'TRONCA', MOD: 'RESTO', INT: 'INT', SIGN: 'SEGNO',
  CEILING: 'ARROTONDA.ECCESSO', FLOOR: 'ARROTONDA.DIFETTO', SQRT: 'RADQ', POWER: 'POTENZA', EXP: 'EXP', LOG: 'LOG', LN: 'LN', LOG10: 'LOG10', PI: 'PI.GRECO',
  SIN: 'SEN', COS: 'COS', TAN: 'TAN', ASIN: 'ARCSEN', ACOS: 'ARCCOS', ATAN: 'ARCTAN', ATAN2: 'ARCTAN.2', RADIANS: 'RADIANTI', DEGREES: 'GRADI', GCD: 'MCD', LCM: 'MCM',
  TODAY: 'OGGI', NOW: 'ADESSO', DATE: 'DATA', YEAR: 'ANNO', MONTH: 'MESE', DAY: 'GIORNO', WEEKDAY: 'GIORNO.SETTIMANA', EOMONTH: 'FINE.MESE', TIME: 'ORARIO', TIMEVALUE: 'ORARIO.VALORE'
});

const FUNCTION_ALIASES = Object.freeze(Object.fromEntries(Object.entries(FUNCTION_NAMES_IT).flatMap(([english, italian]) => [[english, english], [italian, english]])));

export function canonicalFunctionName(name) {
  const normalized = String(name).toLocaleUpperCase('it-IT');
  return FUNCTION_ALIASES[normalized] || normalized;
}

function tokenize(source) {
  const tokens = [];
  let index = 0;
  const pattern = /\s*(?:(\d+(?:[.,]\d*)?|[.,]\d+)|("(?:[^"]|"")*")|(\$?[A-Z]{1,3}\$?\d+)|([\p{L}_][\p{L}\p{N}_.]*)|(<=|>=|<>|[+\-*/^&=<>():,;]))/iuy;
  while (index < source.length) {
    pattern.lastIndex = index;
    const match = pattern.exec(source);
    if (!match) throw new Error('#VALUE!');
    index = pattern.lastIndex;
    if (match[1]) tokens.push({ type: 'number', value: Number(match[1].replace(',', '.')) });
    else if (match[2]) tokens.push({ type: 'string', value: match[2].slice(1, -1).replaceAll('""', '"') });
    else if (match[3]) tokens.push({ type: 'cell', value: match[3].replaceAll('$', '').toUpperCase() });
    else if (match[4]) tokens.push({ type: 'name', value: match[4].toUpperCase() });
    else tokens.push({ type: 'op', value: match[5] });
  }
  return tokens;
}

const isRange = (value) => Boolean(value && typeof value === 'object' && value.__studioRange);
const FORMULA_EMPTY_TEXT = Object.freeze({ toString: () => '' });
const isFormulaEmptyText = (value) => value === FORMULA_EMPTY_TEXT;
const formulaTruthy = (value) => !isFormulaEmptyText(value) && Boolean(value);
const flatten = (values) => values.flat(Infinity).flatMap((value) => isRange(value) ? flatten(value.values) : [value]);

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
    let functionArgumentDepth = 0;
    const peek = () => tokens[cursor];
    const eat = (value) => {
      if (peek()?.type === 'op' && peek()?.value === value) { cursor++; return true; }
      return false;
    };
    const eatSeparator = () => eat(',') || eat(';');
    const atArgumentEnd = () => peek()?.type === 'op' && [',', ';', ')'].includes(peek()?.value);
    const skipArgument = () => {
      let depth = 0;
      while (cursor < tokens.length) {
        const token = peek();
        const value = token?.value;
        if (token?.type === 'op' && depth === 0 && [',', ';', ')'].includes(value)) return;
        if (token?.type === 'op' && value === '(') depth++;
        else if (token?.type === 'op' && value === ')') depth--;
        cursor++;
      }
    };
    const parseIf = () => {
      if (eat(')')) return '#VALUE!';
      const condition = atArgumentEnd() ? null : comparison();
      if (!eatSeparator()) return '#VALUE!';
      const conditionError = typeof condition === 'string' && condition.startsWith('#');
      if (conditionError) {
        skipArgument();
        if (eatSeparator()) skipArgument();
        if (!eat(')')) return '#VALUE!';
        return condition;
      }
      if (formulaTruthy(condition)) {
        const whenTrue = atArgumentEnd() ? null : comparison();
        if (eatSeparator()) {
          skipArgument();
          if (!eat(')')) return '#VALUE!';
        } else if (!eat(')')) return '#VALUE!';
        return whenTrue ?? true;
      }
      skipArgument();
      if (eatSeparator()) {
        const whenFalse = atArgumentEnd() ? null : comparison();
        if (!eat(')')) return '#VALUE!';
        return whenFalse ?? false;
      }
      if (!eat(')')) return '#VALUE!';
      return false;
    };
    const parseIfError = (functionName) => {
      if (eat(')')) return '#VALUE!';
      const value = atArgumentEnd() ? null : comparison();
      if (!eatSeparator()) return '#VALUE!';
      const shouldCatch = typeof value === 'string' && value.startsWith('#')
        && (functionName === 'IFERROR' || value === '#N/A');
      if (shouldCatch) {
        const fallback = atArgumentEnd() ? null : comparison();
        if (!eat(')')) return '#VALUE!';
        return fallback ?? '';
      }
      skipArgument();
      if (!eat(')')) return '#VALUE!';
      return value ?? '';
    };
    const expand = (start, end) => {
      const a = parseAddress(start), b = parseAddress(end);
      if (!a || !b) return '#REF!';
      const top = Math.min(a.row, b.row), bottom = Math.max(a.row, b.row);
      const left = Math.min(a.column, b.column), right = Math.max(a.column, b.column);
      if ((bottom - top + 1) * (right - left + 1) > 5000) return '#VALUE!';
      const values = [];
      for (let row = top; row <= bottom; row++) {
        const current = [];
        for (let column = left; column <= right; column++) current.push(resolve(columnName(column) + row, true));
        values.push(current);
      }
      return { __studioRange: true, values, rows: bottom - top + 1, cols: right - left + 1 };
    };
    const resolve = (address, preserveBlank = false) => {
      if (stack.has(address)) return '#CYCLE!';
      const cell = sheet.cells?.[address];
      if (!cell) return preserveBlank ? '' : 0;
      const value = cell.raw ?? '';
      if (!String(value).startsWith('=')) return value === '' ? (preserveBlank ? '' : 0) : value;
      const next = new Set(stack);
      next.add(address);
      const result = evaluateFormula(value, sheet, next);
      return preserveBlank && result === '' ? FORMULA_EMPTY_TEXT : result;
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
      if (token.type === 'number') return token.value;
      if (token.type === 'string') return token.value === '' && functionArgumentDepth > 0 ? FORMULA_EMPTY_TEXT : token.value;
      if (token.type === 'cell') {
        if (eat(':')) {
          const end = peek();
          if (end?.type !== 'cell') throw new Error('#VALUE!');
          cursor++;
          return expand(token.value, end.value);
        }
        return resolve(token.value, functionArgumentDepth > 0);
      }
      if (token.type === 'name') {
        if (['TRUE', 'FALSE', 'VERO', 'FALSO'].includes(token.value)) {
          if (eat('(')) eat(')');
          return token.value === 'TRUE' || token.value === 'VERO';
        }
        if (!eat('(')) throw new Error('#NAME?');
        const functionName = canonicalFunctionName(token.value);
        functionArgumentDepth += 1;
        try {
          if (functionName === 'IF') return parseIf();
          if (functionName === 'IFERROR' || functionName === 'IFNA') return parseIfError(functionName);
          const args = [];
          if (!eat(')')) {
            while (true) {
              if (peek()?.type === 'op' && [',', ';'].includes(peek()?.value)) args.push(null);
              else args.push(comparison());
              if (eat(')')) break;
              if (!eat(',') && !eat(';')) throw new Error('#VALUE!');
              if (eat(')')) { args.push(null); break; }
            }
          }
          return callFunction(token.value, args);
        } finally {
          functionArgumentDepth -= 1;
        }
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
      while (peek()?.type === 'op' && (peek()?.value === '*' || peek()?.value === '/')) {
        const operator = tokens[cursor++].value;
        const right = numberValue(power());
        const left = numberValue(value);
        value = operator === '/' && right === 0 ? '#DIV/0!' : operator === '*' ? left * right : left / right;
      }
      return value;
    };
    const add = () => {
      let value = multiply();
      while (peek()?.type === 'op' && (peek()?.value === '+' || peek()?.value === '-')) {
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
      while (peek()?.type === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek()?.value)) {
        const operator = tokens[cursor++].value;
        value = compare(value, concat(), operator);
      }
      return value;
    };
    const result = comparison();
    if (cursor !== tokens.length) return '#VALUE!';
    if (isFormulaEmptyText(result)) return '';
    if (typeof result === 'number' && !Number.isFinite(result)) return '#NUM!';
    return result;
  } catch (error) {
    return String(error.message || '#VALUE!');
  }
}

function callFunction(name, args) {
  name = canonicalFunctionName(name);
  const values = flatten(args);
  const error = values.find((value) => typeof value === 'string' && value.startsWith('#'));
  const errorAwareFunctions = new Set(['IFERROR', 'IFNA', 'ISERROR', 'ISERR', 'ISNA', 'ISNUMBER', 'ISTEXT', 'ISLOGICAL', 'ISNONTEXT', 'COUNT', 'COUNTA', 'COUNTBLANK']);
  if (error && !errorAwareFunctions.has(name)) return error;
  const numbers = values.filter((value) => value !== '' && value != null && !isFormulaEmptyText(value)).map(numberValue).filter(Number.isFinite);
  const range = args[0];
  const matrix = isRange(range) ? range.values : Array.isArray(range)
    ? (Array.isArray(range[0]) ? range : [range])
    : null;
  const criterionMatches = (value, criterion) => {
    const expression = String(criterion ?? '');
    const match = /^(>=|<=|<>|>|<|=)(.*)$/.exec(expression);
    if (!match) {
      if (/[*?~]/.test(expression)) return wildcardMatch(value, expression);
      return String(value ?? '').toLocaleLowerCase() === expression.toLocaleLowerCase();
    }
    const right = numberValue(match[2]);
    const left = numberValue(value);
    if (!Number.isFinite(left) || !Number.isFinite(right)) return ({ '=': String(value) === match[2], '<>': String(value) !== match[2] })[match[1]] || false;
    return ({ '>': left > right, '<': left < right, '>=': left >= right, '<=': left <= right, '=': left === right, '<>': left !== right })[match[1]];
  };
  const lookupValues = (value) => flatten([value]);
  const lookupCompare = (left, right) => {
    if (typeof left === 'string' && typeof right === 'string') {
      const a = left.toLocaleLowerCase('it-IT'), b = right.toLocaleLowerCase('it-IT');
      return a < b ? -1 : a > b ? 1 : 0;
    }
    const a = numberValue(left), b = numberValue(right);
    if (Number.isFinite(a) && Number.isFinite(b)) return a < b ? -1 : a > b ? 1 : 0;
    const textA = String(left ?? '').toLocaleLowerCase('it-IT'), textB = String(right ?? '').toLocaleLowerCase('it-IT');
    return textA < textB ? -1 : textA > textB ? 1 : 0;
  };
  const wildcardMatch = (value, pattern) => {
    let source = '';
    const text = String(pattern ?? '');
    for (let index = 0; index < text.length; index++) {
      const character = text[index];
      if (character === '~' && index + 1 < text.length) {
        source += text[++index].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      } else if (character === '*') source += '.*';
      else if (character === '?') source += '.';
      else source += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${source}$`, 'iu').test(String(value ?? ''));
  };
  const findLookupIndex = (needle, haystack, matchMode = 0, searchMode = 1) => {
    if (![0, -1, 1, 2].includes(matchMode) || ![1, -1, 2, -2].includes(searchMode)) return '#VALUE!';
    const indexes = Array.from({ length: haystack.length }, (_value, index) => index);
    if (searchMode < 0) indexes.reverse();
    if (matchMode === 0 || matchMode === 2) {
      return indexes.find((index) => matchMode === 2 ? wildcardMatch(haystack[index], needle) : lookupCompare(haystack[index], needle) === 0) ?? -1;
    }
    let bestIndex = -1;
    for (const index of indexes) {
      const order = lookupCompare(haystack[index], needle);
      if (matchMode === -1 && order < 0 && (bestIndex < 0 || lookupCompare(haystack[index], haystack[bestIndex]) > 0)) bestIndex = index;
      if (matchMode === 1 && order > 0 && (bestIndex < 0 || lookupCompare(haystack[index], haystack[bestIndex]) < 0)) bestIndex = index;
    }
    return bestIndex;
  };
  const statisticValues = (value) => flatten([value]).map(numberValue).filter(Number.isFinite);
  const percentileInclusive = (source, percentile) => {
    const sorted = [...source].sort((a, b) => a - b);
    if (!sorted.length || !Number.isFinite(percentile) || percentile < 0 || percentile > 1) return '#NUM!';
    const position = (sorted.length - 1) * percentile;
    const lower = Math.floor(position), upper = Math.ceil(position);
    return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
  };
  const annuity = () => {
    const rate = numeric(0, NaN), periods = numeric(1, NaN), type = numeric(4, 0);
    if (!Number.isFinite(rate) || !Number.isFinite(periods) || periods <= 0 || rate <= -1 || ![0, 1].includes(type)) return null;
    return { rate, periods, type, growth: (1 + rate) ** periods, paymentFactor: 1 + rate * type };
  };
  const dateSerial = (date) => (date.getTime() - Date.UTC(1899, 11, 30)) / 86400000;
  const numeric = (index, fallback = 0) => numberValue(args[index] ?? fallback);
  const roundAtDigits = (rawValue, rawDigits, mode) => {
    const value = numberValue(rawValue), digitsValue = numberValue(rawDigits ?? 0);
    if (!Number.isFinite(value) || !Number.isFinite(digitsValue)) return '#NUM!';
    const digits = Math.trunc(digitsValue);
    if (digits > 308 || digits < -308) return '#NUM!';
    const scale = 10 ** digits;
    const scaled = Math.abs(value) * Math.abs(scale);
    if (!Number.isFinite(scale) || scale === 0 || !Number.isFinite(scaled)) return '#NUM!';
    const tolerance = Number.EPSILON * Math.max(1, scaled) * 2;
    const rounded = mode === 'nearest'
      ? Math.floor(scaled + 0.5 + tolerance)
      : mode === 'up'
        ? Math.ceil(scaled - tolerance)
        : Math.floor(scaled + tolerance);
    const result = Math.sign(value) * (rounded / Math.abs(scale));
    return Number.isFinite(result) ? result : '#NUM!';
  };
  switch (name) {
    case 'SUM': return numbers.reduce((sum, value) => sum + value, 0);
    case 'AVERAGE': return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : '#DIV/0!';
    case 'COUNT': return values.filter((value) => value !== '' && !isFormulaEmptyText(value) && Number.isFinite(numberValue(value))).length;
    case 'COUNTA': return values.filter((value) => value !== '' && value != null).length;
    case 'COUNTBLANK': return flatten([args[0]]).filter((value) => value === '' || value == null || isFormulaEmptyText(value)).length;
    case 'AVERAGEA': {
      const entries = flatten(args);
      if (!entries.length) return '#DIV/0!';
      const total = entries.reduce((sum, value) => sum + (typeof value === 'boolean' ? Number(value) : numberValue(value) || 0), 0);
      return total / entries.length;
    }
    case 'MIN': return numbers.length ? Math.min(...numbers) : 0;
    case 'MAX': return numbers.length ? Math.max(...numbers) : 0;
    case 'MEDIAN': { const sorted = numbers.sort((a, b) => a - b); const middle = Math.floor(sorted.length / 2); return sorted.length ? (sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2) : '#NUM!'; }
    case 'LARGE': { const sorted = [...numbers].sort((a, b) => b - a); return sorted[numeric(1, 1) - 1] ?? '#NUM!'; }
    case 'SMALL': { const sorted = [...numbers].sort((a, b) => a - b); return sorted[numeric(1, 1) - 1] ?? '#NUM!'; }
    case 'SUMSQ': return numbers.reduce((sum, value) => sum + value * value, 0);
    case 'STDEV.S': case 'STDEV.P': case 'VAR.S': case 'VAR.P': {
      const source = statisticValues(args[0]);
      const sample = name.endsWith('.S');
      if (source.length < (sample ? 2 : 1)) return '#DIV/0!';
      const average = source.reduce((sum, value) => sum + value, 0) / source.length;
      const variance = source.reduce((sum, value) => sum + (value - average) ** 2, 0) / (source.length - (sample ? 1 : 0));
      return name.startsWith('STDEV') ? Math.sqrt(variance) : variance;
    }
    case 'RANK.EQ': {
      const target = numberValue(args[0]), source = statisticValues(args[1]);
      if (!Number.isFinite(target) || !source.length) return '#N/A';
      const ascending = numberValue(args[2] ?? 0) !== 0;
      return 1 + source.filter((value) => ascending ? value < target : value > target).length;
    }
    case 'PERCENTILE.INC': return percentileInclusive(statisticValues(args[0]), numeric(1, NaN));
    case 'QUARTILE.INC': {
      const quartile = numeric(1, NaN);
      return Number.isInteger(quartile) && quartile >= 0 && quartile <= 4
        ? percentileInclusive(statisticValues(args[0]), quartile / 4)
        : '#NUM!';
    }
    case 'MODE.SNGL': {
      const counts = new Map();
      let mode = null, maxCount = 1;
      for (const value of statisticValues(args[0])) {
        const count = (counts.get(value) || 0) + 1;
        counts.set(value, count);
        if (count > maxCount) { mode = value; maxCount = count; }
      }
      return mode ?? '#N/A';
    }
    case 'PMT': {
      const terms = annuity(), present = numeric(2, NaN), future = numeric(3, 0);
      if (!terms || !Number.isFinite(present) || !Number.isFinite(future)) return '#NUM!';
      if (terms.rate === 0) return -(present + future) / terms.periods;
      const denominator = terms.paymentFactor * (terms.growth - 1);
      return denominator === 0 ? '#NUM!' : -(present * terms.growth + future) * terms.rate / denominator;
    }
    case 'PV': {
      const terms = annuity(), payment = numeric(2, NaN), future = numeric(3, 0);
      if (!terms || !Number.isFinite(payment) || !Number.isFinite(future)) return '#NUM!';
      if (terms.rate === 0) return -(payment * terms.periods + future);
      return -(payment * terms.paymentFactor * (terms.growth - 1) / terms.rate + future) / terms.growth;
    }
    case 'FV': {
      const terms = annuity(), payment = numeric(2, NaN), present = numeric(3, 0);
      if (!terms || !Number.isFinite(payment) || !Number.isFinite(present)) return '#NUM!';
      if (terms.rate === 0) return -(present + payment * terms.periods);
      return -(present * terms.growth + payment * terms.paymentFactor * (terms.growth - 1) / terms.rate);
    }
    case 'NPER': {
      const rate = numeric(0, NaN), payment = numeric(1, NaN), present = numeric(2, NaN), future = numeric(3, 0), type = numeric(4, 0);
      if (![rate, payment, present, future].every(Number.isFinite) || rate <= -1 || ![0, 1].includes(type)) return '#NUM!';
      if (rate === 0) return payment === 0 ? '#NUM!' : -(present + future) / payment;
      const paymentFactor = 1 + rate * type;
      const numerator = payment * paymentFactor - future * rate;
      const denominator = present * rate + payment * paymentFactor;
      const ratio = numerator / denominator;
      return Number.isFinite(ratio) && ratio > 0 ? Math.log(ratio) / Math.log(1 + rate) : '#NUM!';
    }
    case 'AVERAGEIF': { const criteria = flatten([args[0]]), matched = criteria.map((value, index) => criterionMatches(value, args[1]) ? numberValue(flatten([args[2] ?? args[0]])[index]) : NaN).filter(Number.isFinite); return matched.length ? matched.reduce((sum, value) => sum + value, 0) / matched.length : '#DIV/0!'; }
    case 'SUMIFS': case 'COUNTIFS': case 'AVERAGEIFS': {
      const hasTarget = name !== 'COUNTIFS';
      const target = hasTarget ? args[0] : null;
      const criteriaStart = hasTarget ? 1 : 0;
      if (args.length < criteriaStart + 2 || (args.length - criteriaStart) % 2 !== 0) return '#VALUE!';
      const ranges = [];
      for (let index = criteriaStart; index + 1 < args.length; index += 2) {
        ranges.push({ source: args[index], values: flatten([args[index]]), criterion: args[index + 1] });
      }
      if (!ranges.length) return '#VALUE!';
      const shape = (value) => isRange(value) ? `${value.rows}x${value.cols}` : '1x1';
      const expectedShape = hasTarget ? shape(target) : shape(ranges[0].source);
      if (ranges.some((range) => shape(range.source) !== expectedShape)) return '#VALUE!';
      const values = hasTarget ? flatten([target]) : [];
      if (hasTarget && values.length !== ranges[0].values.length) return '#VALUE!';
      const length = hasTarget ? values.length : ranges[0].values.length;
      const matches = Array.from({ length }, (_, index) => ranges.every((range) => criterionMatches(range.values[index], range.criterion)) ? index : -1).filter((index) => index >= 0);
      if (name === 'COUNTIFS') return matches.length;
      const numericMatches = matches.map((index) => numberValue(values[index])).filter(Number.isFinite);
      if (name === 'AVERAGEIFS') return numericMatches.length ? numericMatches.reduce((sum, value) => sum + value, 0) / numericMatches.length : '#DIV/0!';
      return numericMatches.reduce((sum, value) => sum + value, 0);
    }
    case 'MAXIFS': case 'MINIFS': {
      if (args.length < 3 || (args.length - 1) % 2 !== 0) return '#VALUE!';
      const targetRange = args[0], target = flatten([targetRange]), ranges = [];
      for (let index = 1; index + 1 < args.length; index += 2) ranges.push({ source: args[index], values: flatten([args[index]]), criterion: args[index + 1] });
      const shape = (value) => isRange(value) ? `${value.rows}x${value.cols}` : '1x1';
      if (ranges.some((range) => shape(range.source) !== shape(targetRange))) return '#VALUE!';
      const matched = target.filter((_value, index) => ranges.every((range) => criterionMatches(range.values[index], range.criterion))).map(numberValue).filter(Number.isFinite);
      return matched.length ? (name === 'MAXIFS' ? Math.max(...matched) : Math.min(...matched)) : 0;
    }
    case 'ABS': return Math.abs(numberValue(args[0]));
    case 'ROUND': return roundAtDigits(args[0], args[1], 'nearest');
    case 'ROUNDUP': return roundAtDigits(args[0], args[1], 'up');
    case 'ROUNDDOWN': return roundAtDigits(args[0], args[1], 'down');
    case 'PRODUCT': return numbers.reduce((product, value) => product * value, 1);
    case 'MOD': return numeric(1) === 0 ? '#DIV/0!' : numeric(0) % numeric(1);
    case 'INT': return Math.floor(numeric(0));
    case 'TRUNC': return roundAtDigits(args[0], args[1], 'truncate');
    case 'SIGN': return Math.sign(numeric(0));
    case 'CEILING': return numeric(1) === 0 ? 0 : Math.ceil(numeric(0) / numeric(1)) * numeric(1);
    case 'FLOOR': return numeric(1) === 0 ? 0 : Math.floor(numeric(0) / numeric(1)) * numeric(1);
    case 'GCD': return numbers.reduce((a, b) => { let x = Math.abs(a), y = Math.abs(b); while (y) [x, y] = [y, x % y]; return x; }, 0);
    case 'LCM': return numbers.reduce((a, b) => { if (!a || !b) return 0; let x = Math.abs(a), y = Math.abs(b); while (y) [x, y] = [y, x % y]; return Math.abs(a * b) / x; }, 1);
    case 'SQRT': return numeric(0) < 0 ? '#NUM!' : Math.sqrt(numeric(0));
    case 'POWER': return numeric(0) ** numeric(1);
    case 'EXP': return Math.exp(numeric(0));
    case 'LOG': return Math.log(numeric(0)) / Math.log(numeric(1, 10));
    case 'LN': return numeric(0) <= 0 ? '#NUM!' : Math.log(numeric(0));
    case 'LOG10': return numeric(0) <= 0 ? '#NUM!' : Math.log10(numeric(0));
    case 'SIN': return Math.sin(numeric(0));
    case 'COS': return Math.cos(numeric(0));
    case 'TAN': return Math.tan(numeric(0));
    case 'ASIN': return Math.asin(numeric(0));
    case 'ACOS': return Math.acos(numeric(0));
    case 'ATAN': return Math.atan(numeric(0));
    case 'ATAN2': return Math.atan2(numeric(0), numeric(1));
    case 'RADIANS': return numeric(0) * Math.PI / 180;
    case 'DEGREES': return numeric(0) * 180 / Math.PI;
    case 'SUMPRODUCT': {
      if (!args.length || args.length > 255) return '#VALUE!';
      const shapeOf = (value) => {
        if (isRange(value)) return [value.rows, value.cols];
        if (!Array.isArray(value)) return [1, 1];
        const nested = Array.isArray(value[0]);
        const rows = nested ? value.length : 1;
        const cols = nested ? (value[0]?.length || 0) : value.length;
        if (nested && value.some((row) => !Array.isArray(row) || row.length !== cols)) return null;
        return [rows, cols];
      };
      const shapes = args.map(shapeOf);
      if (shapes.some((shape) => !shape || !Number.isInteger(shape[0]) || !Number.isInteger(shape[1]) || shape[0] < 1 || shape[1] < 1)) return '#VALUE!';
      if (shapes.some(([rows, cols]) => rows !== shapes[0][0] || cols !== shapes[0][1])) return '#VALUE!';
      const arrays = args.map((arg) => flatten([arg]));
      const length = shapes[0][0] * shapes[0][1];
      if (arrays.some((array) => array.length !== length)) return '#VALUE!';
      return Array.from({ length }, (_value, index) => arrays.reduce((product, array) => {
        const numericValue = numberValue(array[index]);
        return product * (Number.isFinite(numericValue) ? numericValue : 0);
      }, 1)).reduce((sum, value) => sum + value, 0);
    }
    case 'PI': return Math.PI;
    case 'AND': return args.every(formulaTruthy);
    case 'OR': return args.some(formulaTruthy);
    case 'NOT': return !formulaTruthy(args[0]);
    case 'IFERROR': return typeof args[0] === 'string' && args[0].startsWith('#') ? args[1] ?? '' : args[0];
    case 'IFNA': return args[0] === '#N/A' ? args[1] ?? '' : args[0];
    case 'ISERROR': return typeof args[0] === 'string' && args[0].startsWith('#');
    case 'ISERR': return typeof args[0] === 'string' && args[0].startsWith('#') && args[0] !== '#N/A';
    case 'ISNA': return args[0] === '#N/A';
    case 'ISNUMBER': return typeof args[0] === 'number' && Number.isFinite(args[0]);
    case 'ISTEXT': return isFormulaEmptyText(args[0]) || typeof args[0] === 'string' && !args[0].startsWith('#');
    case 'ISLOGICAL': return typeof args[0] === 'boolean';
    case 'ISNONTEXT': return !(isFormulaEmptyText(args[0]) || typeof args[0] === 'string' && !args[0].startsWith('#'));
    case 'ISEVEN': case 'ISODD': {
      const value = numberValue(args[0]);
      if (!Number.isFinite(value)) return '#VALUE!';
      const integer = Math.trunc(value);
      return name === 'ISEVEN' ? integer % 2 === 0 : Math.abs(integer % 2) === 1;
    }
    case 'NA': return '#N/A';
    case 'COUNTIF': return flatten([args[0]]).filter((value) => criterionMatches(value, args[1])).length;
    case 'SUMIF': return flatten([args[0]]).reduce((sum, value, index) => criterionMatches(value, args[1]) ? sum + numberValue(flatten([args[2] ?? args[0]])[index]) : sum, 0);
    case 'VLOOKUP': {
      const table = isRange(args[1]) ? args[1].values : Array.isArray(args[1]) ? args[1] : null;
      const column = numeric(2, NaN);
      if (!table?.length || !Number.isInteger(column) || column < 1) return '#VALUE!';
      if (column > Math.max(...table.map((row) => row.length))) return '#REF!';
      const approximate = args[3] == null || !(args[3] === false || args[3] === 0);
      let rowIndex = -1;
      for (let index = 0; index < table.length; index += 1) {
        const order = lookupCompare(table[index]?.[0], args[0]);
        const matches = typeof args[0] === 'string' && /[*?~]/.test(args[0])
          ? wildcardMatch(table[index]?.[0], args[0])
          : order === 0;
        if (matches) { rowIndex = index; break; }
        if (approximate && order < 0 && (rowIndex < 0 || lookupCompare(table[index]?.[0], table[rowIndex]?.[0]) > 0)) rowIndex = index;
      }
      return rowIndex < 0 ? '#N/A' : table[rowIndex]?.[column - 1] ?? '#N/A';
    }
    case 'HLOOKUP': {
      const table = isRange(args[1]) ? args[1].values : Array.isArray(args[1]) ? args[1] : null;
      const row = numeric(2, NaN);
      if (!table?.length || !Number.isInteger(row) || row < 1) return '#VALUE!';
      if (row > table.length) return '#REF!';
      const header = table[0] || [];
      const approximate = args[3] == null || !(args[3] === false || args[3] === 0);
      let column = -1;
      for (let index = 0; index < header.length; index += 1) {
        const order = lookupCompare(header[index], args[0]);
        const matches = typeof args[0] === 'string' && /[*?~]/.test(args[0])
          ? wildcardMatch(header[index], args[0])
          : order === 0;
        if (matches) { column = index; break; }
        if (approximate && order < 0 && (column < 0 || lookupCompare(header[index], header[column]) > 0)) column = index;
      }
      return column < 0 ? '#N/A' : table[row - 1]?.[column] ?? '#N/A';
    }
    case 'XLOOKUP': {
      const lookup = lookupValues(args[1]), returned = lookupValues(args[2]);
      if (!lookup.length || lookup.length !== returned.length) return '#VALUE!';
      const index = findLookupIndex(args[0], lookup, numberValue(args[4] ?? 0), numberValue(args[5] ?? 1));
      if (index === '#VALUE!') return index;
      return index < 0 ? (args.length >= 4 ? args[3] ?? '' : '#N/A') : returned[index];
    }
    case 'XMATCH': {
      const lookup = lookupValues(args[1]);
      if (!lookup.length) return '#N/A';
      const index = findLookupIndex(args[0], lookup, numberValue(args[2] ?? 0), numberValue(args[3] ?? 1));
      return index === '#VALUE!' ? index : index < 0 ? '#N/A' : index + 1;
    }
    case 'INDEX': {
      if (!matrix) return '#VALUE!';
      const row = numeric(1, 1), column = numeric(2, 1);
      // Zero selects an entire row or column in Excel; this scalar evaluator
      // cannot spill arrays, so it reports an error instead of returning a false scalar.
      if (!Number.isInteger(row) || !Number.isInteger(column) || row < 1 || column < 1) return '#VALUE!';
      if (row > matrix.length || column > (matrix[row - 1]?.length || 0)) return '#REF!';
      return matrix[row - 1][column - 1] ?? 0;
    }
    case 'MATCH': {
      const lookup = lookupValues(args[1]);
      if (!lookup.length) return '#N/A';
      const matchType = numeric(2, 1);
      if (![0, 1, -1].includes(matchType)) return '#VALUE!';
      let index = -1;
      if (matchType === 0) {
        index = lookup.findIndex((value) => typeof args[0] === 'string' && /[*?~]/.test(args[0])
          ? wildcardMatch(value, args[0])
          : lookupCompare(value, args[0]) === 0);
      } else {
        for (let current = 0; current < lookup.length; current += 1) {
          const order = lookupCompare(lookup[current], args[0]);
          const qualifies = matchType === 1 ? order <= 0 : order >= 0;
          if (!qualifies) continue;
          if (index < 0 || (matchType === 1
            ? lookupCompare(lookup[current], lookup[index]) > 0
            : lookupCompare(lookup[current], lookup[index]) < 0)) index = current;
        }
      }
      return index < 0 ? '#N/A' : index + 1;
    }
    case 'LOOKUP': {
      const sourceRange = args[1];
      const resultRange = args[2];
      if (isRange(sourceRange) && sourceRange.rows > 1 && sourceRange.cols > 1) return '#VALUE!';
      if (isRange(resultRange) && resultRange.rows > 1 && resultRange.cols > 1) return '#VALUE!';
      const lookup = lookupValues(sourceRange);
      const result = resultRange == null ? lookup : lookupValues(resultRange);
      if (!lookup.length || result.length !== lookup.length) return '#N/A';
      let index = -1;
      for (let current = 0; current < lookup.length; current += 1) {
        if (lookupCompare(lookup[current], args[0]) <= 0) index = current;
      }
      return index < 0 ? '#N/A' : result[index] ?? '#N/A';
    }
    case 'LEN': return Array.from(String(args[0] ?? '')).length;
    case 'LEFT': {
      const count = numeric(1, 1);
      if (!Number.isFinite(count) || count < 0) return '#VALUE!';
      return Array.from(String(args[0] ?? '')).slice(0, Math.trunc(count)).join('');
    }
    case 'RIGHT': {
      const count = numeric(1, 1);
      if (!Number.isFinite(count) || count < 0) return '#VALUE!';
      const text = Array.from(String(args[0] ?? ''));
      const length = Math.trunc(count);
      return text.slice(length === 0 ? text.length : -length).join('');
    }
    case 'MID': {
      const text = Array.from(String(args[0] ?? ''));
      const start = numeric(1, NaN), count = numeric(2, NaN);
      if (!Number.isFinite(start) || !Number.isFinite(count) || start < 1 || count < 0) return '#VALUE!';
      return text.slice(Math.trunc(start) - 1, Math.trunc(start) - 1 + Math.trunc(count)).join('');
    }
    case 'LOWER': return String(args[0] ?? '').toLocaleLowerCase();
    case 'UPPER': return String(args[0] ?? '').toLocaleUpperCase();
    case 'PROPER': return String(args[0] ?? '').toLocaleLowerCase().replace(/(^|\s)(\p{L})/gu, (_all, space, letter) => space + letter.toLocaleUpperCase());
    case 'TRIM': return String(args[0] ?? '').replace(/ +/g, ' ').replace(/^ | $/g, '');
    case 'SUBSTITUTE': {
      const text = String(args[0] ?? ''), oldText = String(args[1] ?? ''), newText = String(args[2] ?? '');
      if (!oldText) return text;
      if (args[3] == null) return text.split(oldText).join(newText);
      const occurrence = numeric(3, NaN);
      if (!Number.isFinite(occurrence) || occurrence < 1) return '#VALUE!';
      const targetOccurrence = Math.trunc(occurrence);
      if (targetOccurrence < 1) return '#VALUE!';
      let from = 0;
      for (let current = 1; current <= targetOccurrence; current++) {
        const index = text.indexOf(oldText, from);
        if (index < 0) return text;
        if (current === targetOccurrence) return text.slice(0, index) + newText + text.slice(index + oldText.length);
        from = index + oldText.length;
      }
      return text;
    }
    case 'REPLACE': {
      const text = Array.from(String(args[0] ?? ''));
      const start = numeric(1, NaN), count = numeric(2, NaN);
      if (!Number.isFinite(start) || !Number.isFinite(count) || start < 1 || count < 0) return '#VALUE!';
      const position = Math.trunc(start) - 1;
      return text.slice(0, position).join('') + Array.from(String(args[3] ?? '')).join('') + text.slice(position + Math.trunc(count)).join('');
    }
    case 'FIND': case 'SEARCH': {
      const haystack = String(args[1] ?? ''), needle = String(args[0] ?? ''), start = numeric(2, 1);
      if (!Number.isFinite(start) || start < 1) return '#VALUE!';
      const source = name === 'SEARCH' ? haystack.toLocaleLowerCase() : haystack;
      const query = name === 'SEARCH' ? needle.toLocaleLowerCase() : needle;
      const index = source.indexOf(query, Math.trunc(start) - 1);
      return index < 0 ? '#VALUE!' : index + 1;
    }
    case 'EXACT': return String(args[0] ?? '') === String(args[1] ?? '');
    case 'VALUE': { const parsed = Number(String(args[0] ?? '').replace(',', '.')); return Number.isFinite(parsed) ? parsed : '#VALUE!'; }
    case 'TEXTJOIN': {
      if (args.length < 3) return '#VALUE!';
      const delimiter = String(args[0] ?? ''), ignoreEmpty = Boolean(args[1]);
      const joined = flatten(args.slice(2)).filter((value) => !ignoreEmpty || value !== '' && value != null && !isFormulaEmptyText(value)).map((value) => String(value ?? ''));
      const result = joined.join(delimiter);
      return Array.from(result).length > 32767 ? '#VALUE!' : result;
    }
    case 'TODAY': return Math.floor(dateSerial(new Date()));
    case 'NOW': return dateSerial(new Date());
    case 'DATE': return dateSerial(new Date(Date.UTC(numeric(0), numeric(1) - 1, numeric(2))));
    case 'YEAR': return new Date(Date.UTC(1899, 11, 30) + numeric(0) * 86400000).getUTCFullYear();
    case 'MONTH': return new Date(Date.UTC(1899, 11, 30) + numeric(0) * 86400000).getUTCMonth() + 1;
    case 'DAY': return new Date(Date.UTC(1899, 11, 30) + numeric(0) * 86400000).getUTCDate();
    case 'WEEKDAY': { const date = new Date(Date.UTC(1899, 11, 30) + numeric(0) * 86400000); const mode = numeric(1, 1); const day = date.getUTCDay(); return mode === 2 ? (day || 7) : day + 1; }
    case 'EOMONTH': { const date = new Date(Date.UTC(1899, 11, 30) + numeric(0) * 86400000); return dateSerial(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + numeric(1) + 1, 0))); }
    case 'TIME': return (numeric(0) * 3600 + numeric(1) * 60 + numeric(2)) / 86400;
    case 'TIMEVALUE': { const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(args[0] ?? '')); return match ? (Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0)) / 86400 : '#VALUE!'; }
    case 'IF': return args[0] ? args[1] ?? true : args[2] ?? false;
    case 'CONCAT': case 'CONCATENATE': {
      const result = values.map((value) => String(value ?? '')).join('');
      return Array.from(result).length > 32767 ? '#VALUE!' : result;
    }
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
