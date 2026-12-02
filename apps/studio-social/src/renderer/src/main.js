import './style.css'
import '../../../../../packages/studio-core/src/draft-sync-ui.css'
import '../../../../../packages/studio-core/src/studio-ui.css'
import { installLaunchScreen } from '../../../../../packages/studio-core/src/launch-screen.js'
import { createLocalDraftStore } from '../../../../../packages/studio-core/src/local-draft-store.js'
import { installDraftHistoryUI } from '../../../../../packages/studio-core/src/draft-history-ui.js'
import { installDraftSyncUI } from '../../../../../packages/studio-core/src/draft-sync-ui.js'
import { installProofreading } from '../../../../../packages/studio-core/src/proofreading.js'
import { escapeCsvCell, escapeIcsText, parseCsv } from './social-data.js'
import { installTutorial } from '../../../../../packages/studio-core/src/tutorial.js'

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
installProofreading()
const CHANNELS = [
  { id: 'instagram', name: 'Instagram', short: 'IG', limit: 2200, best: '18:30', url: 'https://www.instagram.com/' },
  { id: 'facebook', name: 'Facebook', short: 'f', limit: 63206, best: '13:00', url: 'https://www.facebook.com/' },
  { id: 'linkedin', name: 'LinkedIn', short: 'in', limit: 3000, best: '09:00', url: 'https://www.linkedin.com/' },
  { id: 'x', name: 'X', short: 'X', limit: 280, best: '12:00', url: 'https://x.com/' },
  { id: 'tiktok', name: 'TikTok', short: '♪', limit: 2200, best: '19:00', url: 'https://www.tiktok.com/' },
  { id: 'youtube', name: 'YouTube', short: '▶', limit: 5000, best: '17:00', url: 'https://www.youtube.com/' },
  { id: 'pinterest', name: 'Pinterest', short: 'P', limit: 500, best: '20:00', url: 'https://www.pinterest.com/' }
]
const CHANNEL_BY_ID = Object.fromEntries(CHANNELS.map((channel) => [channel.id, channel]))
const STATUSES = {
  draft: ['Bozza', ''], review: ['In revisione', 'review'], approved: ['Approvato', 'approved'],
  scheduled: ['Pianificato', 'scheduled'], published: ['Pubblicato', 'published'], changes: ['Da rivedere', 'changes']
}
const OBJECTIVES = {
  awareness: 'far conoscere il progetto', engagement: 'dare spazio alla conversazione', traffic: 'portare persone a scoprire di più',
  leads: 'aiutare le persone a fare il prossimo passo', sales: 'presentare il valore dell’offerta', community: 'ascoltare e coinvolgere la community'
}
const TONES = {
  friendly: ['amichevole', 'Parliamone:'], professional: ['professionale', 'Una novità per chi cerca'],
  inspiring: ['ispirazionale', 'Le idee migliori iniziano da una domanda:'], playful: ['leggero', 'Piccolo spoiler:'], direct: ['diretto', 'Ecco cosa c’è da sapere:']
}
const storageKey = 'studio-social:workspace:v1'
const draftStore = createLocalDraftStore({ product: 'social', legacyKey: storageKey })
const titleByView = { dashboard: 'Panoramica', calendar: 'Calendario', content: 'Contenuti', campaigns: 'Campagne', library: 'Libreria media', analytics: 'Risultati', accounts: 'Profili social', settings: 'Impostazioni' }
let state
let currentView = 'dashboard'
let currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
let contentStatus = 'all'
let contentQuery = ''
let toastTimer
let saveTimer
let draftSyncUI = null
let socialLaunch = null

const esc = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
const uuid = () => crypto.randomUUID()
const todayISO = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const dateInputValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
const formatDate = (value, options = { day: 'numeric', month: 'short' }) => value ? new Intl.DateTimeFormat('it-IT', options).format(new Date(value)) : 'Data da definire'
const formatDateTime = (value) => value ? new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : 'Senza data'
const allPosts = () => Array.isArray(state?.posts) ? state.posts : []
const getPost = (id) => allPosts().find((post) => post.id === id)
const getCampaign = (id) => state.campaigns.find((campaign) => campaign.id === id)
const channelNames = (ids = []) => ids.map((id) => CHANNEL_BY_ID[id]?.name || id).join(', ')
const channelDot = (id) => { const channel = CHANNEL_BY_ID[id]; return channel ? `<span class="channel-dot ${id}" title="${esc(channel.name)}">${esc(channel.short)}</span>` : '' }
const statusBadge = (status) => { const item = STATUSES[status] || STATUSES.draft; return `<span class="status-pill ${item[1]}">${item[0]}</span>` }

function demoState() {
  const now = new Date()
  const future = new Date(now.getTime() + 2 * 86400000)
  future.setHours(18, 30, 0, 0)
  const past = new Date(now.getTime() - 7 * 86400000)
  past.setHours(12, 0, 0, 0)
  return {
    documentId: uuid(), workspaceName: 'Il mio spazio', brandVoice: '', posts: [
      { id: uuid(), title: 'Esempio · Dietro le quinte', caption: 'Un’idea prende forma un dettaglio alla volta. Oggi vi portiamo dietro le quinte del nostro lavoro. Quale passaggio vi incuriosisce di più?', channels: ['instagram', 'linkedin'], status: 'scheduled', scheduledAt: future.toISOString(), objective: 'engagement', tone: 'friendly', cta: 'Raccontacelo nei commenti', audience: 'Community e clienti', campaignId: '', assetId: '', createdAt: now.toISOString(), demo: true, metrics: { reach: 0, impressions: 0, likes: 0, comments: 0, saves: 0, clicks: 0, note: '' } },
      { id: uuid(), title: 'Esempio · Il nostro metodo', caption: 'Le cose fatte bene partono dall’ascolto. Ecco tre principi che guidano ogni progetto: chiarezza, cura e attenzione alle persone.', channels: ['linkedin'], status: 'draft', scheduledAt: '', objective: 'awareness', tone: 'professional', cta: 'Condividi il tuo punto di vista', audience: 'Professionisti', campaignId: '', assetId: '', createdAt: now.toISOString(), demo: true, metrics: { reach: 0, impressions: 0, likes: 0, comments: 0, saves: 0, clicks: 0, note: '' } },
      { id: uuid(), title: 'Esempio · Una domanda alla community', caption: 'Qual è la piccola abitudine che ha migliorato la tua giornata di lavoro? Leggiamo le vostre idee 👇', channels: ['facebook', 'instagram'], status: 'published', scheduledAt: past.toISOString(), objective: 'community', tone: 'friendly', cta: '', audience: 'Community', campaignId: '', assetId: '', createdAt: past.toISOString(), demo: true, metrics: { reach: 1860, impressions: 2420, likes: 132, comments: 28, saves: 17, clicks: 12, note: 'Esempio di metriche inserite manualmente.' } }
    ],
    campaigns: [{ id: uuid(), name: 'Esempio · Presenza di brand', objective: 'Notorietà', budget: 0, start: todayISO(), end: '', description: 'Campagna dimostrativa: modifica o elimina questo esempio.', createdAt: now.toISOString(), demo: true }],
    assets: [],
    profiles: Object.fromEntries(CHANNELS.map((channel) => [channel.id, { handle: '', active: true }])),
    preferences: { weekStartsMonday: true }
  }
}

function emptySocialState(workspaceName = '') {
  return {
    documentId: uuid(), workspaceName, brandVoice: '', posts: [], campaigns: [], assets: [],
    profiles: Object.fromEntries(CHANNELS.map((channel) => [channel.id, { handle: '', active: true }])),
    preferences: { weekStartsMonday: true }
  }
}

function startSocialWorkspace(kind, name) {
  if (!name?.trim()) return false
  if (kind === 'demo') state = demoState()
  else state = emptySocialState(name.trim())
  state.workspaceName = name.trim()
  if (kind === 'calendar-template') {
    const now = new Date()
    const campaignId = uuid()
    state.campaigns.push({ id: campaignId, name: 'Piano editoriale · prima settimana', objective: 'Notorietà', budget: 0, start: todayISO(), end: '', description: 'Modello da adattare al tuo brand.', createdAt: now.toISOString() })
    const outlines = [
      ['Una presentazione', 'Racconta chi sei, cosa fai e a chi ti rivolgi.'],
      ['Un consiglio utile', 'Condividi un passaggio concreto che il tuo pubblico può provare.'],
      ['Una domanda', 'Invita le persone a raccontare la loro esperienza.']
    ]
    state.posts = outlines.map(([title, caption], index) => {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + index + 1, 10, 0)
      return { id: uuid(), title, caption, channels: ['instagram', 'linkedin'], status: 'draft', scheduledAt: date.toISOString(), objective: index === 2 ? 'community' : 'awareness', tone: 'friendly', cta: '', audience: '', campaignId, assetId: '', createdAt: now.toISOString(), demo: false, metrics: { reach: 0, impressions: 0, likes: 0, comments: 0, saves: 0, clicks: 0, note: '' } }
    })
  }
  saveSoon()
  renderView()
  return true
}

async function saveDraftNow() {
  try {
    const saved = await draftStore.save(state, { title: state.workspaceName || 'Pianificazione social' })
    const stateLabel = $('#saveState')
    if (stateLabel) stateLabel.textContent = `Salvato localmente · ${new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date(saved.savedAt))}`
    draftSyncUI?.notifyLocalSave(saved)
    return saved
  } catch (error) {
    notify(error.message || 'Salvataggio locale non riuscito.')
    return null
  }
}

function saveSoon() {
  clearTimeout(saveTimer)
  $('#workspaceName').textContent = state.workspaceName || 'Il mio spazio'
  saveTimer = setTimeout(() => { void saveDraftNow() }, 250)
}

function notify(message) {
  const toast = $('#toast')
  toast.textContent = message
  toast.classList.add('visible')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600)
}

async function copyText(value) {
  try { await navigator.clipboard.writeText(value); notify('Testo copiato negli appunti.') }
  catch {
    const textarea=document.createElement('textarea');textarea.value=value;textarea.style.position='fixed';textarea.style.opacity='0';document.body.append(textarea);textarea.select()
    const copied=document.execCommand('copy');textarea.remove();notify(copied?'Testo copiato negli appunti.':'Seleziona il testo e copialo manualmente.')
  }
}

function updateNavCounts() {
  $('#scheduledCount').textContent = String(allPosts().filter((post) => post.status === 'scheduled').length)
  $('#draftCount').textContent = String(allPosts().filter((post) => ['draft', 'review', 'changes'].includes(post.status)).length)
}

function heading(title, subtitle, actions = '') {
  return `<div class="view-heading"><div><h1>${title}</h1><p>${subtitle}</p></div><div class="heading-actions">${actions}</div></div>`
}

function renderStat(label, value, note, icon) {
  return `<article class="stat-card"><div class="stat-head"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot">${note}</div></article>`
}

function renderPostRow(post) {
  const date = post.scheduledAt ? new Date(post.scheduledAt) : null
  const status = STATUSES[post.status]?.[0] || 'Bozza'
  return `<article class="post-row"><div class="post-date-badge"><strong>${date ? String(date.getDate()).padStart(2, '0') : '—'}</strong><small>${date ? new Intl.DateTimeFormat('it-IT', { month: 'short' }).format(date).replace('.', '') : 'data'}</small></div><div class="platform-pills">${(post.channels || []).slice(0, 2).map(channelDot).join('')}</div><div class="post-row-copy"><strong>${esc(post.title || 'Contenuto senza titolo')}</strong><small>${esc(status)} · ${esc(post.scheduledAt ? formatDateTime(post.scheduledAt) : channelNames(post.channels))}</small></div><div class="post-row-actions"><button class="icon-action" data-action="edit" data-id="${esc(post.id)}" title="Modifica">✎</button></div></article>`
}

function renderDashboard() {
  const posts = allPosts()
  const scheduled = posts.filter((post) => post.status === 'scheduled').sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)))
  const drafts = posts.filter((post) => post.status === 'draft').length
  const published = posts.filter((post) => post.status === 'published')
  const reach = published.reduce((total, post) => total + Number(post.metrics?.reach || 0), 0)
  const demo = posts.some((post) => post.demo) || state.campaigns.some((campaign) => campaign.demo)
  const channels = CHANNELS.filter((channel) => state.profiles?.[channel.id]?.active !== false)
  const week = new Date(); week.setDate(week.getDate() + 7)
  const weekScheduled = scheduled.filter((post) => post.scheduledAt && new Date(post.scheduledAt) <= week).length
  return `${heading(`Ciao, ${esc((state.workspaceName || 'Il tuo spazio').split(' ')[0])} 👋`, 'La tua attività social, organizzata in un unico posto.', '<button class="button primary" data-action="new-post">＋ Crea un contenuto</button>')}
    ${demo ? '<div class="demo-banner"><span>✦</span><div><strong>Stai esplorando con contenuti di esempio</strong><small>Puoi modificarli o eliminarli. I tuoi contenuti restano salvati in locale.</small></div><button data-action="clear-demo">Rimuovi esempi</button></div>' : ''}
    <div class="stats-grid">${renderStat('Contenuti da completare', drafts, 'bozze nel tuo flusso', '▤')}${renderStat('In calendario', scheduled.length, `${weekScheduled} nei prossimi 7 giorni`, '▦')}${renderStat('Post pubblicati', published.length, 'risultati registrati', '↗')}${renderStat('Copertura registrata', reach.toLocaleString('it-IT'), 'dato inserito manualmente', '◉')}</div>
    <div class="dashboard-grid"><section class="panel"><div class="panel-header"><div><h2>Flusso editoriale</h2><p>Segui il percorso di ogni contenuto</p></div><button class="inline-link" data-view-link="content">Apri contenuti</button></div><div class="pipeline">${[['draft','Bozze'],['review','In revisione'],['approved','Approvati'],['scheduled','Pianificati'],['published','Pubblicati']].map(([key,label])=>`<div class="pipeline-item"><strong>${posts.filter((post)=>post.status===key).length}</strong><span>${label}</span></div>`).join('')}</div></section>
    <section class="panel"><div class="panel-header"><div><h2>Profili gestiti</h2><p>Canali attivi nello spazio</p></div><button class="inline-link" data-view-link="accounts">Modifica</button></div><div class="channel-overview">${channels.slice(0,5).map((channel)=>`<div class="channel-row">${channelDot(channel.id)}<span>${channel.name}</span><strong>${esc(state.profiles?.[channel.id]?.handle || 'Aggiungi profilo')}</strong></div>`).join('') || '<div class="empty-state">Aggiungi almeno un profilo social.</div>'}</div></section>
    <section class="panel"><div class="panel-header"><div><h2>Prossime pubblicazioni</h2><p>Contenuti pianificati per il futuro</p></div><button class="inline-link" data-view-link="calendar">Calendario</button></div><div class="upcoming-list">${scheduled.slice(0,4).map(renderPostRow).join('') || '<div class="empty-state"><div><strong>Nessun contenuto pianificato</strong>Crea una bozza e aggiungila al calendario.</div></div>'}</div></section>
    <section class="panel"><div class="panel-header"><div><h2>Scorciatoie editoriali</h2><p>Vai direttamente al lavoro</p></div></div><div class="quick-grid"><button class="quick-card" data-action="new-post"><span>＋</span><strong>Nuovo contenuto</strong><small>Scrivi e scegli i canali</small></button><button class="quick-card" data-view-link="campaigns"><span>◇</span><strong>Nuova campagna</strong><small>Raggruppa i contenuti</small></button><button class="quick-card" data-view-link="library"><span>▧</span><strong>Libreria media</strong><small>Organizza foto e video</small></button><button class="quick-card" data-view-link="analytics"><span>▥</span><strong>Registra risultati</strong><small>Inserisci KPI dei post</small></button></div></section></div>
    <div class="dashboard-footer"><span id="saveState">I tuoi dati restano sul dispositivo.</span><span>Pianificazione locale · Pubblicazione tramite i tuoi canali</span></div>`
}

function renderPostCard(post) {
  const campaign = getCampaign(post.campaignId)
  const asset = state.assets.find((item) => item.id === post.assetId)
  const metricTotal = ['likes','comments','saves','clicks'].reduce((sum,key)=>sum+Number(post.metrics?.[key]||0),0)
  return `<article class="post-card"><div class="post-card-top"><div class="platform-pills">${(post.channels || []).map(channelDot).join('') || '<span class="tag-pill">Nessun canale</span>'}</div><div><h3>${esc(post.title || 'Contenuto senza titolo')}</h3><p>${esc(post.caption || 'Nessun testo ancora aggiunto.')}</p></div>${statusBadge(post.status)}</div><div class="post-card-bottom"><span class="tag-pill">${esc(post.scheduledAt ? formatDateTime(post.scheduledAt) : 'Data da definire')}</span>${campaign ? `<span class="tag-pill">◇ ${esc(campaign.name)}</span>` : ''}${asset ? `<span class="tag-pill">▧ ${esc(asset.name)}</span>` : ''}${post.objective ? `<span class="tag-pill">${esc(OBJECTIVES[post.objective] || post.objective)}</span>` : ''}<div class="post-card-actions"><button class="icon-action" data-action="copy" data-id="${esc(post.id)}" title="Copia testo">▢</button>${post.status !== 'published' ? `<button class="icon-action" data-action="mark-published" data-id="${esc(post.id)}" title="Segna come pubblicato">↗</button>` : `<button class="icon-action" data-action="metrics" data-id="${esc(post.id)}" title="Registra metriche">▥</button>`}<button class="icon-action" data-action="edit" data-id="${esc(post.id)}" title="Modifica">✎</button><button class="icon-action" data-action="delete" data-id="${esc(post.id)}" title="Elimina">×</button></div></div>${post.status === 'published' ? `<div class="post-performance">Risultati registrati: <strong>${Number(post.metrics?.reach||0).toLocaleString('it-IT')}</strong> persone raggiunte · <strong>${metricTotal.toLocaleString('it-IT')}</strong> interazioni</div>` : ''}</article>`
}

function renderContent() {
  const filtered = allPosts().filter((post) => (contentStatus === 'all' || post.status === contentStatus) && `${post.title} ${post.caption} ${channelNames(post.channels)} ${getCampaign(post.campaignId)?.name || ''}`.toLocaleLowerCase('it').includes(contentQuery.toLocaleLowerCase('it'))).sort((a,b)=>String(b.scheduledAt||b.createdAt).localeCompare(String(a.scheduledAt||a.createdAt)))
  const filters = [['all','Tutti'],['draft','Bozze'],['review','In revisione'],['approved','Approvati'],['scheduled','Pianificati'],['published','Pubblicati'],['changes','Da rivedere']]
  return `${heading('Contenuti', 'Crea, rivedi e organizza post per più canali.', '<button class="button secondary" data-action="export-csv">Esporta CSV</button><button class="button primary" data-action="new-post">＋ Nuovo contenuto</button>')}
    <div class="content-layout"><section><div class="toolbar-row"><label class="search-wrap"><input id="contentSearch" class="search-box" type="search" value="${esc(contentQuery)}" placeholder="Cerca titolo, testo o campagna" aria-label="Cerca contenuti"></label><span class="muted-copy">${filtered.length} contenuti</span></div><div class="filter-row">${filters.map(([key,label])=>`<button class="filter-chip ${contentStatus===key?'active':''}" data-status-filter="${key}">${label}</button>`).join('')}</div><div class="post-list">${filtered.map(renderPostCard).join('')||'<div class="empty-state"><div><strong>Non ci sono contenuti con questi filtri</strong>Prova a cambiare filtro o crea un nuovo contenuto.</div></div>'}</div></section>
    <aside class="panel side-filter"><h3>Strumenti contenuti</h3><button class="filter-chip" data-action="new-post">＋ Crea contenuto</button><button class="filter-chip" data-action="new-campaign">◇ Crea campagna</button><button class="filter-chip" data-view-link="calendar">▦ Apri calendario</button><button class="filter-chip" data-view-link="library">▧ Apri libreria media</button><div class="mini-tip"><strong>Revisione ordinata</strong><p>Usa gli stati per tenere bozze, approvazioni e pubblicazioni sotto controllo.</p></div></aside></div>`
}

function renderCalendar() {
  const year = currentMonth.getFullYear(), month = currentMonth.getMonth()
  const first = new Date(year, month, 1), mondayOffset = (first.getDay() + 6) % 7
  const start = new Date(year, month, 1 - mondayOffset)
  const days = Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index))
  const weekdayNames = ['Lun','Mar','Mer','Gio','Ven','Sab','Dom']
  const monthLabel = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' }).format(currentMonth)
  return `${heading('Calendario editoriale', 'Pianifica il ritmo di pubblicazione e visualizza i contenuti del mese.', '<button class="button secondary" data-action="export-ics">Scarica .ics</button><button class="button primary" data-action="new-post">＋ Pianifica contenuto</button>')}
    <section class="calendar-panel"><div class="calendar-toolbar"><h2>${esc(monthLabel.charAt(0).toLocaleUpperCase('it') + monthLabel.slice(1))}</h2><div class="calendar-controls"><button data-action="month-prev" aria-label="Mese precedente">‹</button><button data-action="month-today">Oggi</button><button data-action="month-next" aria-label="Mese successivo">›</button></div></div><div class="calendar-grid">${weekdayNames.map((day)=>`<div class="calendar-weekday">${day}</div>`).join('')}${days.map((day)=>{
      const key=`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`
      const dayPosts=allPosts().filter((post)=>post.scheduledAt&&new Date(post.scheduledAt).toDateString()===day.toDateString())
      const classes=['calendar-day',day.getMonth()!==month?'outside':'',key===todayISO()?'today':''].filter(Boolean).join(' ')
      return `<div class="${classes}"><span class="calendar-day-number">${day.getDate()}</span>${dayPosts.slice(0,3).map((post)=>`<button class="calendar-event ${post.status==='review'?'review':''} ${post.status==='published'?'published':''}" data-action="edit" data-id="${esc(post.id)}" title="${esc(post.title)} · ${esc(channelNames(post.channels))}">${esc(post.title||'Contenuto')}</button>`).join('')}${dayPosts.length>3?`<small class="more-events">+${dayPosts.length-3} altri</small>`:''}<button class="calendar-add" data-action="new-post-date" data-date="${key}" aria-label="Aggiungi contenuto il ${key}">+ Aggiungi</button></div>`
    }).join('')}</div><p class="calendar-legend"><span>● Pianificato</span><span class="review-key">● In revisione</span><span class="published-key">● Pubblicato</span></p></section>`
}

function renderCampaigns() {
  const campaigns = state.campaigns || []
  return `${heading('Campagne', 'Raggruppa i contenuti intorno a un obiettivo e segui i risultati.', '<button class="button primary" data-action="new-campaign">＋ Nuova campagna</button>')}
    <div class="campaign-grid">${campaigns.map((campaign)=>{
      const posts=allPosts().filter((post)=>post.campaignId===campaign.id)
      const published=posts.filter((post)=>post.status==='published')
      const budget=Number(campaign.budget||0)
      const progress=posts.length?Math.round(published.length/posts.length*100):0
      return `<article class="campaign-card"><div class="campaign-top"><span class="campaign-icon">◇</span><span class="campaign-status">${campaign.end&&new Date(campaign.end)<new Date()? 'Conclusa':'Attiva'}</span></div><h3>${esc(campaign.name)}</h3><p>${esc(campaign.description||campaign.objective||'Campagna senza descrizione.')}</p><div class="campaign-dates">${esc(campaign.start?formatDate(campaign.start):'Data da definire')} ${campaign.end?`— ${esc(formatDate(campaign.end))}`:''}</div><div class="campaign-progress"><span style="width:${progress}%"></span></div><div class="campaign-stats"><span><strong>${posts.length}</strong> contenuti</span><span><strong>${published.length}</strong> pubblicati</span><span><strong>${budget.toLocaleString('it-IT',{style:'currency',currency:'EUR',maximumFractionDigits:0})}</strong> budget</span></div><div class="campaign-card-actions"><button class="text-action" data-action="campaign-content" data-id="${esc(campaign.id)}">Vedi contenuti</button><button class="text-action danger-action" data-action="delete-campaign" data-id="${esc(campaign.id)}">Elimina</button></div></article>`
    }).join('')||'<div class="empty-state"><div><strong>Inizia dalla tua prima campagna</strong>Usa una campagna per raggruppare post, date e obiettivi.</div></div>'}</div>`
}

function renderLibrary() {
  const assets=state.assets||[]
  return `${heading('Libreria media', 'Raccogli immagini e brevi video da riutilizzare nei tuoi contenuti.', '<button class="button primary" data-action="upload-asset">＋ Carica media</button>')}
    <div class="library-tip">I file restano sul dispositivo. Puoi allegare immagini e video fino a 8 MB a un contenuto.</div><div class="media-grid">${assets.map((asset)=>`<article class="media-card"><div class="media-thumb">${asset.dataUrl?(asset.type.startsWith('video/')?`<video src="${asset.dataUrl}" muted playsinline></video>`:`<img src="${asset.dataUrl}" alt="${esc(asset.name)}">`):'▧'}</div><div class="media-details"><strong title="${esc(asset.name)}">${esc(asset.name)}</strong><small>${esc(asset.type.startsWith('video/')?'Video':'Immagine')} · ${formatBytes(asset.size||0)}</small><div class="media-actions"><button class="text-action" data-action="use-asset" data-id="${esc(asset.id)}">Usa nel post</button><button class="text-action danger-action" data-action="delete-asset" data-id="${esc(asset.id)}">Rimuovi</button></div></div></article>`).join('')||'<div class="empty-state"><div><strong>La libreria è vuota</strong>Carica creatività per ritrovarle quando componi i post.</div></div>'}</div><input id="libraryUpload" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" multiple hidden>`
}

function renderAnalytics() {
  const published=allPosts().filter((post)=>post.status==='published')
  const metrics=['reach','impressions','likes','comments','saves','clicks']
  const totals=Object.fromEntries(metrics.map((key)=>[key,published.reduce((sum,post)=>sum+Number(post.metrics?.[key]||0),0)]))
  const engagement=totals.reach?((totals.likes+totals.comments+totals.saves)/totals.reach*100):0
  const postsByMonth=Array.from({length:6},(_,index)=>{
    const date=new Date(); date.setDate(1); date.setMonth(date.getMonth()-(5-index))
    const count=published.filter((post)=>post.scheduledAt&&new Date(post.scheduledAt).getMonth()===date.getMonth()&&new Date(post.scheduledAt).getFullYear()===date.getFullYear()).length
    return { label:new Intl.DateTimeFormat('it-IT',{month:'short'}).format(date).replace('.',''), count }
  })
  const max=Math.max(1,...postsByMonth.map((item)=>item.count))
  const top=[...published].sort((a,b)=>(Number(b.metrics?.likes||0)+Number(b.metrics?.comments||0))-(Number(a.metrics?.likes||0)+Number(a.metrics?.comments||0)))[0]
  return `${heading('Risultati e analisi', 'Inserisci i dati dei canali per confrontare i contenuti nel tempo.', '<button class="button secondary" data-action="export-csv">Esporta report CSV</button>')}
    <div class="stats-grid">${renderStat('Copertura',totals.reach.toLocaleString('it-IT'),'persone raggiunte','◉')}${renderStat('Impressioni',totals.impressions.toLocaleString('it-IT'),'visualizzazioni totali','◌')}${renderStat('Interazioni',(totals.likes+totals.comments+totals.saves).toLocaleString('it-IT'),'mi piace, commenti, salvataggi','♡')}${renderStat('Tasso interazione',`${engagement.toLocaleString('it-IT',{maximumFractionDigits:1})}%`,'interazioni / copertura','↗')}</div>
    <div class="analytics-grid"><section class="panel chart-panel"><div class="panel-header"><div><h2>Pubblicazioni negli ultimi 6 mesi</h2><p>Conteggio mensile dei post segnati come pubblicati</p></div></div><div class="bar-chart">${postsByMonth.map((item)=>`<div class="bar-column"><strong>${item.count}</strong><span class="bar-value" style="height:${Math.max(4,item.count/max*118)}px"></span><small>${esc(item.label)}</small></div>`).join('')}</div></section><section class="panel"><div class="panel-header"><div><h2>Riepilogo</h2><p>Somma delle metriche inserite</p></div></div><div class="kpi-list">${[['Mi piace',totals.likes],['Commenti',totals.comments],['Salvataggi',totals.saves],['Clic',totals.clicks]].map(([name,value])=>`<div class="kpi-row"><span>${name}</span><strong>${Number(value).toLocaleString('it-IT')}</strong></div>`).join('')}<div class="kpi-row"><span>Post pubblicati</span><strong>${published.length}</strong></div></div></section>
    <section class="panel"><div class="panel-header"><div><h2>Contenuto più interattivo</h2><p>In base a mi piace e commenti</p></div></div>${top?`<div class="top-post"><strong>${esc(top.title)}</strong><p>${esc(top.caption)}</p><span>${Number(top.metrics?.likes||0)} mi piace · ${Number(top.metrics?.comments||0)} commenti</span><button class="text-action" data-action="metrics" data-id="${esc(top.id)}">Aggiorna metriche</button></div>`:'<div class="empty-state"><div><strong>Ancora nessun dato</strong>Segna un post come pubblicato, poi registra i suoi risultati.</div></div>'}</section><section class="panel"><div class="panel-header"><div><h2>Importa risultati</h2><p>Inserisci i numeri letti dai tuoi canali</p></div></div><div class="empty-state"><div><strong>Report manuali e trasparenti</strong>Apri un contenuto pubblicato e usa l’icona dei risultati per aggiornarne copertura, impressioni, interazioni e clic.</div></div></section></div>`
}

function renderAccounts() {
  return `${heading('Profili social', 'Tieni a portata di mano nomi, handle e link ai tuoi canali.', '<button class="button secondary" data-action="open-all-channels">Apri i canali</button>')}
    <div class="account-grid">${CHANNELS.map((channel)=>{const profile=state.profiles?.[channel.id]||{handle:'',active:true};return `<form class="account-card" data-profile-form="${channel.id}"><div class="account-card-head">${channelDot(channel.id)}<strong>${channel.name}</strong><label class="switch-label"><input type="checkbox" name="active" ${profile.active!==false?'checked':''}><span>Attivo</span></label></div><label class="field-label">Nome profilo<input name="handle" maxlength="80" value="${esc(profile.handle)}" placeholder="@nomeprofilo"></label><div class="account-card-actions"><button class="button secondary small" type="submit">Salva profilo</button><a class="text-action" href="${channel.url}" target="_blank" rel="noopener noreferrer">Apri ${channel.name} ↗</a></div></form>`}).join('')}</div><div class="platform-note account-disclaimer">I collegamenti salvano nomi e preferenze solo in locale. Per pubblicare direttamente servono autorizzazioni e API ufficiali della piattaforma; questa versione prepara e organizza i contenuti.</div>`
}

function renderSettings() {
  return `${heading('Impostazioni', 'Personalizza il tuo spazio e gestisci i dati locali.', '<button class="button secondary" data-action="export-json">Esporta backup</button>')}
    <div class="settings-grid"><section class="panel"><div class="panel-header"><div><h2>Identità editoriale</h2><p>Usa queste informazioni come riferimento per i contenuti.</p></div></div><form id="settingsForm"><label class="field-label">Nome dello spazio<input name="workspaceName" maxlength="60" value="${esc(state.workspaceName)}" placeholder="Il mio brand"></label><label class="field-label">Voce del brand<textarea name="brandVoice" rows="4" maxlength="500" placeholder="Es. competente, semplice, concreta e positiva">${esc(state.brandVoice||'')}</textarea></label><p class="muted-copy">La voce del brand viene usata come spunto locale quando generi una bozza, senza inviare dati a servizi esterni.</p><button class="button primary" type="submit">Salva impostazioni</button></form></section><section class="panel"><div class="panel-header"><div><h2>Archivio e privacy</h2><p>Controlla dove sono salvati i contenuti.</p></div></div><div class="settings-list"><div class="setting-row"><span class="stat-icon">▣</span><div><strong>Salvataggio sul dispositivo</strong><small>Bozze, campagne e profili restano nell’archivio locale.</small></div></div><div class="setting-row"><span class="stat-icon">↗</span><div><strong>Nessuna pubblicazione automatica</strong><small>Decidi tu quando copiare il testo e pubblicarlo sul canale.</small></div></div><div class="setting-row"><span class="stat-icon">⇄</span><div><strong>Backup trasferibile</strong><small>Esporta o importa un file JSON per spostare il workspace.</small></div></div></div><div class="settings-danger"><strong>Ripristina dati di esempio</strong><p>Riporta il workspace allo stato iniziale dimostrativo.</p><button class="button secondary" data-action="reset-demo">Ripristina esempi</button><button class="text-action danger-action" data-action="clear-all">Elimina tutti i dati locali</button></div></section></div>`
}

function renderView() {
  const root=$('#viewRoot')
  const renderers={dashboard:renderDashboard,calendar:renderCalendar,content:renderContent,campaigns:renderCampaigns,library:renderLibrary,analytics:renderAnalytics,accounts:renderAccounts,settings:renderSettings}
  $('#viewHeading').textContent=titleByView[currentView]
  root.innerHTML=(renderers[currentView]||renderDashboard)()
  $$('.nav-link').forEach((button)=>button.classList.toggle('active',button.dataset.view===currentView))
  updateNavCounts()
  if(currentView==='content') $('#contentSearch')?.addEventListener('input',event=>{contentQuery=event.target.value;const cursor=event.target.selectionStart;renderView();const input=$('#contentSearch');input?.focus();input?.setSelectionRange(cursor,cursor)})
}

function setView(view) {
  if(!titleByView[view])return
  currentView=view; renderView(); window.scrollTo({top:0,behavior:'smooth'})
}

function renderPlatformOptions(selected=[]) {
  $('#platformOptions').innerHTML=CHANNELS.map((channel)=>`<label class="platform-option"><input type="checkbox" name="channels" value="${channel.id}" ${selected.includes(channel.id)?'checked':''}><span>${channelDot(channel.id)}${channel.name}</span></label>`).join('')
}

function populateCampaignOptions(selected='') {
  $('#postCampaign').innerHTML='<option value="">Senza campagna</option>'+state.campaigns.map((campaign)=>`<option value="${esc(campaign.id)}" ${campaign.id===selected?'selected':''}>${esc(campaign.name)}</option>`).join('')
}

function populateAssetOptions(selected='') {
  $('#postAsset').innerHTML='<option value="">Nessun media</option>'+state.assets.map((asset)=>`<option value="${esc(asset.id)}" ${asset.id===selected?'selected':''}>${esc(asset.name)}</option>`).join('')
  renderPostAssetPreview()
}

function renderPostAssetPreview() {
  const asset=state.assets.find((item)=>item.id===$('#postAsset').value)
  const box=$('#postAssetPreview')
  box.hidden=!asset
  box.innerHTML=asset?(asset.type.startsWith('video/')?`<video src="${asset.dataUrl}" controls></video>`:`<img src="${asset.dataUrl}" alt="${esc(asset.name)}">`):''
  const preview=$('#previewMedia')
  preview.innerHTML=asset?(asset.type.startsWith('video/')?`<video src="${asset.dataUrl}" muted playsinline></video>`:`<img src="${asset.dataUrl}" alt="${esc(asset.name)}">`):'L’anteprima del media apparirà qui'
}

function updatePostPreview() {
  const caption=$('#postCaption').value
  const channels=$$('[name="channels"]:checked').map((field)=>field.value)
  const primary=CHANNEL_BY_ID[channels[0]]
  const count=$('#captionCount')
  count.textContent=`${caption.length.toLocaleString('it-IT')} caratteri`
  const over=channels.filter((id)=>caption.length>CHANNEL_BY_ID[id].limit)
  const limits=channels.map((id)=>`${CHANNEL_BY_ID[id].short} ${caption.length}/${CHANNEL_BY_ID[id].limit.toLocaleString('it-IT')}`).join(' · ')
  $('#platformCounters').textContent=limits||'Seleziona un canale per vedere il limite indicativo'
  $('#platformCounters').classList.toggle('over-limit',over.length>0)
  $('#previewCaption').textContent=caption||'Il testo del contenuto apparirà qui.'
  $('#previewAccountName').textContent=state.profiles?.[primary?.id]?.handle||state.workspaceName||'Il tuo profilo'
  $('#previewPlatformName').textContent=primary?`${primary.name} · anteprima indicativa`:'Anteprima'
  if($('#postCta').value&&caption) $('#previewCaption').textContent=`${caption}\n\n${$('#postCta').value}`
}

function openPostEditor(postId='', date='') {
  const post=postId?getPost(postId):null
  $('#postForm').reset()
  $('#postDialogTitle').textContent=post?'Modifica contenuto':'Nuovo contenuto'
  $('#postTitle').value=post?.title||''
  $('#postCaption').value=post?.caption||''
  $('#postCta').value=post?.cta||''
  $('#postAudience').value=post?.audience||''
  $('#postObjective').value=post?.objective||'awareness'
  $('#postTone').value=post?.tone||'friendly'
  $('#postStatus').value=post?.status||'draft'
  $('#postDate').value=post?.scheduledAt?dateInputValue(new Date(post.scheduledAt)):date?`${date}T12:00`:''
  $('#postForm').dataset.postId=post?.id||''
  renderPlatformOptions(post?.channels||[])
  populateCampaignOptions(post?.campaignId||'')
  populateAssetOptions(post?.assetId||'')
  updatePostPreview()
  $('#postDialog').showModal()
  $('#postTitle').focus()
}

function savePost(event) {
  event.preventDefault()
  const channels=$$('[name="channels"]:checked').map((field)=>field.value)
  if(!channels.length){notify('Scegli almeno un canale social.');return}
  const status=$('#postStatus').value
  const date=$('#postDate').value
  if(status==='scheduled'&&!date){notify('Per pianificare il post, scegli data e ora.');return}
  if(status==='scheduled'&&new Date(date)<new Date(Date.now()-60000)){notify('La data di pianificazione è già passata.');return}
  const id=$('#postForm').dataset.postId
  const previous=getPost(id)
  const post={
    id:id||uuid(),title:$('#postTitle').value.trim()||'Contenuto senza titolo',caption:$('#postCaption').value.trim(),channels,
    status,scheduledAt:date?new Date(date).toISOString():'',objective:$('#postObjective').value,tone:$('#postTone').value,
    cta:$('#postCta').value.trim(),audience:$('#postAudience').value.trim(),campaignId:$('#postCampaign').value,assetId:$('#postAsset').value,
    createdAt:previous?.createdAt||new Date().toISOString(),metrics:previous?.metrics||{reach:0,impressions:0,likes:0,comments:0,saves:0,clicks:0,note:''},demo:false
  }
  if(previous) state.posts=state.posts.map((item)=>item.id===id?post:item)
  else state.posts.unshift(post)
  saveSoon(); $('#postDialog').close(); renderView(); notify(previous?'Contenuto aggiornato.':'Contenuto salvato.')
}

function suggestCaption() {
  const objective=$('#postObjective').value, tone=$('#postTone').value, [toneLabel,hook]=TONES[tone]
  const title=$('#postTitle').value.trim()||'questa novità'
  const voice=state.brandVoice?`\n\nVoce del brand: ${state.brandVoice}`:''
  const body={
    awareness:`${hook} ${title}.\n\nRacconta in poche righe perché è importante per il tuo pubblico, aggiungi un dettaglio concreto e invita le persone a scoprire di più.`,
    engagement:`${hook} ${title}.\n\nCondividi un’esperienza o un consiglio utile e chiudi con una domanda semplice a cui sia facile rispondere.`,
    traffic:`${hook} ${title}.\n\nPresenta il beneficio principale, anticipa cosa troveranno le persone e aggiungi un invito chiaro a visitare il link.`,
    leads:`${hook} ${title}.\n\nDescrivi la sfida che aiuti a risolvere, spiega il primo passo e invita a contattarti per saperne di più.`,
    sales:`${hook} ${title}.\n\nMetti in evidenza il valore, mostra a chi è utile e chiarisci come iniziare senza promesse esagerate.`,
    community:`${hook} ${title}.\n\nFai una domanda autentica, ascolta le risposte e usa il post per aprire una conversazione con la community.`
  }
  $('#postCaption').value=`${body[objective]||body.awareness}${voice}`
  if(!$('#postCta').value) $('#postCta').value=objective==='traffic'?'Scopri di più dal link in bio':objective==='leads'?'Scrivici per parlarne':'Raccontacelo nei commenti'
  updatePostPreview()
  notify(`Bozza suggerita con tono ${toneLabel}. Personalizzala prima di pubblicare.`)
}

function suggestHashtags() {
  const text=`${$('#postTitle').value} ${$('#postCaption').value}`.toLocaleLowerCase('it')
  const bank={marketing:['#marketing','#comunicazione','#strategia'],business:['#business','#impresa','#lavoro'],design:['#design','#creatività','#visualdesign'],food:['#food','#ricette','#foodlover'],travel:['#viaggi','#travel','#esplorare'],beauty:['#beauty','#benessere','#skincare'],tech:['#tecnologia','#innovazione','#digitale'],community:['#community','#insieme','#condivisione'],sales:['#novità','#scopri','#offerta']}
  const words=[...text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').matchAll(/[a-z0-9]{4,}/g)].map((match)=>match[0]).filter((word)=>!['della','delle','dello','dalla','nelle','questo','questa','quello','come','sono','dove','anche','dopo','oggi','nostro','nostra','vostro','dalla','delle','dalla'].includes(word))
  const suggested=[]
  if(/marketing|brand|contenut|social|comunicaz/.test(text))suggested.push(...bank.marketing)
  if(/design|creativ|visual|immagin/.test(text))suggested.push(...bank.design)
  if(/lavor|azienda|impres|client|progett/.test(text))suggested.push(...bank.business)
  if(/community|insieme|comment|persone/.test(text))suggested.push(...bank.community)
  if($('#postObjective').value==='sales')suggested.push(...bank.sales)
  words.slice(0,4).forEach((word)=>suggested.push(`#${word}`))
  const final=[...new Set(suggested)].slice(0,8)
  if(!final.length)final.push('#novità','#community','#condividi')
  const caption=$('#postCaption')
  const existing=new Set((caption.value.match(/#[\p{L}\p{N}_]+/gu)||[]).map((tag)=>tag.toLocaleLowerCase('it')))
  const append=final.filter((tag)=>!existing.has(tag.toLocaleLowerCase('it'))).join(' ')
  caption.value=`${caption.value.trim()}${caption.value.trim()?'\n\n':''}${append}`.trim()
  updatePostPreview()
}

function suggestBestTime() {
  const channels=$$('[name="channels"]:checked').map((field)=>field.value)
  const channel=CHANNEL_BY_ID[channels[0]||'instagram']
  const date=new Date(); date.setDate(date.getDate()+1)
  while(date.getDay()===0||date.getDay()===6)date.setDate(date.getDate()+1)
  const [hours,minutes]=channel.best.split(':').map(Number); date.setHours(hours,minutes,0,0)
  $('#postDate').value=dateInputValue(date); $('#postStatus').value='scheduled'
  notify(`Orario indicativo per ${channel.name}: ${formatDateTime(date.toISOString())}. Puoi modificarlo.`)
}

function openMetrics(postId) {
  const post=getPost(postId); if(!post)return
  $('#metricsPostId').value=post.id; $('#metricsPostName').textContent=post.title
  for(const field of $$('#metricsForm [name]'))field.value=post.metrics?.[field.name]??''
  $('#metricsDialog').showModal()
}

function saveMetrics(event) {
  event.preventDefault()
  const post=getPost($('#metricsPostId').value); if(!post)return
  const form=new FormData(event.currentTarget)
  post.metrics={reach:Number(form.get('reach')||0),impressions:Number(form.get('impressions')||0),likes:Number(form.get('likes')||0),comments:Number(form.get('comments')||0),saves:Number(form.get('saves')||0),clicks:Number(form.get('clicks')||0),note:String(form.get('note')||'')}
  post.demo=false; saveSoon(); $('#metricsDialog').close(); renderView(); notify('Metriche aggiornate.')
}

function addCampaign(event) {
  event.preventDefault()
  const campaign={id:uuid(),name:$('#campaignName').value.trim(),objective:$('#campaignObjective').value,budget:Number($('#campaignBudget').value||0),start:$('#campaignStart').value,end:$('#campaignEnd').value,description:$('#campaignDescription').value.trim(),createdAt:new Date().toISOString()}
  state.campaigns.unshift(campaign); saveSoon(); $('#campaignDialog').close(); event.currentTarget.reset(); renderView(); notify('Campagna creata.')
}

function formatBytes(bytes) {
  if(!bytes)return '0 KB'
  return bytes<1024*1024?`${Math.max(1,Math.round(bytes/1024))} KB`:`${(bytes/1024/1024).toLocaleString('it-IT',{maximumFractionDigits:1})} MB`
}

async function addAssets(files, openComposer=false) {
  const accepted=[]
  for(const file of files){
    if(file.size>8*1024*1024){notify(`${file.name}: supera il limite locale di 8 MB.`);continue}
    if(!file.type.startsWith('image/')&&!file.type.startsWith('video/')){notify(`${file.name}: formato non supportato.`);continue}
    let dataUrl
    try { dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file)}) }
    catch { notify(`${file.name}: lettura del file non riuscita.`); continue }
    const asset={id:uuid(),name:file.name,type:file.type,size:file.size,dataUrl,addedAt:new Date().toISOString()}
    state.assets.unshift(asset); accepted.push(asset)
  }
  if(accepted.length){saveSoon();renderView();if(openComposer){openPostEditor();populateAssetOptions(accepted[0].id)}notify(`${accepted.length} ${accepted.length===1?'file aggiunto':'file aggiunti'} alla libreria.`)}
}

async function saveExport(content,fileName,extension,mime) {
  if(window.studioSocial?.saveFile){
    const result=await window.studioSocial.saveFile(content,fileName,extension)
    if(!result.canceled)notify('File esportato.')
    return
  }
  const url=URL.createObjectURL(new Blob([content],{type:mime}));const link=document.createElement('a');link.href=url;link.download=fileName;link.click();setTimeout(()=>URL.revokeObjectURL(url),1200);notify('Download avviato.')
}

function exportJson() {
  const backup={format:'studio-social-backup',version:1,exportedAt:new Date().toISOString(),workspace:state}
  saveExport(JSON.stringify(backup,null,2),'studio-social-backup.json','json','application/json')
}

function exportCsv() {
  const header=['Titolo','Testo','Canali','Data','Stato','Obiettivo','Campagna','Pubblico','Copertura','Impressioni','Mi piace','Commenti','Salvataggi','Clic','Nota risultati']
  const rows=allPosts().map((post)=>[post.title,post.caption,channelNames(post.channels),post.scheduledAt,STATUSES[post.status]?.[0]||post.status,OBJECTIVES[post.objective]||post.objective,getCampaign(post.campaignId)?.name||'',post.audience,post.metrics?.reach,post.metrics?.impressions,post.metrics?.likes,post.metrics?.comments,post.metrics?.saves,post.metrics?.clicks,post.metrics?.note])
  const csv='\uFEFF'+[header,...rows].map((row)=>row.map(escapeCsvCell).join(';')).join('\r\n')
  saveExport(csv,'studio-social-contenuti.csv','csv','text/csv;charset=utf-8')
}

function exportIcs() {
  const posts=allPosts().filter((post)=>post.status==='scheduled'&&post.scheduledAt)
  if(!posts.length){notify('Non ci sono contenuti pianificati da esportare.');return}
  const events=posts.map((post)=>{const start=new Date(post.scheduledAt),end=new Date(start.getTime()+30*60000);const stamp=(date)=>date.toISOString().replaceAll('-','').replaceAll(':','').replace(/\.\d{3}/,'');return `BEGIN:VEVENT\r\nUID:${post.id}@studio-social\r\nDTSTAMP:${stamp(new Date())}Z\r\nDTSTART:${stamp(start)}Z\r\nDTEND:${stamp(end)}Z\r\nSUMMARY:${escapeIcsText(post.title)}\r\nDESCRIPTION:${escapeIcsText(`${channelNames(post.channels)} · ${post.caption}`)}\r\nEND:VEVENT`})
  saveExport(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Studio Suite//Studio Social//IT\r\n${events.join('\r\n')}\r\nEND:VCALENDAR`,'studio-social-calendario.ics','ics','text/calendar;charset=utf-8')
}

async function importFile(file) {
  if(!file)return
  const text=await file.text()
  try{
    if(file.name.toLowerCase().endsWith('.csv')){
      const rows=parseCsv(text);if(rows.length<2)throw new Error('Il CSV non contiene righe di contenuto.')
      const headers=rows[0].map((header)=>header.trim().toLocaleLowerCase('it'))
      const find=(record,names)=>{for(const name of names){const index=headers.indexOf(name);if(index>=0)return record[index]||''}return ''}
      const imported=rows.slice(1).map((record)=>{
        const statusText=find(record,['stato','status']).toLocaleLowerCase('it')
        const status=Object.keys(STATUSES).find((key)=>STATUSES[key][0].toLocaleLowerCase('it')===statusText)||(['draft','review','approved','scheduled','published','changes'].includes(statusText)?statusText:'draft')
        const channelText=find(record,['canali','channels']).toLocaleLowerCase('it')
        const channels=CHANNELS.filter((channel)=>channelText.includes(channel.name.toLocaleLowerCase('it'))||channelText.includes(channel.id)).map((channel)=>channel.id)
        return {id:uuid(),title:find(record,['titolo','title'])||'Contenuto importato',caption:find(record,['testo','caption','testo del contenuto']),channels,status,scheduledAt:find(record,['data','data e ora','scheduledat'])||'',objective:'awareness',tone:'friendly',cta:'',audience:'',campaignId:'',assetId:'',createdAt:new Date().toISOString(),metrics:{reach:Number(find(record,['copertura','reach'])||0),impressions:Number(find(record,['impressioni','impressions'])||0),likes:Number(find(record,['mi piace','likes'])||0),comments:Number(find(record,['commenti','comments'])||0),saves:Number(find(record,['salvataggi','saves'])||0),clicks:Number(find(record,['clic','clicks'])||0),note:''}}
      }).filter((post)=>post.title||post.caption)
      if(!imported.length)throw new Error('Non trovo contenuti compatibili nel CSV.')
      state.posts.unshift(...imported);saveSoon();renderView();notify(`${imported.length} contenuti importati dal CSV.`);return
    }
    const data=JSON.parse(text),backup=data.workspace||data
    if(!Array.isArray(backup.posts)||!Array.isArray(backup.campaigns)||!Array.isArray(backup.assets))throw new Error('Questo file non sembra un backup di Studio Social.')
    if(!confirm(`Sostituire lo spazio attuale con il backup “${backup.workspaceName||'Studio Social'}”?`))return
    state={...backup,documentId:uuid()};saveSoon();renderView();notify('Backup importato.')
  }catch(error){notify(error.message||'Il file non è stato riconosciuto.')}
  finally{$('#importFile').value=''}
}

function markPublished(id) {
  const post=getPost(id);if(!post)return
  post.status='published';post.scheduledAt=post.scheduledAt||new Date().toISOString();post.demo=false;saveSoon();renderView();notify('Contenuto segnato come pubblicato. Aggiungi i risultati quando disponibili.')
}

function deletePost(id) {
  const post=getPost(id);if(!post)return
  if(!confirm(`Eliminare “${post.title}”?`))return
  state.posts=state.posts.filter((item)=>item.id!==id);saveSoon();renderView();notify('Contenuto eliminato.')
}

function handleAction(button) {
  const {action,id}=button.dataset
  if(action==='new-post')openPostEditor()
  if(action==='new-post-date')openPostEditor('',button.dataset.date)
  if(action==='new-campaign')$('#campaignDialog').showModal()
  if(action==='edit')openPostEditor(id)
  if(action==='delete')deletePost(id)
  if(action==='mark-published')markPublished(id)
  if(action==='metrics')openMetrics(id)
  if(action==='copy'){const post=getPost(id);if(post)copyText(`${post.caption}${post.cta?`\n\n${post.cta}`:''}`)}
  if(action==='export-csv')exportCsv()
  if(action==='export-json')exportJson()
  if(action==='export-ics')exportIcs()
  if(action==='month-prev'){currentMonth=new Date(currentMonth.getFullYear(),currentMonth.getMonth()-1,1);renderView()}
  if(action==='month-next'){currentMonth=new Date(currentMonth.getFullYear(),currentMonth.getMonth()+1,1);renderView()}
  if(action==='month-today'){const now=new Date();currentMonth=new Date(now.getFullYear(),now.getMonth(),1);renderView()}
  if(action==='upload-asset')$('#libraryUpload')?.click()
  if(action==='delete-asset'){if(confirm('Rimuovere questo file dalla libreria?')){state.assets=state.assets.filter((asset)=>asset.id!==id);state.posts.forEach((post)=>{if(post.assetId===id)post.assetId='' });saveSoon();renderView()}}
  if(action==='use-asset'){openPostEditor();populateAssetOptions(id)}
  if(action==='delete-campaign'){if(confirm('Eliminare la campagna? I contenuti restano ma non saranno più associati.')){state.campaigns=state.campaigns.filter((campaign)=>campaign.id!==id);state.posts.forEach((post)=>{if(post.campaignId===id)post.campaignId=''});saveSoon();renderView()}}
  if(action==='campaign-content'){contentStatus='all';contentQuery=getCampaign(id)?.name||'';setView('content')}
  if(action==='open-all-channels')CHANNELS.forEach((channel)=>window.open(channel.url,'_blank','noopener'))
  if(action==='clear-demo'){state.posts=state.posts.filter((post)=>!post.demo);state.campaigns=state.campaigns.filter((campaign)=>!campaign.demo);saveSoon();renderView();notify('Esempi rimossi.')}
  if(action==='reset-demo'){if(confirm('Ripristinare contenuti e campagna di esempio? I dati attuali verranno sostituiti.')){state=demoState();saveSoon();renderView();notify('Dati di esempio ripristinati.')}}
  if(action==='clear-all'){if(confirm('Eliminare contenuti, campagne, media e profili locali? Questa operazione non si può annullare.')){state={documentId:uuid(),workspaceName:'Il mio spazio',brandVoice:'',posts:[],campaigns:[],assets:[],profiles:Object.fromEntries(CHANNELS.map((channel)=>[channel.id,{handle:'',active:true}])),preferences:{}};saveSoon();renderView();notify('Dati locali eliminati.')}}
}

function handleDelegatedClick(event) {
  const action=event.target.closest('[data-action]')
  if(action){handleAction(action);return}
  const viewButton=event.target.closest('[data-view-link]')
  if(viewButton){if(viewButton.dataset.viewLink==='campaigns'&&viewButton.classList.contains('quick-card')){$('#campaignDialog').showModal();return}setView(viewButton.dataset.viewLink);return}
  const status=event.target.closest('[data-status-filter]')
  if(status){contentStatus=status.dataset.statusFilter;renderView();return}
}

function saveSettings(event) {
  event.preventDefault();const form=new FormData(event.currentTarget)
  state.workspaceName=String(form.get('workspaceName')||'Il mio spazio').trim()||'Il mio spazio';state.brandVoice=String(form.get('brandVoice')||'').trim();saveSoon();renderView();notify('Impostazioni salvate.')
}

function saveProfile(event) {
  const form=event.target.closest('[data-profile-form]');if(!form)return
  event.preventDefault();const data=new FormData(form),channel=form.dataset.profileForm
  state.profiles[channel]={handle:String(data.get('handle')||'').trim(),active:data.get('active')==='on'};saveSoon();renderView();notify(`Profilo ${CHANNEL_BY_ID[channel].name} aggiornato.`)
}

function initialize() {
  $$('.nav-link[data-view]').forEach((button)=>button.addEventListener('click',()=>setView(button.dataset.view)))
  $('#viewRoot').addEventListener('click',handleDelegatedClick)
  $('#viewRoot').addEventListener('submit',event=>{if(event.target.id==='settingsForm')saveSettings(event);else if(event.target.matches('[data-profile-form]'))saveProfile(event)})
  $('#viewRoot').addEventListener('change',event=>{if(event.target.id==='libraryUpload')addAssets(event.target.files);if(event.target.matches('[data-profile-form] input[name="active"]')){const form=event.target.closest('[data-profile-form]');state.profiles[form.dataset.profileForm].active=event.target.checked;saveSoon()}})
  $('#newPostButton').addEventListener('click',()=>openPostEditor())
  $('#importButton').addEventListener('click',()=>$('#importFile').click())
  $('#importFile').addEventListener('change',event=>importFile(event.target.files?.[0]))
  $('#exportButton').addEventListener('click',()=>$('#exportDialog').showModal())
  $('#exportJsonButton').addEventListener('click',exportJson)
  $('#exportCsvButton').addEventListener('click',exportCsv)
  $('#exportIcsButton').addEventListener('click',exportIcs)
  $('#postForm').addEventListener('submit',savePost)
  $('#postForm').addEventListener('input',updatePostPreview)
  $('#postForm').addEventListener('change',event=>{if(event.target.id==='postAsset'||event.target.name==='channels')renderPostAssetPreview();updatePostPreview()})
  $('#ideaButton').addEventListener('click',suggestCaption)
  $('#hashtagButton').addEventListener('click',suggestHashtags)
  $('#copyCaptionButton').addEventListener('click',()=>copyText($('#postCaption').value))
  $('#bestTimeButton').addEventListener('click',suggestBestTime)
  $('#uploadAssetButton').addEventListener('click',()=>$('#assetUpload').click())
  $('#assetUpload').addEventListener('change',event=>addAssets(event.target.files,true).then(()=>{event.target.value=''}))
  $('#campaignForm').addEventListener('submit',addCampaign)
  $('#metricsForm').addEventListener('submit',saveMetrics)
  $$('[data-close]').forEach(button=>button.addEventListener('click',()=>$('#'+button.dataset.close).close()))
  $('#exportDialog').addEventListener('click',event=>{if(event.target===$('#exportDialog'))$('#exportDialog').close()})
  installTutorial('Studio Social',[
    'Crea un contenuto, seleziona uno o più canali, aggiungi testo, media, obiettivo e data.',
    'Usa gli stati per spostare il contenuto da bozza a revisione, approvato, pianificato e pubblicato.',
    'Il suggeritore locale crea una struttura di testo e hashtag: modifica sempre il risultato prima di usarlo.',
    'Il calendario mostra le date dei post; esporta un file .ics per portarle nel tuo calendario abituale.',
    'Dopo la pubblicazione, registra copertura, impressioni, mi piace, commenti, salvataggi e clic nei Risultati.',
    'Campagne, profili e libreria media restano salvati sul dispositivo. Esporta JSON per creare un backup o CSV per analizzare i contenuti.',
    'Studio Social prepara e organizza i contenuti, ma non pubblica in automatico sui social.'
  ])
  renderView()
}

function closeModals(event) {
  if(event.key==='Escape')$$('dialog[open]').forEach(dialog=>dialog.close())
  if((event.ctrlKey||event.metaKey)&&event.key==='Enter'&&$('#postDialog').open)$('#postForm').requestSubmit()
}

function normalizeSocialState(loaded) {
  state = loaded || emptySocialState()
  state.documentId ||= uuid()
  state.posts ||= []
  state.campaigns ||= []
  state.assets ||= []
  state.profiles ||= Object.fromEntries(CHANNELS.map((channel) => [channel.id, { handle: '', active: true }]))
  state.workspaceName ||= 'Il mio spazio'
  return state
}

function applySocialWorkspace(snapshot) {
  normalizeSocialState(snapshot)
  renderView()
}

function start() {
  if(location.hostname.endsWith('chatgpt.site')){const brand=$('.brand');brand.href='/';brand.title='Torna alla dashboard Studio Suite'}
  document.addEventListener('keydown',closeModals)
  const installWelcome = () => { socialLaunch = installLaunchScreen({
    id: 'social', title: 'Benvenuto in Studio Social',
    description: 'Dai un nome al tuo spazio. Puoi provare un workspace dimostrativo o costruire la tua pianificazione da zero.',
    nameField: { label: 'Nome dello spazio o del brand', placeholder: 'Es. Studio Aurora', value: state.workspaceName === 'Il mio spazio' ? '' : state.workspaceName, maxLength: 60 },
    actions: [
      { title: 'Prova la versione demo', description: 'Contenuti, campagna e metriche di esempio', icon: '✦', primary: true, run: ({ name }) => startSocialWorkspace('demo', name) },
      { title: 'Crea da zero', description: 'Apri un workspace personale vuoto', icon: '+', run: ({ name }) => startSocialWorkspace('empty', name) },
      { title: 'Importa un backup', description: 'Carica un archivio JSON o un CSV', icon: '↑', run: ({ name }) => { state.workspaceName = name.trim(); saveSoon(); $('#importFile').click(); return true } }
    ],
    templates: [
      { title: 'Prima settimana', description: 'Campagna e tre tracce di contenuto', icon: '▦', run: ({ name }) => startSocialWorkspace('calendar-template', name) }
    ],
    onResume: ({ name }) => { if (name) { state.workspaceName = name.trim(); saveSoon(); renderView() } }
  }); return socialLaunch }
  const initializeWorkspace = (loaded) => {
    normalizeSocialState(loaded)
    initialize()
    installDraftHistoryUI({
      store: draftStore,
      productLabel: 'Social',
      getDocumentId: () => state.documentId,
      getTitle: () => state.workspaceName,
      onRestore: applySocialWorkspace,
      setStatus: (message) => { const label = $('#saveState'); if (label) label.textContent = message }
    })
    draftSyncUI = installDraftSyncUI({
      store: draftStore,
      product: 'social',
      getDocumentId: () => state.documentId,
      flushLocalSave: async () => { clearTimeout(saveTimer); return saveDraftNow() },
      onDocumentLoaded: (snapshot) => { applySocialWorkspace(snapshot); socialLaunch?.close() },
      onStatus: (message) => { const label = $('#saveState'); if (label) label.textContent = message },
      beforeSelector: '#newPostButton',
      buttonClass: 'button secondary'
    })
    installWelcome()
  }
  draftStore.loadActive(emptySocialState()).then(initializeWorkspace).catch(() => initializeWorkspace(emptySocialState()))
}

function closeOtherDialog(dialogId) { const dialog=$('#'+dialogId);if(dialog.open)dialog.close() }
start()

