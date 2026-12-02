import './style.css'
import '../../../../../packages/studio-core/src/studio-ui.css'
import { createLocalDraftStore } from '../../../../../packages/studio-core/src/local-draft-store.js'
import { installDraftHistoryUI } from '../../../../../packages/studio-core/src/draft-history-ui.js'
import { installLaunchScreen } from '../../../../../packages/studio-core/src/launch-screen.js'
import { installTutorial } from './tutorial.js'

const $ = (selector) => document.querySelector(selector)
const draftStore = createLocalDraftStore({ product: 'immagini' })
const els = {
  documentName: $('#documentName'), statusText: $('#statusText'), emptyState: $('#emptyState'),
  artboard: $('#artboard'), stageScroll: $('#stageScroll'), canvas: $('#imageCanvas'),
  selectionCanvas: $('#selectionCanvas'), layerList: $('#layerList'), layerCount: $('#layerCount'),
  openButton: $('#openButton'), emptyOpenButton: $('#emptyOpenButton'), addImageButton: $('#addImageButton'),
  addLayerButton: $('#addLayerButton'), addTextButton: $('#addTextButton'), addShapeButton: $('#addShapeButton'),
  shapeMenu: $('#shapeMenu'), deleteLayerButton: $('#deleteLayerButton'), exportButton: $('#exportButton'),
  rotateLeftButton: $('#rotateLeftButton'), rotateRightButton: $('#rotateRightButton'),
  flipHorizontalButton: $('#flipHorizontalButton'), flipVerticalButton: $('#flipVerticalButton'),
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
  shapeFillEnabledInput: $('#shapeFillEnabledInput'), shapeColorInput: $('#shapeColorInput'),
  shapeStrokeColorInput: $('#shapeStrokeColorInput'), shapeStrokeWidthInput: $('#shapeStrokeWidthInput'),
  removeBackgroundButton: $('#removeBackgroundButton'), brightnessInput: $('#brightnessInput'), brightnessValue: $('#brightnessValue'),
  contrastInput: $('#contrastInput'), contrastValue: $('#contrastValue'), saturationInput: $('#saturationInput'),
  saturationValue: $('#saturationValue'), layerUpButton: $('#layerUpButton'), layerDownButton: $('#layerDownButton'),
  canvasWidthInput: $('#canvasWidthInput'), canvasHeightInput: $('#canvasHeightInput'),
  resizeCanvasButton: $('#resizeCanvasButton'), cropBar: $('#cropBar'), cancelCropButton: $('#cancelCropButton'),
  applyCropButton: $('#applyCropButton'), brushOptions: $('#brushOptions'), brushColorInput: $('#brushColorInput'),
  brushSizeInput: $('#brushSizeInput'), brushSizeValue: $('#brushSizeValue'), lassoBar: $('#lassoBar'),
  lassoHelp: $('#lassoHelp'), cancelLassoButton: $('#cancelLassoButton'),
  isolateLassoButton: $('#isolateLassoButton'), extractLassoButton: $('#extractLassoButton')
}

const state = {
  doc: null, selectedId: null, zoom: 1, tool: 'select', crop: null, lasso: null, drawDraft: null, drag: null,
  brushColor: '#1d2932', brushSize: 8, undo: [], redo: [], inspectorSnapshotOpen: false, toastTimer: 0, heicDecoderPromise: null,
  imageResources: new Map(), imageResourceData: new Map(), backgroundRemovalPipelinePromise: null,
  backgroundRemovalBusyId: null, renderToken: 0, draftTimer: 0, draftSaveQueue: Promise.resolve()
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

function bytesToBase64(bytes) {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  return btoa(binary)
}

function base64ToBytes(value) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function bitmapToPngData(bitmap) {
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  try {
    canvas.getContext('2d').drawImage(bitmap, 0, 0)
    const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Impossibile preparare un livello immagine per il salvataggio locale.')), 'image/png'))
    return `data:image/png;base64,${bytesToBase64(new Uint8Array(await blob.arrayBuffer()))}`
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

async function createDraftSnapshot() {
  if (!state.doc) return null
  const doc = structuredClone(state.doc)
  doc.documentId ||= crypto.randomUUID()
  const resourceKeys = new Set()
  for (const layer of doc.layers) {
    if (layer.type !== 'image') continue
    resourceKeys.add(layer.resourceKey || layer.id)
    if (layer.preCutoutResourceKey) resourceKeys.add(layer.preCutoutResourceKey)
  }
  const resources = {}
  for (const key of resourceKeys) {
    let data = state.imageResourceData.get(key)
    if (!data) {
      const bitmap = state.imageResources.get(key)
      if (!bitmap) throw new Error(`Manca il contenuto del livello “${key}”.`)
      data = await bitmapToPngData(bitmap)
      state.imageResourceData.set(key, data)
    }
    resources[key] = data
  }
  return { documentId: doc.documentId, doc, selectedId: state.selectedId, resources }
}

function scheduleDraftSave() {
  if (!state.doc) return
  window.clearTimeout(state.draftTimer)
  state.draftTimer = window.setTimeout(() => { void saveDraft() }, 900)
}

async function saveDraft() {
  if (!state.doc) return
  let snapshot
  const operation = state.draftSaveQueue.catch(() => {}).then(async () => {
    snapshot = await createDraftSnapshot()
    return draftStore.save(snapshot, { title: snapshot.doc.name })
  })
  state.draftSaveQueue = operation
  try {
    const record = await operation
    if (state.doc?.documentId === record.documentId) setStatus(`Bozza salvata in locale · ${new Date(record.savedAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`)
  } catch (error) {
    console.error(error)
    notify(error.message || 'La bozza locale non è stata salvata. Esporta una copia dell’immagine.')
    setStatus('Bozza locale non salvata · esporta una copia')
  }
}

async function restoreDraft(snapshot) {
  if (!snapshot?.doc || !Array.isArray(snapshot.doc.layers)) throw new Error('La bozza locale non è valida.')
  const width = Number(snapshot.doc.width), height = Number(snapshot.doc.height)
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > MAX_CANVAS_EDGE || height > MAX_CANVAS_EDGE || width * height > MAX_PIXELS) {
    throw new Error('La bozza supera i limiti di dimensione supportati.')
  }
  const keys = new Set()
  for (const layer of snapshot.doc.layers) {
    if (layer.type !== 'image') continue
    keys.add(layer.resourceKey || layer.id)
    if (layer.preCutoutResourceKey) keys.add(layer.preCutoutResourceKey)
  }
  const restored = new Map()
  try {
    for (const key of keys) {
      const data = snapshot.resources?.[key]
      const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(data || '')
      if (!match) throw new Error(`Il livello immagine “${key}” non è incluso nella bozza.`)
      const file = new File([base64ToBytes(match[2])], `${key}.img`, { type: match[1] })
      const decoded = await decodeImage(file)
      restored.set(key, decoded.bitmap)
    }
  } catch (error) {
    restored.forEach((bitmap) => bitmap.close?.())
    throw error
  }
  for (const resource of state.imageResources.values()) resource.close?.()
  state.imageResources.clear()
  state.imageResourceData.clear()
  for (const [key, bitmap] of restored) state.imageResources.set(key, bitmap)
  for (const key of keys) state.imageResourceData.set(key, snapshot.resources[key])
  state.doc = { ...snapshot.doc, documentId: snapshot.documentId || snapshot.doc.documentId || crypto.randomUUID(), layers: snapshot.doc.layers.map((layer) => ({ ...layer })) }
  state.selectedId = state.doc.layers.some((layer) => layer.id === snapshot.selectedId) ? snapshot.selectedId : state.doc.layers.at(-1)?.id || null
  state.undo = []
  state.redo = []
  state.crop = null
  state.lasso = null
  state.drawDraft = null
  setTool('select')
  refreshUI()
  fitToStage()
  setStatus('Bozza locale ripristinata')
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

function imageBitmapForLayer(layer) {
  return state.imageResources.get(layer.resourceKey || layer.id) || null
}

const SHAPE_LABELS = {
  rect: 'Rettangolo', square: 'Quadrato', ellipse: 'Ellisse', circle: 'Cerchio',
  triangle: 'Triangolo', arrow: 'Freccia', line: 'Linea', star: 'Stella', diamond: 'Rombo', hexagon: 'Esagono'
}

function shapeKind(layer) { return layer.type === 'shape' ? layer.shapeKind : layer.type }
function isShapeLayer(layer) { return Boolean(layer && Object.hasOwn(SHAPE_LABELS, shapeKind(layer))) }

function formatLayerType(layer) {
  if (layer.type === 'image') return 'Immagine'
  if (layer.type === 'text') return 'Testo'
  if (layer.type === 'brush') return 'Disegno a mano'
  return SHAPE_LABELS[shapeKind(layer)] || 'Livello'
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

function drawShapePath(context, layer) {
  const x = layer.x, y = layer.y, w = layer.width, h = layer.height
  const kind = shapeKind(layer)
  context.beginPath()
  if (kind === 'rect' || kind === 'square') {
    context.rect(x, y, w, h)
  } else if (kind === 'ellipse' || kind === 'circle') {
    context.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2)
  } else if (kind === 'triangle') {
    context.moveTo(x + w / 2, y)
    context.lineTo(x + w, y + h)
    context.lineTo(x, y + h)
    context.closePath()
  } else if (kind === 'arrow') {
    context.moveTo(x, y + h * .34)
    context.lineTo(x + w * .62, y + h * .34)
    context.lineTo(x + w * .62, y)
    context.lineTo(x + w, y + h / 2)
    context.lineTo(x + w * .62, y + h)
    context.lineTo(x + w * .62, y + h * .66)
    context.lineTo(x, y + h * .66)
    context.closePath()
  } else if (kind === 'line') {
    context.moveTo(x, y + h / 2)
    context.lineTo(x + w, y + h / 2)
  } else if (kind === 'star') {
    const cx = x + w / 2, cy = y + h / 2
    const outer = Math.min(w, h) / 2, inner = outer * .42
    for (let i = 0; i < 10; i += 1) {
      const radius = i % 2 === 0 ? outer : inner
      const angle = -Math.PI / 2 + i * Math.PI / 5
      const px = cx + Math.cos(angle) * radius, py = cy + Math.sin(angle) * radius
      if (i === 0) context.moveTo(px, py)
      else context.lineTo(px, py)
    }
    context.closePath()
  } else if (kind === 'diamond') {
    context.moveTo(x + w / 2, y)
    context.lineTo(x + w, y + h / 2)
    context.lineTo(x + w / 2, y + h)
    context.lineTo(x, y + h / 2)
    context.closePath()
  } else if (kind === 'hexagon') {
    context.moveTo(x + w * .25, y)
    context.lineTo(x + w * .75, y)
    context.lineTo(x + w, y + h / 2)
    context.lineTo(x + w * .75, y + h)
    context.lineTo(x + w * .25, y + h)
    context.lineTo(x, y + h / 2)
    context.closePath()
  }
}

function drawLayer(context, layer) {
  context.save()
  context.globalAlpha = Math.max(0, Math.min(1, Number(layer.opacity ?? 100) / 100))
  if (layer.type === 'image') {
    const bitmap = imageBitmapForLayer(layer)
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
  } else if (isShapeLayer(layer)) {
    drawShapePath(context, layer)
    const kind = shapeKind(layer)
    if (kind !== 'line' && layer.fillEnabled !== false) {
      context.fillStyle = layer.color || '#4c91a9'
      context.fill()
    }
    const strokeWidth = Math.max(0, Number(layer.strokeWidth) || 0)
    if (kind === 'line' || strokeWidth > 0) {
      context.strokeStyle = layer.strokeColor || layer.color || '#204b60'
      context.lineWidth = kind === 'line' && !strokeWidth ? 5 : strokeWidth
      context.lineCap = 'round'
      context.lineJoin = 'round'
      context.stroke()
    }
  } else if (layer.type === 'brush') {
    const points = layer.points || []
    if (points.length) {
      const scaleX = layer.width / Math.max(1, layer.baseWidth || layer.width)
      const scaleY = layer.height / Math.max(1, layer.baseHeight || layer.height)
      context.beginPath()
      for (const [index, point] of points.entries()) {
        const x = layer.x + point.x * layer.width, y = layer.y + point.y * layer.height
        if (index === 0) context.moveTo(x, y)
        else context.lineTo(x, y)
      }
      context.strokeStyle = layer.color || '#1d2932'
      context.lineWidth = (layer.brushSize || 8) * Math.sqrt(scaleX * scaleY)
      context.lineCap = 'round'
      context.lineJoin = 'round'
      if (points.length === 1) {
        context.fillStyle = layer.color || '#1d2932'
        context.beginPath()
        context.arc(layer.x + points[0].x * layer.width, layer.y + points[0].y * layer.height, context.lineWidth / 2, 0, Math.PI * 2)
        context.fill()
      } else context.stroke()
    }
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
  if (state.tool === 'lasso' && state.lasso?.points?.length) {
    const { points, drawing } = state.lasso
    context.beginPath()
    points.forEach((point, index) => index === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y))
    if (!drawing && points.length > 2) context.closePath()
    context.strokeStyle = '#fff'
    context.lineWidth = 2 / state.zoom
    context.setLineDash([8 / state.zoom, 4 / state.zoom])
    context.stroke()
    context.setLineDash([])
    return
  }
  if (state.drawDraft?.points?.length) {
    const points = state.drawDraft.points
    context.beginPath()
    points.forEach((point, index) => index === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y))
    context.strokeStyle = state.drawDraft.tool === 'eraser' ? 'rgba(215,83,83,.72)' : state.drawDraft.color
    context.lineWidth = Math.max(1, state.drawDraft.size)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    if (points.length === 1) {
      context.beginPath()
      context.arc(points[0].x, points[0].y, Math.max(1, state.drawDraft.size) / 2, 0, Math.PI * 2)
      context.fillStyle = state.drawDraft.tool === 'eraser' ? 'rgba(215,83,83,.72)' : state.drawDraft.color
      context.fill()
    } else context.stroke()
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
  scheduleDraftSave()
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
    const kind = shapeKind(layer)
    icon.textContent = ({ image: '▧', text: 'T', brush: '✎', rect: '▱', square: '□', ellipse: '⬭', circle: '◯', triangle: '△', arrow: '➜', line: '／', star: '☆', diamond: '◇', hexagon: '⬡' })[layer.type === 'shape' ? kind : layer.type] || '◈'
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
  els.shapeControls.classList.toggle('is-hidden', !isShapeLayer(layer))
  els.imageControls.classList.toggle('is-hidden', layer.type !== 'image')
  if (layer.type === 'text') {
    els.textValueInput.value = layer.text
    els.fontSizeInput.value = String(layer.fontSize)
    els.textColorInput.value = layer.color || '#17232e'
    els.boldInput.checked = Boolean(layer.bold)
  }
  if (isShapeLayer(layer)) {
    const kind = shapeKind(layer)
    els.shapeFillEnabledInput.checked = kind !== 'line' && layer.fillEnabled !== false
    els.shapeFillEnabledInput.disabled = kind === 'line'
    els.shapeColorInput.value = layer.color || '#4c91a9'
    els.shapeColorInput.disabled = kind === 'line' || layer.fillEnabled === false
    els.shapeStrokeColorInput.value = layer.strokeColor || '#204b60'
    els.shapeStrokeWidthInput.value = String(layer.strokeWidth ?? (kind === 'line' ? 5 : 0))
  }
  if (layer.type === 'image') {
    els.removeBackgroundButton.disabled = Boolean(state.backgroundRemovalBusyId)
    els.removeBackgroundButton.textContent = state.backgroundRemovalBusyId === layer.id
      ? 'Scontorno in corso…'
      : layer.backgroundRemoved ? 'Ripristina originale' : 'Rimuovi sfondo'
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

function updateToolControls() {
  const layer = selectedLayer()
  const hasDocument = Boolean(state.doc)
  const hasImage = layer?.type === 'image'
  els.rotateLeftButton.disabled = !hasImage
  els.rotateRightButton.disabled = !hasImage
  els.flipHorizontalButton.disabled = !hasImage
  els.flipVerticalButton.disabled = !hasImage
  document.querySelector('[data-tool="crop"]').disabled = !hasDocument
  document.querySelector('[data-tool="brush"]').disabled = !hasDocument
  document.querySelector('[data-tool="eyedropper"]').disabled = !hasDocument
  document.querySelector('[data-tool="eraser"]').disabled = !hasImage
  document.querySelector('[data-tool="lasso"]').disabled = !hasImage
  els.brushOptions.classList.toggle('is-hidden', !['brush', 'eraser'].includes(state.tool))
  els.brushColorInput.value = state.brushColor
  els.brushSizeInput.value = String(state.brushSize)
  els.brushSizeValue.textContent = `${state.brushSize} px`
  const validLasso = state.lasso && !state.lasso.drawing && state.lasso.points.length > 2 && hasImage
  els.isolateLassoButton.disabled = !validLasso
  els.extractLassoButton.disabled = !validLasso
  els.lassoHelp.textContent = validLasso
    ? 'Area selezionata: isolala sul livello o copiala in un nuovo livello.'
    : hasImage ? 'Traccia un contorno libero attorno all’area da modificare.' : 'Seleziona prima un livello immagine.'
}

function refreshUI() {
  const hasDocument = Boolean(state.doc)
  els.emptyState.classList.toggle('is-hidden', hasDocument)
  els.artboard.classList.toggle('is-hidden', !hasDocument)
  els.documentName.textContent = hasDocument ? state.doc.name : 'Nuovo progetto'
  renderLayers()
  renderInspector()
  updateToolControls()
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
  return { bitmap, mimeType, name: file.name || 'immagine', bytes }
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
    state.imageResourceData.clear()
    const id = crypto.randomUUID()
    state.imageResources.set(id, decoded.bitmap)
    state.imageResourceData.set(id, `data:${decoded.mimeType};base64,${bytesToBase64(decoded.bytes)}`)
    state.doc = {
      documentId: crypto.randomUUID(), name: decoded.name.replace(/\.[^.]+$/, '') || 'Nuovo progetto',
      width: decoded.bitmap.width, height: decoded.bitmap.height,
      layers: [makeLayer('image', {
        id, resourceKey: id, name: decoded.name, x: 0, y: 0, width: decoded.bitmap.width, height: decoded.bitmap.height,
        brightness: 100, contrast: 100, saturation: 100, sourceMime: decoded.mimeType
      })]
    }
    state.selectedId = id
    state.undo = []
    state.redo = []
    state.crop = null
    state.lasso = null
    state.drawDraft = null
    setTool('select')
    refreshUI()
    fitToStage()
    setStatus(`${decoded.bitmap.width} × ${decoded.bitmap.height} px · file locale`)
    return true
  } catch (error) {
    console.error(error)
    notify(error.message || 'Non è stato possibile aprire l’immagine.')
    setStatus('Immagine non aperta')
    return false
  }
}

async function addImageLayer(file) {
  if (!state.doc || !file) return
  try {
    setStatus('Caricamento del livello…')
    const decoded = await decodeImage(file)
    const id = crypto.randomUUID()
    state.imageResources.set(id, decoded.bitmap)
    state.imageResourceData.set(id, `data:${decoded.mimeType};base64,${bytesToBase64(decoded.bytes)}`)
    const scale = Math.min(1, state.doc.width * 0.48 / decoded.bitmap.width, state.doc.height * 0.48 / decoded.bitmap.height)
    const width = Math.max(1, decoded.bitmap.width * scale)
    const height = Math.max(1, decoded.bitmap.height * scale)
    if (state.tool !== 'select') setTool('select')
    pushHistory()
    const layer = makeLayer('image', {
      id, resourceKey: id, name: decoded.name, x: (state.doc.width - width) / 2, y: (state.doc.height - height) / 2,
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
  if (state.tool !== 'select') setTool('select')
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

function addShape(kind) {
  if (!state.doc) return
  if (state.tool !== 'select') setTool('select')
  pushHistory()
  let width = Math.max(80, Math.min(260, state.doc.width * 0.24))
  let height = Math.max(80, Math.min(180, state.doc.height * 0.2))
  if (kind === 'square' || kind === 'circle' || kind === 'star') {
    const size = Math.min(width, height)
    width = size
    height = size
  }
  const layer = makeLayer('shape', {
    shapeKind: kind, name: SHAPE_LABELS[kind], color: '#4c91a9', fillEnabled: kind !== 'line',
    strokeColor: '#204b60', strokeWidth: kind === 'line' ? 5 : 0,
    x: (state.doc.width - width) / 2, y: (state.doc.height - height) / 2, width, height
  })
  state.doc.layers.push(layer)
  state.selectedId = layer.id
  refreshUI()
  setStatus(`${formatLayerType(layer)} aggiunto`)
}

function canvasToBlob(canvas, mimeType = 'image/png') {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Non è stato possibile preparare i pixel dell’immagine.')), mimeType)
  })
}

async function getBackgroundRemovalPipeline() {
  if (!state.backgroundRemovalPipelinePromise) {
    state.backgroundRemovalPipelinePromise = (async () => {
      setStatus('Caricamento del modello AI…')
      const runtimeUrl = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
      const { pipeline, env } = await import(/* @vite-ignore */ runtimeUrl)
      env.useBrowserCache = true
      env.cacheKey = 'studio-immagini-bg-removal'
      return pipeline('background-removal', 'Xenova/modnet', {
        dtype: 'fp32',
        progress_callback: (progress) => {
          if (progress?.status === 'progress' && Number.isFinite(progress.progress)) {
            setStatus(`Scaricamento modello AI · ${Math.round(progress.progress)}%`)
          }
        }
      })
    })().catch((error) => {
      state.backgroundRemovalPipelinePromise = null
      throw error
    })
  }
  return state.backgroundRemovalPipelinePromise
}

async function removeBackground() {
  const layer = selectedLayer()
  if (!state.doc || layer?.type !== 'image' || state.backgroundRemovalBusyId) return
  if (layer.backgroundRemoved) {
    pushHistory()
    layer.resourceKey = layer.preCutoutResourceKey || layer.id
    layer.preCutoutResourceKey = null
    layer.backgroundRemoved = false
    refreshUI()
    setStatus('Immagine originale ripristinata')
    return
  }
  const source = imageBitmapForLayer(layer)
  if (!source) { notify('Immagine originale non disponibile.'); return }

  state.backgroundRemovalBusyId = layer.id
  renderInspector()
  try {
    const inputCanvas = document.createElement('canvas')
    inputCanvas.width = source.width
    inputCanvas.height = source.height
    inputCanvas.getContext('2d').drawImage(source, 0, 0)
    const inputBlob = await canvasToBlob(inputCanvas)
    inputCanvas.width = 0
    inputCanvas.height = 0

    const remover = await getBackgroundRemovalPipeline()
    setStatus('Rimozione dello sfondo…')
    const result = await remover(inputBlob)
    const output = Array.isArray(result) ? result[0] : result
    const cutoutBlob = typeof output?.toBlob === 'function'
      ? await output.toBlob()
      : output?.toCanvas ? await canvasToBlob(output.toCanvas()) : null
    if (!cutoutBlob) throw new Error('Il modello non ha restituito un’immagine trasparente valida.')
    let bitmap = await createImageBitmap(cutoutBlob)
    if (bitmap.width !== source.width || bitmap.height !== source.height) {
      const resized = document.createElement('canvas')
      resized.width = source.width
      resized.height = source.height
      resized.getContext('2d').drawImage(bitmap, 0, 0, resized.width, resized.height)
      bitmap.close?.()
      bitmap = await createImageBitmap(await canvasToBlob(resized))
      resized.width = 0
      resized.height = 0
    }
    if (!state.doc.layers.some((entry) => entry.id === layer.id)) return
    pushHistory()
    const key = crypto.randomUUID()
    state.imageResources.set(key, bitmap)
    layer.preCutoutResourceKey = layer.resourceKey || layer.id
    layer.resourceKey = key
    layer.backgroundRemoved = true
    refreshUI()
    setStatus('Sfondo rimosso · modifica annullabile')
  } catch (error) {
    console.error(error)
    notify('Non è stato possibile rimuovere lo sfondo. Controlla la connessione e riprova.')
    setStatus('Scontorno non riuscito')
  } finally {
    state.backgroundRemovalBusyId = null
    renderInspector()
  }
}

async function transformBitmap(source, operation) {
  const rotates = operation === 'rotate-left' || operation === 'rotate-right'
  const output = document.createElement('canvas')
  output.width = rotates ? source.height : source.width
  output.height = rotates ? source.width : source.height
  const context = output.getContext('2d')
  if (operation === 'rotate-right') {
    context.translate(output.width, 0)
    context.rotate(Math.PI / 2)
  } else if (operation === 'rotate-left') {
    context.translate(0, output.height)
    context.rotate(-Math.PI / 2)
  } else if (operation === 'flip-horizontal') {
    context.translate(output.width, 0)
    context.scale(-1, 1)
  } else if (operation === 'flip-vertical') {
    context.translate(0, output.height)
    context.scale(1, -1)
  }
  context.drawImage(source, 0, 0)
  const result = await createImageBitmap(await canvasToBlob(output))
  output.width = 0
  output.height = 0
  return result
}

async function transformSelectedImage(operation) {
  const layer = selectedLayer()
  const source = layer?.type === 'image' ? imageBitmapForLayer(layer) : null
  if (!source) return
  try {
    setStatus('Trasformazione immagine…')
    const transformed = await transformBitmap(source, operation)
    const previousCutout = layer.backgroundRemoved && layer.preCutoutResourceKey
      ? state.imageResources.get(layer.preCutoutResourceKey) : null
    const transformedBeforeCutout = previousCutout ? await transformBitmap(previousCutout, operation) : null
    if (!state.doc.layers.some((entry) => entry.id === layer.id)) { transformed.close?.(); transformedBeforeCutout?.close?.(); return }
    pushHistory()
    const key = crypto.randomUUID()
    state.imageResources.set(key, transformed)
    layer.resourceKey = key
    if (transformedBeforeCutout) {
      const beforeKey = crypto.randomUUID()
      state.imageResources.set(beforeKey, transformedBeforeCutout)
      layer.preCutoutResourceKey = beforeKey
    }
    if (operation === 'rotate-left' || operation === 'rotate-right') {
      const centerX = layer.x + layer.width / 2, centerY = layer.y + layer.height / 2
      ;[layer.width, layer.height] = [layer.height, layer.width]
      layer.x = centerX - layer.width / 2
      layer.y = centerY - layer.height / 2
    }
    refreshUI()
    setStatus(({ 'rotate-left': 'Immagine ruotata a sinistra', 'rotate-right': 'Immagine ruotata a destra', 'flip-horizontal': 'Immagine ribaltata orizzontalmente', 'flip-vertical': 'Immagine ribaltata verticalmente' })[operation])
  } catch (error) {
    console.error(error)
    notify('Non è stato possibile trasformare l’immagine.')
    setStatus('Trasformazione non riuscita')
  }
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
  state.lasso = null
  state.drawDraft = null
  els.cropBar.classList.toggle('is-hidden', tool !== 'crop')
  els.lassoBar.classList.toggle('is-hidden', tool !== 'lasso')
  els.applyCropButton.disabled = true
  document.querySelectorAll('[data-tool]').forEach((button) => button.classList.toggle('is-active', button.dataset.tool === tool))
  updateToolControls()
  drawSelection()
  if (tool === 'crop') setStatus('Definisci l’area da conservare')
  else if (tool === 'brush') setStatus('Disegna sull’area di lavoro')
  else if (tool === 'eraser') setStatus('Cancella parti del livello immagine selezionato')
  else if (tool === 'eyedropper') setStatus('Fai clic su un colore da campionare')
  else if (tool === 'lasso') setStatus('Traccia un contorno libero')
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

function clampDocumentPoint(point) {
  return { x: Math.max(0, Math.min(state.doc.width, point.x)), y: Math.max(0, Math.min(state.doc.height, point.y)) }
}

function addDraftPoint(collection, point) {
  const previous = collection.at(-1)
  if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) >= 1) collection.push(point)
}

function sampleColor(point) {
  // Use the actual backing-store/document ratio. It stays correct when the canvas
  // is capped for very large documents or the device pixel ratio changes.
  const pixelX = Math.max(0, Math.min(els.canvas.width - 1, Math.floor(point.x * els.canvas.width / state.doc.width)))
  const pixelY = Math.max(0, Math.min(els.canvas.height - 1, Math.floor(point.y * els.canvas.height / state.doc.height)))
  let sample
  try { sample = els.canvas.getContext('2d', { willReadFrequently: true }).getImageData(pixelX, pixelY, 1, 1).data }
  catch (error) { console.error('Lettura del colore non riuscita', error); notify('Non riesco a leggere il colore in questo punto. Riprova sul livello visibile.'); return }
  const [red, green, blue, alpha] = sample
  if (!alpha) { notify('Nessun colore visibile in questo punto.'); return }
  const color = `#${[red, green, blue].map((part) => part.toString(16).padStart(2, '0')).join('')}`
  state.brushColor = color
  els.brushColorInput.value = color
  const layer = selectedLayer()
  if (layer?.type === 'text' || isShapeLayer(layer)) {
    pushHistory()
    if (layer.type === 'text') layer.color = color
    else { layer.color = color; layer.fillEnabled = true }
    refreshUI()
  }
  setStatus(`Colore campionato · ${color.toUpperCase()}`)
}

function addBrushStroke(draft) {
  const points = draft.points
  if (!points.length) return
  const minX = Math.min(...points.map((point) => point.x))
  const minY = Math.min(...points.map((point) => point.y))
  const width = Math.max(1, Math.max(...points.map((point) => point.x)) - minX)
  const height = Math.max(1, Math.max(...points.map((point) => point.y)) - minY)
  const layer = makeLayer('brush', {
    name: 'Disegno a mano', x: minX, y: minY, width, height, baseWidth: width, baseHeight: height,
    points: points.map((point) => ({ x: width === 1 ? 0.5 : (point.x - minX) / width, y: height === 1 ? 0.5 : (point.y - minY) / height })),
    color: draft.color, brushSize: draft.size
  })
  pushHistory()
  state.doc.layers.push(layer)
  state.selectedId = layer.id
  refreshUI()
  setStatus('Tratto aggiunto come livello spostabile')
}

async function eraseStrokeFromBitmap(source, layer, points, size) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d')
  context.drawImage(source, 0, 0)
  context.globalCompositeOperation = 'destination-out'
  context.lineCap = 'round'
  context.lineJoin = 'round'
  const scaleX = source.width / Math.max(1, layer.width)
  const scaleY = source.height / Math.max(1, layer.height)
  context.lineWidth = Math.max(1, size * Math.sqrt(scaleX * scaleY))
  context.beginPath()
  points.forEach((point, index) => {
    const x = (point.x - layer.x) * scaleX, y = (point.y - layer.y) * scaleY
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  })
  if (points.length === 1) {
    context.beginPath()
    context.arc((points[0].x - layer.x) * scaleX, (points[0].y - layer.y) * scaleY, context.lineWidth / 2, 0, Math.PI * 2)
    context.fill()
  } else context.stroke()
  const bitmap = await createImageBitmap(await canvasToBlob(canvas))
  canvas.width = 0
  canvas.height = 0
  return bitmap
}

async function finishEraseStroke(draft) {
  const layer = state.doc?.layers.find((entry) => entry.id === draft.layerId)
  const source = layer?.type === 'image' ? imageBitmapForLayer(layer) : null
  if (!source || !draft.points.length) return
  try {
    setStatus('Applicazione della gomma…')
    const erased = await eraseStrokeFromBitmap(source, layer, draft.points, draft.size)
    const beforeCutout = layer.backgroundRemoved && layer.preCutoutResourceKey
      ? state.imageResources.get(layer.preCutoutResourceKey) : null
    const erasedBeforeCutout = beforeCutout ? await eraseStrokeFromBitmap(beforeCutout, layer, draft.points, draft.size) : null
    if (!state.doc.layers.some((entry) => entry.id === layer.id)) { erased.close?.(); erasedBeforeCutout?.close?.(); return }
    pushHistory()
    const key = crypto.randomUUID()
    state.imageResources.set(key, erased)
    layer.resourceKey = key
    if (erasedBeforeCutout) {
      const beforeKey = crypto.randomUUID()
      state.imageResources.set(beforeKey, erasedBeforeCutout)
      layer.preCutoutResourceKey = beforeKey
    }
    refreshUI()
    setStatus('Gomma applicata · modifica annullabile')
  } catch (error) {
    console.error(error)
    notify('Non è stato possibile applicare la gomma.')
    setStatus('Gomma non applicata')
  }
}

async function applyLassoMask(source, layer, points, mode) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d')
  context.drawImage(source, 0, 0)
  context.globalCompositeOperation = mode === 'inside' ? 'destination-in' : 'destination-out'
  context.beginPath()
  points.forEach((point, index) => {
    const x = (point.x - layer.x) / Math.max(1, layer.width) * source.width
    const y = (point.y - layer.y) / Math.max(1, layer.height) * source.height
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  })
  context.closePath()
  context.fill()
  const bitmap = await createImageBitmap(await canvasToBlob(canvas))
  canvas.width = 0
  canvas.height = 0
  return bitmap
}

async function applyLassoSelection(extract) {
  const layer = selectedLayer()
  const points = state.lasso?.points
  const source = layer?.type === 'image' ? imageBitmapForLayer(layer) : null
  if (!state.doc || !source || !points || points.length < 3) return
  try {
    setStatus(extract ? 'Copia dell’area selezionata…' : 'Isolamento dell’area selezionata…')
    const result = await applyLassoMask(source, layer, points, 'inside')
    let beforeCutoutResult = null
    if (!extract && layer.backgroundRemoved && layer.preCutoutResourceKey) {
      const beforeCutout = state.imageResources.get(layer.preCutoutResourceKey)
      if (beforeCutout) beforeCutoutResult = await applyLassoMask(beforeCutout, layer, points, 'inside')
    }
    if (!state.doc.layers.some((entry) => entry.id === layer.id)) { result.close?.(); beforeCutoutResult?.close?.(); return }
    pushHistory()
    if (extract) {
      const key = crypto.randomUUID()
      state.imageResources.set(key, result)
      const duplicate = makeLayer('image', {
        resourceKey: key, name: `Selezione · ${layer.name || 'immagine'}`,
        x: layer.x, y: layer.y, width: layer.width, height: layer.height,
        brightness: layer.brightness ?? 100, contrast: layer.contrast ?? 100, saturation: layer.saturation ?? 100,
        sourceMime: 'image/png'
      })
      state.doc.layers.push(duplicate)
      state.selectedId = duplicate.id
    } else {
      const key = crypto.randomUUID()
      state.imageResources.set(key, result)
      layer.resourceKey = key
      if (beforeCutoutResult) {
        const beforeKey = crypto.randomUUID()
        state.imageResources.set(beforeKey, beforeCutoutResult)
        layer.preCutoutResourceKey = beforeKey
      }
      state.selectedId = layer.id
    }
    state.lasso = null
    setTool('select')
    refreshUI()
    setStatus(extract ? 'Area copiata in un nuovo livello' : 'Livello isolato sulla selezione')
  } catch (error) {
    console.error(error)
    notify('Non è stato possibile applicare la selezione.')
    setStatus('Selezione non applicata')
  }
}

function cropFromPoints(a, b) {
  return {
    x: Math.max(0, Math.min(a.x, b.x)), y: Math.max(0, Math.min(a.y, b.y)),
    width: Math.min(state.doc.width, Math.abs(b.x - a.x)), height: Math.min(state.doc.height, Math.abs(b.y - a.y))
  }
}

function onPointerDown(event) {
  if (!state.doc || event.button !== 0) return
  const point = clampDocumentPoint(localPoint(event))
  if (state.tool === 'crop') {
    state.crop = { x: point.x, y: point.y, width: 0, height: 0, startX: point.x, startY: point.y }
    els.artboard.setPointerCapture(event.pointerId)
    drawSelection()
    return
  }
  if (state.tool === 'lasso') {
    if (selectedLayer()?.type !== 'image') return
    state.lasso = { points: [point], drawing: true }
    els.artboard.setPointerCapture(event.pointerId)
    drawSelection()
    updateToolControls()
    return
  }
  if (state.tool === 'brush' || state.tool === 'eraser') {
    const imageLayer = selectedLayer()
    if (state.tool === 'eraser' && imageLayer?.type !== 'image') return
    state.drawDraft = {
      tool: state.tool, layerId: imageLayer?.id, points: [point], color: state.brushColor, size: state.brushSize
    }
    els.artboard.setPointerCapture(event.pointerId)
    drawSelection()
    return
  }
  if (state.tool === 'eyedropper') { sampleColor(point); return }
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
    updateToolControls()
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
  const point = clampDocumentPoint(localPoint(event))
  if (state.tool === 'crop' && state.crop) {
    const start = { x: state.crop.startX, y: state.crop.startY }
    state.crop = { ...cropFromPoints(start, point), startX: start.x, startY: start.y }
    els.applyCropButton.disabled = state.crop.width < 8 || state.crop.height < 8
    drawSelection()
    return
  }
  if (state.tool === 'lasso' && state.lasso?.drawing) {
    addDraftPoint(state.lasso.points, point)
    drawSelection()
    return
  }
  if (state.drawDraft) {
    addDraftPoint(state.drawDraft.points, point)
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

async function onPointerUp() {
  if (state.tool === 'crop' && state.crop) {
    state.crop.width = Math.max(0, Math.min(state.doc.width - state.crop.x, state.crop.width))
    state.crop.height = Math.max(0, Math.min(state.doc.height - state.crop.y, state.crop.height))
  }
  if (state.tool === 'lasso' && state.lasso?.drawing) {
    state.lasso.drawing = false
    if (state.lasso.points.length < 3) state.lasso = null
    updateToolControls()
    drawSelection()
  }
  if (state.drawDraft) {
    const draft = state.drawDraft
    state.drawDraft = null
    drawSelection()
    if (draft.tool === 'brush') addBrushStroke(draft)
    else if (draft.tool === 'eraser') await finishEraseStroke(draft)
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
  if (isShapeLayer(layer)) {
    layer.fillEnabled = layer.shapeKind === 'line' ? false : els.shapeFillEnabledInput.checked
    layer.color = els.shapeColorInput.value
    layer.strokeColor = els.shapeStrokeColorInput.value
    layer.strokeWidth = Math.max(0, Math.min(100, Number(els.shapeStrokeWidthInput.value) || 0))
    els.shapeColorInput.disabled = layer.shapeKind === 'line' || !layer.fillEnabled
  }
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

function renderDocumentCanvas(flatten = false) {
  const output = document.createElement('canvas')
  output.width = state.doc.width
  output.height = state.doc.height
  const context = output.getContext('2d', { alpha: !flatten })
  if (flatten) {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, output.width, output.height)
  }
  for (const layer of state.doc.layers) drawLayer(context, layer)
  return output
}

function xmlEscape(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character])
}

function shapeSvg(layer) {
  const x = layer.x, y = layer.y, w = layer.width, h = layer.height
  const kind = shapeKind(layer)
  const fill = kind !== 'line' && layer.fillEnabled !== false ? xmlEscape(layer.color || '#4c91a9') : 'none'
  const strokeWidth = Math.max(0, Number(layer.strokeWidth) || 0)
  const stroke = kind === 'line' || strokeWidth > 0 ? xmlEscape(layer.strokeColor || layer.color || '#204b60') : 'none'
  const strokeAttrs = `stroke="${stroke}" stroke-width="${kind === 'line' && !strokeWidth ? 5 : strokeWidth}" stroke-linecap="round" stroke-linejoin="round"`
  if (kind === 'rect' || kind === 'square') return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${strokeAttrs}/>`
  if (kind === 'ellipse' || kind === 'circle') return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" ${strokeAttrs}/>`
  const points = {
    triangle: [[x + w / 2, y], [x + w, y + h], [x, y + h]],
    arrow: [[x, y + h * .34], [x + w * .62, y + h * .34], [x + w * .62, y], [x + w, y + h / 2], [x + w * .62, y + h], [x + w * .62, y + h * .66], [x, y + h * .66]],
    diamond: [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]],
    hexagon: [[x + w * .25, y], [x + w * .75, y], [x + w, y + h / 2], [x + w * .75, y + h], [x + w * .25, y + h], [x, y + h / 2]]
  }
  if (kind === 'star') {
    const cx = x + w / 2, cy = y + h / 2, outer = Math.min(w, h) / 2, inner = outer * .42
    points.star = Array.from({ length: 10 }, (_, i) => {
      const radius = i % 2 === 0 ? outer : inner, angle = -Math.PI / 2 + i * Math.PI / 5
      return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]
    })
  }
  if (kind === 'line') return `<path d="M ${x} ${y + h / 2} L ${x + w} ${y + h / 2}" fill="none" ${strokeAttrs}/>`
  const vertices = points[kind]
  if (!vertices) return ''
  const data = vertices.map(([px, py]) => `${px},${py}`).join(' ')
  return `<polygon points="${data}" fill="${fill}" ${strokeAttrs}/>`
}

async function makeSvgBlob() {
  const context = document.createElement('canvas').getContext('2d')
  const elements = []
  for (const layer of state.doc.layers) {
    const opacity = Math.max(0, Math.min(1, Number(layer.opacity ?? 100) / 100))
    if (layer.type === 'image') {
      const bitmap = imageBitmapForLayer(layer)
      if (!bitmap) continue
      const imageCanvas = document.createElement('canvas')
      imageCanvas.width = bitmap.width
      imageCanvas.height = bitmap.height
      const imageContext = imageCanvas.getContext('2d')
      imageContext.filter = `brightness(${layer.brightness ?? 100}%) contrast(${layer.contrast ?? 100}%) saturate(${layer.saturation ?? 100}%)`
      imageContext.drawImage(bitmap, 0, 0)
      const data = imageCanvas.toDataURL('image/png')
      imageCanvas.width = 0
      imageCanvas.height = 0
      elements.push(`<image x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" opacity="${opacity}" href="${data}"/>`)
      continue
    }
    if (isShapeLayer(layer)) {
      elements.push(`<g opacity="${opacity}">${shapeSvg(layer)}</g>`)
      continue
    }
    if (layer.type === 'brush') {
      const points = layer.points || []
      const scaleX = layer.width / Math.max(1, layer.baseWidth || layer.width)
      const scaleY = layer.height / Math.max(1, layer.baseHeight || layer.height)
      const strokeWidth = (layer.brushSize || 8) * Math.sqrt(scaleX * scaleY)
      if (points.length === 1) {
        elements.push(`<circle cx="${layer.x + points[0].x * layer.width}" cy="${layer.y + points[0].y * layer.height}" r="${strokeWidth / 2}" fill="${xmlEscape(layer.color || '#1d2932')}" opacity="${opacity}"/>`)
      } else {
        const path = points.map((point, index) => `${index ? 'L' : 'M'} ${layer.x + point.x * layer.width} ${layer.y + point.y * layer.height}`).join(' ')
        elements.push(`<path d="${path}" fill="none" stroke="${xmlEscape(layer.color || '#1d2932')}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`)
      }
      continue
    }
    if (layer.type === 'text') {
      context.font = `${layer.bold ? '700' : '400'} ${layer.fontSize}px ${layer.fontFamily || 'Arial'}`
      const lines = textLines(layer, context)
      const spans = lines.map((line, index) => `<tspan x="${layer.x}" y="${layer.y + layer.fontSize * .9 + index * layer.fontSize * 1.22}">${xmlEscape(line)}</tspan>`).join('')
      elements.push(`<text fill="${xmlEscape(layer.color || '#17232e')}" font-family="${xmlEscape(layer.fontFamily || 'Arial')}" font-size="${layer.fontSize}" font-weight="${layer.bold ? 700 : 400}" opacity="${opacity}">${spans}</text>`)
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${state.doc.width}" height="${state.doc.height}" viewBox="0 0 ${state.doc.width} ${state.doc.height}">${elements.join('')}</svg>`
  return new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
}

function encodeBmp(canvas) {
  const width = canvas.width, height = canvas.height
  const stride = Math.ceil(width * 3 / 4) * 4
  const pixelBytes = stride * height
  const bytes = new Uint8Array(54 + pixelBytes)
  const view = new DataView(bytes.buffer)
  view.setUint8(0, 0x42); view.setUint8(1, 0x4d)
  view.setUint32(2, bytes.byteLength, true)
  view.setUint32(10, 54, true)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true); view.setInt32(22, height, true)
  view.setUint16(26, 1, true); view.setUint16(28, 24, true)
  view.setUint32(34, pixelBytes, true)
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
  let offset = 54
  for (let y = height - 1; y >= 0; y -= 1) {
    const rowStart = offset
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      const alpha = pixels[index + 3] / 255
      bytes[offset++] = Math.round(pixels[index + 2] * alpha + 255 * (1 - alpha))
      bytes[offset++] = Math.round(pixels[index + 1] * alpha + 255 * (1 - alpha))
      bytes[offset++] = Math.round(pixels[index] * alpha + 255 * (1 - alpha))
    }
    offset = rowStart + stride
  }
  return new Blob([bytes], { type: 'image/bmp' })
}

async function makeFileFromCanvas(mimeType) {
  if (mimeType === 'image/svg+xml') return makeSvgBlob()
  const flatten = mimeType === 'image/jpeg' || mimeType === 'image/bmp'
  const output = renderDocumentCanvas(flatten)
  if (mimeType === 'image/bmp') {
    const blob = encodeBmp(output)
    output.width = 0
    output.height = 0
    return blob
  }
  return new Promise((resolve, reject) => {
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
  if (!mimeType) { notify('Scegli un formato di esportazione.'); return }
  try {
    setStatus('Preparazione dell’esportazione…')
    const blob = await makeFileFromCanvas(mimeType)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const extension = ({ 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' })[mimeType] || mimeType.split('/')[1]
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
    const action = addAsLayer ? addImageLayer(file) : loadAsProject(file)
    Promise.resolve(action).finally(() => { input.value = '' })
  })
}

function fileFromDesktopPayload(payload) {
  if (!payload || payload.canceled || !payload.file) return null
  const file = payload.file
  const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes || [])
  if (!bytes.byteLength) throw new Error('Il file selezionato è vuoto o il sistema non ha restituito i dati.')
  return { name: file.name || 'immagine', type: file.type || file.mimeType || '', bytes }
}

async function openFromDesktop(addAsLayer) {
  try {
    const payload = await window.studioImages.openImage()
    if (payload?.error) throw new Error(payload.error)
    const file = fileFromDesktopPayload(payload)
    if (!file) return
    if (addAsLayer) await addImageLayer(file)
    else await loadAsProject(file)
  } catch (error) {
    console.error(error)
    notify(error.message || 'Non è stato possibile aprire l’immagine.')
  }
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
  els.rotateLeftButton.addEventListener('click', () => transformSelectedImage('rotate-left'))
  els.rotateRightButton.addEventListener('click', () => transformSelectedImage('rotate-right'))
  els.flipHorizontalButton.addEventListener('click', () => transformSelectedImage('flip-horizontal'))
  els.flipVerticalButton.addEventListener('click', () => transformSelectedImage('flip-vertical'))
  els.addShapeButton.addEventListener('click', () => {
    const open = els.shapeMenu.classList.contains('is-hidden')
    els.shapeMenu.classList.toggle('is-hidden', !open)
    els.addShapeButton.setAttribute('aria-expanded', String(open))
  })
  els.shapeMenu.querySelectorAll('[data-shape-kind]').forEach((button) => button.addEventListener('click', () => {
    addShape(button.dataset.shapeKind)
    els.shapeMenu.classList.add('is-hidden')
    els.addShapeButton.setAttribute('aria-expanded', 'false')
  }))
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('.shape-menu-wrap')) {
      els.shapeMenu.classList.add('is-hidden')
      els.addShapeButton.setAttribute('aria-expanded', 'false')
    }
  })
  els.removeBackgroundButton.addEventListener('click', removeBackground)
  els.layerUpButton.addEventListener('click', () => moveSelectedLayer(1))
  els.layerDownButton.addEventListener('click', () => moveSelectedLayer(-1))
  els.resizeCanvasButton.addEventListener('click', resizeCanvas)
  els.cancelCropButton.addEventListener('click', () => setTool('select'))
  els.applyCropButton.addEventListener('click', applyCrop)
  els.cancelLassoButton.addEventListener('click', () => setTool('select'))
  els.isolateLassoButton.addEventListener('click', () => applyLassoSelection(false))
  els.extractLassoButton.addEventListener('click', () => applyLassoSelection(true))
  els.brushColorInput.addEventListener('input', () => { state.brushColor = els.brushColorInput.value })
  els.brushSizeInput.addEventListener('input', () => {
    state.brushSize = Number(els.brushSizeInput.value) || 8
    els.brushSizeValue.textContent = `${state.brushSize} px`
  })
  els.zoomOutButton.addEventListener('click', () => { if (state.doc) { state.zoom = Math.max(0.04, state.zoom / 1.2); render() } })
  els.zoomInButton.addEventListener('click', () => { if (state.doc) { state.zoom = Math.min(2, state.zoom * 1.2); render() } })
  els.fitButton.addEventListener('click', fitToStage)
  document.querySelectorAll('[data-tool]').forEach((button) => button.addEventListener('click', () => setTool(button.dataset.tool)))
  onFileInput(els.openImageInput, false)
  onFileInput(els.addImageInput, true)

  if (window.studioImages?.openImage) {
    els.openButton.addEventListener('click', (event) => { event.preventDefault(); openFromDesktop(false) })
    els.emptyOpenButton.addEventListener('click', (event) => { event.preventDefault(); openFromDesktop(false) })
    els.addImageButton.addEventListener('click', (event) => { event.preventDefault(); if (state.doc) openFromDesktop(true) })
    els.addLayerButton.addEventListener('click', (event) => { event.preventDefault(); if (state.doc) openFromDesktop(true) })
  }

  els.artboard.addEventListener('pointerdown', onPointerDown)
  els.artboard.addEventListener('pointermove', onPointerMove)
  els.artboard.addEventListener('pointerup', onPointerUp)
  els.artboard.addEventListener('pointercancel', onPointerUp)
  els.artboard.addEventListener('dblclick', (event) => {
    const point = localPoint(event)
    const layer = [...(state.doc?.layers || [])].reverse().find((entry) => entry.type === 'text' && pointInLayer(point.x, point.y, entry))
    if (layer) { state.selectedId = layer.id; renderInspector(); updateToolControls(); els.textValueInput.focus(); els.textValueInput.select() }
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
    els.shapeFillEnabledInput, els.shapeColorInput, els.shapeStrokeColorInput, els.shapeStrokeWidthInput,
    els.brightnessInput, els.contrastInput, els.saturationInput
  ]
  for (const field of inspectorFields) {
    field.addEventListener('focus', beginInspectorEdit)
    field.addEventListener('pointerdown', beginInspectorEdit)
    field.addEventListener('input', updateLayerFromInspector)
    field.addEventListener('change', () => { updateLayerFromInspector(); endInspectorEdit() })
    field.addEventListener('blur', endInspectorEdit)
  }
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && (state.tool === 'lasso' || state.tool === 'crop')) { setTool('select'); return }
    const modifier = event.ctrlKey || event.metaKey
    if (modifier && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo() }
    if (modifier && event.key.toLowerCase() === 'y') { event.preventDefault(); redo() }
    if ((event.key === 'Delete' || event.key === 'Backspace') && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) deleteSelected()
  })
  window.addEventListener('resize', () => { if (state.doc) fitToStage() })
}

installEvents()
let restoredImageDraft = false
const savedImageDraft = await draftStore.loadActive(null)
if (savedImageDraft) {
  try {
    await restoreDraft(savedImageDraft)
    restoredImageDraft = true
  } catch (error) {
    console.error(error)
    notify(`Non riesco a ripristinare la bozza locale: ${error.message}`)
    refreshUI()
  }
} else refreshUI()
const makeImageStarter = ({ name, width, height, background, accent, title, subtitle }) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${background}"/><circle cx="${Math.round(width * .82)}" cy="${Math.round(height * .18)}" r="${Math.round(Math.min(width, height) * .22)}" fill="${accent}" opacity=".16"/><rect x="${Math.round(width * .08)}" y="${Math.round(height * .11)}" width="8" height="${Math.round(height * .78)}" rx="4" fill="${accent}"/><text x="${Math.round(width * .14)}" y="${Math.round(height * .46)}" font-family="Arial,sans-serif" font-size="${Math.round(height * .075)}" font-weight="700" fill="#1d2b3b">${title}</text><text x="${Math.round(width * .145)}" y="${Math.round(height * .56)}" font-family="Arial,sans-serif" font-size="${Math.round(height * .033)}" fill="#506174">${subtitle}</text><text x="${Math.round(width * .145)}" y="${Math.round(height * .84)}" font-family="Arial,sans-serif" font-size="${Math.round(height * .022)}" fill="${accent}">STUDIO IMMAGINI · MODELLO MODIFICABILE</text></svg>`
  return loadAsProject(new File([svg], `${name}.svg`, { type: 'image/svg+xml' }))
}
const imageLaunch = installLaunchScreen({
  id: 'images', title: 'Crea la tua prossima immagine',
  description: 'Apri un’immagine, parti da una tela vuota o personalizza un modello pronto.',
  actions: [
    { title: 'Apri un’immagine', description: 'Carica JPEG, PNG o un altro formato supportato', icon: '↑', primary: true, run: () => openImagePicker(false) },
    { title: 'Prova un modello', description: 'Esplora livelli, testo e forme', icon: '✦', run: () => makeImageStarter({ name: 'Demo Studio Immagini', width: 1080, height: 1080, background: '#edf5ef', accent: '#30846a', title: 'Una storia da raccontare', subtitle: 'La tua idea, in primo piano.' }) },
    { title: 'Nuova tela vuota', description: 'Inizia con una pagina bianca', icon: '+', run: () => makeImageStarter({ name: 'Immagine senza titolo', width: 1200, height: 800, background: '#ffffff', accent: '#d8e1e9', title: ' ', subtitle: ' ' }) }
  ],
  templates: [
    { title: 'Post social', description: 'Quadrato 1080 × 1080 px', icon: '▧', run: () => makeImageStarter({ name: 'Post social', width: 1080, height: 1080, background: '#f1f3fc', accent: '#6559c7', title: 'Una nuova idea', subtitle: 'Aggiungi il tuo messaggio.' }) },
    { title: 'Copertina video', description: 'Formato 16:9 per video', icon: '▶', run: () => makeImageStarter({ name: 'Copertina video', width: 1280, height: 720, background: '#eaf2f8', accent: '#327899', title: 'Il tuo prossimo video', subtitle: 'Una copertina pronta da personalizzare.' }) }
  ]
})
if (restoredImageDraft) imageLaunch.close()
installDraftHistoryUI({
  store: draftStore,
  productLabel: 'Immagini',
  getDocumentId: () => state.doc?.documentId,
  getTitle: () => state.doc?.name || 'Progetto immagine',
  onRestore: restoreDraft,
  setStatus
})

installTutorial('Studio Immagini', [
  'Apri un’immagine e usa Aggiungi immagine per comporre più livelli. Nel pannello a destra puoi cambiare testo, colore, contorno, opacità e dimensioni.',
  'Apri Forme e scegli un elemento; trascina un livello sull’area per spostarlo e usa il punto nell’angolo per ridimensionarlo.',
  'Attiva il contagocce e fai clic su un colore visibile nell’immagine o su una forma per campionarlo.',
  'Rimuovi sfondo per scontornare automaticamente, poi esporta in PNG, JPEG, WebP o altri formati disponibili.'
])
