import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url'
import { decodePDFRawStream, degrees, PDFArray, PDFDocument, PDFName, rgb, StandardFonts } from 'pdf-lib'
import { createWorker } from 'tesseract.js'
import demoPdfUrl from '../../../examples/Documento_demo.pdf?url'
import { installTutorial } from './tutorial.js'
import { deserializePdfDraft, serializePdfDraft } from './pdf-draft.js'
import './style.css'
import '../../../packages/studio-core/src/studio-ui.css'
import '../../../packages/studio-core/src/draft-sync-ui.css'
import { installLaunchScreen } from '../../../packages/studio-core/src/launch-screen.js'
import { createLocalDraftStore } from '../../../packages/studio-core/src/local-draft-store.js'
import { installDraftHistoryUI } from '../../../packages/studio-core/src/draft-history-ui.js'
import { installDraftSyncUI } from '../../../packages/studio-core/src/draft-sync-ui.js'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const $ = (selector) => document.querySelector(selector)
const els = {
  emptyState: $('#emptyState'), workspace: $('#workspace'),
  openButton: $('#openButton'), emptyOpenButton: $('#emptyOpenButton'), addButton: $('#addButton'),
  addPageFilesButton: $('#addPageFilesButton'), exportButton: $('#exportButton'), dropInput: $('#dropInput'),
  imageInput: $('#imageInput'),
  documentTitle: $('#documentTitle'), pageCount: $('#pageCount'), pageList: $('#pageList'),
  canvasViewport: $('#canvasViewport'), pageFrame: $('#pageFrame'), canvas: $('#pdfCanvas'),
  annotationLayer: $('#annotationLayer'), pageLoading: $('#pageLoading'), dropHint: $('#dropHint'),
  currentPageNumber: $('#currentPageNumber'), totalPages: $('#totalPages'), zoomLabel: $('#zoomLabel'),
  previousPageButton: $('#previousPageButton'), nextPageButton: $('#nextPageButton'),
  zoomOutButton: $('#zoomOutButton'), zoomInButton: $('#zoomInButton'), fitButton: $('#fitButton'),
  rotateButton: $('#rotateButton'), deletePageButton: $('#deletePageButton'),
  searchToolButton: $('#searchToolButton'), noteToolButton: $('#noteToolButton'),
  editTextToolButton: $('#editTextToolButton'), insertImageToolButton: $('#insertImageToolButton'),
  signToolButton: $('#signToolButton'), organizeToolButton: $('#organizeToolButton'),
  searchPanel: $('#searchPanel'), searchForm: $('#searchForm'), searchInput: $('#searchInput'),
  searchSummary: $('#searchSummary'), searchResults: $('#searchResults'),
  annotationPanel: $('#annotationPanel'), annotationHeading: $('#annotationHeading'),
  annotationHelp: $('#annotationHelp'), annotationText: $('#annotationText'),
  annotationFont: $('#annotationFont'), annotationFontSize: $('#annotationFontSize'), annotationColor: $('#annotationColor'),
  annotationBold: $('#annotationBold'), annotationItalic: $('#annotationItalic'), annotationHighlight: $('#annotationHighlight'),
  fontMatchHint: $('#fontMatchHint'),
  placeAnnotationButton: $('#placeAnnotationButton'), cancelAnnotationButton: $('#cancelAnnotationButton'),
  documentStatus: $('#documentStatus'), statusText: $('#statusText'), toast: $('#toast')
}

const state = {
  sources: [],
  pageOrder: [],
  annotations: new Map(),
  textEdits: new Map(),
  images: new Map(),
  activeIndex: 0,
  zoom: 1,
  fitScale: 1,
  tool: null,
  pendingPoint: null,
  pendingTextEdit: null,
  editingAnnotation: null,
  pendingImage: null,
  viewport: null,
  dragIndex: null,
  toastTimer: null,
  sessionId: 0,
  scanQueue: Promise.resolve(),
  scanStatus: '',
  ocrWorkerPromise: null,
  heicDecoderPromise: null,
  renderToken: 0,
  thumbObserver: null,
  fileDialogReplace: false,
  restoringDraft: false
}

const draftStore = createLocalDraftStore({ product: 'pdf' })
let activeDocumentId = null
let draftSaveTimer = null
let draftSyncUI = null
let documentLaunch = null
let draftSaveErrorShown = false

function pageKey(item) {
  return `${item.sourceIndex}:${item.pageNumber}`
}

function setStatus(message) {
  els.statusText.textContent = message
  els.documentStatus.classList.remove('is-hidden')
}

function showToast(message, duration = 3200) {
  window.clearTimeout(state.toastTimer)
  els.toast.textContent = message
  els.toast.classList.add('is-visible')
  state.toastTimer = window.setTimeout(() => els.toast.classList.remove('is-visible'), duration)
}

function currentDraftTitle() {
  return state.sources.length === 1 ? state.sources[0].name : state.sources.length ? `${state.sources.length} PDF uniti` : 'Documento PDF'
}

async function persistPdfDraft() {
  if (state.restoringDraft || (!state.pageOrder.length && !activeDocumentId)) return null
  activeDocumentId ||= crypto.randomUUID()
  const content = serializePdfDraft({
    documentId: activeDocumentId,
    title: currentDraftTitle(),
    sources: state.sources,
    pageOrder: state.pageOrder,
    annotations: state.annotations,
    textEdits: state.textEdits,
    images: state.images,
    activeIndex: state.activeIndex
  })
  const record = await draftStore.save(content, { title: content.title })
  draftSaveErrorShown = false
  draftSyncUI?.notifyLocalSave(record)
  if (!state.scanStatus) setStatus(`Bozza salvata sul dispositivo · revisione ${record.revision}`)
  return record
}

function schedulePdfDraftSave() {
  if (state.restoringDraft || (!state.pageOrder.length && !activeDocumentId)) return
  window.clearTimeout(draftSaveTimer)
  draftSaveTimer = window.setTimeout(() => {
    persistPdfDraft().catch((error) => {
      console.error('Unable to save local PDF draft', error)
      if (!draftSaveErrorShown) showToast(error.message || 'Salvataggio locale non riuscito. Esporta una copia del PDF.')
      draftSaveErrorShown = true
    })
  }, 650)
}

async function restorePdfDraft(draft) {
  const saved = deserializePdfDraft(draft)
  const preparedSources = []
  try {
    for (const source of saved.sources) preparedSources.push(await sourceFromBytes(source.name, source.bytes))
    for (const item of saved.pageOrder) {
      if (item.pageNumber > preparedSources[item.sourceIndex]?.pdf.numPages) throw new Error('La bozza PDF fa riferimento a una pagina non disponibile.')
    }
  } catch (error) {
    for (const source of preparedSources) {
      try { source.loadingTask?.destroy() } catch { /* Il documento non è stato applicato. */ }
    }
    throw error
  }

  state.restoringDraft = true
  try {
    resetDocument()
    state.sources = preparedSources
    state.pageOrder = saved.pageOrder
    state.annotations = new Map(saved.annotations)
    state.textEdits = new Map(saved.textEdits)
    state.images = new Map(saved.images.map(([key, images]) => [key, images.map((image) => ({
      ...image,
      previewUrl: URL.createObjectURL(new Blob([image.bytes], { type: image.mimeType }))
    }))]))
    state.activeIndex = Math.min(saved.activeIndex, Math.max(0, state.pageOrder.length - 1))
    activeDocumentId = saved.documentId
    renderPageList()
    updateDocumentChrome()
    if (state.pageOrder.length) await renderCurrentPage()
    scheduleAutomaticTextScan(preparedSources.map((source, sourceIndex) => ({ source, sourceIndex })), state.sessionId)
  } finally {
    state.restoringDraft = false
  }
  return state.pageOrder.length > 0
}

function setButtonsEnabled(enabled) {
  for (const element of [
    els.addButton, els.addPageFilesButton, els.exportButton,
    els.previousPageButton, els.nextPageButton, els.zoomOutButton,
    els.zoomInButton, els.fitButton, els.rotateButton, els.deletePageButton,
    els.searchToolButton, els.noteToolButton, els.editTextToolButton, els.insertImageToolButton,
    els.signToolButton, els.organizeToolButton
  ]) element.disabled = !enabled
}

function updateDocumentChrome() {
  const hasPages = state.pageOrder.length > 0
  els.emptyState.classList.toggle('is-hidden', hasPages)
  els.workspace.classList.toggle('is-hidden', !hasPages)
  setButtonsEnabled(hasPages)
  if (!hasPages) {
    els.documentTitle.textContent = 'Nessun documento aperto'
    return
  }

  const sourcesLabel = state.sources.length === 1 ? state.sources[0].name : `${state.sources.length} PDF uniti`
  els.documentTitle.textContent = sourcesLabel
  els.pageCount.textContent = `${state.pageOrder.length} ${state.pageOrder.length === 1 ? 'pagina' : 'pagine'}`
  els.currentPageNumber.textContent = String(state.activeIndex + 1)
  els.totalPages.textContent = String(state.pageOrder.length)
  els.previousPageButton.disabled = state.activeIndex <= 0
  els.nextPageButton.disabled = state.activeIndex >= state.pageOrder.length - 1
  els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`
  els.rotateButton.disabled = !hasPages
  els.deletePageButton.disabled = !hasPages
  setStatus(state.scanStatus || 'Modifica una copia, poi esporta il risultato')
}

function resetDocument() {
  window.clearTimeout(draftSaveTimer)
  draftSaveTimer = null
  state.sessionId += 1
  state.scanStatus = ''
  if (state.thumbObserver) state.thumbObserver.disconnect()
  for (const source of state.sources) {
    try { source.loadingTask?.destroy() } catch { /* document already released */ }
  }
  state.sources = []
  state.pageOrder = []
  state.annotations.clear()
  state.textEdits.clear()
  for (const images of state.images.values()) {
    for (const image of images) URL.revokeObjectURL(image.previewUrl)
  }
  state.images.clear()
  state.activeIndex = 0
  state.tool = null
  state.pendingPoint = null
  state.pendingTextEdit = null
  state.pendingImage = null
  state.viewport = null
  els.annotationLayer.replaceChildren()
  els.pageList.replaceChildren()
  closePanels()
  updateDocumentChrome()
}

async function sourceFromBytes(name, bytes) {
  const originalBytes = new Uint8Array(bytes)
  const loadingTask = pdfjsLib.getDocument({ data: originalBytes.slice() })
  const pdf = await loadingTask.promise
  return {
    name, bytes: originalBytes, pdf, loadingTask,
    textCache: new Map(), textItemsCache: new Map(), textOperationMaps: new Map(), ocrTextItems: new Map(), ocrJobs: new Map(),
    pdfLibDocumentPromise: null
  }
}

async function openDemoPdf() {
  try {
    const response = await fetch(demoPdfUrl)
    if (!response.ok) throw new Error('Il file dimostrativo non è disponibile.')
    await addFiles([{ name: 'Documento_demo.pdf', bytes: new Uint8Array(await response.arrayBuffer()) }], true)
  } catch (error) {
    console.error(error)
    showToast(`Impossibile aprire il PDF dimostrativo: ${error.message}`)
  }
}

async function createBlankPdf() {
  const document = await PDFDocument.create()
  document.addPage([595.28, 841.89])
  const bytes = new Uint8Array(await document.save())
  await addFiles([{ name: 'Documento nuovo.pdf', bytes }], true)
}

async function addFiles(files, replace = false) {
  if (replace) {
    resetDocument()
    activeDocumentId = null
  }
  const sessionId = state.sessionId
  let added = 0
  let failed = 0
  const newSources = []
  for (const file of files) {
    if (file.error) {
      failed += 1
      continue
    }
    try {
      const source = await sourceFromBytes(file.name, file.bytes)
      const sourceIndex = state.sources.length
      state.sources.push(source)
      newSources.push({ source, sourceIndex })
      for (let pageNumber = 1; pageNumber <= source.pdf.numPages; pageNumber += 1) {
        state.pageOrder.push({
          id: `${sourceIndex}-${pageNumber}-${crypto.randomUUID()}`,
          sourceIndex,
          pageNumber,
          rotation: 0
        })
      }
      added += 1
    } catch (error) {
      failed += 1
      console.error('Unable to open PDF', file.name, error)
    }
  }

  if (added === 0) {
    updateDocumentChrome()
    showToast(failed ? 'Non è stato possibile aprire i PDF selezionati.' : 'Nessun PDF selezionato.')
    return
  }

  if (replace) state.activeIndex = 0
  renderPageList()
  updateDocumentChrome()
  await renderCurrentPage()
  scheduleAutomaticTextScan(newSources, sessionId)
  schedulePdfDraftSave()
  if (failed) showToast(`${added} PDF aperti. Alcuni file non erano leggibili.`)
}

async function chooseFiles(replace) {
  try {
    if (window.pdfApp?.openPdfFiles) {
      const result = await window.pdfApp.openPdfFiles()
      if (result.canceled) return
      await addFiles(result.files, replace)
      return
    }

    state.fileDialogReplace = replace
    els.dropInput.click()
  } catch (error) {
    console.error(error)
    showToast(`Impossibile aprire i PDF: ${error.message}`)
  }
}

function pagePdfJs(item) {
  return state.sources[item.sourceIndex].pdf
}

function getBasePageView(item) {
  return pagePdfJs(item).getPage(item.pageNumber)
}

function pdfRectToViewport(rect) {
  const first = state.viewport.convertToViewportPoint(rect.x, rect.y)
  const second = state.viewport.convertToViewportPoint(rect.x + rect.width, rect.y + rect.height)
  return {
    left: Math.min(first[0], second[0]),
    top: Math.min(first[1], second[1]),
    width: Math.max(1, Math.abs(second[0] - first[0])),
    height: Math.max(1, Math.abs(second[1] - first[1]))
  }
}

function viewportRectToPdf(rect) {
  const first = state.viewport.convertToPdfPoint(rect.left, rect.top)
  const second = state.viewport.convertToPdfPoint(rect.left + rect.width, rect.top + rect.height)
  return {
    x: Math.min(first[0], second[0]),
    y: Math.min(first[1], second[1]),
    width: Math.max(1, Math.abs(second[0] - first[0])),
    height: Math.max(1, Math.abs(second[1] - first[1]))
  }
}

function renderAnnotations(item) {
  els.annotationLayer.replaceChildren()

  const annotations = state.annotations.get(pageKey(item)) || []
  for (const annotation of annotations) {
    const marker = document.createElement('button')
    marker.type = 'button'
    marker.className = `note-marker${annotation.kind === 'signature' ? ' is-signature' : ''}`
    marker.textContent = annotation.text
    marker.title = 'Clicca per modificare questa annotazione'
    const point = state.viewport.convertToViewportPoint(annotation.x, annotation.y)
    marker.style.left = `${point[0]}px`
    marker.style.top = `${point[1]}px`
    if (annotation.kind === 'signature') {
      marker.style.fontFamily = annotation.fontFamily || 'TimesRoman'
      marker.style.fontSize = `${Math.max(10, Number(annotation.fontSize) || 18)}px`
      marker.style.fontWeight = annotation.bold ? '700' : '400'
      marker.style.fontStyle = annotation.italic === false ? 'normal' : 'italic'
      marker.style.color = annotation.color || '#244c69'
    }
    installMovableControl(marker, annotation, item, 'point', () => editAnnotation(annotation))
    els.annotationLayer.append(marker)
  }

  const textEdits = state.textEdits.get(pageKey(item)) || []
  for (const edit of textEdits) {
    const marker = document.createElement('button')
    marker.type = 'button'
    marker.className = `text-edit-marker${edit.replacesText ? ' is-replacement' : ''}${edit.ocr ? ' is-ocr' : ''}`
    marker.textContent = edit.text
    marker.title = 'Clicca per modificare questo testo'
    const bounds = pdfRectToViewport(edit)
    Object.assign(marker.style, {
      left: `${bounds.left}px`, top: `${bounds.top}px`,
      width: `${bounds.width}px`, height: `${bounds.height}px`,
      fontSize: `${Math.max(9, edit.fontSize * state.viewport.scale)}px`,
      fontFamily: edit.fontFamily === 'TimesRoman' ? '"Times New Roman", Georgia, serif' : edit.fontFamily === 'Courier' ? '"Courier New", monospace' : 'Arial, sans-serif',
      fontWeight: edit.bold ? '700' : '400',
      fontStyle: edit.italic ? 'italic' : 'normal',
      color: edit.color || '#182531',
      backgroundColor: edit.highlight ? 'rgba(255, 220, 80, .42)' : ''
    })
    if (edit.replacesText) {
      marker.addEventListener('click', (event) => {
        event.stopPropagation()
        openTextEditor(edit)
      })
    } else {
      installMovableControl(marker, edit, item, 'rect', () => openTextEditor(edit))
    }
    els.annotationLayer.append(marker)
  }

  const images = state.images.get(pageKey(item)) || []
  for (const image of images) {
    const wrapper = document.createElement('div')
    wrapper.className = 'image-edit-overlay'
    const bounds = pdfRectToViewport(image)
    Object.assign(wrapper.style, {
      left: `${bounds.left}px`, top: `${bounds.top}px`,
      width: `${bounds.width}px`, height: `${bounds.height}px`
    })
    const preview = document.createElement('img')
    preview.src = image.previewUrl
    preview.alt = image.name || 'Immagine inserita'
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'image-remove-button'
    remove.setAttribute('aria-label', 'Rimuovi immagine')
    remove.textContent = '×'
    const resize = document.createElement('span')
    resize.className = 'image-resize-handle'
    resize.setAttribute('aria-hidden', 'true')
    wrapper.append(preview, remove, resize)
    installImageControls(wrapper, image, item)
    els.annotationLayer.append(wrapper)
  }
}

function installMovableControl(element, target, item, geometry, onClick) {
  let suppressClick = false
  element.style.touchAction = 'none'
  element.style.cursor = 'grab'
  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.stopPropagation()
    const layerBounds = els.annotationLayer.getBoundingClientRect()
    const elementBounds = element.getBoundingClientRect()
    const start = {
      pointerX: event.clientX, pointerY: event.clientY,
      left: elementBounds.left - layerBounds.left,
      top: elementBounds.top - layerBounds.top,
      width: elementBounds.width, height: elementBounds.height,
      moved: false
    }
    element.setPointerCapture(event.pointerId)
    element.style.cursor = 'grabbing'

    const move = (moveEvent) => {
      const dx = moveEvent.clientX - start.pointerX
      const dy = moveEvent.clientY - start.pointerY
      if (!start.moved && Math.hypot(dx, dy) < 3) return
      start.moved = true
      moveEvent.preventDefault()
      moveEvent.stopPropagation()
      const left = Math.max(0, Math.min(els.annotationLayer.clientWidth - start.width, start.left + dx))
      const top = Math.max(0, Math.min(els.annotationLayer.clientHeight - start.height, start.top + dy))
      element.style.left = `${left}px`
      element.style.top = `${top}px`
      if (geometry === 'point') {
        const point = state.viewport.convertToPdfPoint(left, top)
        target.x = point[0]
        target.y = point[1]
      } else {
        const rect = viewportRectToPdf({ left, top, width: start.width, height: start.height })
        if (Number.isFinite(target.baselineY)) target.baselineY += rect.y - target.y
        Object.assign(target, rect)
      }
    }
    const finish = () => {
      element.style.cursor = 'grab'
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', finish)
      element.removeEventListener('pointercancel', finish)
      if (start.moved) {
        suppressClick = true
        renderAnnotations(item)
        schedulePdfDraftSave()
        window.setTimeout(() => { suppressClick = false }, 0)
      }
    }
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', finish, { once: true })
    element.addEventListener('pointercancel', finish, { once: true })
  })
  element.addEventListener('click', (event) => {
    event.stopPropagation()
    if (suppressClick) {
      event.preventDefault()
      suppressClick = false
      return
    }
    onClick()
  })
}

function viewportScaleFor(page) {
  const base = page.getViewport({ scale: 1 })
  const available = Math.max(260, els.canvasViewport.clientWidth - 84)
  state.fitScale = Math.min(1.35, available / base.width)
  return state.fitScale * state.zoom
}

async function renderCurrentPage() {
  if (!state.pageOrder.length) return
  const token = ++state.renderToken
  const item = state.pageOrder[state.activeIndex]
  els.pageLoading.classList.remove('is-hidden')
  try {
    const page = await getBasePageView(item)
    if (token !== state.renderToken) return
    const scale = viewportScaleFor(page)
    const rotation = (page.rotate + item.rotation) % 360
    const viewport = page.getViewport({ scale, rotation })
    state.viewport = viewport
    const outputScale = Math.max(1, window.devicePixelRatio || 1)
    const context = els.canvas.getContext('2d', { alpha: false })
    els.canvas.width = Math.floor(viewport.width * outputScale)
    els.canvas.height = Math.floor(viewport.height * outputScale)
    els.canvas.style.width = `${Math.floor(viewport.width)}px`
    els.canvas.style.height = `${Math.floor(viewport.height)}px`
    els.pageFrame.style.width = `${Math.floor(viewport.width)}px`
    els.pageFrame.style.height = `${Math.floor(viewport.height)}px`
    els.annotationLayer.style.width = `${Math.floor(viewport.width)}px`
    els.annotationLayer.style.height = `${Math.floor(viewport.height)}px`
    const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null
    await page.render({ canvasContext: context, viewport, transform, background: 'rgb(255,255,255)' }).promise
    if (token !== state.renderToken) return
    renderAnnotations(item)
    updateDocumentChrome()
  } catch (error) {
    console.error(error)
    showToast('Questa pagina non può essere visualizzata correttamente.')
  } finally {
    if (token === state.renderToken) els.pageLoading.classList.add('is-hidden')
  }
}

async function loadOcrWorker() {
  if (!state.ocrWorkerPromise) {
    state.ocrWorkerPromise = import('./generated/ocr-data.js').then(({ englishOcrDataUrl, italianOcrDataUrl }) => Promise.all([
      fetch(italianOcrDataUrl).then((response) => {
        if (!response.ok) throw new Error('Modello OCR italiano non disponibile.')
        return response.arrayBuffer()
      }),
      fetch(englishOcrDataUrl).then((response) => {
        if (!response.ok) throw new Error('Modello OCR inglese non disponibile.')
        return response.arrayBuffer()
      })
    ])).then(([italianData, englishData]) => createWorker([
      { code: 'ita', data: new Uint8Array(italianData) },
      { code: 'eng', data: new Uint8Array(englishData) }
    ], 1, {
      workerPath: new URL('./ocr/worker.min.js', document.baseURI).href,
      corePath: new URL('./ocr/core/', document.baseURI).href,
      workerBlobURL: false,
      gzip: true,
      cacheMethod: 'none'
    }))
  }
  return state.ocrWorkerPromise
}

function estimateOcrBackground(canvas, box) {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const x0 = Math.max(0, Math.floor(box.x0) - 4)
  const y0 = Math.max(0, Math.floor(box.y0) - 4)
  const x1 = Math.min(canvas.width, Math.ceil(box.x1) + 4)
  const y1 = Math.min(canvas.height, Math.ceil(box.y1) + 4)
  const samples = [[], [], []]
  const addStrip = (left, top, width, height) => {
    const pixels = context.getImageData(left, top, Math.max(1, width), Math.max(1, height)).data
    for (let index = 0; index < pixels.length; index += 24) {
      samples[0].push(pixels[index] / 255)
      samples[1].push(pixels[index + 1] / 255)
      samples[2].push(pixels[index + 2] / 255)
    }
  }
  const stripTop = Math.max(0, Math.floor(box.y0) - 3)
  const stripBottom = Math.min(canvas.height - 1, Math.ceil(box.y1) + 3)
  const stripLeft = Math.max(0, Math.floor(box.x0) - 3)
  const stripRight = Math.min(canvas.width - 1, Math.ceil(box.x1) + 3)
  addStrip(x0, stripTop, Math.max(1, x1 - x0), 1)
  addStrip(x0, stripBottom, Math.max(1, x1 - x0), 1)
  addStrip(stripLeft, y0, 1, Math.max(1, y1 - y0))
  addStrip(stripRight, y0, 1, Math.max(1, y1 - y0))
  return samples.map((channel) => {
    if (!channel.length) return 1
    channel.sort((a, b) => a - b)
    return channel[Math.floor(channel.length / 2)]
  })
}

function recognizeScannedPage(source, pageNumber) {
  if (source.ocrTextItems.has(pageNumber)) return Promise.resolve(source.ocrTextItems.get(pageNumber))
  if (source.ocrJobs.has(pageNumber)) return source.ocrJobs.get(pageNumber)
  const job = recognizeScannedPageContents(source, pageNumber)
  source.ocrJobs.set(pageNumber, job)
  return job.finally(() => source.ocrJobs.delete(pageNumber))
}

async function recognizeScannedPageContents(source, pageNumber) {
  const page = await source.pdf.getPage(pageNumber)
  const baseViewport = page.getViewport({ scale: 1 })
  const pixelLimitScale = Math.sqrt(12_000_000 / (baseViewport.width * baseViewport.height))
  const scale = Math.min(2.2, pixelLimitScale)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  await page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)' }).promise
  const worker = await loadOcrWorker()
  const result = await worker.recognize(canvas)
  const lines = result.data.lines || []
  const recognized = []
  for (const [lineIndex, line] of lines.entries()) {
    const text = String(line.text || '').trim()
    const confidence = Number(line.confidence) || 0
    const box = line.bbox
    if (!text || confidence < 38 || !box || box.x1 <= box.x0 || box.y1 <= box.y0) continue
    const first = viewport.convertToPdfPoint(box.x0, box.y0)
    const second = viewport.convertToPdfPoint(box.x1, box.y1)
    const margin = 1.2
    const x = Math.min(first[0], second[0]) - margin
    const y = Math.min(first[1], second[1]) - margin
    const width = Math.abs(second[0] - first[0]) + margin * 2
    const height = Math.abs(second[1] - first[1]) + margin * 2
    recognized.push({
      id: `ocr-${pageNumber}-${lineIndex}`, itemIndex: `ocr-${lineIndex}`,
      originalText: text, text, x, y, width, height,
      baselineY: Math.max(y + height * 0.72, Math.min(y + height, Math.max(first[1], second[1]) - height * 0.18)),
      fontSize: Math.max(6, height * 0.72), replacesText: true,
      ocr: true, confidence, backgroundColor: estimateOcrBackground(canvas, box)
    })
  }
  canvas.width = 0
  canvas.height = 0
  source.ocrTextItems.set(pageNumber, recognized)
  source.textCache.delete(pageNumber)
  return recognized
}

function scheduleAutomaticTextScan(sources, sessionId) {
  if (!sources.length) return
  const firstPage = sources.reduce((sum, { source }) => sum + source.pdf.numPages, 0)
  let completedPages = 0
  let recognizedLines = 0
  state.scanStatus = 'Preparazione scansione automatica del testo…'
  setStatus(state.scanStatus)
  state.scanQueue = state.scanQueue.catch(() => {}).then(async () => {
    for (const { source } of sources) {
      for (let pageNumber = 1; pageNumber <= source.pdf.numPages; pageNumber += 1) {
        if (sessionId !== state.sessionId) return
        state.scanStatus = `Analisi automatica del testo · pagina ${completedPages + 1} di ${firstPage}`
        setStatus(state.scanStatus)
        try {
          const page = await source.pdf.getPage(pageNumber)
          const content = await page.getTextContent()
          const textItems = content.items.filter((entry) => entry.str?.trim() && entry.width)
          source.textItemsCache.set(pageNumber, content.items)
          const directMap = textItems.length ? await directTextOperationMap(source, pageNumber) : null
          const visibleText = textItems.map((entry) => entry.str).join('').replace(/\s/g, '')
          if (visibleText.length < 36 || (directMap?.size || 0) < textItems.length) {
            recognizedLines += (await recognizeScannedPage(source, pageNumber)).length
          }
        } catch (error) {
          console.warn(`Scansione testo non riuscita nella pagina ${pageNumber}.`, error)
        }
        completedPages += 1
        if (sessionId !== state.sessionId) return
      }
    }
    state.scanStatus = recognizedLines
      ? `Scansione completata · ${recognizedLines} righe OCR modificabili`
      : 'Analisi del testo completata'
    setStatus(state.scanStatus)
    if (recognizedLines) showToast(`Riconosciute ${recognizedLines} righe nelle pagine scansionate.`)
    const active = state.pageOrder[state.activeIndex]
    if (active && sources.some(({ source, sourceIndex }) => sourceIndex === active.sourceIndex
      && source.ocrTextItems.has(active.pageNumber))) renderAnnotations(active)
  })
}

function renderPageList() {
  if (state.thumbObserver) state.thumbObserver.disconnect()
  state.thumbObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const index = Number(entry.target.dataset.index)
      observer.unobserve(entry.target)
      renderThumbnail(index, entry.target.querySelector('canvas'))
    }
  }, { root: els.pageList, rootMargin: '120px 0px' })

  els.pageList.replaceChildren()
  state.pageOrder.forEach((item, index) => {
    const card = document.createElement('button')
    card.type = 'button'
    card.className = `page-card${index === state.activeIndex ? ' is-active' : ''}`
    card.draggable = true
    card.dataset.index = String(index)
    card.setAttribute('aria-label', `Pagina ${index + 1}`)

    const preview = document.createElement('div')
    preview.className = 'thumbnail-wrap'
    const canvas = document.createElement('canvas')
    preview.append(canvas)

    const text = document.createElement('span')
    text.className = 'page-card-text'
    const number = document.createElement('b')
    number.textContent = `Pagina ${index + 1}`
    const sourceName = document.createElement('small')
    sourceName.textContent = state.sources[item.sourceIndex].name
    text.append(number, sourceName)
    card.append(preview, text)

    card.addEventListener('click', () => selectPage(index))
    card.addEventListener('dragstart', (event) => {
      state.dragIndex = index
      card.classList.add('is-dragging')
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', String(index))
    })
    card.addEventListener('dragend', () => card.classList.remove('is-dragging'))
    card.addEventListener('dragover', (event) => event.preventDefault())
    card.addEventListener('drop', (event) => {
      event.preventDefault()
      const from = Number(event.dataTransfer.getData('text/plain'))
      movePage(from, index)
    })
    els.pageList.append(card)
    state.thumbObserver.observe(card)
  })
}

async function renderThumbnail(index, canvas) {
  if (!canvas || !state.pageOrder[index]) return
  try {
    const item = state.pageOrder[index]
    const page = await getBasePageView(item)
    const base = page.getViewport({ scale: 1, rotation: (page.rotate + item.rotation) % 360 })
    const scale = Math.min(40 / base.width, 50 / base.height)
    const viewport = page.getViewport({ scale, rotation: (page.rotate + item.rotation) % 360 })
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
  } catch {
    // Keep the paper placeholder if a thumbnail cannot be rendered.
  }
}

async function selectPage(index) {
  if (index < 0 || index >= state.pageOrder.length) return
  state.activeIndex = index
  els.pageList.querySelectorAll('.page-card').forEach((card, cardIndex) => {
    card.classList.toggle('is-active', cardIndex === index)
  })
  updateDocumentChrome()
  await renderCurrentPage()
}

function movePage(from, to) {
  if (from === to || from < 0 || to < 0 || from >= state.pageOrder.length || to >= state.pageOrder.length) return
  const [page] = state.pageOrder.splice(from, 1)
  state.pageOrder.splice(to, 0, page)
  if (state.activeIndex === from) state.activeIndex = to
  else if (from < state.activeIndex && to >= state.activeIndex) state.activeIndex -= 1
  else if (from > state.activeIndex && to <= state.activeIndex) state.activeIndex += 1
  renderPageList()
  updateDocumentChrome()
  renderCurrentPage()
  schedulePdfDraftSave()
}

function rotateCurrentPage() {
  const item = state.pageOrder[state.activeIndex]
  if (!item) return
  item.rotation = (item.rotation + 90) % 360
  renderPageList()
  renderCurrentPage()
  schedulePdfDraftSave()
}

function deleteCurrentPage() {
  const item = state.pageOrder[state.activeIndex]
  if (!item) return
  if (!window.confirm(`Rimuovere la pagina ${state.activeIndex + 1} dalla copia esportata?`)) return
  state.pageOrder.splice(state.activeIndex, 1)
  const key = pageKey(item)
  state.annotations.delete(key)
  state.textEdits.delete(key)
  for (const image of state.images.get(key) || []) URL.revokeObjectURL(image.previewUrl)
  state.images.delete(key)
  state.activeIndex = Math.max(0, Math.min(state.activeIndex, state.pageOrder.length - 1))
  renderPageList()
  updateDocumentChrome()
  if (state.pageOrder.length) renderCurrentPage()
  else resetDocument()
  schedulePdfDraftSave()
}

function closePanels() {
  for (const panel of [els.searchPanel, els.annotationPanel]) panel.classList.add('is-hidden')
  for (const button of [els.searchToolButton, els.noteToolButton, els.editTextToolButton, els.signToolButton]) {
    button.classList.remove('is-selected')
  }
  els.canvas.closest('.document-area')?.classList.remove('is-placement-mode')
  if (state.pendingImage?.previewUrl) URL.revokeObjectURL(state.pendingImage.previewUrl)
  state.tool = null
  state.pendingPoint = null
  state.pendingTextEdit = null
  state.editingAnnotation = null
  state.pendingImage = null
  els.annotationText.value = ''
  els.annotationText.disabled = true
  els.placeAnnotationButton.disabled = true
  els.placeAnnotationButton.textContent = 'Aggiungi'
}

function openPanel(panel) {
  closePanels()
  panel.classList.remove('is-hidden')
}

function activateAnnotationTool(kind) {
  openPanel(els.annotationPanel)
  state.tool = kind
  els.canvas.closest('.document-area')?.classList.add('is-placement-mode')
  els.noteToolButton.classList.toggle('is-selected', kind === 'note')
  els.signToolButton.classList.toggle('is-selected', kind === 'signature')
  els.annotationHeading.textContent = kind === 'signature' ? 'Firma semplice' : 'Nuova nota'
  els.annotationHelp.textContent = kind === 'signature'
    ? 'Clicca sul punto della pagina in cui vuoi firmare, poi inserisci il nome.'
    : 'Clicca sul punto della pagina in cui vuoi aggiungere la nota.'
  els.annotationText.placeholder = kind === 'signature' ? 'Nome da inserire come firma' : 'Scrivi una nota breve'
  els.annotationText.disabled = true
  els.placeAnnotationButton.disabled = true
  els.fontMatchHint.hidden = kind !== 'signature'
  els.annotationFont.hidden = false
  applyAnnotationStyle(kind === 'signature'
    ? { fontFamily: 'TimesRoman', fontSize: 18, color: '#244c69', italic: true }
    : { fontFamily: 'Helvetica', fontSize: 9, color: '#484536', highlight: true })
}

function activateTextTool() {
  openPanel(els.annotationPanel)
  state.tool = 'text'
  els.editTextToolButton.classList.add('is-selected')
  els.canvas.closest('.document-area')?.classList.add('is-placement-mode')
  els.annotationHeading.textContent = 'Modifica testo'
  els.annotationHelp.textContent = 'Clicca una riga di testo nel PDF per sostituirla. Clicca uno spazio vuoto per inserire testo.'
  els.annotationText.placeholder = 'Testo da inserire nel PDF'
  els.annotationText.disabled = true
  els.placeAnnotationButton.disabled = true
  els.placeAnnotationButton.textContent = 'Salva testo'
  els.fontMatchHint.hidden = false
}

function applyAnnotationStyle(edit = {}) {
  els.annotationFont.value = edit.fontFamily || 'Helvetica'
  els.annotationFontSize.value = String(Math.max(6, Math.min(72, Number(edit.fontSize) || 12)))
  els.annotationColor.value = edit.color || '#1a2430'
  els.annotationBold.checked = Boolean(edit.bold)
  els.annotationItalic.checked = Boolean(edit.italic)
  els.annotationHighlight.checked = Boolean(edit.highlight)
}

function selectedPdfFontName(item) {
  return pagePdfJs(item).getPage(item.pageNumber).then(async (page) => {
    const content = await page.getTextContent()
    const fonts = content.items.filter((entry) => entry.str?.trim()).map((entry) => {
      const id = String(entry.fontName || '')
      try { return page.commonObjs.get(id)?.name || page.commonObjs.get(id)?.loadedName || id } catch { return id }
    })
    const counts = new Map()
    for (const font of fonts) counts.set(font, (counts.get(font) || 0) + 1)
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
  }).catch(() => '')
}

function matchPdfFont(name) {
  const font = name.toLowerCase()
  if (/courier|mono|typewriter/.test(font)) return 'Courier'
  if (/times|serif|roman|palatino/.test(font)) return 'TimesRoman'
  return 'Helvetica'
}

function annotationStyleFromControls() {
  return {
    fontFamily: els.annotationFont.value,
    fontSize: Math.max(6, Math.min(72, Number(els.annotationFontSize.value) || 12)),
    color: els.annotationColor.value,
    bold: els.annotationBold.checked,
    italic: els.annotationItalic.checked,
    highlight: els.annotationHighlight.checked
  }
}

function openTextEditor(edit) {
  openPanel(els.annotationPanel)
  state.tool = 'text'
  state.pendingTextEdit = edit
  els.editTextToolButton.classList.add('is-selected')
  els.annotationHeading.textContent = edit.replacesText ? 'Sostituisci testo' : 'Modifica testo inserito'
  els.annotationHelp.textContent = edit.ocr
    ? 'Testo riconosciuto automaticamente. Nell’esportazione viene ricostruita solo questa riga; su sfondi complessi il risultato può richiedere una rifinitura.'
    : edit.replacesText
      ? `Testo selezionato: “${edit.originalText.slice(0, 70)}”. La copia esportata sostituisce il testo originale in questa posizione.`
    : 'Modifica il testo e salva per aggiornare la copia PDF.'
  els.annotationText.placeholder = 'Testo nuovo'
  els.annotationText.value = edit.text
  els.annotationText.disabled = false
  els.annotationText.focus()
  els.placeAnnotationButton.disabled = false
  els.placeAnnotationButton.textContent = 'Salva testo'
  applyAnnotationStyle(edit)
}

function editAnnotation(annotation) {
  openPanel(els.annotationPanel)
  state.tool = annotation.kind
  state.editingAnnotation = annotation
  els.annotationHeading.textContent = annotation.kind === 'signature' ? 'Modifica firma' : 'Modifica nota'
  els.annotationHelp.textContent = 'Aggiorna il testo e salva la modifica.'
  els.annotationText.placeholder = annotation.kind === 'signature' ? 'Nome da inserire come firma' : 'Scrivi una nota breve'
  els.annotationText.value = annotation.text
  applyAnnotationStyle(annotation)
  els.annotationText.disabled = false
  els.fontMatchHint.hidden = annotation.kind !== 'signature'
  els.annotationText.focus()
  els.placeAnnotationButton.disabled = false
  els.placeAnnotationButton.textContent = 'Salva'
}

function ocrTextAtPoint(source, pageNumber, x, y) {
  const ocrItems = source.ocrTextItems.get(pageNumber) || []
  let ocrHit = null
  let ocrHitDistance = Infinity
  for (const candidate of ocrItems) {
    const bounds = pdfRectToViewport(candidate)
    const padX = Math.max(8, bounds.height * 0.45)
    const padY = Math.max(8, bounds.height * 0.5)
    const dx = Math.max(bounds.left - x, 0, x - (bounds.left + bounds.width))
    const dy = Math.max(bounds.top - y, 0, y - (bounds.top + bounds.height))
    if (dx > padX || dy > padY) continue
    const distance = Math.hypot(dx, dy)
    if (distance < ocrHitDistance) {
      ocrHit = candidate
      ocrHitDistance = distance
    }
  }
  return ocrHit ? { ...ocrHit, directEditable: false } : null
}

function estimateDisplayedBackground(edit) {
  if (!els.canvas.width || !els.canvas.height) return [1, 1, 1]
  const bounds = pdfRectToViewport(edit)
  const scaleX = els.canvas.width / Math.max(1, els.canvas.clientWidth)
  const scaleY = els.canvas.height / Math.max(1, els.canvas.clientHeight)
  return estimateOcrBackground(els.canvas, {
    x0: bounds.left * scaleX,
    y0: bounds.top * scaleY,
    x1: (bounds.left + bounds.width) * scaleX,
    y1: (bounds.top + bounds.height) * scaleY
  })
}

async function textItemAtPoint(item, x, y) {
  const source = state.sources[item.sourceIndex]
  let textItems = source.textItemsCache.get(item.pageNumber)
  if (!textItems) {
    const page = await source.pdf.getPage(item.pageNumber)
    const content = await page.getTextContent()
    textItems = content.items
    source.textItemsCache.set(item.pageNumber, textItems)
  }

  let closest = null
  let closestArea = Infinity
  for (let itemIndex = 0; itemIndex < textItems.length; itemIndex += 1) {
    const text = textItems[itemIndex]
    if (!text.str?.trim() || !text.width) continue
    const height = Math.max(1, text.height || Math.hypot(text.transform[2], text.transform[3]))
    const bounds = pdfRectToViewport({
      x: text.transform[4], y: text.transform[5] - height,
      width: text.width, height
    })
    const padX = Math.max(3, 4 * state.viewport.scale)
    const padY = Math.max(3, 3 * state.viewport.scale)
    if (x < bounds.left - padX || x > bounds.left + bounds.width + padX
      || y < bounds.top - padY || y > bounds.top + bounds.height + padY) continue
    const area = bounds.width * bounds.height
    if (area < closestArea) {
      closestArea = area
      closest = {
        id: `text-${item.sourceIndex}-${item.pageNumber}-${itemIndex}`,
        itemIndex, originalText: text.str, text: text.str,
        x: text.transform[4], y: text.transform[5] - height,
        baselineY: text.transform[5],
        width: Math.max(text.width, height), height,
        fontSize: Math.max(6, Math.hypot(text.transform[2], text.transform[3])),
        replacesText: true
      }
    }
  }
  if (closest) {
    const mapping = await directTextOperationMap(source, item.pageNumber)
    const operation = mapping?.get(closest.itemIndex)
    if (!operation) {
      let ocrEdit = ocrTextAtPoint(source, item.pageNumber, x, y)
      if (!ocrEdit) {
        try {
          setStatus('Riconoscimento della riga selezionata…')
          await recognizeScannedPage(source, item.pageNumber)
          ocrEdit = ocrTextAtPoint(source, item.pageNumber, x, y)
        } catch (error) {
          console.warn('OCR su richiesta non riuscito.', error)
        } finally {
          setStatus(state.scanStatus || 'Modifica una copia, poi esporta il risultato')
        }
      }
      if (ocrEdit) return ocrEdit
      // Some PDFs expose selectable text to PDF.js while keeping their drawing
      // commands in a form that cannot safely be rewritten. Let the user edit
      // that exact selected run through a tightly sampled local replacement.
      return {
        ...closest, ocr: true, directEditable: false,
        backgroundColor: estimateDisplayedBackground(closest)
      }
    }
    Object.assign(closest, operation, { directEditable: true })
    return closest
  }
  return ocrTextAtPoint(source, item.pageNumber, x, y)
}

async function directTextOperationMap(source, pageNumber) {
  if (source.textOperationMaps.has(pageNumber)) return source.textOperationMaps.get(pageNumber)
  const page = await source.pdf.getPage(pageNumber)
  const content = await page.getTextContent()
  const operatorList = await page.getOperatorList()
  const visibleItems = content.items
    .map((item, itemIndex) => ({ item, itemIndex }))
    .filter(({ item }) => item.str?.trim() && item.width)
  const showText = []
  let fillColor = [0.1, 0.14, 0.18]
  let fontName = ''
  let fontSize = 12

  for (let index = 0; index < operatorList.fnArray.length; index += 1) {
    const operation = operatorList.fnArray[index]
    const args = operatorList.argsArray[index]
    if (operation === pdfjsLib.OPS.setFillRGBColor && typeof args?.[0] === 'string') {
      const match = args[0].match(/^#([\da-f]{6})$/i)
      if (match) fillColor = [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16) / 255)
    } else if (operation === pdfjsLib.OPS.setFillGray && Number.isFinite(args?.[0])) {
      fillColor = [args[0], args[0], args[0]]
    } else if (operation === pdfjsLib.OPS.setFont) {
      fontName = String(args?.[0] || '')
      fontSize = Number(args?.[1]) || fontSize
    } else if (operation === pdfjsLib.OPS.showText) {
      const glyphs = args?.[0]
      const text = Array.isArray(glyphs) ? glyphs.map((glyph) => glyph.unicode || '').join('') : ''
      showText.push({ text, color: fillColor, fontName, fontSize })
    }
  }

  let mapping = null
  try {
    source.pdfLibDocumentPromise ||= PDFDocument.load(source.bytes.slice())
    const pdfDocument = await source.pdfLibDocumentPromise
    const sourcePage = pdfDocument.getPage(pageNumber - 1)
    const rawTextOperations = getTextOperandRanges(getPageContentBytes(pdfDocument, sourcePage))
    if (rawTextOperations.length === showText.length) {
      mapping = new Map()
      let operationIndex = 0
      for (const { item, itemIndex } of visibleItems) {
        const expected = item.str.replace(/\s/g, '')
        if (!expected) continue
        const operationIndexes = []
        let combined = ''
        while (operationIndex < showText.length) {
          const currentIndex = operationIndex++
          operationIndexes.push(currentIndex)
          combined += showText[currentIndex].text
          const candidate = combined.replace(/\s/g, '')
          if (candidate === expected) break
          if (!expected.startsWith(candidate) || candidate.length >= expected.length) {
            operationIndexes.length = 0
            break
          }
        }
        if (!operationIndexes.length) continue
        const lastOperation = operationIndexes.at(-1)
        if (!rawTextOperations[lastOperation]?.positionResetAfter) continue
        const firstShown = showText[operationIndexes[0]]
        mapping.set(itemIndex, {
          contentTextIndexes: operationIndexes,
          contentTextOperationCount: rawTextOperations.length,
          color: firstShown.color,
          fontStyle: /bold|black|demi/i.test(firstShown.fontName)
            ? (/italic|oblique/i.test(firstShown.fontName) ? 'boldItalic' : 'bold')
            : (/italic|oblique/i.test(firstShown.fontName) ? 'italic' : 'regular')
        })
      }
      if (!mapping.size) mapping = null
    }
  } catch (error) {
    console.warn('La struttura del testo PDF non consente una modifica diretta.', error)
  }
  source.textOperationMaps.set(pageNumber, mapping)
  return mapping
}

const pdfWhitespace = new Set([0, 9, 10, 12, 13, 32])
const pdfDelimiters = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25])

function tokenizePdfContent(bytes, start = 0) {
  let index = start
  while (index < bytes.length) {
    if (pdfWhitespace.has(bytes[index])) { index += 1; continue }
    if (bytes[index] === 0x25) {
      while (index < bytes.length && bytes[index] !== 10 && bytes[index] !== 13) index += 1
      continue
    }
    break
  }
  if (index >= bytes.length) return null

  const first = bytes[index]
  if (first === 0x28) {
    const tokenStart = index++
    let depth = 1
    let escaped = false
    while (index < bytes.length && depth > 0) {
      const code = bytes[index++]
      if (escaped) { escaped = false; continue }
      if (code === 0x5c) { escaped = true; continue }
      if (code === 0x28) depth += 1
      else if (code === 0x29) depth -= 1
    }
    return { type: 'string', start: tokenStart, end: index, stringRanges: [{ start: tokenStart, end: index }] }
  }
  if (first === 0x3c && bytes[index + 1] !== 0x3c) {
    const tokenStart = index++
    while (index < bytes.length && bytes[index] !== 0x3e) index += 1
    if (index < bytes.length) index += 1
    return { type: 'string', start: tokenStart, end: index, stringRanges: [{ start: tokenStart, end: index }] }
  }
  if (first === 0x5b || (first === 0x3c && bytes[index + 1] === 0x3c)) {
    const isArray = first === 0x5b
    const tokenStart = index
    index += isArray ? 1 : 2
    const stringRanges = []
    while (index < bytes.length) {
      while (index < bytes.length && pdfWhitespace.has(bytes[index])) index += 1
      if (isArray && bytes[index] === 0x5d) { index += 1; break }
      if (!isArray && bytes[index] === 0x3e && bytes[index + 1] === 0x3e) { index += 2; break }
      const child = tokenizePdfContent(bytes, index)
      if (!child) break
      stringRanges.push(...(child.stringRanges || []))
      index = child.end
    }
    return { type: isArray ? 'array' : 'dictionary', start: tokenStart, end: index, stringRanges }
  }
  if (first === 0x2f) {
    const tokenStart = index++
    while (index < bytes.length && !pdfWhitespace.has(bytes[index]) && !pdfDelimiters.has(bytes[index])) index += 1
    return { type: 'name', start: tokenStart, end: index }
  }
  const tokenStart = index
  while (index < bytes.length && !pdfWhitespace.has(bytes[index]) && !pdfDelimiters.has(bytes[index])) index += 1
  if (index === tokenStart) index += 1
  return { type: 'word', start: tokenStart, end: index }
}

function getTextOperandRanges(bytes) {
  const operations = []
  const operands = []
  let lastTextOperation = null
  let index = 0
  while (index < bytes.length) {
    const token = tokenizePdfContent(bytes, index)
    if (!token) break
    index = token.end
    if (token.type !== 'word') {
      operands.push(token)
      continue
    }
    const operator = new TextDecoder('latin1').decode(bytes.subarray(token.start, token.end))
    if (lastTextOperation && ['Tm', 'Td', 'TD', 'T*', 'ET'].includes(operator)) {
      lastTextOperation.positionResetAfter = true
    }
    if (['Tj', 'TJ', "'", '"'].includes(operator)) {
      const operand = operands.at(-1)
      if (operand && ((operator === 'TJ' && operand.type === 'array')
        || (operator !== 'TJ' && operand.type === 'string'))) {
        lastTextOperation = { operator, ranges: operand.stringRanges || [], positionResetAfter: false }
        operations.push(lastTextOperation)
      }
    }
    operands.length = 0
  }
  if (lastTextOperation) lastTextOperation.positionResetAfter = true
  return operations
}

function getPageContentBytes(pdfDocument, page) {
  const context = pdfDocument.context
  const rawContents = page.node.get(PDFName.Contents)
  const contents = context.lookup(rawContents)
  const streamObjects = contents instanceof PDFArray
    ? contents.asArray().map((reference) => context.lookup(reference))
    : [contents]
  const chunks = streamObjects.map((stream) => {
    if (!stream?.contents) throw new Error('Questo PDF usa un formato di testo non modificabile direttamente.')
    return decodePDFRawStream(stream).decode()
  })
  const separator = new Uint8Array([10])
  const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, Math.max(0, chunks.length - 1)))
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length + 1
    if (offset <= bytes.length) bytes[offset - 1] = separator[0]
  }
  return bytes
}

function replacePdfTextOperators(pdfDocument, page, operationIndexes, expectedOperationCount) {
  const context = pdfDocument.context
  const bytes = getPageContentBytes(pdfDocument, page)
  const operations = getTextOperandRanges(bytes)
  if (operations.length !== expectedOperationCount) {
    throw new Error('Questo PDF divide il testo in comandi non compatibili con la modifica diretta. Il testo originale è stato lasciato intatto.')
  }
  const replacements = []
  const uniqueIndexes = [...new Set(operationIndexes.flatMap((entry) => Array.isArray(entry) ? entry : [entry]))]
  for (const operationIndex of uniqueIndexes) {
    const operation = operations[operationIndex]
    if (!operation?.ranges.length) {
      throw new Error('Impossibile modificare direttamente una riga di questo PDF. Il testo originale è stato lasciato intatto.')
    }
    if (!operation.positionResetAfter) {
      throw new Error('Questa riga condivide il comando di impaginazione con il testo seguente. Il testo originale è stato lasciato intatto.')
    }
    replacements.push(...operation.ranges.map((range) => ({ ...range, bytes: new Uint8Array([0x3c, 0x3e]) })))
  }
  replacements.sort((a, b) => b.start - a.start)
  let updated = bytes
  for (const replacement of replacements) {
    const next = new Uint8Array(updated.length - (replacement.end - replacement.start) + replacement.bytes.length)
    next.set(updated.subarray(0, replacement.start), 0)
    next.set(replacement.bytes, replacement.start)
    next.set(updated.subarray(replacement.end), replacement.start + replacement.bytes.length)
    updated = next
  }
  page.node.set(PDFName.Contents, context.register(context.flateStream(updated)))
}

function openTextEditorAtPoint(event) {
  const bounds = els.canvas.getBoundingClientRect()
  const x = event.clientX - bounds.left
  const y = event.clientY - bounds.top
  const item = state.pageOrder[state.activeIndex]
  textItemAtPoint(item, x, y).then((hit) => {
    const existing = state.textEdits.get(pageKey(item)) || []
    const edit = hit
      ? existing.find((candidate) => candidate.itemIndex === hit.itemIndex) || hit
      : null
    if (edit) {
      if (edit.replacesText && !edit.directEditable && !edit.ocr) {
        showToast('Questo PDF non consente la modifica diretta di questa riga. Il testo originale è rimasto intatto.')
        return
      }
      openTextEditor(edit)
      return
    }

    const point = state.viewport.convertToPdfPoint(x, y)
    const pageBounds = pagePdfJs(item).view
    const fontSize = Math.max(9, Math.min(22, pageBounds[2] * 0.024))
    const width = Math.max(80, Math.min(pageBounds[2] - point[0] - 8, pageBounds[2] * 0.42))
    const newEdit = {
      id: crypto.randomUUID(), originalText: '', text: '', itemIndex: null,
      x: point[0], y: point[1] - fontSize * 0.4,
      width, height: fontSize * 1.45, fontSize, replacesText: false
    }
    openTextEditor(newEdit)
    selectedPdfFontName(item).then((fontName) => {
      if (state.pendingTextEdit?.id !== newEdit.id) return
      const family = matchPdfFont(fontName)
      els.annotationFont.value = family
      els.fontMatchHint.textContent = fontName
        ? `Font della pagina rilevato: ${fontName}. Uso la corrispondenza ${family}.`
        : 'Font della pagina non rilevato; uso Helvetica.'
    })
    els.annotationHeading.textContent = 'Inserisci testo'
    els.annotationHelp.textContent = 'Scrivi il testo da aggiungere in questo punto della pagina.'
  }).catch((error) => {
    console.error(error)
    showToast('Non è stato possibile selezionare il testo in questa pagina.')
  })
}

function addPendingImageAtPoint(event) {
  if (!state.pendingImage) return
  const bounds = els.canvas.getBoundingClientRect()
  const point = state.viewport.convertToPdfPoint(event.clientX - bounds.left, event.clientY - bounds.top)
  const item = state.pageOrder[state.activeIndex]
  const view = pagePdfJs(item).view
  const pageWidth = view[2] - view[0]
  const pageHeight = view[3] - view[1]
  const rotatedQuarterTurn = [90, 270].includes(((state.viewport.rotation % 360) + 360) % 360)
  const pdfAspectRatio = rotatedQuarterTurn
    ? 1 / state.pendingImage.aspectRatio
    : state.pendingImage.aspectRatio
  const maxWidth = Math.min(pageWidth * 0.42, 260)
  const maxHeight = Math.min(pageHeight * 0.42, 260)
  let width = maxWidth
  let height = width / pdfAspectRatio
  if (height > maxHeight) {
    height = maxHeight
    width = height * pdfAspectRatio
  }
  const image = {
    ...state.pendingImage, id: crypto.randomUUID(),
    x: Math.max(view[0], Math.min(view[2] - width, point[0] - width / 2)),
    y: Math.max(view[1], Math.min(view[3] - height, point[1] - height / 2)),
    width, height
  }
  const list = state.images.get(pageKey(item)) || []
  list.push(image)
  state.images.set(pageKey(item), list)
  state.pendingImage = null
  closePanels()
  renderAnnotations(item)
  schedulePdfDraftSave()
  showToast('Immagine inserita. Trascinala per spostarla o usa l’angolo per ridimensionarla.')
}

function installImageControls(wrapper, image, item) {
  const removeButton = wrapper.querySelector('.image-remove-button')
  removeButton.addEventListener('pointerdown', (event) => event.stopPropagation())
  removeButton.addEventListener('click', (event) => {
    event.stopPropagation()
    const key = pageKey(item)
    const images = state.images.get(key) || []
    const index = images.findIndex((candidate) => candidate.id === image.id)
    if (index < 0) return
    const [removed] = images.splice(index, 1)
    URL.revokeObjectURL(removed.previewUrl)
    renderAnnotations(item)
    schedulePdfDraftSave()
    showToast('Immagine rimossa dalla copia.')
  })

  wrapper.addEventListener('pointerdown', (event) => {
    if (event.target === removeButton) return
    event.preventDefault()
    event.stopPropagation()
    const layerBounds = els.annotationLayer.getBoundingClientRect()
    const objectBounds = wrapper.getBoundingClientRect()
    const start = {
      pointerX: event.clientX, pointerY: event.clientY,
      left: objectBounds.left - layerBounds.left, top: objectBounds.top - layerBounds.top,
      width: objectBounds.width, height: objectBounds.height,
      resize: event.target.classList.contains('image-resize-handle')
    }
    wrapper.setPointerCapture(event.pointerId)

    const move = (moveEvent) => {
      const dx = moveEvent.clientX - start.pointerX
      const dy = moveEvent.clientY - start.pointerY
      let next = { left: start.left + dx, top: start.top + dy, width: start.width, height: start.height }
      if (start.resize) {
        const byWidth = Math.abs(dx) >= Math.abs(dy) * image.aspectRatio
        next.width = Math.max(36, byWidth ? start.width + dx : (start.height + dy) * image.aspectRatio)
        next.height = next.width / image.aspectRatio
      }
      Object.assign(wrapper.style, {
        left: `${next.left}px`, top: `${next.top}px`,
        width: `${next.width}px`, height: `${next.height}px`
      })
      const rect = viewportRectToPdf(next)
      const pageView = pagePdfJs(item).view
      rect.width = Math.min(rect.width, pageView[2] - pageView[0])
      rect.height = Math.min(rect.height, pageView[3] - pageView[1])
      rect.x = Math.max(pageView[0], Math.min(pageView[2] - rect.width, rect.x))
      rect.y = Math.max(pageView[1], Math.min(pageView[3] - rect.height, rect.y))
      Object.assign(image, rect)
      const clipped = pdfRectToViewport(image)
      Object.assign(wrapper.style, {
        left: `${clipped.left}px`, top: `${clipped.top}px`,
        width: `${clipped.width}px`, height: `${clipped.height}px`
      })
    }
    const finish = () => {
      wrapper.removeEventListener('pointermove', move)
      wrapper.removeEventListener('pointerup', finish)
      wrapper.removeEventListener('pointercancel', finish)
      schedulePdfDraftSave()
    }
    wrapper.addEventListener('pointermove', move)
    wrapper.addEventListener('pointerup', finish, { once: true })
    wrapper.addEventListener('pointercancel', finish, { once: true })
  })
}

function normalizeBinaryPayload(payload) {
  if (payload instanceof Uint8Array) return payload.slice()
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload.slice(0))
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength).slice()
  }
  if (Array.isArray(payload)) return Uint8Array.from(payload)
  if (payload && Array.isArray(payload.data)) return Uint8Array.from(payload.data)
  if (payload?.buffer instanceof ArrayBuffer) {
    const offset = Number(payload.byteOffset) || 0
    const length = Number(payload.byteLength) || payload.buffer.byteLength
    return new Uint8Array(payload.buffer, offset, length).slice()
  }
  throw new Error('Il selettore non ha restituito i dati dell’immagine.')
}

function sniffImageMime(bytes, declaredType = '', name = '') {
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
  const prefix = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 512))).replace(/^\uFEFF/, '').trimStart()
  if (/^(?:<\?xml[\s\S]*?>\s*)?<svg\b/i.test(prefix)) return 'image/svg+xml'
  if (declaredType.startsWith('image/')) return declaredType.toLowerCase()
  const extensionMime = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
    '.webp': 'image/webp', '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
    '.svg': 'image/svg+xml', '.avif': 'image/avif', '.heic': 'image/heic', '.heif': 'image/heif',
    '.ico': 'image/x-icon'
  }
  return extensionMime[`.${String(name).split('.').pop()?.toLowerCase()}`] || ''
}

function sanitizeSvg(bytes) {
  let svg = new TextDecoder().decode(bytes)
  svg = svg.replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(?:xlink:)?href\s*=\s*(["'])(?!#|data:image\/)[\s\S]*?\1/gi, '')
  return new TextEncoder().encode(svg)
}

function canvasToBlob(canvas, mimeType) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Conversione dell’immagine non riuscita.')), mimeType)
  })
}

async function decodeTiff(bytes) {
  const { default: UTIFModule } = await import('utif')
  const UTIF = UTIFModule?.decode ? UTIFModule : UTIFModule?.default
  if (!UTIF?.decode) throw new Error('Il decoder TIFF non è disponibile.')
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const pages = UTIF.decode(buffer)
  const page = pages[0]
  if (!page) throw new Error('Il TIFF non contiene una pagina immagine leggibile.')
  UTIF.decodeImage(buffer, page)
  return new ImageData(Uint8ClampedArray.from(UTIF.toRGBA8(page)), page.width, page.height)
}

async function decodeHeic(bytes) {
  const decoder = await import('@discourse/heic/decode.js')
  if (!state.heicDecoderPromise) {
    state.heicDecoderPromise = decoder.init({
      noInitialRun: true,
      locateFile: (path) => new URL(`./codecs/heic/${path}`, document.baseURI).href
    }).then(() => decoder)
  }
  const readyDecoder = await state.heicDecoderPromise
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return readyDecoder.default(buffer)
}

async function prepareImage(file) {
  let previewUrl
  try {
    // Recent browser versions expose File.bytes() as a method. Electron IPC
    // also returns a `bytes` payload, so distinguish the method from data.
    const fileBytes = typeof file.bytes === 'function'
      ? await file.bytes()
      : file.bytes !== undefined
        ? file.bytes
        : await file.arrayBuffer()
    let sourceBytes = normalizeBinaryPayload(fileBytes)
    if (sourceBytes.byteLength > 100 * 1024 * 1024) throw new Error('Scegli un’immagine più piccola di 100 MB.')
    let mimeType = sniffImageMime(sourceBytes, file.mimeType || file.type || '', file.name)
    if (!mimeType) throw new Error('Il formato del file non è riconosciuto come immagine.')
    if (mimeType === 'image/svg+xml') sourceBytes = sanitizeSvg(sourceBytes)

    const sourceBlob = new Blob([sourceBytes], { type: mimeType })
    let bitmap
    let image
    let decodedPixels
    if (mimeType === 'image/tiff') {
      decodedPixels = await decodeTiff(sourceBytes)
    } else if (mimeType === 'image/heic') {
      decodedPixels = await decodeHeic(sourceBytes)
    } else if (typeof createImageBitmap === 'function') {
      try { bitmap = await createImageBitmap(sourceBlob) } catch { /* use the browser image decoder below */ }
    }
    if (!bitmap && !decodedPixels) {
      previewUrl = URL.createObjectURL(sourceBlob)
      image = new Image()
      image.src = previewUrl
      await image.decode()
    }
    const imageWidth = bitmap?.width || decodedPixels?.width || image?.naturalWidth || 0
    const imageHeight = bitmap?.height || decodedPixels?.height || image?.naturalHeight || 0
    if (!imageWidth || !imageHeight) throw new Error('Il browser non riesce a decodificare questo formato immagine.')
    if (imageWidth * imageHeight > 80_000_000) throw new Error('L’immagine supera il limite di 80 megapixel.')

    const canvas = document.createElement('canvas')
    canvas.width = imageWidth
    canvas.height = imageHeight
    const context = canvas.getContext('2d', { alpha: true })
    if (!context) throw new Error('Impossibile preparare la grafica per il PDF.')
    if (decodedPixels) context.putImageData(decodedPixels, 0, 0)
    else context.drawImage(bitmap || image, 0, 0, imageWidth, imageHeight)
    if (bitmap) bitmap.close()
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl)
      previewUrl = undefined
    }

    const outputMimeType = mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const normalizedBlob = await canvasToBlob(canvas, outputMimeType)
    const bytes = new Uint8Array(await normalizedBlob.arrayBuffer())
    mimeType = outputMimeType
    previewUrl = URL.createObjectURL(normalizedBlob)
    const pendingImage = {
      bytes, mimeType, previewUrl, name: file.name,
      aspectRatio: imageWidth / imageHeight
    }
    canvas.width = 0
    canvas.height = 0
    state.pendingImage = pendingImage
    state.tool = 'image'
    els.canvas.closest('.document-area')?.classList.add('is-placement-mode')
    const bounds = els.canvas.getBoundingClientRect()
    addPendingImageAtPoint({
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2
    })
  } catch (error) {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    console.error(error)
    showToast(`Impossibile leggere l’immagine: ${error.message}`)
  }
}

function handlePageClick(event) {
  if (!state.tool || !state.pageOrder.length || !state.viewport) return
  if (state.tool === 'text') {
    openTextEditorAtPoint(event)
    return
  }
  if (state.tool === 'image') {
    addPendingImageAtPoint(event)
    return
  }
  const bounds = els.canvas.getBoundingClientRect()
  const x = Math.max(0, Math.min(bounds.width, event.clientX - bounds.left))
  const y = Math.max(0, Math.min(bounds.height, event.clientY - bounds.top))
  const point = state.viewport.convertToPdfPoint(x, y)
  state.pendingPoint = { x: point[0], y: point[1] }
  els.annotationText.disabled = false
  els.annotationText.focus()
  els.placeAnnotationButton.disabled = false
  els.annotationHelp.textContent = 'Punto selezionato. Inserisci il testo e conferma.'
}

function placeAnnotation() {
  if (state.tool === 'text') {
    if (!state.pendingTextEdit || !els.annotationText.value.trim()) {
      showToast('Seleziona un testo o un punto e scrivi il nuovo testo.')
      return
    }
    const item = state.pageOrder[state.activeIndex]
    const key = pageKey(item)
    const list = state.textEdits.get(key) || []
    const saved = { ...state.pendingTextEdit, ...annotationStyleFromControls(), text: els.annotationText.value.trim() }
    const existingIndex = list.findIndex((edit) => edit.id === saved.id)
    if (existingIndex < 0) list.push(saved)
    else list[existingIndex] = saved
    state.textEdits.set(key, list)
    closePanels()
    renderAnnotations(item)
    schedulePdfDraftSave()
    showToast(saved.replacesText ? 'Testo sostituito nella copia PDF.' : 'Testo aggiunto alla copia PDF.')
    return
  }

  if ((!state.pendingPoint && !state.editingAnnotation) || !els.annotationText.value.trim()) {
    showToast('Scegli un punto e inserisci il testo.')
    return
  }
  const item = state.pageOrder[state.activeIndex]
  const key = pageKey(item)
  const list = state.annotations.get(key) || []
  const kind = state.tool
  if (state.editingAnnotation) {
    state.editingAnnotation.text = els.annotationText.value.trim()
  } else {
    list.push({ ...state.pendingPoint, kind, ...annotationStyleFromControls(), text: els.annotationText.value.trim() })
  }
  state.annotations.set(key, list)
  closePanels()
  renderAnnotations(item)
  schedulePdfDraftSave()
  showToast(kind === 'signature' ? 'Firma digitata aggiunta alla copia.' : 'Nota aggiunta alla copia.')
}

async function extractPageText(source, pageNumber) {
  if (source.textCache.has(pageNumber)) return source.textCache.get(pageNumber)
  const page = await source.pdf.getPage(pageNumber)
  const content = await page.getTextContent()
  const embeddedText = content.items.map((item) => item.str || '').join(' ')
  const ocrText = (source.ocrTextItems.get(pageNumber) || []).map((item) => item.text).join(' ')
  const text = [embeddedText, ocrText].filter(Boolean).join(' ')
  source.textCache.set(pageNumber, text)
  return text
}

async function searchDocument(query) {
  const normalized = query.trim().toLocaleLowerCase('it')
  els.searchResults.replaceChildren()
  if (!normalized) {
    els.searchSummary.textContent = 'Inserisci una parola o una frase.'
    return
  }
  els.searchSummary.textContent = 'Ricerca in corso...'
  const matches = []
  for (let index = 0; index < state.pageOrder.length; index += 1) {
    const item = state.pageOrder[index]
    const text = await extractPageText(state.sources[item.sourceIndex], item.pageNumber)
    if (text.toLocaleLowerCase('it').includes(normalized)) matches.push({ index, text })
  }
  els.searchSummary.textContent = matches.length
    ? `${matches.length} ${matches.length === 1 ? 'pagina trovata' : 'pagine trovate'}.`
    : 'Nessun risultato.'
  for (const match of matches) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'search-result'
    button.textContent = `Pagina ${match.index + 1} · ${match.text.slice(0, 88)}`
    button.addEventListener('click', () => selectPage(match.index))
    els.searchResults.append(button)
  }
  if (matches.length) await selectPage(matches[0].index)
}

async function exportCopy() {
  if (!state.pageOrder.length) return
  const accepted = window.confirm(
    'Studio PDF crea una nuova copia durante l’esportazione. Elementi avanzati dei file originali, come moduli compilabili, firme digitali, segnalibri, link o annotazioni esistenti, potrebbero non essere mantenuti. Vuoi continuare?'
  )
  if (!accepted) return

  const button = els.exportButton
  button.disabled = true
  button.textContent = 'Preparazione...'
  setStatus('Creazione della copia PDF')
  try {
    const output = await PDFDocument.create()
    const sourceDocuments = await Promise.all(state.sources.map((source) =>
      PDFDocument.load(source.bytes.slice())
    ))
    const embeddedFonts = new Map()
    const embedStandardFont = async (fontName) => {
      if (!embeddedFonts.has(fontName)) embeddedFonts.set(fontName, await output.embedFont(fontName))
      return embeddedFonts.get(fontName)
    }
    const fontStyles = {
      Helvetica: { regular: StandardFonts.Helvetica, bold: StandardFonts.HelveticaBold, italic: StandardFonts.HelveticaOblique, boldItalic: StandardFonts.HelveticaBoldOblique },
      TimesRoman: { regular: StandardFonts.TimesRoman, bold: StandardFonts.TimesRomanBold, italic: StandardFonts.TimesRomanItalic, boldItalic: StandardFonts.TimesRomanBoldItalic },
      Courier: { regular: StandardFonts.Courier, bold: StandardFonts.CourierBold, italic: StandardFonts.CourierOblique, boldItalic: StandardFonts.CourierBoldOblique }
    }
    const styleKey = (value) => value.bold && value.italic ? 'boldItalic' : value.bold ? 'bold' : value.italic ? 'italic' : 'regular'
    const colorComponents = (value, fallback = [0.1, 0.14, 0.18]) => {
      if (Array.isArray(value)) return value
      const match = /^#?([0-9a-f]{6})$/i.exec(String(value || ''))
      return match ? [0, 2, 4].map((offset) => parseInt(match[1].slice(offset, offset + 2), 16) / 255) : fallback
    }
    const replacementFonts = new Map()
    const rewrittenTextPages = new Set()

    for (const item of state.pageOrder) {
      const sourceDocument = sourceDocuments[item.sourceIndex]
      const textEdits = state.textEdits.get(pageKey(item)) || []
      const replacements = textEdits.filter((edit) => edit.replacesText && edit.directEditable)
      const sourcePageKey = `${item.sourceIndex}:${item.pageNumber}`
      if (replacements.length && !rewrittenTextPages.has(sourcePageKey)) {
        const operationCount = replacements[0].contentTextOperationCount
        if (replacements.some((edit) => edit.contentTextOperationCount !== operationCount)) {
          throw new Error('Le righe selezionate non appartengono alla stessa struttura del PDF. Il documento originale è rimasto intatto.')
        }
        replacePdfTextOperators(
          sourceDocument,
          sourceDocument.getPage(item.pageNumber - 1),
          replacements.map((edit) => edit.contentTextIndexes || edit.contentTextIndex),
          operationCount
        )
        rewrittenTextPages.add(sourcePageKey)
      }
      const [copiedPage] = await output.copyPages(sourceDocument, [item.pageNumber - 1])
      output.addPage(copiedPage)
      const baseRotation = copiedPage.getRotation().angle
      const finalRotation = (baseRotation + item.rotation) % 360
      if (item.rotation) copiedPage.setRotation(degrees(finalRotation))

      const annotations = state.annotations.get(pageKey(item)) || []
      const { width, height } = copiedPage.getSize()
      for (const annotation of annotations) {
        const x = Math.max(8, Math.min(width - 8, annotation.x))
        const y = Math.max(14, Math.min(height - 8, annotation.y))
        const family = annotation.fontFamily || (annotation.kind === 'signature' ? 'TimesRoman' : 'Helvetica')
        const standardName = fontStyles[family]?.[styleKey({ bold: annotation.bold, italic: annotation.kind === 'signature' ? annotation.italic !== false : annotation.italic })]
          || (annotation.kind === 'signature' ? StandardFonts.TimesRomanItalic : StandardFonts.Helvetica)
        const chosenFont = await embedStandardFont(standardName)
        const fontSize = annotation.fontSize || (annotation.kind === 'signature' ? 18 : 9)
        if (annotation.kind !== 'signature') {
          const textWidth = Math.min(Math.max(chosenFont.widthOfTextAtSize(annotation.text, fontSize) + 12, 70), width - x - 10)
          copiedPage.drawRectangle({
            x,
            y: y - fontSize - 8,
            width: textWidth,
            height: fontSize + 12,
            color: annotation.highlight ? rgb(1, 0.91, 0.44) : rgb(1, 0.97, 0.83),
            borderColor: rgb(0.85, 0.78, 0.55),
            borderWidth: 0.5
          })
        }
        copiedPage.drawText(annotation.text, {
          x: x + (annotation.kind === 'signature' ? 0 : 6),
          y: y - fontSize,
          size: fontSize,
          font: chosenFont,
          color: rgb(...colorComponents(annotation.color, annotation.kind === 'signature' ? [0.13, 0.28, 0.4] : [0.28, 0.27, 0.21])),
          maxWidth: Math.max(60, width - x - 20),
          lineHeight: fontSize + 2
        })
      }

      for (const edit of textEdits) {
        const x = Math.max(0, Math.min(width - 4, edit.x))
        const y = Math.max(0, Math.min(height - 4, edit.y))
        const editWidth = Math.max(6, Math.min(edit.width, width - x))
        const editHeight = Math.max(6, Math.min(edit.height, height - y))
        if (edit.replacesText) {
          const standardFont = edit.ocr
            ? (fontStyles[edit.fontFamily]?.[styleKey(edit)] || StandardFonts.Helvetica)
            : ({ regular: StandardFonts.Helvetica, bold: StandardFonts.HelveticaBold, italic: StandardFonts.HelveticaOblique, boldItalic: StandardFonts.HelveticaBoldOblique }[edit.fontStyle] || StandardFonts.Helvetica)
          if (!replacementFonts.has(standardFont)) replacementFonts.set(standardFont, await output.embedFont(standardFont))
          const replacementFont = replacementFonts.get(standardFont)
          if (edit.ocr) {
            copiedPage.drawRectangle({
              x, y, width: editWidth, height: editHeight,
              color: rgb(...(edit.backgroundColor || [0.98, 0.98, 0.98]))
            })
          }
          let fontSize = Math.min(edit.fontSize, editHeight)
          while (fontSize > 6 && replacementFont.widthOfTextAtSize(edit.text, fontSize) > editWidth - 2) fontSize -= 0.5
          if (replacementFont.widthOfTextAtSize(edit.text, fontSize) > editWidth - 2) {
            throw new Error('Il testo nuovo è troppo lungo per la riga selezionata. Riducilo e riprova.')
          }
          copiedPage.drawText(edit.text, {
            x, y: Math.max(0, Math.min(height - fontSize, edit.baselineY ?? (y + editHeight * 0.8))),
            size: fontSize, font: replacementFont,
            color: rgb(...colorComponents(edit.color)),
            maxWidth: Math.max(6, editWidth - 2)
          })
        } else {
          const insertedFont = await embedStandardFont(fontStyles[edit.fontFamily]?.[styleKey(edit)] || StandardFonts.Helvetica)
          let fontSize = Math.min(edit.fontSize, editHeight * 0.82)
          while (fontSize > 6 && insertedFont.widthOfTextAtSize(edit.text, fontSize) > editWidth - 3) fontSize -= 0.5
          if (edit.highlight) copiedPage.drawRectangle({ x, y, width: editWidth, height: editHeight, color: rgb(1, 0.91, 0.44) })
          copiedPage.drawText(edit.text, {
            x: x + 1, y: y + Math.max(1, (editHeight - fontSize) * 0.16),
            size: Math.max(5, fontSize), font: insertedFont, color: rgb(...colorComponents(edit.color)),
            maxWidth: Math.max(6, editWidth - 2)
          })
        }
      }

      for (const image of state.images.get(pageKey(item)) || []) {
        const embedded = image.mimeType === 'image/jpeg'
          ? await output.embedJpg(image.bytes)
          : await output.embedPng(image.bytes)
        copiedPage.drawImage(embedded, {
          x: image.x, y: image.y, width: image.width, height: image.height
        })
      }
    }

    const bytes = await output.save()
    const firstName = state.sources[0]?.name.replace(/\.pdf$/i, '') || 'documento'
    const defaultName = `${firstName}-modificato.pdf`
    const result = window.pdfApp?.saveCopy
      ? await window.pdfApp.saveCopy({ defaultName, bytes })
      : saveInBrowser(bytes, defaultName)
    if (result.canceled) {
      setStatus('Esportazione annullata')
      return
    }
    setStatus('Copia esportata con successo')
    showToast(window.pdfApp?.saveCopy
      ? 'La copia PDF è stata esportata nel percorso scelto.'
      : 'La copia PDF è stata scaricata dal browser.')
  } catch (error) {
    console.error(error)
    setStatus('Esportazione non riuscita')
    showToast(`Esportazione non riuscita: ${error.message}`, 5000)
  } finally {
    button.disabled = state.pageOrder.length === 0
    button.textContent = 'Esporta copia'
  }
}

function setZoom(value) {
  state.zoom = Math.min(2.4, Math.max(0.45, value))
  els.zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`
  renderCurrentPage()
}

function saveInBrowser(bytes, filename) {
  const fileUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  const download = document.createElement('a')
  download.href = fileUrl
  download.download = filename
  download.click()
  window.setTimeout(() => URL.revokeObjectURL(fileUrl), 60_000)
  return { canceled: false, path: 'download del browser' }
}

function handleDroppedFiles(fileList, replace = state.pageOrder.length === 0) {
  const files = Array.from(fileList).filter((file) => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
  if (!files.length) {
    showToast('Trascina un file PDF per aprirlo.')
    return
  }
  Promise.all(files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })))
    .then((loaded) => addFiles(loaded, replace))
    .catch((error) => showToast(`Impossibile leggere il file: ${error.message}`))
}

function installEvents() {
  els.openButton.addEventListener('click', () => chooseFiles(true))
  els.emptyOpenButton.addEventListener('click', () => chooseFiles(true))
  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null
    if (button?.id === 'demoButton') openDemoPdf()
    if (button?.id === 'insertImageToolButton') {
      if (window.pdfApp?.openImageFile) {
        window.pdfApp.openImageFile().then((result) => {
          if (result.canceled) return
          if (result.error) throw new Error(result.error)
          if (result.file) return prepareImage(result.file)
          throw new Error('Nessuna immagine selezionata.')
        }).catch((error) => {
          console.error(error)
          showToast(`Impossibile aggiungere l’immagine: ${error.message}`)
        })
      } else {
        els.imageInput?.click()
      }
    }
  })
  els.addButton.addEventListener('click', () => chooseFiles(false))
  els.addPageFilesButton.addEventListener('click', () => chooseFiles(false))
  els.exportButton.addEventListener('click', exportCopy)
  els.imageInput?.addEventListener('change', () => {
    const [file] = els.imageInput.files || []
    if (file) prepareImage(file)
    els.imageInput.value = ''
  })
  els.previousPageButton.addEventListener('click', () => selectPage(state.activeIndex - 1))
  els.nextPageButton.addEventListener('click', () => selectPage(state.activeIndex + 1))
  els.zoomOutButton.addEventListener('click', () => setZoom(state.zoom - 0.1))
  els.zoomInButton.addEventListener('click', () => setZoom(state.zoom + 0.1))
  els.fitButton.addEventListener('click', () => setZoom(1))
  els.rotateButton.addEventListener('click', rotateCurrentPage)
  els.deletePageButton.addEventListener('click', deleteCurrentPage)
  els.searchToolButton.addEventListener('click', () => openPanel(els.searchPanel))
  els.noteToolButton.addEventListener('click', () => activateAnnotationTool('note'))
  els.editTextToolButton.addEventListener('click', activateTextTool)
  els.signToolButton.addEventListener('click', () => activateAnnotationTool('signature'))
  els.organizeToolButton.addEventListener('click', () => {
    els.pageList.scrollIntoView({ behavior: 'smooth', block: 'start' })
    showToast('Trascina una miniatura per cambiare l’ordine delle pagine.')
  })
  els.searchForm.addEventListener('submit', (event) => {
    event.preventDefault()
    searchDocument(els.searchInput.value)
  })
  els.placeAnnotationButton.addEventListener('click', placeAnnotation)
  els.cancelAnnotationButton.addEventListener('click', closePanels)
  for (const closeButton of document.querySelectorAll('.close-panel')) {
    closeButton.addEventListener('click', closePanels)
  }
  els.canvas.addEventListener('click', handlePageClick)
  els.dropInput.addEventListener('change', () => {
    if (els.dropInput.files.length) handleDroppedFiles(els.dropInput.files, state.fileDialogReplace)
    state.fileDialogReplace = false
    els.dropInput.value = ''
  })
  document.addEventListener('dragover', (event) => {
    event.preventDefault()
    els.dropHint.classList.remove('is-hidden')
  })
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) els.dropHint.classList.add('is-hidden')
  })
  document.addEventListener('drop', (event) => {
    event.preventDefault()
    els.dropHint.classList.add('is-hidden')
    if (event.dataTransfer?.files?.length) handleDroppedFiles(event.dataTransfer.files)
  })
  window.addEventListener('resize', () => renderCurrentPage())
  window.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault()
      chooseFiles(true)
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      exportCopy()
    }
    if (event.key === 'Escape') closePanels()
    if (event.key === 'ArrowLeft' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) selectPage(state.activeIndex - 1)
    if (event.key === 'ArrowRight' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) selectPage(state.activeIndex + 1)
  })
}

installEvents()
updateDocumentChrome()

let recentPdfDraft = null
try {
  recentPdfDraft = await draftStore.loadActive(null)
  if (recentPdfDraft?.sources?.length) await restorePdfDraft(recentPdfDraft)
} catch (error) {
  console.error('Unable to restore the local PDF draft', error)
  showToast(error.message || 'Non è stato possibile riaprire la bozza PDF locale.')
}

installDraftHistoryUI({
  store: draftStore,
  productLabel: 'PDF',
  getDocumentId: () => activeDocumentId,
  getTitle: currentDraftTitle,
  onRestore: restorePdfDraft,
  setStatus
})

draftSyncUI = installDraftSyncUI({
  store: draftStore,
  product: 'pdf',
  getDocumentId: () => activeDocumentId,
  toolbarSelector: '.topbar-actions',
  beforeSelector: '#openButton',
  buttonClass: 'button button-quiet',
  onlineHeading: 'BOZZE PDF ONLINE',
  descriptionText: 'I PDF e i relativi allegati restano sul dispositivo finché non scegli di sincronizzarli. Usa solo un server che controlli: i file potrebbero contenere dati riservati.',
  currentActionText: 'Abilita e sincronizza questo PDF',
  syncAllText: 'Sincronizza i PDF abilitati',
  flushLocalSave: async () => {
    window.clearTimeout(draftSaveTimer)
    draftSaveTimer = null
    return persistPdfDraft()
  },
  beforeDocumentLoaded: async () => !state.pageOrder.length || window.confirm('Aprire la copia PDF online sostituendo il documento attuale? Le modifiche locali non salvate potrebbero andare perse.'),
  onDocumentLoaded: (loaded) => {
    void restorePdfDraft(loaded).then(() => documentLaunch?.close()).catch((error) => showToast(error.message || 'Impossibile aprire la copia PDF online.'))
  },
  onStatus: (message) => setStatus(message)
})

documentLaunch = installLaunchScreen({
  id: 'pdf',
  title: 'Da dove vuoi iniziare?',
  description: 'I documenti si salvano in locale. Scegli un file, riprendi una bozza o prova gli strumenti.',
  actions: [
    { title: 'Apri un PDF', description: 'Carica un documento dal dispositivo', icon: '↑', primary: true, run: async () => { await chooseFiles(true); return state.pageOrder.length > 0 } },
    ...(recentPdfDraft?.sources?.length ? [{ title: 'Riprendi la bozza locale', description: recentPdfDraft.title || 'Apri il documento salvato su questo dispositivo', icon: '↻', run: () => restorePdfDraft(recentPdfDraft) }] : []),
    { title: 'Prova la demo', description: 'Esplora note, firma e strumenti PDF', icon: '✦', run: openDemoPdf },
    { title: 'PDF vuoto', description: 'Crea un nuovo documento A4', icon: '+', run: createBlankPdf }
  ],
  onResume: async () => {
    if (state.pageOrder.length) return true
    const latest = await draftStore.loadActive(null)
    return latest?.sources?.length ? restorePdfDraft(latest) : true
  }
})
installTutorial('Studio PDF', [
  'Apri un PDF oppure carica il documento demo; le pagine compaiono nella colonna a sinistra.',
  'Quando si apre un file, Studio PDF analizza il testo e avvia l’OCR sulle pagine scansionate. La scansione continua in background.',
  'Usa Cerca, Nota, Modifica testo, Inserisci immagine o Firma. Per spostare un elemento trascinalo nella pagina.',
  'La bozza viene salvata in locale. Esporta copia per creare il nuovo PDF; la sincronizzazione online è facoltativa e richiede un server configurato.'
])

window.addEventListener('pagehide', () => {
  window.clearTimeout(draftSaveTimer)
  draftSaveTimer = null
  void persistPdfDraft().catch((error) => console.error('Unable to save the local PDF draft before closing', error))
})
