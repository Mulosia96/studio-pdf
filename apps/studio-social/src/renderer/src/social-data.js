export function escapeCsvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`
}

export function escapeIcsText(value) {
  return String(value || '').replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll(',', '\\,').replace(/\r?\n/g, '\\n')
}

export function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]
    if (quoted && character === '"' && source[index + 1] === '"') {
      cell += '"'
      index += 1
      continue
    }
    if (character === '"') {
      quoted = !quoted
      continue
    }
    if (!quoted && (character === ';' || character === ',')) {
      row.push(cell)
      cell = ''
      continue
    }
    if (!quoted && (character === '\n' || character === '\r')) {
      if (character === '\r' && source[index + 1] === '\n') index += 1
      row.push(cell)
      if (row.some(value => value !== '')) rows.push(row)
      row = []
      cell = ''
      continue
    }
    cell += character
  }
  if (quoted) throw new Error('Il CSV contiene un campo con virgolette non chiuse.')
  row.push(cell)
  if (row.some(value => value !== '')) rows.push(row)
  return rows
}
