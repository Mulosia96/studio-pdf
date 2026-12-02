import './style.css';
import '../../../../../packages/studio-core/src/draft-sync-ui.css';
import '../../../../../packages/studio-core/src/studio-ui.css';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';
import { createTimelineModel, formatTime } from './timeline-model.js';
import ffmpegCoreURL from './vendor/ffmpeg-core.js?url';
import ffmpegWasmURL from './vendor/ffmpeg-core.wasm?url';
import { installTutorial } from './tutorial.js';
import { installLaunchScreen } from '../../../../../packages/studio-core/src/launch-screen.js';
import { createLocalDraftStore } from '../../../../../packages/studio-core/src/local-draft-store.js';
import { installDraftHistoryUI } from '../../../../../packages/studio-core/src/draft-history-ui.js';
import { installDraftSyncUI } from '../../../../../packages/studio-core/src/draft-sync-ui.js';
import { installProofreading } from '../../../../../packages/studio-core/src/proofreading.js';

const $ = (selector) => document.querySelector(selector);
installProofreading();
const ui = {
  projectLabel: $('#projectLabel'), mediaCount: $('#mediaCount'), mediaList: $('#mediaList'), dropZone: $('#dropZone'),
  videoInput: $('#videoInput'), imageInput: $('#imageInput'), audioInput: $('#audioInput'), canvas: $('#previewCanvas'), stage: $('#previewStage'), emptyPreview: $('#emptyPreview'),
  previewTimecode: $('#previewTimecode'), currentTime: $('#currentTime'), durationTime: $('#durationTime'),
  playButton: $('#playButton'), exportButton: $('#exportButton'), splitButton: $('#splitButton'), deleteButton: $('#deleteButton'),
  removeClipButton: $('#removeClipButton'), addTitleButton: $('#addTitleButton'), laneTitleButton: $('#laneTitleButton'),
  videoTrack: $('#videoTrack'), titleTrack: $('#titleTrack'), audioTrack: $('#audioTrack'), ruler: $('#ruler'), playheadLine: $('#playheadLine'),
  timelineSummary: $('#timelineSummary'), inspector: $('#inspectorContent'), status: $('#statusMessage'), toast: $('#toast'),
  timelineZoom: $('#timelineZoom'), exportOverlay: $('#exportOverlay'), exportProgress: $('#exportProgress'),
  exportPercent: $('#exportPercent'), exportMessage: $('#exportMessage'), cancelExportButton: $('#cancelExportButton'),
  projectInput: $('#projectInput'), aspectRatio: $('#aspectRatio'), exportFormat: $('#exportFormat'), videoEffect: $('#videoEffect')
};
const ctx = ui.canvas.getContext('2d');
const draftStore = createLocalDraftStore({ product: 'video' });
let draftSyncUI = null;

const state = {
  assets: [],
  items: [],
  selectedId: null,
  playhead: 0,
  playing: false,
  activeClipId: null,
  zoom: Number(ui.timelineZoom.value),
  titleBounds: new Map(),
  titleDrag: null,
  exporting: false,
  exportCancelled: false,
  audioContext: null,
  audioDestination: null,
  recorder: null,
  projectName: 'Progetto senza titolo',
  documentId: id(),
  draftEnabled: false,
  draftTimer: 0,
  draftSaveQueue: Promise.resolve(),
  aspectRatio: '16:9',
  effect: 'none',
  ffmpeg: null,
  exportAbort: null
  ,lastPlaybackAt: 0
};
const timeline = createTimelineModel(() => state.items);

function id() { return crypto.randomUUID?.() || `sv-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
function totalDuration() { return timeline.totalDuration(); }
function timelineStart(targetId) { return timeline.timelineStart(targetId); }
function visibleClipAt(time) { return timeline.visibleClipAt(time); }
function selectedItem() { return state.items.find((item) => item.id === state.selectedId) || null; }
function setStatus(message) { ui.status.textContent = message; }
function showToast(message, tone = 'normal') {
  ui.toast.textContent = message;
  ui.toast.dataset.tone = tone;
  ui.toast.classList.add('visible');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => ui.toast.classList.remove('visible'), 3200);
}

function makeVideo(asset) {
  const video = document.createElement('video');
  video.preload = 'auto';
  video.playsInline = true;
  video.src = asset.url;
  video.className = 'pooled-video';
  video.addEventListener('error', () => {
    asset.failed = true;
    setStatus(`Formato non supportato: ${asset.name}`);
    showToast(`Non riesco a decodificare “${asset.name}” con i codec disponibili sul dispositivo.`, 'error');
  });
  $('#mediaPool').append(video);
  asset.video = video;
}

async function readVideoMetadata(asset) {
  makeVideo(asset);
  const video = asset.video;
  if (video.readyState >= 1) return;
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Tempo scaduto durante la lettura del video')), 25000);
    video.addEventListener('loadedmetadata', () => { clearTimeout(timeout); resolve(); }, { once: true });
    video.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Il formato video non è supportato dal dispositivo')); }, { once: true });
    video.load();
  });
  if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('Durata video non valida');
  asset.duration = video.duration;
  asset.width = video.videoWidth || 1280;
  asset.height = video.videoHeight || 720;
}

async function readAudioMetadata(asset) {
  const audio = document.createElement('audio'); audio.preload = 'metadata'; audio.src = asset.url; audio.className = 'pooled-audio'; $('#mediaPool').append(audio); asset.audio = audio;
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Tempo scaduto durante la lettura dell’audio')), 20000);
    audio.addEventListener('loadedmetadata', () => { clearTimeout(timeout); resolve(); }, { once: true });
    audio.addEventListener('error', () => { clearTimeout(timeout); reject(new Error('Formato audio non supportato')); }, { once: true }); audio.load();
  });
  asset.duration = Number.isFinite(audio.duration) ? audio.duration : 0;
}

async function readImageMetadata(asset) {
  const image = new Image(); image.src = asset.url;
  try { await image.decode(); } catch { throw new Error('Immagine non leggibile o formato non supportato'); }
  asset.image = image; asset.width = image.naturalWidth; asset.height = image.naturalHeight; asset.duration = 5;
}

async function importFiles(fileList) {
  const files = [...fileList].filter((file) => file.type.startsWith('video/') || file.type.startsWith('audio/') || file.type.startsWith('image/') || /\.(mp4|mov|m4v|webm|avi|mkv|mp3|wav|m4a|aac|ogg|flac|png|jpe?g|gif|webp|bmp)$/i.test(file.name));
  if (!files.length) { showToast('Seleziona video, immagini o file audio supportati.', 'error'); return; }
  setStatus('Importazione dei file multimediali…');
  for (const file of files) {
    const type = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name) ? 'audio' : file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name) ? 'image' : 'video';
    const asset = { id: id(), file, type, name: file.name, url: URL.createObjectURL(file), duration: 0, width: 1280, height: 720 };
    try {
      if (type === 'audio') await readAudioMetadata(asset);
      else if (type === 'image') await readImageMetadata(asset);
      else await readVideoMetadata(asset);
      state.assets.push(asset);
      state.draftEnabled = true;
      if (type === 'audio') {
        const item = { id: id(), type: 'audio', assetId: asset.id, startTime: state.playhead, duration: asset.duration, volume: 1 };
        state.items.push(item); state.selectedId = item.id;
      } else {
        const clip = { id: id(), type: 'clip', assetId: asset.id, inPoint: 0, outPoint: asset.duration, volume: 1, fadeIn: 0, fadeOut: 0 };
        state.items.push(clip); state.selectedId = clip.id;
      }
    } catch (error) {
      asset.audio?.remove(); asset.video?.remove(); asset.image = null;
      if (asset.url) URL.revokeObjectURL(asset.url);
      showToast(`${file.name}: ${error.message}`, 'error');
    }
  }
  if (state.items.some((item) => item.type === 'clip')) {
    state.playhead = 0;
    seekTo(0, false);
  }
  ui.videoInput.value = '';
  render();
  setStatus('Video, immagini e audio sono pronti nel progetto.');
}

function activeVideo() {
  const selected = visibleClipAt(state.playhead);
  if (!selected) return null;
  return { ...selected, asset: state.assets.find((asset) => asset.id === selected.item.assetId) };
}

function addAssetToTimeline(asset) {
  if (asset.type === 'audio') {
    const item = { id: id(), type: 'audio', assetId: asset.id, startTime: state.playhead, duration: asset.duration, volume: 1 };
    state.items.push(item); state.selectedId = item.id;
  } else {
    const clip = { id: id(), type: 'clip', assetId: asset.id, inPoint: 0, outPoint: asset.duration, volume: 1, fadeIn: 0, fadeOut: 0 };
    state.items.push(clip); state.selectedId = clip.id;
  }
  render(); showToast(asset.type === 'audio' ? 'Traccia audio aggiunta alla timeline.' : 'Clip aggiunta alla timeline.');
}

function syncTimelineAudio(shouldPlay = state.playing) {
  for (const item of state.items.filter((entry) => entry.type === 'audio')) {
    const asset = state.assets.find((entry) => entry.id === item.assetId);
    const audio = asset?.audio;
    if (!audio) continue;
    audio.volume = clamp(Number(item.volume ?? 1), 0, 1);
    const localTime = state.playhead - item.startTime;
    if (shouldPlay && localTime >= 0 && localTime < item.duration) {
      if (Math.abs(audio.currentTime - localTime) > 0.35) audio.currentTime = clamp(localTime, 0, Math.max(0, item.duration - 0.02));
      if (audio.paused) audio.play().catch(() => {});
    } else if (!audio.paused) audio.pause();
  }
  if (!state.playing && !state.exporting) scheduleDraftSave();
}

function syncPreviewVideo(shouldPlay = false) {
  const found = activeVideo();
  if (!found?.asset || found.asset.failed) { state.activeClipId = null; return; }
  const { item, asset, localTime } = found;
  if (asset.type === 'image') {
    for (const other of state.assets) other.video?.pause();
    state.activeClipId = item.id; renderCanvas(); return;
  }
  const video = asset.video;
  if (state.activeClipId !== item.id) {
    for (const other of state.assets) if (other.id !== asset.id) other.video.pause();
    state.activeClipId = item.id;
    if (Math.abs(video.currentTime - localTime) > 0.15) video.currentTime = localTime;
    if (shouldPlay) video.play().catch(() => {});
  } else if (!state.playing && !state.exporting && Math.abs(video.currentTime - localTime) > 0.22) {
    video.currentTime = localTime;
  }
  if (shouldPlay && video.paused) video.play().catch(() => {});
}

function seekTo(time, stop = true) {
  if (stop) state.playing = false;
  state.playhead = clamp(time, 0, totalDuration());
  if (!state.playing) {
    for (const asset of state.assets) { asset.video?.pause(); if (asset.audio) asset.audio.pause(); }
  }
  const found = activeVideo();
  if (found?.asset && !state.playing) {
    state.activeClipId = found.item.id;
    if (found.asset.video && Math.abs(found.asset.video.currentTime - found.localTime) > 0.03) found.asset.video.currentTime = found.localTime;
  } else if (!found) state.activeClipId = null;
  syncTimelineAudio(state.playing);
  renderCanvas();
  renderTimeline();
  updateTransport();
  scheduleDraftSave();
}

function drawCover(video, width, height) {
  if (!video || (video.readyState !== undefined && video.readyState < 2)) return;
  const sourceWidth = video.videoWidth || video.naturalWidth || width;
  const sourceHeight = video.videoHeight || video.naturalHeight || height;
  const ratio = Math.min(width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * ratio;
  const h = sourceHeight * ratio;
  ctx.drawImage(video, (width - w) / 2, (height - h) / 2, w, h);
}

function renderCanvas() {
  const { width, height } = ui.canvas;
  ctx.fillStyle = '#15181f';
  ctx.fillRect(0, 0, width, height);
  const found = activeVideo();
  applyClipAudio(found);
  const effect = found?.item?.effect || state.effect;
  ctx.save();
  ctx.filter = effect === 'grayscale' ? 'grayscale(1)' : effect === 'sepia' ? 'sepia(1)' : effect === 'blur' ? 'blur(2px)' : 'none';
  if (found?.item?.transition && found.item.transition !== 'none') {
    const clipDuration = found.item.outPoint - found.item.inPoint;
    const progress = Math.min(1, Math.max(0, found.localTime / 0.6), Math.max(0, (clipDuration - found.localTime) / 0.6));
    if (found.item.transition === 'fade') ctx.globalAlpha = progress;
    if (found.item.transition === 'slide') ctx.translate((1 - progress) * width * 0.08, 0);
    if (found.item.transition === 'zoom') { const scale = 0.92 + progress * 0.08; ctx.translate(width / 2, height / 2); ctx.scale(scale, scale); ctx.translate(-width / 2, -height / 2); }
  }
  if (found?.asset?.video) drawCover(found.asset.video, width, height);
  else if (found?.asset?.image) drawCover(found.asset.image, width, height);
  ctx.restore();
  state.titleBounds.clear();
  const selectedTitle = ['title', 'shape'].includes(selectedItem()?.type) ? selectedItem().id : null;
  for (const title of state.items.filter((item) => item.type === 'title' || item.type === 'shape')) {
    const start = title.startTime;
    if (state.playhead < start || state.playhead > start + title.duration) continue;
    const px = title.x * width;
    const py = title.y * height;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (title.type === 'shape') {
      const w = title.width * width, h = title.height * height;
      ctx.save(); ctx.translate(px, py); ctx.rotate((title.rotation || 0) * Math.PI / 180); ctx.fillStyle = title.fill || '#67d9ae'; ctx.strokeStyle = title.color || '#ffffff'; ctx.lineWidth = title.strokeWidth || 3;
      if (title.shape === 'ellipse' || title.shape === 'circle') { ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (title.shape === 'triangle') { ctx.beginPath(); ctx.moveTo(0, -h / 2); ctx.lineTo(w / 2, h / 2); ctx.lineTo(-w / 2, h / 2); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else { ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h); }
      ctx.restore();
    } else {
      ctx.font = `700 ${title.fontSize}px Inter, Arial, sans-serif`;
      ctx.shadowColor = 'rgba(0, 0, 0, .65)'; ctx.shadowBlur = 15; ctx.shadowOffsetY = 2;
      ctx.fillStyle = title.color; ctx.fillText(title.text || 'Titolo', px, py, width * 0.82); ctx.shadowBlur = 0;
    }
    if (title.id === selectedTitle && !state.exporting) {
      const metrics = ctx.measureText(title.type === 'shape' ? '' : (title.text || 'Titolo'));
      const boxWidth = title.type === 'shape' ? title.width * width : Math.min(width * 0.82, metrics.width + 44);
      const boxHeight = title.type === 'shape' ? title.height * height : title.fontSize + 28;
      ctx.setLineDash([9, 7]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#a98cff';
      ctx.strokeRect(px - boxWidth / 2, py - boxHeight / 2, boxWidth, boxHeight);
      state.titleBounds.set(title.id, { left: px - boxWidth / 2, right: px + boxWidth / 2, top: py - boxHeight / 2, bottom: py + boxHeight / 2 });
    }
    ctx.restore();
  }
  if (!state.items.some((item) => item.type === 'clip')) {
    ctx.fillStyle = 'rgba(255,255,255,.028)';
    for (let y = 0; y < height; y += 48) for (let x = 0; x < width; x += 48) {
      if ((x / 48 + y / 48) % 2 === 0) ctx.fillRect(x, y, 48, 48);
    }
  }
  if (!state.playing && !state.exporting) scheduleDraftSave();
}

function renderMedia() {
  ui.mediaCount.textContent = `${state.assets.length} ${state.assets.length === 1 ? 'file' : 'file'}`;
  ui.mediaList.replaceChildren();
  for (const asset of state.assets) {
    const card = document.createElement('div');
    card.className = 'media-card';
    const thumbnail = document.createElement('div');
    thumbnail.className = 'media-thumb';
    thumbnail.textContent = asset.type === 'audio' ? '♪' : asset.type === 'image' ? '▧' : '▶';
    if (asset.image) { const image = document.createElement('img'); image.src = asset.url; image.alt = ''; image.className = 'asset-image-thumb'; thumbnail.replaceChildren(image); }
    if (asset.video?.readyState >= 2) {
      const thumbnailCanvas = document.createElement('canvas');
      thumbnailCanvas.width = 160; thumbnailCanvas.height = 90;
      const tctx = thumbnailCanvas.getContext('2d');
      const scale = Math.min(160 / asset.video.videoWidth, 90 / asset.video.videoHeight);
      const w = asset.video.videoWidth * scale, h = asset.video.videoHeight * scale;
      tctx.drawImage(asset.video, (160 - w) / 2, (90 - h) / 2, w, h);
      thumbnail.replaceChildren(thumbnailCanvas);
    }
    const info = document.createElement('div'); info.className = 'media-info';
    const name = document.createElement('strong'); name.textContent = asset.name; name.title = asset.name;
    const details = document.createElement('span'); details.textContent = asset.type === 'audio' ? `Audio · ${formatTime(asset.duration)}` : asset.type === 'image' ? `Immagine · ${asset.width} × ${asset.height} · 5 s` : `${formatTime(asset.duration)} · ${asset.width} × ${asset.height}`;
    info.append(name, details);
    const add = document.createElement('button'); add.className = 'media-add'; add.title = 'Aggiungi un’altra volta alla timeline'; add.textContent = '＋';
    add.addEventListener('click', () => addAssetToTimeline(asset));
    card.append(thumbnail, info, add);
    card.addEventListener('dblclick', () => add.click());
    card.addEventListener('dragstart', (event) => { event.dataTransfer.setData('studio-asset', asset.id); event.dataTransfer.effectAllowed = 'copy'; });
    card.draggable = true;
    ui.mediaList.append(card);
  }
  const hasVideos = state.items.some((item) => item.type === 'clip');
  ui.emptyPreview.classList.toggle('hidden', hasVideos);
  ui.dropZone.classList.toggle('compact', state.assets.length > 0);
}

function renderTimeline() {
  const duration = totalDuration();
  const pixels = Math.max(740, duration * state.zoom + 110);
  const scale = state.zoom;
  ui.videoTrack.style.width = `${pixels}px`;
  ui.titleTrack.style.width = `${pixels}px`;
  ui.audioTrack.style.width = `${pixels}px`;
  ui.ruler.style.width = `${pixels}px`;
  ui.ruler.replaceChildren();
  const interval = duration > 180 ? 30 : duration > 70 ? 10 : duration > 25 ? 5 : 2;
  for (let tick = 0; tick <= Math.max(duration, 10); tick += interval) {
    const label = document.createElement('span'); label.className = 'ruler-tick'; label.style.left = `${tick * scale + 26}px`; label.textContent = formatTime(tick).slice(3, 8); ui.ruler.append(label);
  }
  ui.videoTrack.replaceChildren();
  let timelineCursor = 0;
  const clips = state.items.filter((item) => item.type === 'clip');
  if (!clips.length) {
    const empty = document.createElement('div'); empty.className = 'lane-empty'; empty.textContent = 'Importa clip per aggiungerle alla timeline'; ui.videoTrack.append(empty);
  }
  clips.forEach((clip, index) => {
    const asset = state.assets.find((entry) => entry.id === clip.assetId);
    const width = Math.max(74, (clip.outPoint - clip.inPoint) * scale - 4);
    const card = document.createElement('div');
    card.className = `timeline-clip ${clip.id === state.selectedId ? 'selected' : ''}`;
    card.style.width = `${width}px`;
    card.draggable = true;
    card.dataset.itemId = clip.id;
    const icon = document.createElement('span'); icon.className = 'clip-play-icon'; icon.textContent = '▶';
    const name = document.createElement('strong'); name.textContent = asset?.name || 'Clip video';
    const time = document.createElement('small'); time.textContent = `${formatTime(clip.inPoint)} – ${formatTime(clip.outPoint)}`;
    const strip = document.createElement('div'); strip.className = 'thumbnail-strip';
    for (let i = 0; i < 5; i++) { const dot = document.createElement('i'); dot.textContent = '▶'; strip.append(dot); }
    card.append(strip, icon, name, time);
    card.addEventListener('click', (event) => { if (event.target.closest('.clip-handle')) return; state.selectedId = clip.id; render(); });
    card.addEventListener('dragstart', (event) => {
      if (state.trimDrag?.clipId === clip.id) { event.preventDefault(); return; }
      event.dataTransfer.setData('studio-clip', clip.id); event.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragover', (event) => { event.preventDefault(); card.classList.add('drag-over'); });
    card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
    card.addEventListener('drop', (event) => {
      event.preventDefault(); card.classList.remove('drag-over');
      const draggedId = event.dataTransfer.getData('studio-clip');
      if (draggedId && draggedId !== clip.id) {
        const from = state.items.findIndex((entry) => entry.id === draggedId);
        const to = state.items.findIndex((entry) => entry.id === clip.id);
        if (from >= 0 && to >= 0) { const [moved] = state.items.splice(from, 1); state.items.splice(to, 0, moved); render(); }
      }
    });
    card.addEventListener('pointerdown', (event) => {
      const bounds = card.getBoundingClientRect();
      const offsetX = event.clientX - bounds.left;
      if (offsetX < 10 || offsetX > bounds.width - 10) {
        state.selectedId = clip.id; state.trimDrag = { clipId: clip.id, edge: offsetX < 10 ? 'start' : 'end', originX: event.clientX, originValue: offsetX < 10 ? clip.inPoint : clip.outPoint, card };
        card.setPointerCapture(event.pointerId); event.preventDefault();
      }
    });
    card.addEventListener('pointermove', (event) => {
      if (!state.trimDrag || state.trimDrag.clipId !== clip.id) return;
      const delta = (event.clientX - state.trimDrag.originX) / scale;
      if (state.trimDrag.edge === 'start') clip.inPoint = clamp(state.trimDrag.originValue + delta, 0, clip.outPoint - 0.25);
      else clip.outPoint = clamp(state.trimDrag.originValue + delta, clip.inPoint + 0.25, asset.duration);
      card.style.width = `${Math.max(74, (clip.outPoint - clip.inPoint) * scale - 4)}px`;
      const durationLabel = card.querySelector('small');
      if (durationLabel) durationLabel.textContent = `${formatTime(clip.inPoint)} – ${formatTime(clip.outPoint)}`;
    });
    card.addEventListener('pointerup', () => { if (state.trimDrag?.clipId === clip.id) { state.trimDrag = null; render(); } });
    card.addEventListener('pointercancel', () => { if (state.trimDrag?.clipId === clip.id) { state.trimDrag = null; render(); } });
    const leftHandle = document.createElement('i'); leftHandle.className = 'clip-handle left clip-handle';
    const rightHandle = document.createElement('i'); rightHandle.className = 'clip-handle right';
    card.append(leftHandle, rightHandle);
    card.style.left = `${timelineCursor * scale}px`;
    card.style.position = 'absolute';
    ui.videoTrack.append(card);
    timelineCursor += clip.outPoint - clip.inPoint;
    if (index < clips.length - 1) timelineCursor += 0.04;
  });
  ui.titleTrack.replaceChildren();
  const titles = state.items.filter((item) => item.type === 'title' || item.type === 'shape');
  if (!titles.length) { const empty = document.createElement('div'); empty.className = 'lane-empty'; empty.textContent = 'I titoli compariranno qui'; ui.titleTrack.append(empty); }
  titles.forEach((title) => {
    const card = document.createElement('div'); card.className = `title-clip ${title.id === state.selectedId ? 'selected' : ''}`;
    card.style.left = `${title.startTime * scale}px`; card.style.width = `${Math.max(52, title.duration * scale - 3)}px`;
    const label = document.createElement('span'); label.textContent = title.type === 'shape' ? `◇  ${title.shape || 'Forma'}` : `T  ${title.text || 'Titolo'}`;
    card.append(label);
    card.addEventListener('click', () => { state.selectedId = title.id; render(); });
    ui.titleTrack.append(card);
  });
  ui.audioTrack.replaceChildren();
  const audioItems = state.items.filter((item) => item.type === 'audio');
  if (!audioItems.length) { const empty = document.createElement('div'); empty.className = 'lane-empty'; empty.textContent = 'Importa audio per aggiungere musica o voce'; ui.audioTrack.append(empty); }
  audioItems.forEach((item) => {
    const asset = state.assets.find((entry) => entry.id === item.assetId);
    const card = document.createElement('div'); card.className = `audio-clip ${item.id === state.selectedId ? 'selected' : ''}`;
    card.style.left = `${item.startTime * scale}px`; card.style.width = `${Math.max(60, item.duration * scale - 4)}px`;
    const label = document.createElement('span'); label.textContent = `♪ ${asset?.name || 'Audio'}`; card.append(label);
    card.addEventListener('click', (event) => { event.stopPropagation(); state.selectedId = item.id; render(); });
    card.addEventListener('pointerdown', (event) => {
      const startX = event.clientX, startTime = item.startTime;
      card.setPointerCapture(event.pointerId); event.preventDefault();
      const move = (moveEvent) => { item.startTime = Math.max(0, startTime + (moveEvent.clientX - startX) / scale); card.style.left = `${item.startTime * scale}px`; };
      const end = () => { card.removeEventListener('pointermove', move); card.removeEventListener('pointerup', end); render(); };
      card.addEventListener('pointermove', move); card.addEventListener('pointerup', end, { once: true });
    });
    ui.audioTrack.append(card);
  });
  const gutterWidth = $('.ruler-gutter')?.getBoundingClientRect().width || 174;
  ui.playheadLine.style.left = `${state.playhead * scale + gutterWidth}px`;
  ui.timelineSummary.textContent = `${clips.length} ${clips.length === 1 ? 'clip' : 'clip'} · ${formatTime(duration)}`;
  const seekFromTrack = (event) => {
    if (event.target.closest('.timeline-clip,.title-clip,.clip-handle')) return;
    const rect = event.currentTarget.getBoundingClientRect();
    seekTo((event.clientX - rect.left) / scale);
  };
  ui.videoTrack.onclick = seekFromTrack;
  ui.titleTrack.onclick = seekFromTrack;
  ui.audioTrack.onclick = seekFromTrack;
  ui.ruler.onclick = (event) => {
    const rect = ui.ruler.getBoundingClientRect();
    seekTo(Math.max(0, (event.clientX - rect.left) / scale));
  };
  ui.videoTrack.ondragover = (event) => { if (event.dataTransfer.types.includes('studio-asset')) event.preventDefault(); };
  ui.videoTrack.ondrop = (event) => {
    const assetId = event.dataTransfer.getData('studio-asset');
    if (!assetId) return;
    event.preventDefault();
    const asset = state.assets.find((entry) => entry.id === assetId);
    if (!asset) return;
    const x = event.clientX - ui.videoTrack.getBoundingClientRect().left;
    const targetTime = Math.max(0, x / scale);
    let insertion = 0, cursor = 0;
    for (; insertion < clips.length; insertion++) { const length = clips[insertion].outPoint - clips[insertion].inPoint; if (targetTime <= cursor + length / 2) break; cursor += length; }
    const absoluteIndex = state.items.findIndex((entry) => entry.id === clips[insertion]?.id);
    if (asset.type === 'audio') return;
    const clip = { id: id(), type: 'clip', assetId, inPoint: 0, outPoint: asset.duration, volume: 1, fadeIn: 0, fadeOut: 0 };
    state.items.splice(absoluteIndex < 0 ? state.items.length : absoluteIndex, 0, clip);
    state.selectedId = clip.id; render(); showToast('Clip aggiunta alla timeline.');
  };
  ui.audioTrack.ondragover = (event) => { if (event.dataTransfer.types.includes('studio-asset')) event.preventDefault(); };
  ui.audioTrack.ondrop = (event) => {
    const assetId = event.dataTransfer.getData('studio-asset'), asset = state.assets.find((entry) => entry.id === assetId);
    if (!asset || asset.type !== 'audio') return;
    event.preventDefault();
    const x = event.clientX - ui.audioTrack.getBoundingClientRect().left;
    const item = { id: id(), type: 'audio', assetId, startTime: Math.max(0, x / scale), duration: asset.duration, volume: 1 };
    state.items.push(item); state.selectedId = item.id; render(); showToast('Traccia audio posizionata nella timeline.');
  };
  updateTransport();
}

function renderInspector() {
  ui.inspector.replaceChildren();
  const item = selectedItem();
  if (!item) {
    const empty = document.createElement('div'); empty.className = 'inspector-empty';
    empty.innerHTML = '<div class="empty-selection-icon">↖</div><strong>Seleziona un elemento</strong><span>Scegli una clip o un titolo per modificarne le proprietà.</span>';
    ui.inspector.append(empty); return;
  }
  if (item.type === 'clip') renderClipInspector(item);
  else if (item.type === 'audio') renderAudioInspector(item);
  else if (item.type === 'shape') renderShapeInspector(item);
  else renderTitleInspector(item);
}

function makeField(label, input, hint) {
  const wrapper = document.createElement('label'); wrapper.className = 'property-field';
  const caption = document.createElement('span'); caption.className = 'field-label'; caption.textContent = label;
  wrapper.append(caption, input);
  if (hint) { const small = document.createElement('small'); small.textContent = hint; wrapper.append(small); }
  return wrapper;
}
function numberInput(value, step = '0.1', min = '0') {
  const input = document.createElement('input'); input.type = 'number'; input.value = Number(value).toFixed(1); input.step = step; input.min = min; input.className = 'property-input'; return input;
}
function renderClipInspector(clip) {
  const asset = state.assets.find((entry) => entry.id === clip.assetId);
  const head = document.createElement('div'); head.className = 'property-card-title';
  head.innerHTML = '<span class="type-badge video-badge">▶</span><div><strong>Clip video</strong><small>Elemento selezionato</small></div>';
  ui.inspector.append(head);
  const name = document.createElement('div'); name.className = 'asset-name'; name.textContent = asset?.name || 'Clip video'; name.title = asset?.name || '';
  ui.inspector.append(name);
  const trimBlock = document.createElement('section'); trimBlock.className = 'property-section';
  const sectionTitle = document.createElement('h3'); sectionTitle.textContent = 'Ritaglio';
  const sectionCopy = document.createElement('p'); sectionCopy.textContent = 'Imposta il punto di entrata e di uscita della clip.';
  const inInput = numberInput(clip.inPoint); inInput.max = Math.max(0, clip.outPoint - 0.25);
  const outInput = numberInput(clip.outPoint); outInput.max = asset?.duration || clip.outPoint; outInput.min = clip.inPoint + 0.25;
  const inRow = makeField('Inizio (secondi)', inInput, `Durata originale: ${formatTime(asset?.duration || 0)}`);
  const outRow = makeField('Fine (secondi)', outInput);
  inInput.addEventListener('change', () => { clip.inPoint = clamp(Number(inInput.value) || 0, 0, clip.outPoint - 0.25); render(); });
  outInput.addEventListener('change', () => { clip.outPoint = clamp(Number(outInput.value) || 0, clip.inPoint + 0.25, asset?.duration || clip.outPoint); render(); });
  trimBlock.append(sectionTitle, sectionCopy, inRow, outRow);
  const transitionSelect = document.createElement('select'); transitionSelect.className = 'property-input';
  for (const [value, label] of [['none', 'Nessuna'], ['fade', 'Dissolvenza'], ['slide', 'Scorrimento'], ['zoom', 'Zoom']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; transitionSelect.append(option); }
  transitionSelect.value = clip.transition || 'none'; transitionSelect.addEventListener('change', () => { clip.transition = transitionSelect.value; renderCanvas(); });
  const effectSelect = document.createElement('select'); effectSelect.className = 'property-input';
  for (const [value, label] of [['none', 'Normale'], ['grayscale', 'Bianco e nero'], ['sepia', 'Seppia'], ['blur', 'Fuoco morbido']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; effectSelect.append(option); }
  effectSelect.value = clip.effect || 'none'; effectSelect.addEventListener('change', () => { clip.effect = effectSelect.value; ui.videoEffect.value = clip.effect; renderCanvas(); });
  trimBlock.append(makeField('Transizione ai bordi', transitionSelect), makeField('Effetto immagine', effectSelect));
  ui.inspector.append(trimBlock);
  const info = document.createElement('div'); info.className = 'spec-row'; info.innerHTML = `<span>Risoluzione</span><strong>${asset?.width || '—'} × ${asset?.height || '—'}</strong>`;
  const length = document.createElement('div'); length.className = 'spec-row'; length.innerHTML = `<span>Durata selezione</span><strong>${formatTime(clip.outPoint - clip.inPoint)}</strong>`;
  ui.inspector.append(info, length);
  const audio = document.createElement('section'); audio.className = 'property-section';
  const audioTitle = document.createElement('h3'); audioTitle.textContent = 'Audio della clip';
  const audioCopy = document.createElement('p'); audioCopy.textContent = 'Regola il volume e applica dissolvenze ai bordi.';
  const volume = document.createElement('input'); volume.type = 'range'; volume.min = '0'; volume.max = '200'; volume.step = '1'; volume.value = String(Math.round((clip.volume ?? 1) * 100)); volume.className = 'volume-range';
  const volumeValue = document.createElement('small'); volumeValue.className = 'range-value'; volumeValue.textContent = `${volume.value}%`;
  volume.addEventListener('input', () => { clip.volume = Number(volume.value) / 100; volumeValue.textContent = `${volume.value}%`; renderCanvas(); });
  const fadeIn = numberInput(clip.fadeIn || 0, '0.1', '0'); fadeIn.max = '10';
  const fadeOut = numberInput(clip.fadeOut || 0, '0.1', '0'); fadeOut.max = '10';
  const fadeGrid = document.createElement('div'); fadeGrid.className = 'property-grid';
  fadeIn.addEventListener('change', () => { clip.fadeIn = clamp(Number(fadeIn.value) || 0, 0, Math.min(10, clip.outPoint - clip.inPoint)); render(); });
  fadeOut.addEventListener('change', () => { clip.fadeOut = clamp(Number(fadeOut.value) || 0, 0, Math.min(10, clip.outPoint - clip.inPoint)); render(); });
  fadeGrid.append(makeField('Dissolvenza in (s)', fadeIn), makeField('Dissolvenza out (s)', fadeOut));
  audio.append(audioTitle, audioCopy, makeField('Volume', volume, '0% silenzioso · 100% originale · 200% amplificato'), volumeValue, fadeGrid);
  ui.inspector.append(audio);
  const hint = document.createElement('div'); hint.className = 'inspector-tip'; hint.innerHTML = '<span>⌖</span><p>Trascina i bordi della clip sulla timeline per regolare il taglio.</p>'; ui.inspector.append(hint);
}

function renderAudioInspector(item) {
  const asset = state.assets.find((entry) => entry.id === item.assetId);
  const head = document.createElement('div'); head.className = 'property-card-title';
  head.innerHTML = '<span class="type-badge audio-badge">♪</span><div><strong>Traccia audio</strong><small>Musica o voce fuori campo</small></div>';
  ui.inspector.append(head);
  const name = document.createElement('div'); name.className = 'asset-name'; name.textContent = asset?.name || 'File audio'; ui.inspector.append(name);
  const start = numberInput(item.startTime || 0, '0.1', '0');
  start.addEventListener('change', () => { item.startTime = Math.max(0, Number(start.value) || 0); render(); });
  const volume = document.createElement('input'); volume.type = 'range'; volume.min = '0'; volume.max = '100'; volume.value = String(Math.round((item.volume ?? 1) * 100)); volume.className = 'volume-range';
  const value = document.createElement('small'); value.className = 'range-value'; value.textContent = `${volume.value}%`;
  volume.addEventListener('input', () => { item.volume = Number(volume.value) / 100; value.textContent = `${volume.value}%`; syncTimelineAudio(); });
  ui.inspector.append(makeField('Inizio nella timeline (s)', start), makeField('Volume', volume), value);
  const info = document.createElement('div'); info.className = 'spec-row'; info.innerHTML = `<span>Durata</span><strong>${formatTime(item.duration)}</strong>`; ui.inspector.append(info);
}

function renderTitleInspector(title) {
  const head = document.createElement('div'); head.className = 'property-card-title';
  head.innerHTML = '<span class="type-badge title-badge">T</span><div><strong>Titolo</strong><small>Testo sovrapposto al video</small></div>';
  ui.inspector.append(head);
  const text = document.createElement('textarea'); text.className = 'property-input title-textarea'; text.rows = 3; text.value = title.text; text.spellcheck = true;
  text.addEventListener('input', () => { title.text = text.value; renderTimeline(); renderCanvas(); });
  ui.inspector.append(makeField('Testo', text));
  const styleSection = document.createElement('section'); styleSection.className = 'property-section';
  const titleHeading = document.createElement('h3'); titleHeading.textContent = 'Aspetto';
  const size = numberInput(title.fontSize, '2', '16'); size.max = '150';
  size.addEventListener('change', () => { title.fontSize = clamp(Number(size.value) || 48, 16, 150); render(); });
  const color = document.createElement('input'); color.type = 'color'; color.value = title.color; color.className = 'color-input';
  color.addEventListener('input', () => { title.color = color.value; renderCanvas(); });
  const styleGrid = document.createElement('div'); styleGrid.className = 'property-grid';
  styleGrid.append(makeField('Dimensione', size), makeField('Colore', color));
  styleSection.append(titleHeading, styleGrid);
  const timeSection = document.createElement('section'); timeSection.className = 'property-section';
  const timeHeading = document.createElement('h3'); timeHeading.textContent = 'Posizione nel video';
  const start = numberInput(title.startTime); start.max = Math.max(0, totalDuration() - 0.25);
  const duration = numberInput(title.duration); duration.min = '0.25';
  start.addEventListener('change', () => { title.startTime = clamp(Number(start.value) || 0, 0, totalDuration()); render(); });
  duration.addEventListener('change', () => { title.duration = clamp(Number(duration.value) || 3, 0.25, Math.max(0.25, totalDuration() - title.startTime)); render(); });
  const timeGrid = document.createElement('div'); timeGrid.className = 'property-grid';
  timeGrid.append(makeField('Inizio (s)', start), makeField('Durata (s)', duration));
  timeSection.append(timeHeading, timeGrid);
  const position = document.createElement('section'); position.className = 'property-section';
  const posHeading = document.createElement('h3'); posHeading.textContent = 'Posizione sul monitor';
  const xInput = numberInput(Math.round(title.x * 100), '1', '0'); xInput.max = '100';
  const yInput = numberInput(Math.round(title.y * 100), '1', '0'); yInput.max = '100';
  xInput.addEventListener('change', () => { title.x = clamp(Number(xInput.value) / 100, 0.03, 0.97); render(); });
  yInput.addEventListener('change', () => { title.y = clamp(Number(yInput.value) / 100, 0.04, 0.96); render(); });
  const positionGrid = document.createElement('div'); positionGrid.className = 'property-grid';
  positionGrid.append(makeField('Orizzontale (%)', xInput), makeField('Verticale (%)', yInput));
  position.append(posHeading, positionGrid);
  const hint = document.createElement('div'); hint.className = 'inspector-tip'; hint.innerHTML = '<span>✧</span><p>Puoi anche trascinare il testo direttamente sul monitor.</p>';
  ui.inspector.append(styleSection, timeSection, position, hint);
}

function renderShapeInspector(shape) {
  const head = document.createElement('div'); head.className = 'property-card-title';
  head.innerHTML = '<span class="type-badge audio-badge">◇</span><div><strong>Forma sovrapposta</strong><small>Elemento della timeline</small></div>'; ui.inspector.append(head);
  const type = document.createElement('select'); type.className = 'property-input';
  for (const kind of ['rect', 'ellipse', 'triangle']) { const option = document.createElement('option'); option.value = kind; option.textContent = ({ rect: 'Rettangolo', ellipse: 'Ellisse', triangle: 'Triangolo' })[kind]; type.append(option); }
  type.value = shape.shape || 'rect'; type.addEventListener('change', () => { shape.shape = type.value; renderCanvas(); renderTimeline(); });
  const color = document.createElement('input'); color.type = 'color'; color.className = 'color-input'; color.value = shape.fill || '#67d9ae'; color.addEventListener('input', () => { shape.fill = color.value; renderCanvas(); });
  const start = numberInput(shape.startTime || 0); start.addEventListener('change', () => { shape.startTime = Math.max(0, Number(start.value) || 0); render(); });
  const duration = numberInput(shape.duration || 3, '0.1', '0.25'); duration.addEventListener('change', () => { shape.duration = Math.max(0.25, Number(duration.value) || 3); render(); });
  const grid = document.createElement('div'); grid.className = 'property-grid'; grid.append(makeField('Inizio (s)', start), makeField('Durata (s)', duration));
  ui.inspector.append(makeField('Tipo', type), makeField('Colore', color), grid);
}

function updateTransport() {
  const hasClip = state.items.some((item) => item.type === 'clip');
  const hasMedia = hasClip || state.items.some((item) => item.type === 'audio');
  const selected = selectedItem();
  ui.playButton.disabled = !hasMedia || state.exporting;
  ui.playButton.textContent = state.playing ? 'Ⅱ' : '▶';
  ui.exportButton.disabled = !hasMedia || state.exporting;
  ui.splitButton.disabled = !hasClip || state.exporting;
  ui.addTitleButton.disabled = !hasClip || state.exporting;
  $('#addShapeOverlayButton').disabled = !hasClip || state.exporting;
  ui.laneTitleButton.disabled = !hasClip || state.exporting;
  ui.deleteButton.disabled = !selected || state.exporting;
  ui.removeClipButton.disabled = selected?.type !== 'clip' || state.exporting;
  $('#skipBackButton').disabled = !hasClip;
  $('#skipForwardButton').disabled = !hasClip;
  const duration = totalDuration();
  ui.currentTime.textContent = formatTime(state.playhead);
  ui.durationTime.textContent = formatTime(duration);
  ui.previewTimecode.textContent = formatTime(state.playhead);
  $('#previewResolution').textContent = `${ui.canvas.width} × ${ui.canvas.height}`;
}

function addShapeOverlay() {
  if (!state.items.some((item) => item.type === 'clip')) return;
  const shape = { id: id(), type: 'shape', shape: 'rect', x: 0.5, y: 0.5, width: 0.22, height: 0.18, startTime: state.playhead, duration: Math.min(4, Math.max(0.25, totalDuration() - state.playhead)), fill: '#67d9ae', color: '#ffffff', rotation: 0 };
  state.items.push(shape); state.selectedId = shape.id; render(); showToast('Forma aggiunta. Puoi trascinarla nell’anteprima.');
}

function render() {
  renderMedia();
  renderTimeline();
  renderInspector();
  renderCanvas();
  updateTransport();
  scheduleDraftSave();
  const current = selectedItem();
  ui.videoEffect.value = current?.type === 'clip' ? current.effect || 'none' : state.effect;
  ui.projectLabel.textContent = state.items.length ? `${state.projectName} · ${state.items.filter((item) => item.type === 'clip').length} clip` : state.projectName;
}

function splitAtPlayhead() {
  const found = visibleClipAt(state.playhead);
  if (!found || state.playhead <= found.cursor + 0.12 || state.playhead >= found.cursor + (found.item.outPoint - found.item.inPoint) - 0.12) {
    showToast('Sposta il cursore all’interno di una clip per dividerla.', 'error'); return;
  }
  const clip = found.item;
  const splitPoint = clip.inPoint + (state.playhead - found.cursor);
  const second = { ...clip, id: id(), inPoint: splitPoint };
  clip.outPoint = splitPoint;
  const index = state.items.findIndex((item) => item.id === clip.id);
  state.items.splice(index + 1, 0, second);
  state.selectedId = second.id;
  render();
  showToast('Clip divisa nel punto selezionato.');
}

function addTitle() {
  if (!state.items.some((item) => item.type === 'clip')) return;
  const title = { id: id(), type: 'title', text: 'Il tuo titolo', startTime: clamp(state.playhead, 0, Math.max(0, totalDuration() - 0.25)), duration: Math.min(3, Math.max(0.25, totalDuration() - state.playhead)), fontSize: 58, color: '#ffffff', x: 0.5, y: 0.78 };
  state.items.push(title);
  state.selectedId = title.id;
  render();
  showToast('Titolo aggiunto. Modificalo nel pannello Proprietà.');
}

function deleteSelected() {
  const selected = selectedItem();
  if (!selected) return;
  const index = state.items.findIndex((item) => item.id === selected.id);
  state.items.splice(index, 1);
  state.selectedId = state.items[Math.min(index, state.items.length - 1)]?.id || null;
  seekTo(Math.min(state.playhead, totalDuration()));
  render();
  showToast(selected.type === 'title' ? 'Titolo rimosso.' : selected.type === 'audio' ? 'Traccia audio rimossa.' : selected.type === 'shape' ? 'Forma rimossa.' : 'Clip rimossa dal montaggio.');
}

async function togglePlayback() {
  if (totalDuration() <= 0 || state.exporting) return;
  if (state.playing) {
    state.playing = false;
    for (const asset of state.assets) { asset.video?.pause(); asset.audio?.pause(); }
    render();
    return;
  }
  if (state.playhead >= totalDuration() - 0.02) state.playhead = 0;
  await ensureAudioCapture();
  state.playing = true;
  state.lastPlaybackAt = performance.now();
  const found = activeVideo();
  if (found?.asset?.video) {
    state.activeClipId = found.item.id;
    const video = found.asset.video;
    if (Math.abs(video.currentTime - found.localTime) > 0.12) video.currentTime = found.localTime;
    try { await video.play(); } catch { state.playing = false; showToast('La riproduzione non è disponibile per questo formato.', 'error'); }
  }
  syncTimelineAudio(true);
  render();
}

function startPlaybackForClip(clip, localTime, isExport = false) {
  const asset = state.assets.find((entry) => entry.id === clip.assetId);
  if (!asset) return Promise.reject(new Error('File video non trovato'));
  for (const entry of state.assets) if (entry.id !== asset.id) entry.video?.pause();
  state.activeClipId = clip.id;
  state.playhead = timelineStart(clip.id) + localTime - clip.inPoint;
  if (asset.type === 'image') return Promise.resolve();
  const needsSeek = Math.abs(asset.video.currentTime - localTime) >= 0.08;
  const waitSeek = needsSeek ? new Promise((resolve) => asset.video.addEventListener('seeked', resolve, { once: true })) : Promise.resolve();
  asset.video.currentTime = localTime;
  return waitSeek.then(() => asset.video.play()).then(() => {
    if (!isExport) render();
  });
}

async function ensureAudioCapture() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!state.audioContext) {
    state.audioContext = new AudioContextClass();
    state.audioDestination = state.audioContext.createMediaStreamDestination();
  }
  for (const asset of state.assets) {
    if (asset.audioSource) continue;
    const media = asset.audio || asset.video;
    if (!media) continue;
    try {
      asset.audioSource = state.audioContext.createMediaElementSource(media);
      asset.audioGain = state.audioContext.createGain();
      asset.audioSource.connect(asset.audioGain);
      asset.audioGain.connect(state.audioContext.destination);
      asset.audioGain.connect(state.audioDestination);
    } catch { /* Video senza traccia audio, o sorgente già collegata. */ }
  }
  await state.audioContext.resume();
  return state.audioDestination;
}

function applyClipAudio(found) {
  const { item, asset, localTime } = found || {};
  if (!item || item.type !== 'clip' || !asset?.audioGain || !state.audioContext) return;
  const clipDuration = item.outPoint - item.inPoint;
  const clipTime = clamp((localTime ?? asset.video.currentTime) - item.inPoint, 0, clipDuration);
  const fadeIn = Math.max(0, Math.min(item.fadeIn || 0, clipDuration));
  const fadeOut = Math.max(0, Math.min(item.fadeOut || 0, clipDuration));
  const inLevel = fadeIn ? clamp(clipTime / fadeIn, 0, 1) : 1;
  const outLevel = fadeOut ? clamp((clipDuration - clipTime) / fadeOut, 0, 1) : 1;
  const volume = clamp(item.volume ?? 1, 0, 2) * Math.min(inLevel, outLevel);
  asset.audioGain.gain.setTargetAtTime(volume, state.audioContext.currentTime, 0.025);
}

function exportProgress(percent, message) {
  ui.exportProgress.style.width = `${percent}%`;
  ui.exportPercent.textContent = `${Math.round(percent)}%`;
  if (message) ui.exportMessage.textContent = message;
}

function waitFrame() { return new Promise((resolve) => requestAnimationFrame(resolve)); }
async function exportVideo() {
  if (state.exporting || !state.items.some((item) => item.type === 'clip')) return;
  if (!window.MediaRecorder || !ui.canvas.captureStream) { showToast('Il browser non supporta l’esportazione video. Usa l’app desktop Studio Video.', 'error'); return; }
  const clips = state.items.filter((item) => item.type === 'clip');
  state.exporting = true; state.exportCancelled = false; state.playing = false;
  for (const asset of state.assets) { asset.video?.pause(); asset.audio?.pause(); }
  ui.exportOverlay.classList.remove('hidden');
  updateTransport();
  exportProgress(0, 'Preparazione delle clip…');
  const duration = totalDuration();
  const clipsDuration = clips.reduce((sum, clip) => sum + clip.outPoint - clip.inPoint, 0);
  let stream;
  let destination;
  try {
    destination = await ensureAudioCapture();
    stream = ui.canvas.captureStream(30);
    if (destination) for (const track of destination.stream.getAudioTracks()) stream.addTrack(track);
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) throw new Error('Codec WebM non disponibile');
    const chunks = [];
    state.recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8500000 });
    state.recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const stopped = new Promise((resolve, reject) => {
      state.recorder.addEventListener('stop', resolve, { once: true });
      state.recorder.addEventListener('error', (event) => reject(event.error || new Error('Errore durante la registrazione')), { once: true });
    });
    state.recorder.start(500);
    let elapsed = 0;
    for (const clip of clips) {
      if (state.exportCancelled) break;
      const asset = state.assets.find((entry) => entry.id === clip.assetId);
      if (!asset) continue;
      exportProgress((elapsed / duration) * 100, `Esportazione: ${asset.name}`);
      await startPlaybackForClip(clip, clip.inPoint, true);
      const clipStart = performance.now();
      const clipDuration = clip.outPoint - clip.inPoint;
      while (!state.exportCancelled && (asset.type === 'image' ? (performance.now() - clipStart) / 1000 < clipDuration : asset.video.currentTime < clip.outPoint - 0.035)) {
        const videoElapsed = asset.type === 'image' ? clamp((performance.now() - clipStart) / 1000, 0, clipDuration) : clamp(asset.video.currentTime - clip.inPoint, 0, clipDuration);
        state.playhead = timelineStart(clip.id) + videoElapsed;
        syncTimelineAudio(true);
        renderCanvas();
        exportProgress(((elapsed + videoElapsed) / duration) * 100, `Esportazione: ${asset.name}`);
        await waitFrame();
        if (asset.type !== 'image' && performance.now() - clipStart > clipDuration * 2500 + 10000) throw new Error('Esportazione interrotta: il video non avanza.');
      }
      asset.video?.pause();
      elapsed += clipDuration;
    }
    if (duration > clipsDuration && !state.exportCancelled) {
      const tailStart = performance.now();
      while (!state.exportCancelled && (performance.now() - tailStart) / 1000 < duration - clipsDuration) {
        state.playhead = clipsDuration + (performance.now() - tailStart) / 1000;
        syncTimelineAudio(true); renderCanvas(); await waitFrame();
      }
    }
    for (const asset of state.assets) { asset.video?.pause(); asset.audio?.pause(); }
    if (state.recorder.state !== 'inactive') state.recorder.stop();
    await stopped;
    if (state.exportCancelled) { showToast('Esportazione annullata.'); return; }
    let blob = new Blob(chunks, { type: mime });
    if (!blob.size) throw new Error('Il file esportato è vuoto');
    const format = ui.exportFormat.value;
    if (format === 'mp4') blob = await convertToMp4(blob);
    if (state.exportCancelled) { showToast('Esportazione annullata.'); return; }
    exportProgress(100, 'Video pronto. Scelta della destinazione…');
    const extension = format === 'mp4' ? 'mp4' : 'webm';
    if (window.studioVideo?.saveExport) {
      const bytes = await blob.arrayBuffer();
      const result = await window.studioVideo.saveExport(bytes, `video-studio.${extension}`);
      if (!result.canceled) showToast(`Video esportato: ${result.filePath}`);
    } else {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `video-studio.${extension}`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`Video esportato in formato ${extension.toUpperCase()}.`);
    }
  } catch (error) {
    if (state.recorder?.state !== 'inactive') state.recorder.stop();
    if (state.exportCancelled || error.name === 'AbortError') showToast('Esportazione annullata.');
    else { showToast(`Esportazione non riuscita: ${error.message}`, 'error'); setStatus('Esportazione non riuscita.'); }
  } finally {
    for (const asset of state.assets) { asset.video?.pause(); asset.audio?.pause(); }
    stream?.getTracks().forEach((track) => track.stop());
    state.exporting = false; state.playing = false; state.recorder = null;
    state.exportAbort = null;
    ui.exportOverlay.classList.add('hidden');
    render();
  }
}

async function convertToMp4(webmBlob) {
  exportProgress(82, 'Caricamento del convertitore MP4; i video restano sul dispositivo…');
  if (!state.ffmpeg) {
    state.ffmpeg = new FFmpeg();
    state.ffmpeg.on('progress', ({ progress }) => exportProgress(82 + clamp(progress, 0, 1) * 17, 'Conversione MP4 in corso…'));
    const desktopBuild = Boolean(window.studioVideo?.saveExport);
    const coreBase = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd';
    await state.ffmpeg.load({
      coreURL: await toBlobURL(desktopBuild ? ffmpegCoreURL : `${coreBase}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(desktopBuild ? ffmpegWasmURL : `${coreBase}/ffmpeg-core.wasm`, 'application/wasm')
    });
  }
  if (state.exportCancelled) throw new DOMException('Esportazione annullata', 'AbortError');
  const abort = new AbortController();
  state.exportAbort = abort;
  abort.signal.addEventListener('abort', () => { state.ffmpeg?.terminate(); state.ffmpeg = null; }, { once: true });
  exportProgress(83, 'Conversione del video in MP4…');
  await state.ffmpeg.writeFile('studio-input.webm', new Uint8Array(await webmBlob.arrayBuffer()));
  await state.ffmpeg.exec([
    '-i', 'studio-input.webm', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', 'studio-output.mp4'
  ], -1, { signal: abort.signal });
  if (state.exportCancelled) throw new DOMException('Esportazione annullata', 'AbortError');
  const data = await state.ffmpeg.readFile('studio-output.mp4');
  await state.ffmpeg.deleteFile('studio-input.webm');
  await state.ffmpeg.deleteFile('studio-output.mp4');
  return new Blob([data], { type: 'video/mp4' });
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function safeFileName(value) {
  return String(value || 'progetto-studio-video').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().slice(0, 90) || 'progetto-studio-video';
}

function scheduleDraftSave() {
  if (!state.draftEnabled) return;
  clearTimeout(state.draftTimer);
  state.draftTimer = window.setTimeout(() => { void saveLocalDraft(); }, 900);
}

function createLocalVideoSnapshot() {
  const manifest = {
    format: 'studio-video-project',
    version: 1,
    documentId: state.documentId,
    name: state.projectName,
    savedAt: new Date().toISOString(),
    settings: { aspectRatio: state.aspectRatio, exportFormat: ui.exportFormat.value, effect: state.effect },
    playhead: state.playhead,
    selectedId: state.selectedId,
    assets: state.assets.map((asset) => ({
      id: asset.id,
      name: asset.name,
      mediaType: asset.type || 'video',
      mimeType: asset.file.type || '',
      type: asset.file.type || '',
      duration: asset.duration,
      width: asset.width,
      height: asset.height,
      file: asset.file
    })),
    items: structuredClone(state.items)
  };
  return { documentId: state.documentId, manifest };
}

async function saveLocalDraft() {
  if (!state.draftEnabled) return;
  const operation = state.draftSaveQueue.catch(() => {}).then(() => {
    const snapshot = createLocalVideoSnapshot();
    return draftStore.save(snapshot, { title: state.projectName });
  });
  state.draftSaveQueue = operation;
  try {
    const record = await operation;
    if (state.documentId === record.documentId) setStatus('Bozza video salvata in locale');
    draftSyncUI?.notifyLocalSave(record);
    return record;
  } catch (error) {
    console.error(error);
    setStatus('Bozza video non salvata');
    showToast('Autosalvataggio non riuscito: ' + error.message + '. Usa “Salva progetto” per esportare una copia.', 'error');
  }
}

async function saveProject() {
  try {
    setStatus('Creo un progetto portabile con i video originali…');
    const manifest = {
      format: 'studio-video-project', version: 1, documentId: state.documentId, name: state.projectName,
      savedAt: new Date().toISOString(),
      settings: { aspectRatio: state.aspectRatio, exportFormat: ui.exportFormat.value, effect: state.effect },
      playhead: state.playhead, selectedId: state.selectedId,
      assets: await Promise.all(state.assets.map(async (asset) => ({
        id: asset.id, name: asset.name, mediaType: asset.type || 'video', mimeType: asset.file.type || '', type: asset.file.type || '', duration: asset.duration,
        width: asset.width, height: asset.height, data: bytesToBase64(new Uint8Array(await asset.file.arrayBuffer()))
      }))),
      items: state.items
    };
    const blob = new Blob([JSON.stringify(manifest)], { type: 'application/vnd.studio-video.project+json' });
    if (window.studioVideo?.saveProject) {
      const result = await window.studioVideo.saveProject(await blob.arrayBuffer(), `${safeFileName(state.projectName)}.svproj`);
      if (!result.canceled) { setStatus('Progetto salvato con i media inclusi.'); showToast('Progetto salvato: video sorgenti e modifiche sono inclusi.'); }
    } else {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${safeFileName(state.projectName)}.svproj`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setStatus('Progetto portabile scaricato.'); showToast('Progetto scaricato con i video sorgenti inclusi.');
    }
  } catch (error) {
    setStatus('Salvataggio progetto non riuscito.'); showToast(`Salvataggio non riuscito: ${error.message}`, 'error');
  }
}

async function restoreProject(fileOrData, label = '', { confirmReplace = true } = {}) {
  let stagedAssets = [];
  try {
    const savedManifest = fileOrData && typeof fileOrData === 'object' && fileOrData.format === 'studio-video-project' ? fileOrData : null;
    const text = savedManifest ? '' : fileOrData instanceof File ? await fileOrData.text() : new TextDecoder().decode(fileOrData);
    const manifest = savedManifest || JSON.parse(text);
    if (manifest.format !== 'studio-video-project' || manifest.version !== 1 || !Array.isArray(manifest.assets) || !Array.isArray(manifest.items)) {
      throw new Error('Il file non è un progetto Studio Video valido.');
    }
    if (confirmReplace && state.items.length && !window.confirm('Sostituire il progetto aperto? Le modifiche correnti andranno perse.')) return false;
    setStatus('Ripristino dei media dal progetto…');
    for (const saved of manifest.assets) {
      if (!saved.file && typeof saved.data !== 'string') throw new Error('Un file multimediale è assente dal progetto.');
      const bytes = saved.file?.arrayBuffer ? new Uint8Array(await saved.file.arrayBuffer()) : base64ToBytes(saved.data);
      const mimeType = saved.mimeType || saved.type || '';
      const file = new File([bytes], saved.name || 'media', { type: mimeType });
      const mediaType = saved.mediaType || (mimeType.startsWith('audio/') ? 'audio' : mimeType.startsWith('image/') ? 'image' : 'video');
      const asset = { id: saved.id || id(), file, type: mediaType, name: file.name, url: URL.createObjectURL(file), duration: 0, width: 1280, height: 720 };
      stagedAssets.push(asset);
      if (mediaType === 'audio') await readAudioMetadata(asset);
      else if (mediaType === 'image') await readImageMetadata(asset);
      else await readVideoMetadata(asset);
    }
    const assetIds = new Set(stagedAssets.map((asset) => asset.id));
    const items = manifest.items.map((entry) => {
      if (entry.type === 'clip') {
        if (!assetIds.has(entry.assetId)) throw new Error(`Il video “${entry.assetId}” manca dal progetto.`);
        const asset = stagedAssets.find((candidate) => candidate.id === entry.assetId);
        const inPoint = clamp(Number(entry.inPoint) || 0, 0, Math.max(0, asset.duration - 0.25));
        const outPoint = clamp(Number(entry.outPoint) || asset.duration, inPoint + 0.25, asset.duration);
        return { ...entry, inPoint, outPoint, volume: clamp(entry.volume ?? 1, 0, 2), fadeIn: Math.max(0, Number(entry.fadeIn) || 0), fadeOut: Math.max(0, Number(entry.fadeOut) || 0) };
      }
      if (entry.type === 'audio') {
        const asset = stagedAssets.find((candidate) => candidate.id === entry.assetId);
        if (!asset || asset.type !== 'audio') throw new Error(`L’audio “${entry.assetId}” manca dal progetto.`);
        return { ...entry, startTime: Math.max(0, Number(entry.startTime) || 0), duration: Math.max(0, Math.min(asset.duration, Number(entry.duration) || asset.duration)), volume: clamp(entry.volume ?? 1, 0, 1) };
      }
      if (entry.type === 'title' || entry.type === 'shape') return { ...entry, startTime: Math.max(0, Number(entry.startTime) || 0), duration: Math.max(0.25, Number(entry.duration) || 3) };
      throw new Error('Il progetto contiene un elemento non supportato.');
    });
    for (const asset of state.assets) { asset.audioSource?.disconnect(); asset.audioGain?.disconnect(); asset.video?.pause(); asset.audio?.pause(); asset.video?.remove(); asset.audio?.remove(); URL.revokeObjectURL(asset.url); }
    state.assets = stagedAssets; stagedAssets = []; state.items = items;
    state.projectName = String(manifest.name || label.replace(/\.svproj$/i, '') || 'Progetto importato');
    state.documentId = manifest.documentId || id();
    state.draftEnabled = true;
    state.selectedId = items.some((item) => item.id === manifest.selectedId) ? manifest.selectedId : items[0]?.id || null;
    state.playhead = clamp(Number(manifest.playhead) || 0, 0, totalDuration());
    ui.exportFormat.value = manifest.settings?.exportFormat === 'webm' ? 'webm' : 'mp4';
    state.effect = ['none', 'grayscale', 'sepia', 'blur'].includes(manifest.settings?.effect) ? manifest.settings.effect : 'none';
    setAspectRatio(['16:9', '9:16', '1:1'].includes(manifest.settings?.aspectRatio) ? manifest.settings.aspectRatio : '16:9');
    seekTo(state.playhead, false); render(); setStatus('Progetto aperto; i video sorgenti sono pronti.'); showToast('Progetto aperto con clip, tagli, titoli e audio ripristinati.'); return true;
  } catch (error) {
    for (const asset of stagedAssets) { asset.video?.pause(); asset.audio?.pause(); asset.video?.remove(); asset.audio?.remove(); URL.revokeObjectURL(asset.url); }
    setStatus('Impossibile aprire il progetto.'); showToast(`Progetto non valido o danneggiato: ${error.message}`, 'error');
  }
}

async function openProject() {
  if (window.studioVideo?.openProject) {
    const result = await window.studioVideo.openProject();
    if (!result.canceled) await restoreProject(result.data, result.name);
  } else ui.projectInput.click();
}

function setAspectRatio(ratio) {
  const sizes = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [1080, 1080] };
  const [width, height] = sizes[ratio] || sizes['16:9'];
  state.aspectRatio = ratio;
  ui.aspectRatio.value = ratio;
  ui.canvas.width = width; ui.canvas.height = height;
  $('#previewResolution').textContent = `${width} × ${height}`;
  renderCanvas(); updateTransport();
}

function clearProject(ask = true) {
  if (ask && state.items.length && !window.confirm('Vuoi iniziare un nuovo progetto? Le modifiche correnti andranno perse.')) return false;
  for (const asset of state.assets) { asset.audioSource?.disconnect(); asset.audioGain?.disconnect(); asset.video?.pause(); asset.audio?.pause(); asset.video?.remove(); asset.audio?.remove(); URL.revokeObjectURL(asset.url); }
  state.assets = []; state.items = []; state.selectedId = null; state.playhead = 0; state.activeClipId = null; state.projectName = 'Progetto senza titolo'; state.documentId = id();
  if (ask) state.draftEnabled = true;
  setAspectRatio('16:9');
  ui.mediaList.replaceChildren(); render(); setStatus('Nuovo progetto pronto.');
  return true;
}

async function createVideoStarter({ projectName, title, subtitle, background, accent }) {
  if (state.items.length && !window.confirm('La timeline corrente verrà sostituita dal modello. Vuoi continuare?')) return false;
  clearProject(false);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><rect width="1280" height="720" fill="${background}"/><circle cx="1060" cy="125" r="220" fill="${accent}" opacity=".2"/><rect x="90" y="100" width="12" height="520" rx="6" fill="${accent}"/><text x="150" y="315" fill="#ffffff" font-family="Arial,sans-serif" font-size="68" font-weight="700">${title}</text><text x="155" y="390" fill="#d5e0ec" font-family="Arial,sans-serif" font-size="30">${subtitle}</text></svg>`;
  await importFiles([new File([svg], `${projectName}.svg`, { type: 'image/svg+xml' })]);
  const clip = state.items.find((item) => item.type === 'clip');
  if (!clip) return false;
  state.projectName = projectName;
  const overlay = { id: id(), type: 'title', text: title, startTime: 0, duration: Math.min(3, clip.outPoint - clip.inPoint), fontSize: 50, color: '#ffffff', x: 0.5, y: 0.78 };
  state.items.push(overlay);
  state.selectedId = overlay.id;
  render();
  return true;
}

function handleKeydown(event) {
  const tag = event.target?.tagName;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) { event.preventDefault(); saveProject(); }
  if (event.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) && !state.exporting) { event.preventDefault(); togglePlayback(); }
  if ((event.key === 'Delete' || event.key === 'Backspace') && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) { event.preventDefault(); deleteSelected(); }
  if (event.key === 'Escape' && state.exporting) { state.exportCancelled = true; state.exportAbort?.abort(); setStatus('Annullamento esportazione…'); }
}

ui.importButton.addEventListener('click', () => ui.videoInput.click());
$('#importImageButton').addEventListener('click', () => ui.imageInput.click());
$('#importAudioButton').addEventListener('click', () => ui.audioInput.click());
$('#openProjectButton').addEventListener('click', openProject);
$('#saveProjectButton').addEventListener('click', saveProject);
ui.projectInput.addEventListener('change', async () => { const file = ui.projectInput.files?.[0]; if (file) await restoreProject(file, file.name); ui.projectInput.value = ''; });
ui.aspectRatio.addEventListener('change', () => setAspectRatio(ui.aspectRatio.value));
$('#sideImportButton').addEventListener('click', () => ui.videoInput.click());
$('#laneImportButton').addEventListener('click', () => ui.videoInput.click());
$('#laneImportAudioButton').addEventListener('click', () => ui.audioInput.click());
$('#emptyImportButton').addEventListener('click', () => ui.videoInput.click());
ui.dropZone.addEventListener('click', () => ui.videoInput.click());
ui.videoInput.addEventListener('change', () => importFiles(ui.videoInput.files));
ui.imageInput.addEventListener('change', () => importFiles(ui.imageInput.files).finally(() => { ui.imageInput.value = ''; }));
ui.audioInput.addEventListener('change', () => importFiles(ui.audioInput.files).finally(() => { ui.audioInput.value = ''; }));
$('#newProjectButton').addEventListener('click', clearProject);
ui.playButton.addEventListener('click', togglePlayback);
ui.exportButton.addEventListener('click', exportVideo);
ui.splitButton.addEventListener('click', splitAtPlayhead);
ui.addTitleButton.addEventListener('click', addTitle);
ui.laneTitleButton.addEventListener('click', addTitle);
$('#addShapeOverlayButton').addEventListener('click', addShapeOverlay);
ui.deleteButton.addEventListener('click', deleteSelected);
ui.removeClipButton.addEventListener('click', deleteSelected);
$('#skipBackButton').addEventListener('click', () => seekTo(0));
$('#skipForwardButton').addEventListener('click', () => seekTo(totalDuration()));
ui.timelineZoom.addEventListener('input', () => { state.zoom = Number(ui.timelineZoom.value); renderTimeline(); });
$('#sortMediaButton').addEventListener('click', () => { state.assets.sort((a, b) => a.name.localeCompare(b.name, 'it')); renderMedia(); });
ui.videoEffect.addEventListener('change', () => { const item = selectedItem(); if (item?.type === 'clip') item.effect = ui.videoEffect.value; else state.effect = ui.videoEffect.value; renderCanvas(); });
ui.cancelExportButton.addEventListener('click', () => { state.exportCancelled = true; state.exportAbort?.abort(); setStatus('Annullamento esportazione…'); });
window.addEventListener('keydown', handleKeydown);

ui.canvas.addEventListener('pointerdown', (event) => {
  const bounds = ui.canvas.getBoundingClientRect();
  const x = (event.clientX - bounds.left) * ui.canvas.width / bounds.width;
  const y = (event.clientY - bounds.top) * ui.canvas.height / bounds.height;
  const title = [...state.items].reverse().find((item) => ['title', 'shape'].includes(item.type) && state.titleBounds.has(item.id) && (() => { const box = state.titleBounds.get(item.id); return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom; })());
  if (title) { state.selectedId = title.id; state.titleDrag = { id: title.id }; ui.canvas.setPointerCapture(event.pointerId); renderInspector(); }
});
ui.canvas.addEventListener('pointermove', (event) => {
  if (!state.titleDrag) return;
  const title = state.items.find((item) => item.id === state.titleDrag.id); if (!title) return;
  const bounds = ui.canvas.getBoundingClientRect();
  title.x = clamp((event.clientX - bounds.left) / bounds.width, 0.03, 0.97);
  title.y = clamp((event.clientY - bounds.top) / bounds.height, 0.04, 0.96);
  renderCanvas();
});
ui.canvas.addEventListener('pointerup', () => { if (state.titleDrag) { state.titleDrag = null; renderInspector(); renderTimeline(); } });
ui.canvas.addEventListener('pointercancel', () => { state.titleDrag = null; });

for (const target of [ui.stage, ui.mediaList, ui.dropZone]) {
  target.addEventListener('dragover', (event) => { event.preventDefault(); target.classList.add('drag-target'); });
  target.addEventListener('dragleave', () => target.classList.remove('drag-target'));
  target.addEventListener('drop', (event) => {
    event.preventDefault(); target.classList.remove('drag-target');
    const files = [...(event.dataTransfer?.files || [])];
    if (files.length) importFiles(files);
  });
}

let lastFrame = 0;
function animationLoop(now) {
  if (state.playing && !state.exporting) {
    const found = activeVideo();
    if (found?.asset && found.asset.video && !found.asset.video.paused) {
      const local = found.asset.video.currentTime;
      state.playhead = found.cursor + clamp(local - found.item.inPoint, 0, found.item.outPoint - found.item.inPoint);
      if (local >= found.item.outPoint - 0.03) {
        found.asset.video.pause();
        const next = visibleClipAt(Math.min(totalDuration() - 0.001, found.cursor + found.item.outPoint - found.item.inPoint + 0.02));
        if (next && next.item.id !== found.item.id) {
          state.playhead = next.cursor;
          state.activeClipId = next.item.id;
          next.asset = state.assets.find((asset) => asset.id === next.item.assetId);
          if (next.asset?.video) { next.asset.video.currentTime = next.localTime; next.asset.video.play().catch(() => {}); }
          else if (next.asset?.image) { state.activeClipId = next.item.id; state.lastPlaybackAt = now; }
        } else if (state.playhead >= totalDuration() - 0.03) { state.playing = false; state.playhead = totalDuration(); }
      }
    } else if (state.playhead < totalDuration() - 0.02) {
      const delta = state.lastPlaybackAt ? Math.min(0.1, (now - state.lastPlaybackAt) / 1000) : 0;
      state.playhead = Math.min(totalDuration(), state.playhead + delta);
      state.lastPlaybackAt = now;
      if (found?.asset?.image) state.activeClipId = found.item.id;
      syncTimelineAudio(true);
      if (state.playhead >= totalDuration() - 0.02) { state.playing = false; for (const asset of state.assets) asset.audio?.pause(); }
    } else {
      state.playing = false;
      for (const asset of state.assets) asset.audio?.pause();
    }
  }
  if (state.playing && now - lastFrame > 80) {
    renderCanvas(); renderTimeline(); updateTransport(); lastFrame = now;
  } else if (!state.playing && state.exporting) {
    renderCanvas();
  }
  requestAnimationFrame(animationLoop);
}

ui.stage.addEventListener('dragover', (event) => { if (event.dataTransfer?.files?.length) event.preventDefault(); });
requestAnimationFrame(animationLoop);
render();
const videoLaunch = installLaunchScreen({
  id: 'video', title: 'Apri o crea un progetto video',
  description: 'Carica un montaggio esistente, importa i tuoi media o prova una timeline modello.',
  actions: [
    { title: 'Apri progetto', description: 'Riprendi un progetto Studio Video', icon: '↑', primary: true, run: openProject },
    { title: 'Importa video o audio', description: 'Aggiungi i file alla timeline', icon: '＋', run: () => ui.videoInput.click() },
    { title: 'Nuovo progetto', description: 'Inizia con una timeline vuota', icon: '+', run: () => clearProject() },
    { title: 'Prova la versione demo', description: 'Esplora una clip e un titolo', icon: '✦', run: () => createVideoStarter({ projectName: 'Demo Studio Video', title: 'Una storia da raccontare', subtitle: 'Un montaggio, passo dopo passo.', background: '#182b3e', accent: '#55c9a5' }) }
  ],
  templates: [
    { title: 'Introduzione', description: 'Clip titolo modificabile in timeline', icon: '▶', run: () => createVideoStarter({ projectName: 'Introduzione', title: 'Il tuo progetto', subtitle: 'Presentalo in pochi secondi.', background: '#1e3347', accent: '#75d9b2' }) },
    { title: 'Annuncio', description: 'Un formato semplice per una novità', icon: '✦', run: () => createVideoStarter({ projectName: 'Annuncio', title: 'Una novità in arrivo', subtitle: 'Aggiungi media e dettagli.', background: '#34274a', accent: '#f0a36d' }) }
  ]
});
const savedVideoDraft = await draftStore.loadActive(null);
if (savedVideoDraft?.manifest?.format === 'studio-video-project') {
  const restored = await restoreProject(savedVideoDraft.manifest, savedVideoDraft.manifest.name || 'Bozza locale');
  if (restored) {
    state.documentId = savedVideoDraft.documentId || savedVideoDraft.manifest.documentId || id();
    videoLaunch.close();
    setStatus('Bozza video locale ripristinata');
  }
}
installDraftHistoryUI({
  store: draftStore,
  productLabel: 'Video',
  getDocumentId: () => state.documentId,
  getTitle: () => state.projectName,
  onRestore: async (snapshot) => (await restoreProject(snapshot.manifest, snapshot.manifest?.name || 'Versione precedente', { confirmReplace: false })) === true,
  setStatus
});
draftSyncUI = installDraftSyncUI({
  store: draftStore,
  product: 'video',
  getDocumentId: () => state.documentId,
  flushLocalSave: async () => { state.draftEnabled = true; return saveLocalDraft(); },
  onDocumentLoaded: async (loaded) => {
    const restored = await restoreProject(loaded.manifest, loaded.manifest?.name || 'Bozza online', { confirmReplace: false });
    if (restored) { state.documentId = loaded.documentId || loaded.manifest.documentId; videoLaunch.close(); }
  },
  onStatus: setStatus,
  beforeSelector: '#exportButton'
});
installTutorial('Studio Video', [
  'Importa video, immagini e audio con i pulsanti in alto o trascina i file nel progetto. Le immagini diventano clip statiche di cinque secondi.',
  'Trascina le clip nella timeline; aggiungi titoli e forme sovrapposte dal monitor. Le forme e i titoli sono riposizionabili nell’anteprima.',
  'Seleziona una clip per impostare volume, dissolvenze, transizione ed effetto. L’audio ha una traccia dedicata e volume modificabile.',
  'Salva il progetto per includere i media originali. Esporta in WebM o MP4; i codec disponibili dipendono dal dispositivo.'
]);
