export function normalizePayload(payload) {
  if (payload instanceof Uint8Array) return payload.slice()
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload.slice(0))
  if (ArrayBuffer.isView(payload)) return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength).slice()
  if (Array.isArray(payload)) return Uint8Array.from(payload)
  if (payload && Array.isArray(payload.data)) return Uint8Array.from(payload.data)
  if (payload?.buffer instanceof ArrayBuffer) {
    const offset = Number(payload.byteOffset) || 0
    const length = Number(payload.byteLength) || payload.buffer.byteLength
    return new Uint8Array(payload.buffer, offset, length).slice()
  }
  throw new Error('Il file non contiene dati immagine leggibili.')
}

export function sniffMime(bytes, declaredType = '', name = '') {
  const ascii = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length))
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(1, 3) === 'PNG') return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif'
  if (ascii(0, 2) === 'BM') return 'image/bmp'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp'
  if (ascii(0, 4) === 'II*\0' || ascii(0, 4) === 'MM\0*') return 'image/tiff'
  if (ascii(4, 4) === 'ftyp') {
    const brand = ascii(8, 12)
    if (/avif|avis/i.test(brand)) return 'image/avif'
    if (/heic|heix|hevc|hevx|mif1|msf1/i.test(brand)) return 'image/heic'
  }
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'image/x-icon'
  const prefix = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 512))).replace(/^\uFEFF/, '').trimStart()
  if (/^(?:<\?xml[\s\S]*?>\s*)?<svg\b/i.test(prefix)) return 'image/svg+xml'
  const declaredMime = String(declaredType).trim().toLowerCase()
  if (declaredMime.startsWith('image/')) return declaredMime
  const extension = `.${String(name).split('.').pop()?.toLowerCase()}`
  return ({
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
    '.webp': 'image/webp', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
    '.svg': 'image/svg+xml', '.avif': 'image/avif', '.heic': 'image/heic', '.heif': 'image/heic', '.ico': 'image/x-icon'
  })[extension] || ''
}

export function sanitizeSvg(bytes) {
  const svg = new TextDecoder().decode(bytes)
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(?:xlink:)?href\s*=\s*(["'])(?!#|data:image\/)[\s\S]*?\1/gi, '')
  return new TextEncoder().encode(svg)
}

export function cropBounds(a, b, width, height) {
  const x = Math.min(width, Math.max(0, Math.min(a.x, b.x)))
  const y = Math.min(height, Math.max(0, Math.min(a.y, b.y)))
  const right = Math.min(width, Math.max(0, Math.max(a.x, b.x)))
  const bottom = Math.min(height, Math.max(0, Math.max(a.y, b.y)))
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) }
}
