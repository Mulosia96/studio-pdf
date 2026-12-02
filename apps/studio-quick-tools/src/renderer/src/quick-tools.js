import { qrSvg } from './qr.js'

const view = document.querySelector('#view')
const title = document.querySelector('#page-title')
const dialog = document.querySelector('#tutorial')
const toast = document.querySelector('#toast')
const titles = { start: 'Strumenti per ogni giorno', qr: 'QR e barcode', calc: 'Calcoli rapidi', dates: 'Giorni lavorativi', utm: 'Link UTM', password: 'Generatore password', color: 'Selettore colori', capture: 'Cattura schermo', diagram: 'Diagrammi e mappe mentali' }
const icons = { qr: '▦', calc: '％', dates: '◷', utm: '↗', password: '✳', color: '◉', capture: '▣', diagram: '⌘' }
let captureStream = null
let recorder = null
let recordedChunks = []
let activeTool = 'start'

function showToast(message) {
  toast.textContent = message
  toast.classList.add('show')
  clearTimeout(showToast.timer)
  showToast.timer = setTimeout(() => toast.classList.remove('show'), 2600)
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

function persist(key, value) {
  try { localStorage.setItem(`studio-quick-tools:${key}`, JSON.stringify(value)) } catch { /* storage can be disabled */ }
}

function read(key, fallback = '') {
  try { return JSON.parse(localStorage.getItem(`studio-quick-tools:${key}`)) ?? fallback } catch { return fallback }
}

function download(name, content, type = 'image/svg+xml;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}

function resultPanel(titleText, id = 'result-content', note = '') {
  return `<aside class="result-panel"><div><h2>${titleText}</h2><p class="result-note">Il risultato viene preparato sul tuo dispositivo.</p></div><div class="result-content" id="${id}">Il risultato apparirà qui</div>${note ? `<div class="result-note">${note}</div>` : ''}</aside>`
}

function toolShell(tool, panel, result, note = '') {
  return `<div class="tool-layout"><section class="panel">${panel}</section>${resultPanel(result, 'result-content', note)}</div>`
}

function toolCard(tool, heading, description) {
  return `<button class="tool-card" data-open="${tool}"><span class="card-icon">${icons[tool]}</span><h3>${heading}</h3><p>${description}</p></button>`
}

function renderStart() {
  view.innerHTML = `<section class="welcome"><span class="eyebrow">VELOCI, LOCALI, PRONTI</span><h2>Una cosa in meno da cercare.</h2><p>Apri uno strumento e ottieni un risultato pronto da copiare o scaricare. QR, calcoli, colori e file restano sul tuo dispositivo.</p></section><div class="section-heading"><h2>Strumenti</h2><span>8 utility per il lavoro quotidiano</span></div><div class="tool-grid">${toolCard('qr', 'QR e barcode', 'Crea codici QR e codici a barre Code 39 esportabili.')}${toolCard('calc', 'Calcoli rapidi', 'Percentuali, IVA e sconti in un solo pannello.')}${toolCard('dates', 'Giorni lavorativi', 'Conta i giorni feriali tra due date, con festività personalizzate.')}${toolCard('utm', 'Link UTM', 'Prepara URL di campagna con parametri ordinati.')}${toolCard('password', 'Generatore password', 'Crea password casuali con generazione crittografica locale.')}${toolCard('color', 'Selettore colori', 'Scegli un colore e converti HEX, RGB e HSL.')}${toolCard('capture', 'Cattura schermo', 'Acquisisci immagini o registra una finestra o uno schermo.')}${toolCard('diagram', 'Diagrammi', 'Trasforma un elenco strutturato in un diagramma SVG.')}</div><div class="help-card"><strong>Funzioni locali</strong><p>Nessun account o invio dei dati. La cattura richiede il permesso di condivisione del browser. La disponibilità della registrazione dipende dalla piattaforma.</p></div>`
}

const toolPanels = {
  qr: () => toolShell('qr', `<span class="eyebrow">CODICI</span><h2>Crea un codice</h2><p class="panel-intro">Genera un QR per testo o link, oppure un barcode Code 39 per codici alfanumerici.</p><div class="toolbar segmented"><button class="active" data-mode="qr">QR code</button><button data-mode="barcode">Barcode Code 39</button></div><div class="field-grid"><div class="field full"><label for="code-value">Testo o contenuto</label><textarea id="code-value" placeholder="https://esempio.it" maxlength="300">${esc(read('qr-value', 'https://studio-suite.it'))}</textarea><small>Il QR è limitato a circa 78 byte UTF-8. Il barcode accetta lettere maiuscole, numeri, spazio e -.$/+%.</small></div></div><div class="button-row"><button class="button primary" id="generate-code">Genera</button><button class="button" id="download-code">Scarica SVG</button></div>`, 'Anteprima', 'Puoi stampare l’SVG o inserirlo in un documento. Per un QR più grande o con più contenuto sarà necessario ampliare le versioni supportate.'),
  calc: () => toolShell('calc', `<span class="eyebrow">CALCOLATRICE</span><h2>Percentuale, IVA o sconto</h2><p class="panel-intro">Scegli l’operazione, inserisci l’importo e leggi subito il calcolo.</p><div class="toolbar segmented"><button class="active" data-calc="percent">Percentuale</button><button data-calc="vat">Aggiungi IVA</button><button data-calc="discount">Applica sconto</button></div><div class="field-grid"><div class="field"><label for="calc-amount">Importo (€)</label><input id="calc-amount" type="number" min="0" step="0.01" value="100"></div><div class="field"><label for="calc-rate" id="calc-rate-label">Percentuale (%)</label><input id="calc-rate" type="number" min="0" step="0.01" value="22"></div></div><div class="button-row"><button class="button primary" id="calculate">Calcola</button></div>`, 'Risultato', 'Importi mostrati con due decimali; i calcoli non sostituiscono la consulenza fiscale.'),
  dates: () => toolShell('dates', `<span class="eyebrow">CALENDARIO</span><h2>Quanti giorni lavorativi?</h2><p class="panel-intro">Conta dal primo all’ultimo giorno inclusi; sabato e domenica sono esclusi.</p><div class="field-grid"><div class="field"><label for="date-from">Dal</label><input id="date-from" type="date"></div><div class="field"><label for="date-to">Al</label><input id="date-to" type="date"></div><div class="field full"><label for="holidays">Festività da escludere (facoltative)</label><input id="holidays" placeholder="2026-12-25, 2026-12-26"><small>Inserisci date separate da virgola nel formato AAAA-MM-GG. Non carica automaticamente il calendario nazionale.</small></div></div><div class="button-row"><button class="button primary" id="count-days">Conta i giorni</button></div>`, 'Conteggio', 'È possibile inserire festività locali o aziendali. Gli estremi del periodo sono inclusi se cadono in un giorno feriale.'),
  utm: () => toolShell('utm', `<span class="eyebrow">LINK DI CAMPAGNA</span><h2>Costruisci un link UTM</h2><p class="panel-intro">Aggiungi i parametri standard mantenendo quelli già presenti nell’URL.</p><div class="field-grid"><div class="field full"><label for="utm-url">URL della pagina</label><input id="utm-url" type="url" placeholder="https://esempio.it/pagina"></div><div class="field"><label for="utm-source">Sorgente</label><input id="utm-source" placeholder="newsletter"></div><div class="field"><label for="utm-medium">Mezzo</label><input id="utm-medium" placeholder="email"></div><div class="field"><label for="utm-campaign">Campagna</label><input id="utm-campaign" placeholder="lancio-primavera"></div><div class="field"><label for="utm-term">Termine (facoltativo)</label><input id="utm-term" placeholder="parola chiave"></div><div class="field full"><label for="utm-content">Contenuto (facoltativo)</label><input id="utm-content" placeholder="banner-a"></div></div><div class="button-row"><button class="button primary" id="build-utm">Crea link</button><button class="button" id="copy-utm">Copia</button></div>`, 'URL pronto', 'I valori vengono codificati per URL. I campi vuoti non vengono aggiunti.'),
  password: () => toolShell('password', `<span class="eyebrow">SICUREZZA</span><h2>Genera una password casuale</h2><p class="panel-intro">La casualità è generata con l’API crittografica del browser e non viene trasmessa.</p><div class="field-grid"><div class="field"><label for="password-length">Lunghezza (8–128)</label><input id="password-length" type="number" min="8" max="128" value="20"></div><div class="field"><label for="password-count">Quante password (1–10)</label><input id="password-count" type="number" min="1" max="10" value="1"></div><label class="field"><span><input id="pw-upper" type="checkbox" checked> Maiuscole</span></label><label class="field"><span><input id="pw-lower" type="checkbox" checked> Minuscole</span></label><label class="field"><span><input id="pw-number" type="checkbox" checked> Numeri</span></label><label class="field"><span><input id="pw-symbol" type="checkbox"> Simboli</span></label></div><div class="button-row"><button class="button primary" id="generate-password">Genera password</button><button class="button" id="copy-password">Copia la prima</button></div>`, 'Password', 'Conserva la password in un gestore dedicato. La generazione non verifica la sicurezza dei siti in cui la userai.'),
  color: () => toolShell('color', `<span class="eyebrow">COLORE</span><h2>Selettore e convertitore</h2><p class="panel-intro">Scegli un colore oppure scrivi un codice HEX per ottenere le altre rappresentazioni.</p><div class="field-grid"><div class="field"><label for="color-picker">Seleziona</label><input id="color-picker" type="color" value="#5e63d7"></div><div class="field"><label for="color-hex">Codice HEX</label><input id="color-hex" value="#5e63d7" maxlength="7"></div></div><div class="button-row"><button class="button primary" id="convert-color">Converti</button><button class="button" id="copy-hex">Copia HEX</button></div>`, 'Anteprima colore', 'La conversione HSL usa la rappresentazione standard CSS. Il valore alfa non è incluso.'),
  capture: () => toolShell('capture', `<span class="eyebrow">ACQUISIZIONE</span><h2>Screenshot o registrazione</h2><p class="panel-intro">Scegli una finestra, una scheda o uno schermo e concedi il permesso richiesto.</p><div class="notice">Apri Quick Tools in un browser sicuro (HTTPS o localhost). La condivisione di schermo non è disponibile in tutte le versioni e distribuzioni desktop.</div><div class="button-row"><button class="button primary" id="start-capture">Condividi schermo</button><button class="button" id="take-shot" disabled>Salva screenshot</button></div><div class="button-row"><button class="button" id="start-record" disabled>Avvia registrazione</button><button class="button" id="stop-record" disabled>Ferma e scarica</button></div><video id="capture-preview" class="video-preview hidden" autoplay muted playsinline></video>`, 'Acquisizione', 'Audio di sistema o microfono può non essere acquisito: dipende dalle impostazioni di condivisione e dal browser.'),
  diagram: () => toolShell('diagram', `<span class="eyebrow">DIAGRAMMI</span><h2>Da elenco a diagramma</h2><p class="panel-intro">Scrivi una voce per riga. Indenta le sotto-voci con due spazi o un trattino.</p><div class="field-grid"><div class="field full"><label for="diagram-text">Contenuto gerarchico</label><textarea id="diagram-text" placeholder="Progetto\n  Ricerca\n    Interviste\n    Analisi\n  Lancio\n    Sito\n    Comunicazione">${esc(read('diagram', 'Piano di lancio\n  Preparazione\n    Definire obiettivo\n    Creare contenuti\n  Pubblicazione\n    Newsletter\n    Social media'))}</textarea><small>Fino a 60 nodi. Il risultato è un diagramma SVG semplice, adatto a essere aperto o inserito in documenti.</small></div></div><div class="button-row"><button class="button primary" id="build-diagram">Genera diagramma</button><button class="button" id="download-diagram">Scarica SVG</button></div>`, 'Anteprima', 'Il diagramma viene creato localmente. Puoi poi modificare il testo e generarlo di nuovo.')
}

function selectTool(tool) {
  activeTool = tool
  title.textContent = titles[tool] ?? titles.start
  document.querySelectorAll('[data-tool]').forEach((button) => button.classList.toggle('active', button.dataset.tool === tool))
  if (tool !== 'capture') stopCapture()
  if (tool === 'start') renderStart()
  else {
    view.innerHTML = toolPanels[tool]()
    bindTool(tool)
  }
  window.location.hash = tool === 'start' ? 'home' : tool
}

function setResult(markup) {
  const element = document.querySelector('#result-content')
  if (!element) return
  element.classList.add('has-content')
  element.innerHTML = markup
}

function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function code39Svg(text) {
  const patterns = {
    '0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn','4':'nnnwwnnnw','5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn','9':'nnwwnnwnn',
    'A':'wnnnnwnnw','B':'nnwnnwnnw','C':'wnwnnwnnn','D':'nnnnwwnnw','E':'wnnnwwnnn','F':'nnwnwwnnn','G':'nnnnnwwnw','H':'wnnnnwwnn','I':'nnwnnwwnn','J':'nnnnwwwnn',
    'K':'wnnnnnnww','L':'nnwnnnnww','M':'wnwnnnnwn','N':'nnnnwnnww','O':'wnnnwnnwn','P':'nnwnwnnwn','Q':'nnnnnnwww','R':'wnnnnnwwn','S':'nnwnnnwwn','T':'nnnnwnwwn',
    'U':'wwnnnnnnw','V':'nwwnnnnnw','W':'wwwnnnnnn','X':'nwnnwnnnw','Y':'wwnnwnnnn','Z':'nwwnwnnnn','-':'nwnnnnwnw','.':'wwnnnnwnn',' ':'nwwnnnwnn','$':'nwnwnwnnn','/':'nwnwnnnwn','+':'nwnnnwnwn','%':'nnnwnwnwn','*':'nwnnwnwnn'
  }
  const value = `*${text.toUpperCase()}*`
  if ([...value].some((char) => !patterns[char])) throw new Error('Il barcode Code 39 accetta A–Z, 0–9, spazio e -.$/+%.')
  const narrow = 2
  let x = 10
  const bars = []
  for (const char of value) {
    const pattern = patterns[char]
    for (let i = 0; i < pattern.length; i++) {
      const width = pattern[i] === 'w' ? narrow * 3 : narrow
      if (i % 2 === 0) bars.push(`<rect x="${x}" y="8" width="${width}" height="72"/>`)
      x += width
    }
    x += narrow
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + 8} 104" width="${x + 8}" height="104"><rect width="100%" height="100%" fill="white"/><g fill="#111">${bars.join('')}</g><text x="50%" y="98" text-anchor="middle" font-family="Arial,sans-serif" font-size="12">${esc(text.toUpperCase())}</text></svg>`
}

function generateCode(mode = 'qr') {
  const text = document.querySelector('#code-value').value.trim()
  if (!text) throw new Error('Inserisci un contenuto da codificare.')
  persist('qr-value', text)
  const svg = mode === 'qr' ? qrSvg(text) : code39Svg(text)
  setResult(`<div class="result-output">${svg}</div>`)
  document.querySelector('#download-code').onclick = () => download(mode === 'qr' ? 'codice-qr.svg' : 'barcode-code39.svg', svg)
}

function numberValue(id) {
  const value = Number(document.querySelector(id).value)
  if (!Number.isFinite(value)) throw new Error('Inserisci un numero valido.')
  return value
}

function formatCurrency(value) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value)
}

function calculate() {
  const amount = numberValue('#calc-amount')
  const rate = numberValue('#calc-rate')
  const mode = document.querySelector('[data-calc].active')?.dataset.calc ?? 'percent'
  if (amount < 0 || rate < 0) throw new Error('Importo e aliquota non possono essere negativi.')
  let heading; let value; let extra
  if (mode === 'percent') { heading = `${rate}% di ${formatCurrency(amount)}`; value = amount * rate / 100; extra = 'Valore percentuale' }
  if (mode === 'vat') { heading = `Totale con IVA al ${rate}%`; value = amount * (1 + rate / 100); extra = `IVA: ${formatCurrency(amount * rate / 100)} · imponibile: ${formatCurrency(amount)}` }
  if (mode === 'discount') { heading = `Totale con sconto del ${rate}%`; value = amount * Math.max(0, 1 - rate / 100); extra = `Risparmio: ${formatCurrency(amount - value)} · prezzo iniziale: ${formatCurrency(amount)}` }
  setResult(`<div class="inline-result"><span>${heading}</span><strong>${formatCurrency(value)}</strong><span>${extra}</span></div>`)
}

function countWorkDays() {
  const start = document.querySelector('#date-from').value
  const end = document.querySelector('#date-to').value
  if (!start || !end) throw new Error('Scegli entrambe le date.')
  const from = new Date(`${start}T12:00:00`)
  const to = new Date(`${end}T12:00:00`)
  if (from > to) throw new Error('La data iniziale deve precedere quella finale.')
  const holidays = new Set(document.querySelector('#holidays').value.split(',').map((item) => item.trim()).filter(Boolean))
  for (const holiday of holidays) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holiday)) throw new Error(`Data festività non valida: ${holiday}`)
    const date = new Date(`${holiday}T12:00:00`)
    const canonical = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
    if (Number.isNaN(date.valueOf()) || canonical !== holiday) throw new Error(`Data festività non valida: ${holiday}`)
  }
  let days = 0
  const current = new Date(from)
  while (current <= to) {
    const iso = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`
    const weekday = current.getDay()
    if (weekday !== 0 && weekday !== 6 && !holidays.has(iso)) days++
    current.setDate(current.getDate() + 1)
  }
  setResult(`<div class="inline-result"><span>Giorni lavorativi nel periodo selezionato</span><strong>${days}</strong><span>${holidays.size} festività personalizzate escluse</span></div>`)
}

function buildUtm() {
  const rawUrl = document.querySelector('#utm-url').value.trim()
  let url
  try { url = new URL(rawUrl) } catch { throw new Error('Inserisci un URL completo, per esempio https://esempio.it.') }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Usa un URL HTTP o HTTPS.')
  for (const [field, parameter] of [['utm-source', 'utm_source'], ['utm-medium', 'utm_medium'], ['utm-campaign', 'utm_campaign'], ['utm-term', 'utm_term'], ['utm-content', 'utm_content']]) {
    const value = document.querySelector(`#${field}`).value.trim()
    if (value) url.searchParams.set(parameter, value)
    else if (['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].includes(parameter)) url.searchParams.delete(parameter)
  }
  const value = url.toString()
  persist('utm', Object.fromEntries(['utm-url', 'utm-source', 'utm-medium', 'utm-campaign', 'utm-term', 'utm-content'].map((id) => [id, document.querySelector(`#${id}`).value])))
  setResult(`<div class="inline-result"><span>Link di campagna</span><a href="${esc(value)}" target="_blank" rel="noopener noreferrer" style="overflow-wrap:anywhere;color:#565bc9">${esc(value)}</a></div>`)
  return value
}

function randomBelow(max) {
  const limit = Math.floor(256 / max) * max
  const values = new Uint8Array(1)
  let value
  do { crypto.getRandomValues(values); value = values[0] } while (value >= limit)
  return value % max
}

function makePassword(length, groups) {
  const chars = groups.flatMap((group) => [...group])
  if (!chars.length) throw new Error('Seleziona almeno un tipo di carattere.')
  if (length < groups.length) throw new Error('La lunghezza è troppo breve per includere tutti i tipi selezionati.')
  const password = groups.map((group) => [...group][randomBelow([...group].length)])
  while (password.length < length) password.push(chars[randomBelow(chars.length)])
  for (let i = password.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1)
    ;[password[i], password[j]] = [password[j], password[i]]
  }
  return password.join('')
}

function generatePasswords() {
  const length = Math.floor(numberValue('#password-length'))
  const count = Math.floor(numberValue('#password-count'))
  if (length < 8 || length > 128 || count < 1 || count > 10) throw new Error('Lunghezza e numero di password fuori dai limiti indicati.')
  const groups = [['#pw-upper', 'ABCDEFGHJKLMNPQRSTUVWXYZ'], ['#pw-lower', 'abcdefghijkmnopqrstuvwxyz'], ['#pw-number', '23456789'], ['#pw-symbol', '!@#$%&*+-=?_']].filter(([id]) => document.querySelector(id).checked).map(([, chars]) => chars)
  const passwords = Array.from({ length: count }, () => makePassword(length, groups))
  setResult(`<div class="inline-result">${passwords.map((password) => `<code>${esc(password)}</code>`).join('')}</div>`)
  document.querySelector('#copy-password').onclick = async () => { await navigator.clipboard.writeText(passwords[0]); showToast('Password copiata negli appunti.') }
}

function colorInfo(hex) {
  const match = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(hex.trim())
  if (!match) throw new Error('Scrivi un codice HEX valido, per esempio #5E63D7.')
  let value = match[1]
  if (value.length === 3) value = [...value].map((part) => part + part).join('')
  const rgb = value.match(/.{2}/g).map((part) => Number.parseInt(part, 16))
  const [r, g, b] = rgb.map((part) => part / 255)
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const delta = max - min
  let h = 0
  if (delta) h = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  h = Math.round((h * 60 + 360) % 360)
  const l = (max + min) / 2
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1))
  return { hex: `#${value.toUpperCase()}`, rgb, hsl: [h, Math.round(s * 100), Math.round(l * 100)] }
}

function convertColor(value = document.querySelector('#color-hex').value) {
  const { hex, rgb, hsl } = colorInfo(value)
  document.querySelector('#color-hex').value = hex
  document.querySelector('#color-picker').value = hex
  setResult(`<div class="inline-result"><div class="color-preview" style="background:${hex}"></div><div class="color-values"><div><b>HEX</b><span>${hex}</span></div><div><b>RGB</b><span>${rgb.join(', ')}</span></div><div><b>HSL</b><span>${hsl.join(', ')}</span></div></div></div>`)
}

async function startCapture() {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('La cattura schermo non è supportata qui. Prova il prodotto nel browser desktop aggiornato.')
  stopCapture()
  captureStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
  const video = document.querySelector('#capture-preview')
  video.srcObject = captureStream
  video.classList.remove('hidden')
  document.querySelector('#take-shot').disabled = false
  document.querySelector('#start-record').disabled = !window.MediaRecorder
  captureStream.getVideoTracks()[0]?.addEventListener('ended', stopCapture, { once: true })
  showToast('Condivisione attiva. Usa il pulsante per salvare un’immagine o registrare.')
}

async function takeShot() {
  const video = document.querySelector('#capture-preview')
  if (!video.videoWidth) throw new Error('Attendi che l’anteprima sia pronta.')
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  canvas.getContext('2d').drawImage(video, 0, 0)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Non è stato possibile creare lo screenshot.')
  download('screenshot.png', blob, 'image/png')
}

function startRecording() {
  if (!captureStream) throw new Error('Condividi prima una finestra o uno schermo.')
  const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type))
  const activeRecorder = mimeType ? new MediaRecorder(captureStream, { mimeType }) : new MediaRecorder(captureStream)
  recorder = activeRecorder
  recordedChunks = []
  activeRecorder.ondataavailable = (event) => { if (event.data.size) recordedChunks.push(event.data) }
  activeRecorder.onstop = () => {
    const type = activeRecorder.mimeType || 'video/webm'
    if (recordedChunks.length) download('registrazione-schermo.webm', new Blob(recordedChunks, { type }), type)
    document.querySelector('#start-record').disabled = false
    document.querySelector('#stop-record').disabled = true
  }
  activeRecorder.start(500)
  document.querySelector('#start-record').disabled = true
  document.querySelector('#stop-record').disabled = false
  showToast('Registrazione avviata.')
}

function stopCapture() {
  if (recorder?.state === 'recording') recorder.stop()
  recorder = null
  if (captureStream) captureStream.getTracks().forEach((track) => track.stop())
  captureStream = null
  const video = document.querySelector('#capture-preview')
  if (video) { video.srcObject = null; video.classList.add('hidden') }
  const shot = document.querySelector('#take-shot')
  const start = document.querySelector('#start-record')
  const stop = document.querySelector('#stop-record')
  if (shot) shot.disabled = true
  if (start) start.disabled = true
  if (stop) stop.disabled = true
}

function buildDiagram() {
  const raw = document.querySelector('#diagram-text').value
  const lines = raw.split(/\r?\n/).map((text) => {
    const clean = text.replace(/^\s*(?:[-*•]\s*)?/, '').trim()
    const indent = (text.match(/^\s*/)?.[0] ?? '').replace(/\t/g, '  ').length
    return clean ? { text: clean, level: Math.floor(indent / 2) } : null
  }).filter(Boolean)
  if (!lines.length) throw new Error('Aggiungi almeno una voce al diagramma.')
  if (lines.length > 60) throw new Error('Il diagramma accetta fino a 60 voci per rimanere leggibile.')
  const nodes = []
  for (const line of lines) {
    while (nodes.length && nodes.at(-1).level >= line.level) nodes.pop()
    const node = { ...line, children: [], parent: nodes.at(-1) ?? null }
    if (node.parent) node.parent.children.push(node)
    nodes.push(node)
    if (nodes.length === 1 || !nodes[0].parent) {
      // The first row is the root; normalize indentation below it.
    }
  }
  const root = nodes[0]
  const leaves = []
  const measure = (node) => {
    node.leafStart = leaves.length
    if (!node.children.length) leaves.push(node)
    else node.children.forEach(measure)
    node.leafEnd = leaves.length - 1
  }
  measure(root)
  const depth = Math.max(...lines.map((item) => item.level))
  const width = Math.max(600, leaves.length * 190 + 80)
  const height = Math.max(260, (depth + 1) * 108 + 48)
  const pos = new Map()
  const place = (node) => {
    const centerLeaf = (node.leafStart + node.leafEnd) / 2
    const x = 40 + centerLeaf * 190 + 85
    const y = 30 + node.level * 108
    pos.set(node, { x, y })
    node.children.forEach(place)
  }
  place(root)
  const links = []
  const boxes = []
  const draw = (node) => {
    const point = pos.get(node)
    for (const child of node.children) {
      const target = pos.get(child)
      links.push(`<path d="M${point.x},${point.y + 32} V${point.y + 58} H${target.x} V${target.y - 2}" fill="none" stroke="#b8bdcf" stroke-width="2"/>`)
      draw(child)
    }
    const fill = node.level === 0 ? '#5e63d7' : '#f5f6fb'
    const color = node.level === 0 ? '#fff' : '#273149'
    boxes.push(`<g><rect x="${point.x - 78}" y="${point.y}" width="156" height="42" rx="10" fill="${fill}" stroke="${node.level ? '#dfe2eb' : '#5e63d7'}"/><text x="${point.x}" y="${point.y + 25}" text-anchor="middle" font-family="Arial,sans-serif" font-size="12" font-weight="600" fill="${color}">${esc(node.text.slice(0, 24))}</text></g>`)
  }
  draw(root)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="100%" height="100%" rx="16" fill="#fff"/>${links.join('')}${boxes.join('')}</svg>`
  persist('diagram', raw)
  setResult(`<div class="result-output">${svg}</div>`)
  document.querySelector('#download-diagram').onclick = () => download('diagramma.svg', svg)
}

function bindTool(tool) {
  if (tool === 'qr') {
    let mode = 'qr'
    document.querySelectorAll('[data-mode]').forEach((button) => button.addEventListener('click', () => {
      mode = button.dataset.mode
      document.querySelectorAll('[data-mode]').forEach((item) => item.classList.toggle('active', item === button))
    }))
    document.querySelector('#generate-code').addEventListener('click', () => safely(() => generateCode(mode)))
    document.querySelector('#download-code').addEventListener('click', () => safely(() => generateCode(mode)))
    safely(() => generateCode(mode))
  }
  if (tool === 'calc') {
    document.querySelectorAll('[data-calc]').forEach((button) => button.addEventListener('click', () => {
      document.querySelectorAll('[data-calc]').forEach((item) => item.classList.toggle('active', item === button))
      document.querySelector('#calc-rate-label').textContent = button.dataset.calc === 'vat' ? 'Aliquota IVA (%)' : button.dataset.calc === 'discount' ? 'Sconto (%)' : 'Percentuale (%)'
      safely(calculate)
    }))
    document.querySelector('#calculate').addEventListener('click', () => safely(calculate))
    safely(calculate)
  }
  if (tool === 'dates') {
    const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    document.querySelector('#date-from').value = iso; document.querySelector('#date-to').value = iso
    document.querySelector('#count-days').addEventListener('click', () => safely(countWorkDays))
  }
  if (tool === 'utm') {
    const saved = read('utm', {})
    for (const [id, value] of Object.entries(saved)) { const input = document.getElementById(id); if (input) input.value = value }
    document.querySelector('#build-utm').addEventListener('click', () => safely(buildUtm))
    document.querySelector('#copy-utm').addEventListener('click', () => safely(async () => { const url = buildUtm(); await navigator.clipboard.writeText(url); showToast('Link copiato negli appunti.') }))
  }
  if (tool === 'password') {
    document.querySelector('#generate-password').addEventListener('click', () => safely(generatePasswords))
    document.querySelector('#copy-password').addEventListener('click', () => safely(async () => { const code = document.querySelector('#result-content code'); if (!code) throw new Error('Genera prima una password.'); await navigator.clipboard.writeText(code.textContent); showToast('Password copiata negli appunti.') }))
  }
  if (tool === 'color') {
    document.querySelector('#convert-color').addEventListener('click', () => safely(() => convertColor()))
    document.querySelector('#color-picker').addEventListener('input', (event) => safely(() => convertColor(event.target.value)))
    document.querySelector('#color-hex').addEventListener('input', (event) => { if (/^#?(?:[\da-f]{3}|[\da-f]{6})$/i.test(event.target.value)) safely(() => convertColor(event.target.value)) })
    document.querySelector('#copy-hex').addEventListener('click', () => safely(async () => { const { hex } = colorInfo(document.querySelector('#color-hex').value); await navigator.clipboard.writeText(hex); showToast('Codice HEX copiato.') }))
    safely(() => convertColor())
  }
  if (tool === 'capture') {
    document.querySelector('#start-capture').addEventListener('click', () => safely(startCapture))
    document.querySelector('#take-shot').addEventListener('click', () => safely(takeShot))
    document.querySelector('#start-record').addEventListener('click', () => safely(startRecording))
    document.querySelector('#stop-record').addEventListener('click', stopCapture)
    if (!navigator.mediaDevices?.getDisplayMedia) document.querySelector('#start-capture').disabled = true
  }
  if (tool === 'diagram') {
    document.querySelector('#build-diagram').addEventListener('click', () => safely(buildDiagram))
    document.querySelector('#download-diagram').addEventListener('click', () => safely(buildDiagram))
    safely(buildDiagram)
  }
}

function safely(callback) {
  try {
    const result = callback()
    if (result && typeof result.then === 'function') return result.catch((error) => { showToast(error.message || 'Non è stato possibile completare l’operazione.'); return undefined })
    return result
  } catch (error) { showToast(error.message || 'Non è stato possibile completare l’operazione.'); return undefined }
}

document.querySelectorAll('[data-tool]').forEach((button) => button.addEventListener('click', () => selectTool(button.dataset.tool)))
view.addEventListener('click', (event) => {
  const button = event.target.closest('[data-open]')
  if (button) selectTool(button.dataset.open)
})
document.querySelector('#tutorial-open').addEventListener('click', () => dialog.showModal())
document.querySelector('#tutorial-top').addEventListener('click', () => dialog.showModal())
selectTool(location.hash.slice(1) in titles ? location.hash.slice(1) : activeTool)
if ('serviceWorker' in navigator && ((location.protocol === 'https:') || (location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname)))) {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}
