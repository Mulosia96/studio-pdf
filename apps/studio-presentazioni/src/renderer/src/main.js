import { exportPptx, getPptxSlideSize, importPptx } from './pptx.js';
import { pptxExportWarning } from './pptx-roundtrip.js';
import { installTutorial } from './tutorial.js';
import { createLocalDraftStore } from '../../../../../packages/studio-core/src/local-draft-store.js';
import { installDraftHistoryUI } from '../../../../../packages/studio-core/src/draft-history-ui.js';
import { installDraftSyncUI } from '../../../../../packages/studio-core/src/draft-sync-ui.js';
import './style.css';
import '../../../../../packages/studio-core/src/draft-sync-ui.css';
import '../../../../../packages/studio-core/src/studio-ui.css';
import { installLaunchScreen } from '../../../../../packages/studio-core/src/launch-screen.js';
import { installProofreading } from '../../../../../packages/studio-core/src/proofreading.js';

const $ = (id) => document.getElementById(id);
installProofreading();
const STORAGE_KEY = 'studio-presentazioni-document-v1';
const draftStore = createLocalDraftStore({ product: 'presentazioni', legacyKey: STORAGE_KEY });
const palettes = { midnight: ['#f4f7fb', '#172235'], meadow: ['#f2f8f3', '#153c31'], lavender: ['#f6f2fb', '#382a53'] };
const ids = ['projectName', 'slideList', 'slideCounter', 'slideStage', 'stageScroll', 'speakerNotes', 'statusMessage', 'objectSummary', 'inspectorEmpty', 'inspectorFields', 'objectText', 'textColor', 'objectFill', 'fontSize', 'fontSizeLabel', 'textAlign', 'objectWidth', 'objectHeight', 'backgroundColor', 'themeSelect', 'pptxInput', 'imageInput', 'toast', 'presentOverlay', 'presentStage', 'presentCounter', 'fontFamily', 'objectFontFamily', 'highlightColor', 'objectAnimation', 'objectRotation', 'transitionSelect', 'toolbarTextAlign'];
const el = Object.fromEntries(ids.map((id) => [id, $(id)]));
if (location.hostname.endsWith('chatgpt.site')) {
  const brandLink = document.querySelector('.brand');
  brandLink.href = '/';
  brandLink.title = 'Torna alla dashboard Studio Suite';
}

const sample = {
  documentId: crypto.randomUUID(),
  name: 'Idee chiare, progetti migliori',
  slides: [
    { id: crypto.randomUUID(), background: '#f4f7fb', notes: 'Presenta l’obiettivo del progetto in una frase.', objects: [
      { id: crypto.randomUUID(), type: 'text', text: 'Dalle idee\na risultati concreti', x: 8, y: 18, w: 60, h: 35, fontSize: 42, color: '#172235', fill: '#f4f7fb', transparent: true, align: 'left' },
      { id: crypto.randomUUID(), type: 'text', text: 'Una presentazione semplice, chiara e pronta per il tuo team.', x: 9, y: 61, w: 57, h: 13, fontSize: 20, color: '#576579', fill: '#f4f7fb', transparent: true, align: 'left' },
      { id: crypto.randomUUID(), type: 'shape', shape: 'rect', x: 76, y: 22, w: 15, h: 55, fontSize: 24, color: '#3478f6', fill: '#dce8fa', transparent: false, align: 'center' }
    ] },
    { id: crypto.randomUUID(), background: '#f2f8f3', notes: 'Chiudi con un prossimo passo concreto.', objects: [
      { id: crypto.randomUUID(), type: 'text', text: 'Il prossimo passo', x: 8, y: 11, w: 60, h: 17, fontSize: 36, color: '#153c31', fill: '#f2f8f3', transparent: true, align: 'left' },
      { id: crypto.randomUUID(), type: 'shape', shape: 'ellipse', x: 10, y: 43, w: 9, h: 16, fontSize: 24, color: '#46a987', fill: '#46a987', transparent: false, align: 'center' },
      { id: crypto.randomUUID(), type: 'text', text: 'Scegli una priorità e condividi il risultato atteso con chi lavorerà al progetto.', x: 23, y: 39, w: 58, h: 24, fontSize: 22, color: '#304459', fill: '#f2f8f3', transparent: true, align: 'left' }
    ] }
  ]
};

let state = await draftStore.loadActive(loadState());
state.documentId ||= crypto.randomUUID();
let activeSlideId = state.slides[0]?.id;
let selectedObjectId = null;
let presentIndex = 0;
let toastTimer;
let dragSlideId = null;
let draftSaveTimer = null;
let pendingDraftSave = null;
let inFlightDraftSave = Promise.resolve();
let draftSyncUI = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.slides?.length) return saved;
  } catch {}
  return structuredClone(sample);
}
function blankPresentation(name = 'Presentazione senza titolo') {
  return { documentId: crypto.randomUUID(), name, slides: [{ id: crypto.randomUUID(), background: '#f4f7fb', notes: '', objects: [] }] };
}
function textObject(text, x, y, w, h, fontSize, color, align = 'left') {
  return { id: crypto.randomUUID(), type: 'text', text, x, y, w, h, fontSize, color, fill: '#f4f7fb', transparent: true, align };
}
function presentationTemplate(name, pages) {
  const slides = pages.map((page, index) => ({
    id: crypto.randomUUID(), background: index % 2 ? '#f2f8f3' : '#f4f7fb', notes: page.notes || '',
    objects: [textObject(page.title, 8, 12, 82, 20, index ? 34 : 40, index % 2 ? '#153c31' : '#172235'), textObject(page.body, 9, 40, 78, 40, 21, '#536276')]
  }));
  return { documentId: crypto.randomUUID(), name, slides };
}
async function startPresentation(next) {
  await flushDraftSave();
  state = structuredClone(next);
  activeSlideId = state.slides[0]?.id;
  selectedObjectId = null;
  persist();
  render();
  return true;
}
function activeSlide() { return state.slides.find((slide) => slide.id === activeSlideId) || state.slides[0]; }
function selectedObject() { return activeSlide()?.objects.find((object) => object.id === selectedObjectId) || null; }
function persist() {
  state.documentId ||= crypto.randomUUID();
  pendingDraftSave = structuredClone(state);
  el.statusMessage.textContent = 'Salvataggio locale…';
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(flushDraftSave, 180);
}
function flushDraftSave() {
  clearTimeout(draftSaveTimer);
  draftSaveTimer = null;
  if (!pendingDraftSave) return inFlightDraftSave;
  const snapshot = pendingDraftSave;
  pendingDraftSave = null;
  const savePromise = draftStore.save(snapshot, { title: snapshot.name }).then((record) => {
    const time = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date(record.savedAt));
    if (state.documentId === snapshot.documentId) el.statusMessage.textContent = `Salvato sul dispositivo · salvataggio ${record.revision} · ${time}`;
    draftSyncUI?.notifyLocalSave(record);
    return record;
  }).catch((error) => { el.statusMessage.textContent = error.message || 'Salvataggio locale non riuscito. Esporta una copia.'; });
  inFlightDraftSave = savePromise;
  return savePromise;
}
function restorePresentationHistory(snapshot) {
  state = structuredClone(snapshot);
  activeSlideId = state.slides[0]?.id;
  selectedObjectId = null;
  render();
}

installDraftHistoryUI({
  store: draftStore,
  productLabel: 'Presentazioni',
  getDocumentId: () => state.documentId,
  getTitle: () => state.name,
  onRestore: restorePresentationHistory,
  setStatus: (message) => { el.statusMessage.textContent = message; }
});

function notify(message) {
  el.toast.textContent = message;
  el.toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('visible'), 2400);
}
function update(mutator) {
  mutator();
  persist();
  render();
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
function render() {
  if (!activeSlide()) return;
  fitSlideStage();
  el.projectName.value = state.name;
  el.slideCounter.textContent = 'Diapositiva ' + (state.slides.findIndex((slide) => slide.id === activeSlideId) + 1) + ' di ' + state.slides.length;
  el.backgroundColor.value = activeSlide().background || '#f4f7fb';
  el.speakerNotes.value = activeSlide().notes || '';
  el.transitionSelect.value = activeSlide().transition || 'none';
  renderSlides();
  renderStage(el.slideStage, activeSlide(), true);
  renderInspector();
  el.objectSummary.textContent = selectedObject() ? (selectedObject().type === 'image' ? 'Immagine selezionata' : selectedObject().type === 'shape' ? 'Forma selezionata' : 'Testo selezionato') : 'Nessun elemento selezionato';
}
function renderSlides() {
  el.slideList.innerHTML = '';
  const dimensions = getPptxSlideSize(state);
  state.slides.forEach((slide, index) => {
    const card = document.createElement('button');
    card.className = 'slide-card' + (slide.id === activeSlideId ? ' active' : '');
    card.draggable = true;
    card.innerHTML = '<span class="slide-number">' + String(index + 1).padStart(2, '0') + '</span><span class="slide-thumb" style="background:' + escapeHtml(slide.background) + '"></span><span class="slide-name">' + escapeHtml(slide.objects.find((obj) => obj.type === 'text')?.text?.split('\n')[0] || 'Diapositiva ' + (index + 1)) + '</span>';
    card.querySelector('.slide-thumb').style.aspectRatio = `${dimensions.width} / ${dimensions.height}`;
    card.addEventListener('click', () => {
      activeSlideId = slide.id;
      selectedObjectId = null;
      render();
    });
    card.addEventListener('dragstart', () => { dragSlideId = slide.id; });
    card.addEventListener('dragover', (event) => event.preventDefault());
    card.addEventListener('drop', (event) => {
      event.preventDefault();
      const from = state.slides.findIndex((item) => item.id === dragSlideId);
      const to = state.slides.findIndex((item) => item.id === slide.id);
      if (from < 0 || to < 0 || from === to) return;
      const [moved] = state.slides.splice(from, 1);
      state.slides.splice(to, 0, moved);
      persist(); render();
    });
    el.slideList.append(card);
  });
}
function renderStage(host, slide, editable) {
  host.innerHTML = '';
  host.style.background = slide.background || '#ffffff';
  slide.objects.forEach((object) => {
    const node = document.createElement('div');
    node.className = 'slide-object ' + object.type + (object.shape === 'ellipse' ? ' circle' : '') + (object.id === selectedObjectId && editable ? ' selected' : '');
    node.dataset.objectId = object.id;
    node.style.left = (object.x || 0) + '%';
    node.style.top = (object.y || 0) + '%';
    node.style.width = (object.w || 20) + '%';
    node.style.height = (object.h || 15) + '%';
    if (object.type === 'image') {
      const image = document.createElement('img');
      image.src = object.data;
      image.alt = object.alt || 'Immagine inserita';
      image.draggable = false;
      node.append(image);
    } else if (object.type === 'text') {
      node.style.color = object.color || '#172235';
      node.style.fontSize = (object.fontSize || 28) + 'px';
      node.style.textAlign = object.align || 'left';
      node.style.fontFamily = object.fontFamily || 'Arial, sans-serif';
      node.style.fontWeight = object.bold ? '700' : '400';
      node.style.fontStyle = object.italic ? 'italic' : 'normal';
      node.style.textDecoration = object.underline ? 'underline' : 'none';
      node.style.backgroundColor = object.highlight || 'transparent';
      node.style.background = object.transparent ? 'transparent' : object.fill || 'transparent';
      node.textContent = object.text || '';
    } else {
      node.style.background = object.transparent ? 'transparent' : object.fill || '#dce8fa';
      node.style.borderColor = object.color || '#3478f6';
      if (object.shape === 'triangle') node.style.clipPath = 'polygon(50% 0, 100% 100%, 0 100%)';
      if (object.shape === 'ellipse') node.style.borderRadius = '50%';
      if (object.shape === 'arrow') node.style.clipPath = 'polygon(0 30%, 65% 30%, 65% 0, 100% 50%, 65% 100%, 65% 70%, 0 70%)';
      if (object.shape === 'diamond') node.style.clipPath = 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)';
      if (object.shape === 'star') node.style.clipPath = 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 94%,50% 72%,21% 94%,32% 57%,2% 35%,39% 35%)';
    }
    if (!editable && object.animation && object.animation !== 'none') node.classList.add(`animate-${object.animation}`);
    node.style.transform = `rotate(${Number(object.rotation) || 0}deg)`;
    if (editable) {
      node.addEventListener('pointerdown', (event) => {
        if (event.target.classList.contains('object-grip')) return;
        selectedObjectId = object.id;
        render();
      });
      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'object-grip';
      grip.title = 'Trascina per riposizionare';
      grip.setAttribute('aria-label', 'Sposta elemento');
      grip.addEventListener('pointerdown', (event) => startMove(event, object));
      node.append(grip);
    } else if (object.hyperlink) {
      node.tabIndex = 0;
      node.title = 'Apri collegamento: ' + object.hyperlink;
      node.addEventListener('click', () => window.open(object.hyperlink, '_blank', 'noopener,noreferrer'));
    }
    host.append(node);
  });
}
function fitStage(host, maxWidth, maxHeight) {
  const dimensions = getPptxSlideSize(state);
  const width = Math.max(1, Math.min(maxWidth, maxHeight * dimensions.width / dimensions.height));
  host.style.width = width + 'px';
  host.style.aspectRatio = `${dimensions.width} / ${dimensions.height}`;
}
function fitSlideStage() {
  const bounds = el.stageScroll.getBoundingClientRect();
  fitStage(el.slideStage, Math.max(1, bounds.width - 48), Math.max(1, bounds.height - 48));
}
function startMove(event, object) {
  event.preventDefault();
  event.stopPropagation();
  selectedObjectId = object.id;
  const rect = el.slideStage.getBoundingClientRect();
  const startX = event.clientX;
  const startY = event.clientY;
  const originX = object.x || 0;
  const originY = object.y || 0;
  const move = (pointerEvent) => {
    object.x = Math.max(0, Math.min(100 - (object.w || 5), originX + (pointerEvent.clientX - startX) / rect.width * 100));
    object.y = Math.max(0, Math.min(100 - (object.h || 5), originY + (pointerEvent.clientY - startY) / rect.height * 100));
    renderStage(el.slideStage, activeSlide(), true);
  };
  const done = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', done);
    persist(); renderInspector();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', done, { once: true });
}
function renderInspector() {
  const object = selectedObject();
  el.inspectorEmpty.hidden = !!object;
  el.inspectorFields.hidden = !object;
  if (!object) return;
  const isText = object.type === 'text';
  el.objectText.disabled = !isText;
  el.objectText.placeholder = isText ? 'Scrivi qui il testo' : 'Questo elemento non contiene testo';
  el.objectText.value = object.text || '';
  el.textColor.value = object.color || '#172235';
  el.objectFill.value = object.fill || '#dce8fa';
  el.fontSize.value = String(object.fontSize || 28);
  el.fontSizeLabel.textContent = (object.fontSize || 28) + ' pt';
  el.textAlign.value = object.align || 'left';
  el.objectFontFamily.value = object.fontFamily || 'Arial';
  el.objectAnimation.value = object.animation || 'none';
  el.objectRotation.value = String(Number(object.rotation) || 0);
  $('rotationLabel').textContent = `${Number(object.rotation) || 0}°`;
  el.objectWidth.value = Math.round(object.w || 20);
  el.objectHeight.value = Math.round(object.h || 15);
}
function addObject(object) {
  const slide = activeSlide();
  object.id ||= crypto.randomUUID();
  slide.objects.push(object);
  selectedObjectId = object.id;
  persist(); render();
}
function addText(text, title = false) {
  addObject({ type: 'text', text, x: 10, y: title ? 16 : 42, w: title ? 72 : 66, h: title ? 25 : 24, fontSize: title ? 38 : 24, color: '#172235', fill: '#ffffff', transparent: true, align: 'left' });
}
function addShape() {
  const selected = (prompt('Scegli una forma: rettangolo, ellisse, triangolo, freccia, rombo, stella', 'rettangolo') || '').toLocaleLowerCase('it');
  const shape = ({ rettangolo: 'rect', ellisse: 'ellipse', triangolo: 'triangle', freccia: 'arrow', rombo: 'diamond', stella: 'star' })[selected];
  if (!shape) return notify('Scegli una delle forme proposte.');
  addObject({ type: 'shape', shape, x: 36, y: 34, w: 24, h: 23, color: '#3478f6', fill: '#dce8fa', transparent: false });
}
function addIcon() {
  const symbols = ['★', '✓', '→', '✉', '⚙', '♥', '✦', '☀', '●', '◆', '⌂'];
  const icon = (prompt(`Scegli un simbolo: ${symbols.join(' ')}`, '✦') || '').trim();
  if (!symbols.includes(icon)) return notify('Scegli uno dei simboli elencati.');
  addText(icon); const object = selectedObject();
  Object.assign(object, { fontSize: 54, color: '#3478f6', x: 40, y: 35, w: 18, h: 22 }); persist(); render();
}
function addTable() {
  const rows = Math.max(1, Math.min(6, Number(prompt('Numero righe della tabella (1–6)', '3')) || 3));
  const cols = Math.max(1, Math.min(6, Number(prompt('Numero colonne (1–6)', '3')) || 3));
  const cellW = Math.min(22, 66 / cols), cellH = Math.min(12, 36 / rows), startX = (100 - cellW * cols) / 2, startY = (100 - cellH * rows) / 2;
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) addObject({ type: 'text', text: row === 0 ? `Intestazione ${col + 1}` : 'Cella', x: startX + col * cellW, y: startY + row * cellH, w: cellW, h: cellH, fontSize: 13, color: '#26384c', fill: row === 0 ? '#dfe9f4' : '#ffffff', transparent: false, align: 'center' });
  notify(`Tabella ${rows} × ${cols} inserita come celle modificabili e spostabili.`);
}
async function toggleRecording() {
  const button = $('recordPresentButton');
  if (window.presentationRecorder?.state === 'recording') { window.presentationRecorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    const chunks = [];
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    window.presentationRecorder = recorder;
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.href = url; anchor.download = `${(state.name || 'presentazione').replace(/[\\/:*?"<>|]/g, '-')}-registrazione.webm`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500); button.textContent = '● Registra'; notify('Registrazione esportata in formato WebM.');
    };
    recorder.start(500); button.textContent = '■ Ferma registrazione'; notify('Registrazione avviata. Scegli lo schermo o la finestra da catturare.');
  } catch (error) { notify(`Registrazione non avviata: ${error.message}`); }
}
function newSlide() {
  const slide = { id: crypto.randomUUID(), background: '#f4f7fb', notes: '', objects: [] };
  state.slides.push(slide); activeSlideId = slide.id; selectedObjectId = null; persist(); render();
}
function duplicateSlide() {
  const copy = structuredClone(activeSlide());
  copy.id = crypto.randomUUID();
  copy.objects.forEach((object) => { object.id = crypto.randomUUID(); });
  const index = state.slides.findIndex((slide) => slide.id === activeSlideId);
  state.slides.splice(index + 1, 0, copy); activeSlideId = copy.id; selectedObjectId = null; persist(); render();
}
function deleteSlide() {
  if (state.slides.length <= 1) return notify('La presentazione deve avere almeno una diapositiva.');
  const index = state.slides.findIndex((slide) => slide.id === activeSlideId);
  state.slides.splice(index, 1); activeSlideId = state.slides[Math.max(0, index - 1)].id; selectedObjectId = null; persist(); render();
}
function showPresent() {
  presentIndex = state.slides.findIndex((slide) => slide.id === activeSlideId);
  el.presentOverlay.hidden = false;
  renderPresent();
  el.presentOverlay.requestFullscreen?.().catch(() => {});
}
function stopPresent() {
  el.presentOverlay.hidden = true;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}
function renderPresent() {
  const slide = state.slides[presentIndex];
  if (!slide) return;
  renderStage(el.presentStage, slide, false);
  fitStage(el.presentStage, window.innerWidth * 0.92, window.innerHeight * 0.84);
  el.presentStage.className = `present-stage transition-${slide.transition || 'none'}`;
  el.presentCounter.textContent = (presentIndex + 1) + ' / ' + state.slides.length;
}
function movePresent(delta) {
  presentIndex = Math.max(0, Math.min(state.slides.length - 1, presentIndex + delta));
  renderPresent();
}
function fileToPng(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        canvas.getContext('2d').drawImage(image, 0, 0);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/png'));
      } catch (error) { URL.revokeObjectURL(url); reject(error); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Il browser non riesce a decodificare questo formato immagine.')); };
    image.src = url;
  });
}
async function saveBlob(blob, filename, ext) {
  const arrayBuffer = await blob.arrayBuffer();
  if (window.studioPresentazioni?.saveFile) {
    const result = await window.studioPresentazioni.saveFile(arrayBuffer, filename);
    if (result.canceled) return false;
  } else {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }
  notify('File ' + ext.toUpperCase() + ' esportato.');
  return true;
}
async function exportFile() {
  try {
    if (state.sourceFormat === 'pptx' && !window.confirm(pptxExportWarning(state.importWarnings || []))) return;
    const blob = await exportPptx(state);
    const filename = (state.name.trim() || 'presentazione').replace(/[<>:"/\\|?*]+/g, '-').replace(/\.pptx$/i, '') + '.pptx';
    const saved = await saveBlob(blob, filename, 'pptx');
    if (!saved) return;
    delete state.sourceFormat;
    delete state.importWarnings;
    persist();
  } catch (error) {
    console.error(error);
    notify('Esportazione non riuscita: ' + error.message);
  }
}

el.projectName.addEventListener('input', () => { state.name = el.projectName.value; persist(); });
$('newButton').addEventListener('click', async () => {
  if (!confirm('Creare una nuova presentazione? La bozza attuale verrà sostituita.')) return;
  await startPresentation(blankPresentation());
});
$('addSlideButton').addEventListener('click', newSlide);
$('duplicateSlideButton').addEventListener('click', duplicateSlide);
$('deleteSlideButton').addEventListener('click', deleteSlide);
$('addTitleButton').addEventListener('click', () => addText('Titolo della diapositiva', true));
$('addTextButton').addEventListener('click', () => addText('Scrivi il tuo testo qui'));
$('addShapeButton').addEventListener('click', addShape);
$('addIconButton').addEventListener('click', addIcon);
$('addTableButton').addEventListener('click', addTable);
$('addImageButton').addEventListener('click', () => el.imageInput.click());
$('exportButton').addEventListener('click', exportFile);
$('openButton').addEventListener('click', () => el.pptxInput.click());
$('presentButton').addEventListener('click', showPresent);
$('exitPresentButton').addEventListener('click', stopPresent);
$('recordPresentButton').addEventListener('click', toggleRecording);
$('previousSlideButton').addEventListener('click', () => movePresent(-1));
$('nextSlideButton').addEventListener('click', () => movePresent(1));
$('removeObjectButton').addEventListener('click', () => {
  if (!selectedObject()) return;
  activeSlide().objects = activeSlide().objects.filter((object) => object.id !== selectedObjectId);
  selectedObjectId = null; persist(); render();
});
$('sendBackButton').addEventListener('click', () => {
  const list = activeSlide().objects; const index = list.findIndex((object) => object.id === selectedObjectId);
  if (index > 0) { [list[index - 1], list[index]] = [list[index], list[index - 1]]; persist(); render(); }
});
$('bringFrontButton').addEventListener('click', () => {
  const list = activeSlide().objects; const index = list.findIndex((object) => object.id === selectedObjectId);
  if (index >= 0 && index < list.length - 1) { [list[index + 1], list[index]] = [list[index], list[index + 1]]; persist(); render(); }
});
el.speakerNotes.addEventListener('input', () => { activeSlide().notes = el.speakerNotes.value; persist(); });
el.backgroundColor.addEventListener('input', () => { activeSlide().background = el.backgroundColor.value; persist(); render(); });
el.themeSelect.addEventListener('change', () => {
  const [background, color] = palettes[el.themeSelect.value];
  update(() => {
    activeSlide().background = background;
    activeSlide().objects.filter((object) => object.type === 'text').forEach((object) => { object.color = color; });
  });
});
el.objectText.addEventListener('input', () => { if (selectedObject()) { selectedObject().text = el.objectText.value; persist(); renderStage(el.slideStage, activeSlide(), true); renderSlides(); } });
el.textColor.addEventListener('input', () => { if (selectedObject()) { selectedObject().color = el.textColor.value; persist(); renderStage(el.slideStage, activeSlide(), true); } });
el.objectFill.addEventListener('input', () => { if (selectedObject()) { selectedObject().fill = el.objectFill.value; selectedObject().transparent = false; persist(); renderStage(el.slideStage, activeSlide(), true); } });
el.fontSize.addEventListener('input', () => {
  if (!selectedObject()) return;
  selectedObject().fontSize = Number(el.fontSize.value);
  el.fontSizeLabel.textContent = selectedObject().fontSize + ' pt';
  persist(); renderStage(el.slideStage, activeSlide(), true);
});
el.textAlign.addEventListener('change', () => { if (selectedObject()) { selectedObject().align = el.textAlign.value; persist(); renderStage(el.slideStage, activeSlide(), true); } });
el.toolbarTextAlign.addEventListener('change', () => { if (selectedObject()) { selectedObject().align = el.toolbarTextAlign.value; el.textAlign.value = el.toolbarTextAlign.value; persist(); renderStage(el.slideStage, activeSlide(), true); } });
el.fontFamily.addEventListener('change', () => { if (selectedObject()) { selectedObject().fontFamily = el.fontFamily.value; el.objectFontFamily.value = el.fontFamily.value; persist(); renderStage(el.slideStage, activeSlide(), true); } });
el.objectFontFamily.addEventListener('change', () => { if (selectedObject()) { selectedObject().fontFamily = el.objectFontFamily.value; el.fontFamily.value = el.objectFontFamily.value; persist(); renderStage(el.slideStage, activeSlide(), true); } });
for (const [buttonId, property] of [['boldTextButton', 'bold'], ['italicTextButton', 'italic'], ['underlineTextButton', 'underline']]) {
  $(buttonId).addEventListener('click', () => { if (!selectedObject() || selectedObject().type !== 'text') return notify('Seleziona prima un elemento di testo.'); selectedObject()[property] = !selectedObject()[property]; persist(); renderStage(el.slideStage, activeSlide(), true); renderInspector(); });
}
el.highlightColor.addEventListener('input', () => { if (selectedObject()?.type === 'text') { selectedObject().highlight = el.highlightColor.value; persist(); renderStage(el.slideStage, activeSlide(), true); } });
el.objectAnimation.addEventListener('change', () => { if (selectedObject()) { selectedObject().animation = el.objectAnimation.value; persist(); } });
el.objectRotation.addEventListener('input', () => { if (!selectedObject()) return; selectedObject().rotation = Number(el.objectRotation.value); $('rotationLabel').textContent = `${selectedObject().rotation}°`; persist(); renderStage(el.slideStage, activeSlide(), true); });
el.transitionSelect.addEventListener('change', () => { activeSlide().transition = el.transitionSelect.value; persist(); });
$('alignCenterButton').addEventListener('click', () => { const object = selectedObject(); if (!object) return notify('Seleziona un elemento da centrare.'); object.x = (100 - (object.w || 20)) / 2; object.y = (100 - (object.h || 15)) / 2; persist(); render(); });
$('rotateLeftButton').addEventListener('click', () => { if (!selectedObject()) return notify('Seleziona un elemento da ruotare.'); selectedObject().rotation = ((Number(selectedObject().rotation) || 0) - 15) % 360; persist(); render(); });
$('addLinkButton').addEventListener('click', () => { const object = selectedObject(); if (!object) return notify('Seleziona prima un elemento.'); const url = prompt('Indirizzo https:// o mailto:'); if (!url) return; if (!/^(https?:\/\/|mailto:)/i.test(url)) return notify('Il link deve iniziare con https:// o mailto:.'); object.hyperlink = url; persist(); notify('Collegamento associato all’elemento (attivo durante la presentazione).'); });
$('addHeaderButton').addEventListener('click', () => addObject({ type: 'text', text: prompt('Testo intestazione', state.name) || 'Intestazione', x: 5, y: 3, w: 90, h: 8, fontSize: 14, color: '#617187', transparent: true, align: 'center' }));
$('addFooterButton').addEventListener('click', () => addObject({ type: 'text', text: prompt('Testo piè di pagina', state.name) || 'Piè di pagina', x: 5, y: 90, w: 90, h: 7, fontSize: 12, color: '#617187', transparent: true, align: 'center' }));
for (const [field, prop] of [[el.objectWidth, 'w'], [el.objectHeight, 'h']]) {
  field.addEventListener('change', () => {
    if (!selectedObject()) return;
    selectedObject()[prop] = Math.max(5, Math.min(100, Number(field.value) || 5));
    persist(); render();
  });
}
el.imageInput.addEventListener('change', async () => {
  const file = el.imageInput.files?.[0];
  if (!file) return;
  try {
    const data = await fileToPng(file);
    addObject({ type: 'image', data, alt: file.name, x: 28, y: 24, w: 42, h: 48 });
  } catch (error) { notify(error.message); }
  el.imageInput.value = '';
});
el.pptxInput.addEventListener('change', async () => {
  const file = el.pptxInput.files?.[0];
  if (!file) return;
  try {
    await flushDraftSave();
    state = await importPptx(file);
    state.documentId = crypto.randomUUID();
    activeSlideId = state.slides[0].id; selectedObjectId = null; persist(); render();
    const warnings = state.importWarnings || [];
    notify('Presentazione importata. ' + (warnings.length ? warnings.slice(0, 3).join(' ') : 'Il file verrà ricostruito all’esportazione; verifica tema e impaginazione.'));
  } catch (error) { notify('Importazione non riuscita: ' + error.message); }
  el.pptxInput.value = '';
});
window.addEventListener('keydown', (event) => {
  if (!el.presentOverlay.hidden) {
    if (event.key === 'Escape') stopPresent();
    if (event.key === 'ArrowRight' || event.key === ' ') movePresent(1);
    if (event.key === 'ArrowLeft') movePresent(-1);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) $('removeObjectButton').click();
});
window.addEventListener('resize', () => {
  fitSlideStage();
  if (!el.presentOverlay.hidden) renderPresent();
});
render();
const slideLaunch = installLaunchScreen({
  id: 'slides', title: 'Dai forma alla tua presentazione',
  description: 'Apri un PPTX, esplora una demo, crea una slide vuota o scegli un modello da personalizzare.',
  actions: [
    { title: 'Apri una presentazione', description: 'Carica un file PPTX', icon: '↑', primary: true, run: () => el.pptxInput.click() },
    { title: 'Prova la demo', description: 'Sfoglia una presentazione già composta', icon: '✦', run: () => startPresentation(sample) },
    { title: 'Presentazione vuota', description: 'Inizia da una slide bianca', icon: '+', run: () => startPresentation(blankPresentation()) }
  ],
  templates: [
    { title: 'Proposta di progetto', description: 'Obiettivo, piano e prossimo passo', icon: '◇', run: () => startPresentation(presentationTemplate('Proposta di progetto', [{ title: 'Dalle idee a un risultato', body: 'Una proposta chiara per il prossimo progetto.', notes: 'Presenta lo scopo in una frase.' }, { title: 'Il piano', body: '01 · Ascoltare\n02 · Progettare\n03 · Realizzare', notes: 'Adatta le tre fasi al tuo lavoro.' }, { title: 'Il prossimo passo', body: 'Scegli una priorità e condividi il risultato atteso.', notes: 'Chiudi con una decisione concreta.' }])) },
    { title: 'Aggiornamento team', description: 'Risultati, priorità e decisioni', icon: '▤', run: () => startPresentation(presentationTemplate('Aggiornamento team', [{ title: 'Aggiornamento del team', body: '[Periodo] · [Progetto]', notes: 'Dichiara il periodo di riferimento.' }, { title: 'Risultati raggiunti', body: '• [Risultato 1]\n• [Risultato 2]\n• [Impatto sul lavoro]', notes: 'Usa dati verificabili.' }, { title: 'Priorità e blocchi', body: 'Priorità: [attività]\nSupporto richiesto: [persona o decisione]', notes: 'Assegna un responsabile a ogni attività.' }])) },
    { title: 'Presentazione didattica', description: 'Spiega un tema in tre passaggi', icon: '✎', run: () => startPresentation(presentationTemplate('Presentazione didattica', [{ title: 'Il tema di oggi', body: '[Argomento] · [Destinatari]', notes: 'Inizia dalla domanda a cui risponderai.' }, { title: 'Concetto chiave', body: '[Spiegazione breve]\n\nEsempio: [caso concreto]', notes: 'Una sola idea per slide.' }, { title: 'Ricapitoliamo', body: '1. [Punto chiave]\n2. [Applicazione]\n3. [Domanda finale]', notes: 'Lascia uno spazio per le domande.' }])) }
  ]
});
draftSyncUI = installDraftSyncUI({
  store: draftStore,
  product: 'presentazioni',
  getDocumentId: () => state.documentId,
  flushLocalSave: flushDraftSave,
  onDocumentLoaded: (loaded) => { restorePresentationHistory(loaded); slideLaunch.close(); },
  onStatus: (message) => { el.statusMessage.textContent = message; },
  beforeSelector: '#exportButton'
});
window.addEventListener('pagehide', flushDraftSave);
installTutorial('Studio Presentazioni', [
  'Aggiungi diapositive e inserisci titoli, testi, forme, icone, immagini o una tabella.',
  'Seleziona un oggetto per cambiare font, stile, colore, allineamento, dimensioni, rotazione e animazione. Trascina il punto per riposizionarlo.',
  'Scegli un tema e una transizione dal menu in alto. Le transizioni e le animazioni sono anteprime locali e possono essere semplificate nell’esportazione PPTX.',
  'Avvia Presenta per usare lo schermo intero. Registra chiede di condividere una finestra o lo schermo e salva un video WebM.',
  'Esporta PPTX per creare una copia modificabile. Verifica in PowerPoint gli elementi avanzati dopo l’esportazione.'
]);
