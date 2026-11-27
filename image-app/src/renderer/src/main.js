import './style.css'

const $ = (selector) => document.querySelector(selector)
const els = {
  documentName: $('#documentName'), statusText: $('#statusText'), emptyState: $('#emptyState'),
  artboard: $('#artboard'), stageScroll: $('#stageScroll'), canvas: $('#imageCanvas'),
  selectionCanvas: $('#selectionCanvas'), layerList: $('#layerList'), layerCount: $('#layerCount'),
  openButton: $('#openButton'), emptyOpenButton: $('#emptyOpenButton'), addImageButton: $('#addImageButton'),
  addLayerButton: $('#addLayerButton'), addTextButton: $('#addTextButton'), addRectButton: $('#addRectButton'),
  addEllipseButton: $('#addEllipseButton'), deleteLayerButton: $('#deleteLayerButton'), exportButton: $('#exportButton'),
  exportFormat: $('#exportFormat'),
  undoButton: $('#undoButton'), redoButton: $('#redoButton'), zoomLabel: $('#zoomLabel'),
  zoomOutButton: $('#zoomOutButton'), zoomInButton: $('#zoomInButton'), fitButton: $('#fitButton'),
  openImageInput: $('#openImageInput'), addImageInput: $('#addImageInput'), toast: $('#toast'),
  inspectorTitle: $('#inspectorTitle'), inspectorHelp: $('#inspectorHelp'), layerInspector: $('#layerInspector'),
  documentInspector: $('#documentInspector'), textControls: $('#textControls'), shapeControls: $('#shapeControls'),
  imageControls: $('#imageControls'), layerNameInput: $('#layerNameInput'), layerXInput: $('#layerXInput'),
  layerYInput: $('#layerYInput'), layerWidthInput: $('#layerWidthInput'), layerHeightInput: $('#layerHeightInput'),
  opacityInput: $('#opacityInput'), opacityValue: $('#opacityValue'), textValueInput: $('#textValueInput'),
  fontSizeInput: $('#fontSizeInput'), textColorInput: $('#textColorInput'), boldInput: $('#boldInput'),
  shapeColorInput: $('#shapeColorInput'), brightnessInput: $('#brightnessInput'), brightnessValue: $('#brightnessValue'),
  contrastInput: $('#contrastInput'), contrastValue: $('#contrastValue'), saturationInput: $('#saturationInput'),
  saturationValue: $('#saturationValue'), layerUpButton: $('#layerUpButton'), layerDownButton: $('#layerDownButton'),
  canvasWidthInput: $('#canvasWidthInput'), canvasHeightInput: $('#canvasHeightInput'),
  resizeCanvasButton: $('#resizeCanvasButton'), cropBar: $('#cropBar'), cancelCropButton: $('#cancelCropButton'),
  applyCropButton: $('#applyCropButton')
}

const state = {
  doc: null, selectedId: null, zoom: 1, tool: 'select', crop: null, drag: null,
  undo: [], redo: [], inspectorSnapshotOpen: false, toastTimer: 0, heicDecoderPromise: null,
  imageResources: new Map(), renderToken: 0
}

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_PIXELS = 80_000_000
const MAX_CANVAS_EDGE = 12_000

function notify(message) {
  window.clearTimeout(state.toastTimer)
  els.toast.textContent = message
  els.toast.classList.add('is-visible')
  state.toastTimer = window.setTimeout(() => els.toast.classList.remove('is-visible'), 3300)
}

function setStatus(message) {
  els.statusText.textContent = message
}

function cloneDocument() {
  if (!state.doc) return null
  return { ...state.doc, layers: state.doc.layers.map((layer) => ({ ...layer })) }
}

function updateHistoryButtons() {
  els.undoButton.disabled = !state.undo.length
  els.redoButton.disabled = !state.redo.length
}

function pushHistory(snapshot = cloneDocument()) {
  if (!snapshot) return
  state.undo.push(snapshot)
  if (state.undo.length > 60) state.undo.shift()
  state.redo = []
  updateHistoryButtons()
}

function undo() {
  if (!state.undo.length || !state.doc) return
  state.redo.push(cloneDocument())
  state.doc = state.undo.pop()
  state.selectedId = state.doc.layers.at(-1)?.id || null
  updateHistoryButtons()
  refreshUI()
  setStatus('Modifica annullata')
}

function redo() {
  if (!state.redo.length || !state.doc) return
  state.undo.push(cloneDocument())
  state.doc = state.redo.pop()
  state.selectedId = state.doc.layers.at(-1)?.id || null
  updateHistoryButtons()
  refreshUI()
  setStatus('Modifica ripristinata')
}

function selectedLayer() {
  return state.doc?.layers.find((layer) => layer.id === state.selectedId) || null
}

function formatLayerType(layer) {
  return ({ image: 'Immagine', text: 'Testo', rect: 'Rettangolo', ellipse: 'Ellisse' })[layer.type] || 'Livello'
}

function layerBounds(layer) {
  return { x: layer.x, y: layer.y, width: layer.width, height: layer.height }
}

function textLines(layer, context) {
  context.font = `${layer.bold ? '700' : '400'} ${layer.fontSize}px ${layer.fontFamily || 'Arial'}`
  const lines = []
  for (const paragraph of String(layer.text || '').split('\n')) {
    if (!paragraph) { lines.push(''); continue }
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word
      if (line && context.measureText(candidate).width > layer.width) {
        lines.push(line)
        line = word
      } else {
        line = candidate
      }
      while (line.length > 1 && context.measureText(line).width > layer.width) {
        let split = line.length - 1
        while (split > 1 && context.measureText(line.slice(0, split)).width > layer.width) split -= 1
        lines.push(line.slice(0, split))
        line = line.slice(split)
      }
    }
    lines.push(line)
  }
  return lines
}

function drawLayer(context, layer) {
  context.save()
  context.globalAlpha = Math.max(0, Math.min(1, Number(layer.opacity ?? 100) / 100))
  if (layer.type === 'image') {
    const bitmap = state.imageResources.get(layer.id)
    if (bitmap) {
      context.filter = `brightness(${layer.brightness ?? 100}%) contrast(${layer.contrast ?? 100}%) saturate(${layer.saturation ?? 100}%)`
      context.drawImage(bitmap, layer.x, layer.y, layer.width, layer.height)
    }
  } else if (layer.type === 'text') {
    context.font = `${layer.bold ? '700' : '400'} ${layer.fontSize}px ${layer.fontFamily || 'Arial'}`
    context.textBaseline = 'top'
    context.fillStyle = layer.color || '#17232e'
    const lineHeight = layer.fontSize * 1.22
    for (const [index, line] of textLines(layer, context).entries()) {
      context.fillText(line, layer.x, layer.y + index * lineHeight, layer.width)
    }
  } else if (layer.type === 'rect') {
    context.fillStyle = layer.color || '#376d83'
    context.fillRect(layer.x, layer.y, layer.width, layer.height)
  } else if (layer.type === 'ellipse') {
    context.fillStyle = layer.color || '#376d83'
    context.beginPath()
    context.ellipse(layer.x + layer.width / 2, layer.y + layer.height / 2, Math.abs(layer.width / 2), Math.abs(layer.height / 2), 0, 0, Math.PI * 2)
    context.fill()
  }
  context.restore()
}

function getDpr() {
  return Math.max(1, Math.min(2, window.devicePixelRatio || 1))
}

function drawSelection() {
  if (!state.doc) return
  const dpr = getDpr()
  const context = els.selectionCanvas.getContext('2d')
  const pixelWidth = Math.ceil(state.doc.width * state.zoom * dpr)
  const pixelHeight = Math.ceil(state.doc.height * state.zoom * dpr)
  els.selectionCanvas.width = pixelWidth
  els.selectionCanvas.height = pixelHeight
  els.selectionCanvas.style.width = `${state.doc.width * state.zoom}px`
  els.selectionCanvas.style.height = `${state.doc.height * state.zoom}px`
  context.setTransform(dpr * state.zoom, 0, 0, dpr * state.zoom, 0, 0)
  context.clearRect(0, 0, state.doc.width, state.doc.height)
  if (state.tool === 'crop' && state.crop) {
    const crop = state.crop
    context.fillStyle = 'rgba(18,29,38,.42)'
    context.fillRect(0, 0, state.doc.width, state.doc.height)
    context.clearRect(crop.x, crop.y, crop.width, crop.height)
    context.strokeStyle = '#fff'
    context.lineWidth = 2 / state.zoom
    context.setLineDash([9 / state.zoom, 5 / state.zoom])
    context.strokeRect(crop.x, crop.y, crop.width, crop.height)
    context.setLineDash([])
    return
  }
  const layer = selectedLayer()
  if (!layer) return
  const b = layerBounds(layer)
  context.lineWidth = 1.5 / state.zoom
  context.strokeStyle = '#2e7897'
  context.setLineDash([6 / state.zoom, 3 / state.zoom])
  context.strokeRect(b.x, b.y, b.width, b.height)
  context.setLineDash([])
  const handle = 9 / state.zoom
  context.fillStyle = '#fff'
  context.strokeStyle = '#2e7897'
  context.lineWidth = 1.5 / state.zoom
  context.fillRect(b.x + b.width - handle / 2, b.y + b.height - handle / 2, handle, handle)
  context.strokeRect(b.x + b.width - handle / 2, b.y + b.height - handle / 2, handle, handle)
}

async function render() {
  if (!state.doc) return
  const token = ++state.renderToken
  const dpr = getDpr()
  const width = Math.ceil(state.doc.width * state.zoom * dpr)
  const height = Math.ceil(state.doc.height * state.zoom * dpr)
  if (width * height > 100_000_000) {
    state.zoom = Math.min(state.zoom, Math.sqrt(100_000_000 / (state.doc.width * state.doc.height * dpr * dpr)))
  }
  const finalWidth = Math.ceil(state.doc.width * state.zoom * dpr)
  const finalHeight = Math.ceil(state.doc.height * state.zoom * dpr)
  els.canvas.width = finalWidth
  els.canvas.height = finalHeight
  els.canvas.style.width = `${state.doc.width * state.zoom}px`
  els.canvas.style.height = `${state.doc.height * state.zoom}px`
  els.selectionCanvas.style.width = els.canvas.style.width
  els.selectionCanvas.style.height = els.canvas.style.height
  els.artboard.style.width = els.canvas.style.width
  els.artboard.style.height = els.canvas.style.height
  const context = els.canvas.getContext('2d', { alpha: true })
  context.setTransform(dpr * state.zoom, 0, 0, dpr * state.zoom, 0, 0)
  context.clearRect(0, 0, state.doc.width, state.doc.height)
  for (const layer of state.doc.layers) {
    if (token !== state.renderToken) return
    drawLayer(context, layer)
  }
  drawSelection()
  els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`
}

function fitToStage() {
  if (!state.doc) return
  const rect = els.stageScroll.getBoundingClientRect()
  const availableWidth = Math.max(220, rect.width - 100)
  const availableHeight = Math.max(220, rect.height - 100)
  state.zoom = Math.max(0.04, Math.min(2, availableWidth / state.doc.width, availableHeight / state.doc.height))
  render()
}

function renderLayers() {
  els.layerList.replaceChildren()
  if (!state.doc) {
    els.layerCount.textContent = '0 elementi'
    return
  }
  els.layerCount.textContent = `${state.doc.layers.length} ${state.doc.layers.length === 1 ? 'elemento' : 'elementi'}`
  for (const layer of [...state.doc.layers].reverse()) {
    const item = document.createElement('li')
    item.className = `layer-row${layer.id === state.selectedId ? ' is-selected' : ''}`
    item.draggable = true
    item.dataset.layerId = layer.id
    const icon = document.createElement('span')
    icon.className = 'layer-type-icon'
    icon.textContent = ({ image: '▧', text: 'T', rect: '□', ellipse: '◯' })[layer.type] || '◈'
    const names = document.createElement('span')
    names.className = 'layer-row-name'
    names.innerHTML = `<b></b><small></small>`
    names.querySelector('b').textContent = layer.name || formatLayerType(layer)
    names.querySelector('small').textContent = formatLayerType(layer)
    const visible = document.createElement('span')
    visible.className = 'layer-visible'
    visible.textContent = '●'
    visible.setAttribute('aria-hidden', 'true')
    item.append(icon, names, visible)
    item.addEventListener('click', () => {
      state.selectedId = layer.id
      refreshUI()
    })
    item.addEventListener('dragstart', (event) => {
      event.dataTransfer.setData('text/plain', layer.id)
      event.dataTransfer.effectAllowed = 'move'
      item.classList.add('is-dragging')
    })
    item.addEventListener('dragend', () => item.classList.remove('is-dragging'))
    item.addEventListener('dragover', (event) => { event.preventDefault(); item.classList.add('is-drop-target') })
    item.addEventListener('dragleave', () => item.classList.remove('is-drop-target'))
    item.addEventListener('drop', (event) => {
      event.preventDefault()
      item.classList.remove('is-drop-target')
      reorderLayer(event.dataTransfer.getData('text/plain'), layer.id)
    })
    els.layerList.append(item)
  }
}

function fillNumber(input, value) {
  input.value = String(Math.round(Number(value) || 0))
}

function renderInspector() {
  const layer = selectedLayer()
  const hasDocument = Boolean(state.doc)
  els.exportButton.disabled = !hasDocument
  els.deleteLayerButton.disabled = !layer
  els.resizeCanvasButton.disabled = !hasDocument
  els.layerInspector.classList.toggle('is-hidden', !layer)
  els.documentInspector.classList.toggle('is-hidden', Boolean(layer))
  if (!hasDocument) return

  els.canvasWidthInput.value = String(state.doc.width)
  els.canvasHeightInput.value = String(state.doc.height)
  if (!layer) {
    els.inspectorTitle.textContent = 'Documento'
    els.inspectorHelp.textContent = `${state.doc.width} × ${state.doc.height} px`
    return
  }
  els.inspectorTitle.textContent = formatLayerType(layer)
  els.inspectorHelp.textContent = 'Trascina l’element sull’area di lavoro o modifica le misure qui sotto.'
  els.layerNameInput.value = layer.name || formatLayerType(layer)
  fillNumber(els.layerXInput, layer.x)
  fillNumber(els.layerYInput, layer.y)
  fillNumber(els.layerWidthInput, layer.width)
  fillNumber(els.layerHeightInput, layer.height)
  els.opacityInput.value = String(layer.opacity ?? 100)
  els.opacityValue.textContent = `${layer.opacity ?? 100}%`
  els.textControls.classList.toggle('is-hidden', layer.type !== 'text')
  els.shapeControls.classList.toggle('is-hidden', !['rect', 'ellipse'].includes(layer.type))
  els.imageControls.classList.toggle('is-hidden', layer.type !== 'image')
  if (layer.type === 'text') {
    els.textValueInput.value = layer.text
    els.fontSizeInput.value = String(layer.fontSize)
    els.textColorInput.value = layer.color || '#17232e'
    els.boldInput.checked = Boolean(layer.bold)
  }
  if (layer.type === 'rect' || layer.type === 'ellipse') els.shapeColorInput.value = layer.color || '#376d83'
  if (layer.type === 'image') {
    for (const [key, input, value] of [
      ['brightness', els.brightnessInput, els.brightnessValue],
      ['contrast', els.contrastInput, els.contrastValue],
      ['saturation', els.saturationInput, els.saturationValue]
    ]) {
      const amount = layer[key] ?? 100
      input.value = String(amount)
      value.textContent = `${amount}%`
    }
  }
}

function refreshUI() {
  const hasDocument = Boolean(state.doc)
  els.emptyState.classList.toggle('is-hidden', hasDocument)
  els.artboard.classList.toggle('is-hidden', !hasDocument)
  els.documentName.textContent = hasDocument ? state.doc.name : 'Nuovo progetto'
  renderLayers()
  renderInspector()
  updateHistoryButtons()
  if (hasDocument) render()
}

function normalizePayload(payload) {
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

function sniffMime(bytes, declaredType = '', name = '') {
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
  if (declaredType.startsWith('image/')) return declaredType.toLowerCase()
  const extension = `.${String(name).split('.').pop()?.toLowerCase()}`
  return ({
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
    '.webp': 'image/webp', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
    '.svg': 'image/svg+xml', '.avif': 'image/avif', '.heic': 'image/heic', '.heif': 'image/heic', '.ico': 'image/x-icon'
  })[extension] || ''
}

function sanitizeSvg(bytes) {
  const svg = new TextDecoder().decode(bytes)
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(?:xlink:)?href\s*=\s*(["'])(?!#|data:image\/)[\s\S]*?\1/gi, '')
  return new TextEncoder().encode(svg)
}

async function decodeTiff(bytes) {
  const { default: moduleValue } = await import('utif')
  const decoder = moduleValue?.decode ? moduleValue : moduleValue?.default
  if (!decoder?.decode) throw new Error('Decoder TIFF non disponibile.')
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const pages = decoder.decode(buffer)
  const page = pages[0]
  if (!page) throw new Error('Il TIFF non contiene una pagina leggibile.')
  decoder.decodeImage(buffer, page)
  return new ImageData(Uint8ClampedArray.from(decoder.toRGBA8(page)), page.width, page.height)
}

async function decodeHeic(bytes) {
  const decoder = await import('@discourse/heic/decode.js')
  if (!state.heicDecoderPromise) {
    state.heicDecoderPromise = decoder.init({
      noInitialRun: true,
      locateFile: (fileName) => new URL(`./codecs/heic/${fileName}`, document.baseURI).href
    }).then(() => decoder)
  }
  const ready = await state.heicDecoderPromise
  return ready.default(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
}

async function decodeImage(file) {
  const bytesValue = typeof file.bytes === 'function' ? await file.bytes() : file.bytes !== undefined ? file.bytes : await file.arrayBuffer()
  let bytes = normalizePayload(bytesValue)
  if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('Scegli un’immagine più piccola di 100 MB.')
  const mimeType = sniffMime(bytes, file.type || file.mimeType || '', file.name || 'immagine')
  if (!mimeType) throw new Error('Il formato non viene riconosciuto come immagine.')
  if (mimeType === 'image/svg+xml') bytes = sanitizeSvg(bytes)
  let decodedPixels = null
  if (mimeType === 'image/tiff') decodedPixels = await decodeTiff(bytes)
  if (mimeType === 'image/heic') decodedPixels = await decodeHeic(bytes)
  let bitmap = null
  if (decodedPixels) {
    const canvas = document.createElement('canvas')
    canvas.width = decodedPixels.width
    canvas.height = decodedPixels.height
    canvas.getContext('2d').putImageData(decodedPixels, 0, 0)
    bitmap = await createImageBitmap(canvas)
    canvas.width = 0
    canvas.height = 0
  } else {
    const blob = new Blob([bytes], { type: mimeType })
    try {
      bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' })
    } catch {
      const url = URL.createObjectURL(blob)
      try {
        const image = new Image()
        image.src = url
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        canvas.getContext('2d').drawImage(image, 0, 0)
        bitmap = await createImageBitmap(canvas)
        canvas.width = 0
        canvas.height = 0
      } finally {
        URL.revokeObjectURL(url)
      }
    }
  }
  if (!bitmap?.width || !bitmap?.height) throw new Error('Il decoder non ha restituito un’immagine valida.')
  if (bitmap.width * bitmap.height > MAX_PIXELS) {
    bitmap.close()
    throw new Error('L’immagine supera il limite di 80 megapixel.')
  }
  return { bitmap, mimeType, name: file.name || 'immagine' }
}

function makeLayer(type, properties) {
  return { id: crypto.randomUUID(), type, opacity: 100, ...properties }
}

async function loadAsProject(file) {
  try {
    setStatus('Lettura dell’immagine…')
    const decoded = await decodeImage(file)
    if (decoded.bitmap.width > MAX_CANVAS_EDGE || decoded.bitmap.height > MAX_CANVAS_EDGE) {
      decoded.bitmap.close()
      throw new Error('L’immagine supera i 12.000 pixel su un lato. Riducila prima di aprirla.')
    }
    for (const resource of state.imageResources.values()) resource.close?.()
    state.imageResources.clear()
    const id = crypto.randomUUID()
    state.imageResources.set(id, decoded.bitmap)
    state.doc = {
      name: decoded.name.replace(/\.[^.]+$/, '') || 'Nuovo progetto',
      width: decoded.bitmap.width, height: decoded.bitmap.height,
      layers: [makeLayer('image', {
        id, name: decoded.name, x: 0, y: 0, width: decoded.bitmap.width, height: decoded.bitmap.height,
        brightness: 100, contrast: 100, saturation: 100, sourceMime: decoded.mimeType
      })]
    }
    state.selectedId = id
    state.undo = []
    state.redo = []
    state.crop = null
    setTool('select')
    refreshUI()
    fitToStage()
    setStatus(`${decoded.bitmap.width} × ${decoded.bitmap.height} px · file locale`)
  } catch (error) {
    console.error(error)
    notify(error.message || 'Non è stato possibile aprire l’immagine.')
    setStatus('Immagine non aperta')
  }
}

async function addImageLayer(file) {
  if (!state.doc || !file) return
  try {
    setStatus('Caricamento del livello…')
    const decoded = await decodeImage(file)
    const id = crypto.randomUUID()
    state.imageResources.set(id, decoded.bitmap)
    const scale = Math.min(1, state.doc.width * 0.48 / decoded.bitmap.width, state.doc.height * 0.48 / decoded.bitmap.height)
    const width = Math.max(1, decoded.bitmap.width * scale)
    const height = Math.max(1, decoded.bitmap.height * scale)
    pushHistory()
    const layer = makeLayer('image', {
      id, name: decoded.name, x: (state.doc.width - width) / 2, y: (state.doc.height - height) / 2,
      width, height, brightness: 100, contrast: 100, saturation: 100, sourceMime: decoded.mimeType
    })
    state.doc.layers.push(layer)
    state.selectedId = id
    refreshUI()
    setStatus(`Livello “${decoded.name}” aggiunto`)
  } catch (error) {
    console.error(error)
    notify(error.message || 'Non è stato possibile aggiungere l’immagine.')
    setStatus('Immagine non aggiunta')
  }
}

function openImagePicker(addAsLayer = false) {
  const input = addAsLayer ? els.addImageInput : els.openImageInput
  input.value = ''
  input.click()
}

function addTextLayer() {
  if (!state.doc) return
  pushHistory()
  const layer = makeLayer('text', {
    name: 'Nuovo testo', text: 'Scrivi qui', x: state.doc.width * 0.16, y: state.doc.height * 0.22,
    width: Math.min(720, state.doc.width * 0.68), height: 180, fontSize: Math.max(24, Math.min(96, state.doc.width * 0.045)),
    fontFamily: 'Arial', color: '#17232e', bold: true
  })
  state.doc.layers.push(layer)
  state.selectedId = layer.id
  refreshUI()
  els.textValueInput.focus()
  els.textValueInput.select()
  setStatus('Livello testo aggiunto')
}

function addShape(type) {
  if (!state.doc) return
  pushHistory()
  const width = Math.max(80, Math.min(260, state.doc.width * 0.24))
  const height = Math.max(80, Math.min(180, state.doc.height * 0.2))
  const layer = makeLayer(type, {
    name: type === 'rect' ? 'Rettangolo' : 'Ellisse', color: '#4c91a9',
    x: (state.doc.width - width) / 2, y: (state.doc.height - height) / 2, width, height
  })
  state.doc.layers.push(layer)
  state.selectedId = layer.id
  refreshUI()
  setStatus(`${formatLayerType(layer)} aggiunto`)
}

function deleteSelected() {
  if (!state.doc || !state.selectedId) return
  pushHistory()
  state.doc.layers = state.doc.layers.filter((layer) => layer.id !== state.selectedId)
  state.selectedId = state.doc.layers.at(-1)?.id || null
  refreshUI()
  setStatus('Livello eliminato')
}

function setTool(tool) {
  state.tool = tool
  state.crop = null
  els.cropBar.classList.toggle('is-hidden', tool !== 'crop')
  els.applyCropButton.disabled = true
  document.querySelectorAll('[data-tool]').forEach((button) => button.classList.toggle('is-active', button.dataset.tool === tool))
  drawSelection()
  if (tool === 'crop') setStatus('Definisci l’area da conservare')
  else if (state.doc) setStatus('Seleziona e sposta i livelli')
}

function reorderLayer(sourceId, targetId, direction = 'before') {
  if (!sourceId || !targetId || sourceId === targetId || !state.doc) return
  const sourceIndex = state.doc.layers.findIndex((layer) => layer.id === sourceId)
  let targetIndex = state.doc.layers.findIndex((layer) => layer.id === targetId)
  if (sourceIndex < 0 || targetIndex < 0) return
  pushHistory()
  const [layer] = state.doc.layers.splice(sourceIndex, 1)
  targetIndex = state.doc.layers.findIndex((entry) => entry.id === targetId)
  if (direction === 'after') targetIndex += 1
  state.doc.layers.splice(targetIndex, 0, layer)
  refreshUI()
  setStatus('Ordine dei livelli aggiornato')
}

function moveSelectedLayer(direction) {
  const layer = selectedLayer()
  if (!layer) return
  const index = state.doc.layers.findIndex((entry) => entry.id === layer.id)
  const next = index + direction
  if (next < 0 || next >= state.doc.layers.length) return
  pushHistory()
  const [item] = state.doc.layers.splice(index, 1)
  state.doc.layers.splice(next, 0, item)
  refreshUI()
}

function pointInLayer(x, y, layer) {
  const b = layerBounds(layer)
  return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height
}

function localPoint(event) {
  const rect = els.canvas.getBoundingClientRect()
  return { x: (event.clientX - rect.left) / state.zoom, y: (event.clientY - rect.top) / state.zoom }
}

function cropFromPoints(a, b) {
  return {
    x: Math.max(0, Math.min(a.x, b.x)), y: Math.max(0, Math.min(a.y, b.y)),
    width: Math.min(state.doc.width, Math.abs(b.x - a.x)), height: Math.min(state.doc.height, Math.abs(b.y - a.y))
  }
}

function onPointerDown(event) {
  if (!state.doc || event.button !== 0) return
  const point = localPoint(event)
  if (state.tool === 'crop') {
    state.crop = { x: point.x, y: point.y, width: 0, height: 0, startX: point.x, startY: point.y }
    els.artboard.setPointerCapture(event.pointerId)
    drawSelection()
    return
  }
  const current = selectedLayer()
  const handleRadius = 11 / state.zoom
  const onHandle = current && point.x >= current.x + current.width - handleRadius * 1.4
    && point.y >= current.y + current.height - handleRadius * 1.4
    && point.x <= current.x + current.width + handleRadius
    && point.y <= current.y + current.height + handleRadius
  let hit = onHandle ? current : null
  if (!hit) {
    for (const layer of [...state.doc.layers].reverse()) {
      if (pointInLayer(point.x, point.y, layer)) { hit = layer; break }
    }
  }
  if (!hit) {
    state.selectedId = null
    refreshUI()
    return
  }
  if (hit.id !== state.selectedId) {
    state.selectedId = hit.id
    renderLayers()
    renderInspector()
    render()
  }
  const before = cloneDocument()
  state.drag = {
    id: hit.id, startPoint: point, startX: hit.x, startY: hit.y,
    startWidth: hit.width, startHeight: hit.height,
    resize: Boolean(onHandle), changed: false, before
  }
  els.artboard.setPointerCapture(event.pointerId)
}

function onPointerMove(event) {
  if (!state.doc) return
  const point = localPoint(event)
  if (state.tool === 'crop' && state.crop) {
    const start = { x: state.crop.startX, y: state.crop.startY }
    state.crop = { ...cropFromPoints(start, point), startX: start.x, startY: start.y }
    els.applyCropButton.disabled = state.crop.width < 8 || state.crop.height < 8
    drawSelection()
    return
  }
  if (!state.drag) return
  const layer = state.doc.layers.find((entry) => entry.id === state.drag.id)
  if (!layer) return
  const dx = point.x - state.drag.startPoint.x
  const dy = point.y - state.drag.startPoint.y
  if (!state.drag.changed && Math.hypot(dx, dy) > 0.8) {
    pushHistory(state.drag.before)
    state.drag.changed = true
  }
  if (!state.drag.changed) return
  if (state.drag.resize) {
    let width = Math.max(12, state.drag.startWidth + dx)
    let height = Math.max(12, state.drag.startHeight + dy)
    if (layer.type === 'image') {
      const ratio = state.drag.startWidth / Math.max(1, state.drag.startHeight)
      if (Math.abs(dx) >= Math.abs(dy) * ratio) height = width / ratio
      else width = height * ratio
    }
    if (layer.type === 'text') layer.fontSize = Math.max(6, state.drag.startWidth > 0 ? layer.fontSize * (width / state.drag.startWidth) : layer.fontSize)
    layer.width = width
    layer.height = height
  } else {
    layer.x = state.drag.startX + dx
    layer.y = state.drag.startY + dy
  }
  render()
  renderInspector()
  renderLayers()
}

function onPointerUp() {
  if (state.tool === 'crop' && state.crop) {
    state.crop.width = Math.max(0, Math.min(state.doc.width - state.crop.x, state.crop.width))
    state.crop.height = Math.max(0, Math.min(state.doc.height - state.crop.y, state.crop.height))
  }
  if (state.drag?.changed) setStatus('Livello spostato')
  state.drag = null
}

function applyCrop() {
  if (!state.doc || !state.crop || state.crop.width < 8 || state.crop.height < 8) return
  const crop = {
    x: Math.round(state.crop.x), y: Math.round(state.crop.y),
    width: Math.round(state.crop.width), height: Math.round(state.crop.height)
  }
  pushHistory()
  for (const layer of state.doc.layers) {
    layer.x -= crop.x
    layer.y -= crop.y
  }
  state.doc.width = crop.width
  state.doc.height = crop.height
  state.crop = null
  setTool('select')
  refreshUI()
  fitToStage()
  setStatus(`Area ritagliata · ${crop.width} × ${crop.height} px`)
}

function resizeCanvas() {
  if (!state.doc) return
  const width = Math.round(Number(els.canvasWidthInput.value))
  const height = Math.round(Number(els.canvasHeightInput.value))
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || width > MAX_CANVAS_EDGE || height > MAX_CANVAS_EDGE) {
    notify('Inserisci larghezza e altezza tra 1 e 12.000 pixel.')
    return
  }
  if (width * height > MAX_PIXELS) { notify('L’area di lavoro supera il limite di 80 megapixel.'); return }
  pushHistory()
  state.doc.width = width
  state.doc.height = height
  refreshUI()
  fitToStage()
  setStatus(`Area di lavoro · ${width} × ${height} px`)
}

function beginInspectorEdit() {
  if (!state.doc || state.inspectorSnapshotOpen) return
  pushHistory()
  state.inspectorSnapshotOpen = true
}

function endInspectorEdit() {
  state.inspectorSnapshotOpen = false
}

function updateLayerFromInspector() {
  const layer = selectedLayer()
  if (!layer) return
  layer.name = els.layerNameInput.value.trim() || formatLayerType(layer)
  layer.x = Number(els.layerXInput.value) || 0
  layer.y = Number(els.layerYInput.value) || 0
  layer.width = Math.max(1, Number(els.layerWidthInput.value) || 1)
  layer.height = Math.max(1, Number(els.layerHeightInput.value) || 1)
  layer.opacity = Number(els.opacityInput.value)
  if (layer.type === 'text') {
    layer.text = els.textValueInput.value
    layer.fontSize = Math.max(6, Number(els.fontSizeInput.value) || 6)
    layer.color = els.textColorInput.value
    layer.bold = els.boldInput.checked
    layer.height = Math.max(layer.height, textLines(layer, els.canvas.getContext('2d')).length * layer.fontSize * 1.22)
  }
  if (layer.type === 'rect' || layer.type === 'ellipse') layer.color = els.shapeColorInput.value
  if (layer.type === 'image') {
    layer.brightness = Number(els.brightnessInput.value)
    layer.contrast = Number(els.contrastInput.value)
    layer.saturation = Number(els.saturationInput.value)
  }
  els.opacityValue.textContent = `${layer.opacity}%`
  els.brightnessValue.textContent = `${layer.brightness ?? 100}%`
  els.contrastValue.textContent = `${layer.contrast ?? 100}%`
  els.saturationValue.textContent = `${layer.saturation ?? 100}%`
  render()
  renderLayers()
}

function makeFileFromCanvas(mimeType) {
  return new Promise((resolve, reject) => {
    const output = document.createElement('canvas')
    output.width = state.doc.width
    output.height = state.doc.height
    const context = output.getContext('2d', { alpha: mimeType !== 'image/jpeg' })
    if (mimeType === 'image/jpeg') {
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, output.width, output.height)
    }
    for (const layer of state.doc.layers) drawLayer(context, layer)
    output.toBlob((blob) => {
      output.width = 0
      output.height = 0
      if (!blob) reject(new Error('Esportazione dell’immagine non riuscita.'))
      else resolve(blob)
    }, mimeType, mimeType === 'image/png' ? undefined : 0.92)
  })
}

async function exportImage() {
  if (!state.doc) return
  const mimeType = els.exportFormat.value
  if (!mimeType) { notify('Scegli PNG, JPEG o WebP.'); return }
  try {
    setStatus('Preparazione dell’esportazione…')
    const blob = await makeFileFromCanvas(mimeType)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1]
    const defaultName = `${state.doc.name.replace(/\.[^.]+$/, '') || 'immagine'}-modificata.${extension}`
    if (window.studioImages?.saveImage) {
      const saved = await window.studioImages.saveImage({ bytes, mimeType, defaultName })
      if (!saved.canceled && saved.path) {
        notify(`Immagine esportata: ${saved.path}`)
        setStatus('Esportazione completata')
      }
    } else {
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = defaultName
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1500)
      setStatus('Esportazione completata')
    }
  } catch (error) {
    console.error(error)
    notify(error.message || 'Esportazione non riuscita.')
    setStatus('Esportazione non riuscita')
  }
}

function onFileInput(input, addAsLayer) {
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (!file) return
    if (addAsLayer) addImageLayer(file)
    else loadAsProject(file)
  })
}

function installEvents() {
  if (!window.studioImages?.openImage) {
    els.openButton.addEventListener('click', () => openImagePicker(false))
    els.emptyOpenButton.addEventListener('click', () => openImagePicker(false))
    els.addImageButton.addEventListener('click', () => state.doc && openImagePicker(true))
    els.addLayerButton.addEventListener('click', () => state.doc && openImagePicker(true))
  }
  els.exportButton.addEventListener('click', exportImage)
  els.undoButton.addEventListener('click', undo)
  els.redoButton.addEventListener('click', redo)
  els.deleteLayerButton.addEventListener('click', deleteSelected)
  els.addTextButton.addEventListener('click', addTextLayer)
  els.addRectButton.addEventListener('click', () => addShape('rect'))
  els.addEllipseButton.addEventListener('click', () => addShape('ellipse'))
  els.layerUpButton.addEventListener('click', () => moveSelectedLayer(1))
  els.layerDownButton.addEventListener('click', () => moveSelectedLayer(-1))
  els.resizeCanvasButton.addEventListener('click', resizeCanvas)
  els.cancelCropButton.addEventListener('click', () => setTool('select'))
  els.applyCropButton.addEventListener('click', applyCrop)
  els.zoomOutButton.addEventListener('click', () => { if (state.doc) { state.zoom = Math.max(0.04, state.zoom / 1.2); render() } })
  els.zoomInButton.addEventListener('click', () => { if (state.doc) { state.zoom = Math.min(2, state.zoom * 1.2); render() } })
  els.fitButton.addEventListener('click', fitToStage)
  document.querySelectorAll('[data-tool]').forEach((button) => button.addEventListener('click', () => setTool(button.dataset.tool)))
  onFileInput(els.openImageInput, false)
  onFileInput(els.addImageInput, true)

  if (window.studioImages?.openImage) {
    els.openButton.addEventListener('click', async (event) => {
      event.preventDefault()
      const result = await window.studioImages.openImage()
      if (result?.error) notify(result.error)
      else if (result?.file) await loadAsProject(result.file)
    })
    els.emptyOpenButton.addEventListener('click', async (event) => {
      event.preventDefault()
      const result = await window.studioImages.openImage()
      if (result?.error) notify(result.error)
      else if (result?.file) await loadAsProject(result.file)
    })
    els.addImageButton.addEventListener('click', async (event) => {
      event.preventDefault()
      if (!state.doc) return
      const result = await window.studioImages.openImage()
      if (result?.error) notify(result.error)
      else if (result?.file) await addImageLayer(result.file)
    })
    els.addLayerButton.addEventListener('click', async (event) => {
      event.preventDefault()
      if (!state.doc) return
      const result = await window.studioImages.openImage()
      if (result?.error) notify(result.error)
      else if (result?.file) await addImageLayer(result.file)
    })
  }

  els.artboard.addEventListener('pointerdown', onPointerDown)
  els.artboard.addEventListener('pointermove', onPointerMove)
  els.artboard.addEventListener('pointerup', onPointerUp)
  els.artboard.addEventListener('pointercancel', onPointerUp)
  els.artboard.addEventListener('dblclick', (event) => {
    const point = localPoint(event)
    const layer = [...(state.doc?.layers || [])].reverse().find((entry) => entry.type === 'text' && pointInLayer(point.x, point.y, entry))
    if (layer) { state.selectedId = layer.id; renderInspector(); els.textValueInput.focus(); els.textValueInput.select() }
  })
  els.stageScroll.addEventListener('dragover', (event) => { event.preventDefault(); els.stageScroll.classList.add('is-drop-target') })
  els.stageScroll.addEventListener('dragleave', (event) => { if (!els.stageScroll.contains(event.relatedTarget)) els.stageScroll.classList.remove('is-drop-target') })
  els.stageScroll.addEventListener('drop', (event) => {
    event.preventDefault()
    els.stageScroll.classList.remove('is-drop-target')
    const file = [...(event.dataTransfer?.files || [])].find((entry) => entry.type.startsWith('image/') || /\.(?:svg|heic|heif|tiff?)$/i.test(entry.name))
    if (file) state.doc ? addImageLayer(file) : loadAsProject(file)
  })

  const inspectorFields = [
    els.layerNameInput, els.layerXInput, els.layerYInput, els.layerWidthInput, els.layerHeightInput,
    els.opacityInput, els.textValueInput, els.fontSizeInput, els.textColorInput, els.boldInput,
    els.shapeColorInput, els.brightnessInput, els.contrastInput, els.saturationInput
  ]
  for (const field of inspectorFields) {
    field.addEventListener('focus', beginInspectorEdit)
    field.addEventListener('pointerdown', beginInspectorEdit)
    field.addEventListener('input', updateLayerFromInspector)
    field.addEventListener('change', () => { updateLayerFromInspector(); endInspectorEdit() })
    field.addEventListener('blur', endInspectorEdit)
  }
  window.addEventListener('keydown', (event) => {
    const modifier = event.ctrlKey || event.metaKey
    if (modifier && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo() }
    if (modifier && event.key.toLowerCase() === 'y') { event.preventDefault(); redo() }
    if ((event.key === 'Delete' || event.key === 'Backspace') && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) deleteSelected()
  })
  window.addEventListener('resize', () => { if (state.doc) fitToStage() })
}

installEvents()
refreshUI()
