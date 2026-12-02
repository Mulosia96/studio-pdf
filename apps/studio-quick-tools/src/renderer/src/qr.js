const BLOCKS = [null, { data: 19, ecc: 7 }, { data: 34, ecc: 10 }, { data: 55, ecc: 15 }, { data: 80, ecc: 20 }]

function multiply(x, y) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function reedSolomon(data, degree) {
  const generator = Array(degree).fill(0)
  generator[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      generator[j] = multiply(generator[j], root)
      if (j + 1 < degree) generator[j] ^= generator[j + 1]
    }
    root = multiply(root, 2)
  }
  const result = Array(degree).fill(0)
  for (const byte of data) {
    const factor = byte ^ result[0]
    result.copyWithin(0, 1)
    result[degree - 1] = 0
    for (let i = 0; i < degree; i++) result[i] ^= multiply(generator[i], factor)
  }
  return result
}

function makeData(bytes, version) {
  const capacity = BLOCKS[version].data * 8
  const bits = []
  const append = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  append(0b0100, 4)
  append(bytes.length, 8)
  for (const byte of bytes) append(byte, 8)
  for (let i = 0; i < Math.min(4, capacity - bits.length); i++) bits.push(0)
  while (bits.length % 8) bits.push(0)
  const data = []
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((n, bit) => (n << 1) | bit, 0))
  for (let pad = 0xec; data.length < BLOCKS[version].data; pad ^= 0xec ^ 0x11) data.push(pad)
  return [...data, ...reedSolomon(data, BLOCKS[version].ecc)]
}

function setFunction(matrix, reserved, x, y, dark) {
  if (y < 0 || y >= matrix.length || x < 0 || x >= matrix.length) return
  matrix[y][x] = dark ? 1 : 0
  reserved[y][x] = true
}

function drawFinder(matrix, reserved, cx, cy) {
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy))
      const dark = distance === 3 || distance <= 1
      setFunction(matrix, reserved, cx + dx, cy + dy, dark)
    }
  }
}

function drawFormat(matrix, reserved, mask) {
  const n = matrix.length
  const data = (1 << 3) | mask // Error correction level L.
  let remainder = data << 10
  for (let i = 14; i >= 10; i--) if ((remainder >>> i) & 1) remainder ^= 0x537 << (i - 10)
  const bits = ((data << 10) | remainder) ^ 0x5412
  const bit = (i) => (bits >>> i) & 1
  for (let i = 0; i <= 5; i++) setFunction(matrix, reserved, 8, i, bit(i))
  setFunction(matrix, reserved, 8, 7, bit(6))
  setFunction(matrix, reserved, 8, 8, bit(7))
  setFunction(matrix, reserved, 7, 8, bit(8))
  for (let i = 9; i < 15; i++) setFunction(matrix, reserved, 14 - i, 8, bit(i))
  for (let i = 0; i < 8; i++) setFunction(matrix, reserved, n - 1 - i, 8, bit(i))
  for (let i = 8; i < 15; i++) setFunction(matrix, reserved, 8, n - 15 + i, bit(i))
  setFunction(matrix, reserved, 8, n - 8, true)
}

function makeBase(version) {
  const n = 17 + 4 * version
  const matrix = Array.from({ length: n }, () => Array(n).fill(0))
  const reserved = Array.from({ length: n }, () => Array(n).fill(false))
  drawFinder(matrix, reserved, 3, 3)
  drawFinder(matrix, reserved, n - 4, 3)
  drawFinder(matrix, reserved, 3, n - 4)
  for (let i = 8; i < n - 8; i++) {
    setFunction(matrix, reserved, i, 6, i % 2 === 0)
    setFunction(matrix, reserved, 6, i, i % 2 === 0)
  }
  if (version >= 2) {
    const center = 17 + 4 * version - 7
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      setFunction(matrix, reserved, center + dx, center + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
    }
  }
  setFunction(matrix, reserved, 8, n - 8, true)
  return { matrix, reserved }
}

function maskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0
    case 1: return y % 2 === 0
    case 2: return x % 3 === 0
    case 3: return (x + y) % 3 === 0
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0
    case 5: return (x * y) % 2 + (x * y) % 3 === 0
    case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0
    case 7: return ((x + y) % 2 + (x * y) % 3) % 2 === 0
  }
}

function penalty(matrix) {
  const n = matrix.length
  let score = 0
  const lines = [...matrix, ...matrix.map((_, x) => matrix.map((row) => row[x]))]
  for (const line of lines) {
    let runColor = line[0]
    let runLength = 1
    for (let i = 1; i < n; i++) {
      if (line[i] === runColor) runLength++
      else {
        if (runLength >= 5) score += 3 + runLength - 5
        runColor = line[i]
        runLength = 1
      }
    }
    if (runLength >= 5) score += 3 + runLength - 5
    for (let i = 0; i + 10 < n; i++) {
      const pattern = line.slice(i, i + 11).join('')
      if (pattern === '10111010000' || pattern === '00001011101') score += 40
    }
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const color = matrix[y][x]
    if (matrix[y][x + 1] === color && matrix[y + 1][x] === color && matrix[y + 1][x + 1] === color) score += 3
  }
  const dark = matrix.reduce((sum, row) => sum + row.reduce((rowSum, cell) => rowSum + cell, 0), 0)
  score += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10
  return score
}

export function encodeQr(text) {
  const bytes = [...new TextEncoder().encode(text)]
  const version = [1, 2, 3, 4].find((item) => bytes.length <= Math.floor((BLOCKS[item].data * 8 - 12) / 8))
  if (!version) throw new RangeError('Il testo supera il limite QR 4-L: riduci il contenuto a circa 78 byte UTF-8.')
  const codewords = makeData(bytes, version)
  let best = null
  let bestScore = Infinity
  for (let mask = 0; mask < 8; mask++) {
    const { matrix, reserved } = makeBase(version)
    let bitIndex = 0
    for (let right = matrix.length - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5
      const upward = ((right + 1) & 2) === 0
      for (let vert = 0; vert < matrix.length; vert++) {
        const y = upward ? matrix.length - 1 - vert : vert
        for (let offset = 0; offset < 2; offset++) {
          const x = right - offset
          if (reserved[y][x]) continue
          const value = bitIndex < codewords.length * 8 ? (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1 : 0
          matrix[y][x] = value ^ Number(maskBit(mask, x, y))
          bitIndex++
        }
      }
    }
    drawFormat(matrix, reserved, mask)
    const score = penalty(matrix)
    if (score < bestScore) {
      best = matrix
      bestScore = score
    }
  }
  return { version, matrix: best }
}

export function qrSvg(text, scale = 8, quiet = 4) {
  const { matrix } = encodeQr(text)
  const n = matrix.length
  const size = n + quiet * 2
  const modules = []
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (matrix[y][x]) modules.push(`M${x + quiet},${y + quiet}h1v1h-1z`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * scale}" height="${size * scale}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${modules.join('')}" fill="#111"/></svg>`
}
