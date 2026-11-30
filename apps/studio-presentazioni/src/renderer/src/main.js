import { exportPptx, importPptx } from './pptx.js';
import './style.css';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'studio-presentazioni-document-v1';
const palettes = { midnight: ['#f4f7fb', '#172235'], meadow: ['#f2f8f3', '#153c31'], lavender: ['#f6f2fb', '#382a53'] };
const ids = ['projectName', 'slideList', 'slideCounter', 'slideStage', 'stageScroll', 'speakerNotes', 'statusMessage', 'objectSummary', 'inspectorEmpty', 'inspectorFields', 'objectText', 'textColor', 'objectFill', 'fontSize', 'fontSizeLabel', 'textAlign', 'objectWidth', 'objectHeight', 'backgroundColor', 'themeSelect', 'pptxInput', 'imageInput', 'toast', 'presentOverlay', 'presentStage', 'presentCounter'];
const el = Object.fromEntries(ids.map((id) => [id, $(id)]));
if (location.hostname.endsWith('chatgpt.site')) {
  const brandLink = document.querySelector('.brand');
  brandLink.href = '/';
  brandLink.title = 'Torna alla dashboard Studio Suite';
}

const sample = {
  name: 'Idee chiare, progetti migliori',
  slides: [
    { id: crypto.randomUUID(), background: '#f4f7fb', notes: 'Presenta l’obiettivo del progetto in una frase.', objects: [
      { id: crypto.randomUUID(), type: 'text', text: 'Dalle idee\\na risultati concreti', x: 8, y: 18, w: 60, h: 35, fontSize: 42, color: '#172235', fill: '#f4f7fb', transparent: true, align: 'left' },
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

let state = loadState();
let activeSlideId = state.slides[0]?.id;
let selectedObjectId = null;
let presentIndex = 0;
let toastTimer;
let dragSlideId = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.slides?.length) return saved;
  } catch {}
  return structuredClone(sample);
}
function activeSlide() { return state.slides.find((slide) => slide.id === activeSlideId) || state.slides[0]; }
function selectedObject() { return activeSlide()?.objects.find((object) => object.id === selectedObjectId) || null; }
function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    el.statusMessage.textContent = 'Salvato in questo dispositivo.';
  } catch {
    el.statusMessage.textContent = 'File molto grande: esporta per conservarlo.';
  }
}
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
  el.projectName.value = state.name;
  el.slideCounter.textContent = 'Diapositiva ' + (state.slides.findIndex((slide) => slide.id === activeSlideId) + 1) + ' di ' + state.slides.length;
  el.backgroundColor.value = activeSlide().background || '#f4f7fb';
  el.speakerNotes.value = activeSlide().notes || '';
  renderSlides();
  renderStage(el.slideStage, activeSlide(), true);
  renderInspector();
  el.objectSummary.textContent = selectedObject() ? (selectedObject().type === 'image' ? 'Immagine selezionata' : selectedObject().type === 'shape' ? 'Forma selezionata' : 'Testo selezionato') : 'Nessun elemento selezionato';
}
function renderSlides() {
  el.slideList.innerHTML = '';
  state.slides.forEach((slide, index) => {
    const card = document.createElement('button');
    card.className = 'slide-card' + (slide.id === activeSlideId ? ' active' : '');
    card.draggable = true;
    card.innerHTML = '<span class="slide-number">' + String(index + 1).padStart(2, '0') + '</span><span class="slide-thumb" style="background:' + escapeHtml(slide.background) + '"></span><span class="slide-name">' + escapeHtml(slide.objects.find((obj) => obj.type === 'text')?.text?.split('\\n')[0] || 'Diapositiva ' + (index + 1)) + '</span>';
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
      node.style.background = object.transparent ? 'transparent' : object.fill || 'transparent';
      node.textContent = object.text || '';
    } else {
      node.style.background = object.transparent ? 'transparent' : object.fill || '#dce8fa';
      node.style.borderColor = object.color || '#3478f6';
      if (object.shape === 'triangle') node.style.clipPath = 'polygon(50% 0, 100% 100%, 0 100%)';
      if (object.shape === 'ellipse') node.style.borderRadius = '50%';
    }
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
    }
    host.append(node);
  });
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
}
function renderPresent() {
  const slide = state.slides[presentIndex];
  if (!slide) return;
  renderStage(el.presentStage, slide, false);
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
    if (result.canceled) return;
  } else {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = filename; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }
  notify('File ' + ext.toUpperCase() + ' esportato.');
}
async function exportFile() {
  try {
    const blob = await exportPptx(state);
    const filename = (state.name.trim() || 'presentazione').replace(/[<>:"/\\|?*]+/g, '-').replace(/\.pptx$/i, '') + '.pptx';
    await saveBlob(blob, filename, 'pptx');
  } catch (error) {
    console.error(error);
    notify('Esportazione non riuscita: ' + error.message);
  }
}

el.projectName.addEventListener('input', () => { state.name = el.projectName.value; persist(); });
$('newButton').addEventListener('click', () => {
  if (!confirm('Creare una nuova presentazione? La bozza attuale verrà sostituita.')) return;
  state = { name: 'Presentazione senza titolo', slides: [{ id: crypto.randomUUID(), background: '#f4f7fb', notes: '', objects: [] }] }; activeSlideId = state.slides[0].id; selectedObjectId = null; persist(); render();
});
$('addSlideButton').addEventListener('click', newSlide);
$('duplicateSlideButton').addEventListener('click', duplicateSlide);
$('deleteSlideButton').addEventListener('click', deleteSlide);
$('addTitleButton').addEventListener('click', () => addText('Titolo della diapositiva', true));
$('addTextButton').addEventListener('click', () => addText('Scrivi il tuo testo qui'));
$('addShapeButton').addEventListener('click', () => addObject({ type: 'shape', shape: 'rect', x: 36, y: 34, w: 24, h: 23, fontSize: 24, color: '#3478f6', fill: '#dce8fa', transparent: false, align: 'center' }));
$('addImageButton').addEventListener('click', () => el.imageInput.click());
$('exportButton').addEventListener('click', exportFile);
$('openButton').addEventListener('click', () => el.pptxInput.click());
$('presentButton').addEventListener('click', showPresent);
$('exitPresentButton').addEventListener('click', () => { el.presentOverlay.hidden = true; });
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
    state = await importPptx(file);
    activeSlideId = state.slides[0].id; selectedObjectId = null; persist(); render(); notify('Presentazione importata. Alcuni layout avanzati possono essere semplificati.');
  } catch (error) { notify('Importazione non riuscita: ' + error.message); }
  el.pptxInput.value = '';
});
window.addEventListener('keydown', (event) => {
  if (!el.presentOverlay.hidden) {
    if (event.key === 'Escape') el.presentOverlay.hidden = true;
    if (event.key === 'ArrowRight' || event.key === ' ') movePresent(1);
    if (event.key === 'ArrowLeft') movePresent(-1);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) $('removeObjectButton').click();
});
render();

