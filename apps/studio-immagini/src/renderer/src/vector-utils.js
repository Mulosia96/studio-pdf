const escapeXml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
})[character])

export function canvasSamplePoint(point, canvasWidth, canvasHeight, documentWidth, documentHeight) {
  const toPixel = (value, canvasSize, documentSize) => {
    const position = Number(value)
    const pixels = Number(canvasSize)
    const document = Number(documentSize)
    if (![position, pixels, document].every(Number.isFinite) || pixels < 1 || document <= 0) return 0
    return Math.max(0, Math.min(Math.ceil(pixels) - 1, Math.floor(position * pixels / document)))
  }

  return {
    x: toPixel(point?.x, canvasWidth, documentWidth),
    y: toPixel(point?.y, canvasHeight, documentHeight)
  }
}

export function shapeSvg(layer) {
  const x = Number(layer?.x), y = Number(layer?.y)
  const width = Number(layer?.width), height = Number(layer?.height)
  const kind = layer?.type === 'shape' ? layer.shapeKind : layer?.type
  if (![x, y, width, height].every(Number.isFinite) || width < 0 || height < 0) return ''

  const fill = kind !== 'line' && layer.fillEnabled !== false ? escapeXml(layer.color || '#4c91a9') : 'none'
  const strokeWidth = Math.max(0, Number(layer.strokeWidth) || 0)
  const stroke = kind === 'line' || strokeWidth > 0 ? escapeXml(layer.strokeColor || layer.color || '#204b60') : 'none'
  const strokeAttrs = `stroke="${stroke}" stroke-width="${kind === 'line' && !strokeWidth ? 5 : strokeWidth}" stroke-linecap="round" stroke-linejoin="round"`
  if (kind === 'rect' || kind === 'square') return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" ${strokeAttrs}/>`
  if (kind === 'ellipse' || kind === 'circle') return `<ellipse cx="${x + width / 2}" cy="${y + height / 2}" rx="${width / 2}" ry="${height / 2}" fill="${fill}" ${strokeAttrs}/>`

  const points = {
    triangle: [[x + width / 2, y], [x + width, y + height], [x, y + height]],
    arrow: [[x, y + height * .34], [x + width * .62, y + height * .34], [x + width * .62, y], [x + width, y + height / 2], [x + width * .62, y + height], [x + width * .62, y + height * .66], [x, y + height * .66]],
    diamond: [[x + width / 2, y], [x + width, y + height / 2], [x + width / 2, y + height], [x, y + height / 2]],
    hexagon: [[x + width * .25, y], [x + width * .75, y], [x + width, y + height / 2], [x + width * .75, y + height], [x + width * .25, y + height], [x, y + height / 2]]
  }
  if (kind === 'star') {
    const cx = x + width / 2, cy = y + height / 2
    const outer = Math.min(width, height) / 2, inner = outer * .42
    points.star = Array.from({ length: 10 }, (_, index) => {
      const radius = index % 2 === 0 ? outer : inner
      const angle = -Math.PI / 2 + index * Math.PI / 5
      return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]
    })
  }
  if (kind === 'line') return `<path d="M ${x} ${y + height / 2} L ${x + width} ${y + height / 2}" fill="none" ${strokeAttrs}/>`
  const vertices = points[kind]
  if (!vertices) return ''
  const data = vertices.map(([px, py]) => `${px},${py}`).join(' ')
  return `<polygon points="${data}" fill="${fill}" ${strokeAttrs}/>`
}
