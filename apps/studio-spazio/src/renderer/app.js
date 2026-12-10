import { installLaunchScreen } from "../../../../packages/studio-core/src/launch-screen.js";
import { installProofreading } from "../../../../packages/studio-core/src/proofreading.js";
import { installTutorial } from "../../../../packages/studio-core/src/tutorial.js";
import { createLocalDraftStore } from "../../../../packages/studio-core/src/local-draft-store.js";
import { installDraftSyncUI } from "../../../../packages/studio-core/src/draft-sync-ui.js";
import { HISTORY_TOTAL_BYTES, HISTORY_VERSION_BYTES, HISTORY_VERSION_LIMIT, estimateHistoryBytes, historyFingerprint, planHistoryRetention } from "./history-utils.js";
import { buildGanttData, formatDuration, normalizeSpaceSnapshot, taskElapsedMs, taskStatus } from "./project-utils.js";

installProofreading();
const DB_NAME = "spazio-agenda-v1";
const STORES = ["notes", "tasks", "events", "recordings", "projects", "timeEntries"];
const DATA_STORES = [...STORES, "meta", "attachments"];
const HISTORY_STORE = "history";
const SPACE_SYNC_DOCUMENT_ID = "spazio-workspace";
const spaceSyncStore = createLocalDraftStore({ product: "spazio" });
let draftSyncUI = null;
let syncSnapshotTimer = null;
let syncSnapshotCapturePaused = false;
let historyCapturePaused = false;
let historyRestoreInProgress = false;
const dbPromise = new Promise((resolve, reject) => {
  const request = indexedDB.open(DB_NAME, 5);
  request.onupgradeneeded = () => [...DATA_STORES, HISTORY_STORE].forEach(name => {
    if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: "id" });
  });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const db = async (store, mode = "readonly") => (await dbPromise).transaction(store, mode).objectStore(store);
const all = async store => new Promise((resolve, reject) => { const r = db(store).then(s => { const q=s.getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error); }); r.catch(reject); });
async function readSpaceSnapshot() {
  const database = await dbPromise;
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(DATA_STORES, "readonly");
    const snapshot = {};
    for (const name of DATA_STORES) {
      const request = transaction.objectStore(name).getAll();
      request.onsuccess = () => { snapshot[name] = request.result; };
      request.onerror = () => reject(request.error);
    }
    transaction.oncomplete = () => resolve(snapshot);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Lettura dell'archivio interrotta"));
  });
}
async function captureSpaceHistory(title = "Prima della modifica") {
  if (historyCapturePaused || historyRestoreInProgress) return true;
  try {
    const content = await readSpaceSnapshot();
    const sizeBytes = estimateHistoryBytes(content);
    if (sizeBytes > HISTORY_VERSION_BYTES) return false;
    const fingerprint = await historyFingerprint(content);
    const database = await dbPromise;
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(HISTORY_STORE, "readwrite");
      const store = transaction.objectStore(HISTORY_STORE);
      let captured = false;
      const request = store.getAll();
      request.onsuccess = () => {
        const plan = planHistoryRetention(request.result, { sizeBytes, fingerprint });
        if (!plan.accepted || plan.duplicate) return;
        for (const id of plan.deleteIds) store.delete(id);
        store.put({ id: crypto.randomUUID(), title, createdAt: new Date().toISOString(), content, sizeBytes, fingerprint });
        captured = true;
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(captured);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("Salvataggio della cronologia interrotto"));
    });
  } catch (error) {
    console.warn("Cronologia Spazio:", error);
    return false;
  }
}
async function listSpaceHistory() {
  return (await all(HISTORY_STORE)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
async function applySpaceSnapshot(snapshot) {
  const normalized = normalizeSpaceSnapshot(snapshot);
  const database = await dbPromise;
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(DATA_STORES, "readwrite");
    for (const name of DATA_STORES) {
      const store = transaction.objectStore(name);
      store.clear();
      for (const item of normalized[name]) store.put(item);
    }
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Ripristino interrotto"));
  });
}
async function restoreSpaceHistory(id) {
  const version = (await listSpaceHistory()).find(item => item.id === id);
  if (!version) throw new Error("Questa versione non è più disponibile.");
  if (!await captureSpaceHistory("Versione corrente prima del ripristino")) {
    throw new Error("Lo stato corrente supera il limite disponibile per la cronologia: non è stato modificato.");
  }
  historyRestoreInProgress = true;
  try {
    await applySpaceSnapshot(version.content);
  } finally {
    historyRestoreInProgress = false;
  }
  scheduleSpaceSyncSnapshot();
  return true;
}
async function openSpaceHistory() {
  const dialog = document.querySelector("#history-dialog");
  const versions = await listSpaceHistory();
  dialog.innerHTML = `<div class="dialog-header"><h2>Cronologia di Spazio</h2><button type="button" class="small-icon" data-history-close aria-label="Chiudi">×</button></div><div class="dialog-body"><p class="history-help">Le versioni sono salvate solo su questo dispositivo. Conserviamo fino a ${HISTORY_VERSION_LIMIT} versioni entro ${Math.round(HISTORY_TOTAL_BYTES / 1024 / 1024)} MB; una modifica che supera ${Math.round(HISTORY_VERSION_BYTES / 1024 / 1024)} MB non viene archiviata.</p>${versions.length ? `<div class="history-list">${versions.map(version => `<article class="history-entry"><div><strong>${esc(version.title || "Versione salvata")}</strong><time>${esc(new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" }).format(new Date(version.createdAt)))}</time><small>${Math.max(1, Math.round((version.sizeBytes || 0) / 1024))} KB</small></div><button type="button" class="secondary-button" data-history-restore="${esc(version.id)}">Ripristina</button></article>`).join("")}</div>` : `<div class="empty-state">Non ci sono ancora versioni da ripristinare. La cronologia si crea quando modifichi i tuoi dati.</div>`}</div><div class="dialog-footer"><button type="button" class="secondary-button" data-history-close>Chiudi</button></div>`;
  dialog.querySelectorAll("[data-history-close]").forEach(button => button.onclick = () => dialog.close());
  dialog.querySelectorAll("[data-history-restore]").forEach(button => button.onclick = async () => {
    if (!window.confirm("Ripristinare questa versione? Lo stato corrente verrà conservato nella cronologia.")) return;
    button.disabled = true;
    try {
      await restoreSpaceHistory(button.dataset.historyRestore);
      dialog.close();
      await render();
      toast("Versione ripristinata");
    } catch (error) {
      button.disabled = false;
      toast(error.message || "Non è stato possibile ripristinare la versione");
    }
  });
  dialog.showModal();
}
const save = async (store, value) => new Promise(async (resolve, reject) => {
  try {
    await captureSpaceHistory(value?.title ? `Prima della modifica: ${value.title}` : "Prima della modifica");
    const q = (await db(store, "readwrite")).put(value);
    q.onsuccess = () => { resolve(value); scheduleSpaceSyncSnapshot(); };
    q.onerror = () => reject(q.error);
  } catch (error) { reject(error); }
});
const remove = async (store, id) => new Promise(async (resolve, reject) => {
  try {
    await captureSpaceHistory("Prima dell'eliminazione");
    const q = (await db(store, "readwrite")).delete(id);
    q.onsuccess = () => { resolve(); scheduleSpaceSyncSnapshot(); };
    q.onerror = () => reject(q.error);
  } catch (error) { reject(error); }
});
window.spazioLocal = { stores: STORES, all, save, remove, listHistory: listSpaceHistory, restoreHistory: restoreSpaceHistory };
async function persistSpaceSyncSnapshot({ force = false } = {}) {
  const existing = await spaceSyncStore.getDraftRecord(SPACE_SYNC_DOCUMENT_ID);
  if (!force && (!existing || existing.sync?.status === "local-only")) return null;
  const content = {
    documentId: SPACE_SYNC_DOCUMENT_ID,
    format: "spazio-workspace-v1",
    profileName: localStorage.getItem("spazio-profile-name")?.trim().slice(0, 80) || "",
    data: await readSpaceSnapshot()
  };
  const title = content.profileName ? `Spazio di ${content.profileName}` : "Il mio Spazio";
  const record = await spaceSyncStore.save(content, { title });
  draftSyncUI?.notifyLocalSave(record);
  return record;
}
function scheduleSpaceSyncSnapshot() {
  if (syncSnapshotCapturePaused || historyRestoreInProgress) return;
  clearTimeout(syncSnapshotTimer);
  syncSnapshotTimer = setTimeout(() => {
    void persistSpaceSyncSnapshot().catch(error => console.warn("Sincronizzazione Spazio:", error));
  }, 450);
}
const $ = (s, root=document) => root.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const RICH_TAGS = new Set(["B","STRONG","I","EM","MARK","UL","OL","LI","P","BR","DIV"]);
const HIGHLIGHT_COLORS = {yellow:"#fff29a",green:"#c9edca",blue:"#c9e2ff",pink:"#ffd6e7",orange:"#ffdfb5",purple:"#e5d5ff"};
const HIGHLIGHT_LABELS = {yellow:"Giallo",green:"Verde",blue:"Blu",pink:"Rosa",orange:"Arancione",purple:"Viola"};
function cleanRichHtml(html="") {
  const doc=new DOMParser().parseFromString(String(html),"text/html");
  const colorFor=(color)=>{const value=String(color||"").trim().toLowerCase();for(const [name,hex] of Object.entries(HIGHLIGHT_COLORS)){const rgb=hex.slice(1).match(/../g).map(n=>parseInt(n,16));if(value===hex||value===`rgb(${rgb.join(", ")})`||value===`rgb(${rgb.join(",")})`||(name==="yellow"&&value==="yellow"))return name;}return "";};
  const copy=(node,parent)=>{for(const child of [...node.childNodes]){if(child.nodeType===Node.TEXT_NODE){parent.append(doc.createTextNode(child.nodeValue||""));continue;}if(child.nodeType!==Node.ELEMENT_NODE)continue;const name=child.tagName;if(name==="SPAN"){const style=child.getAttribute("style")||"",match=style.match(/background-color\s*:\s*(#[\da-f]{3,6}|rgb\([^)]*\)|yellow)/i),color=match&&colorFor(match[1]);if(color){const mark=doc.createElement("mark");mark.dataset.color=color;copy(child,mark);parent.append(mark);continue;}}if(!RICH_TAGS.has(name)){if(!["SCRIPT","STYLE","IFRAME","OBJECT"].includes(name))copy(child,parent);continue;}const element=doc.createElement(name.toLowerCase());if(name==="MARK")element.dataset.color=colorFor(child.dataset.color)||"yellow";copy(child,element);parent.append(element);}};
  const safe=doc.createElement("div");copy(doc.body,safe);return safe.innerHTML;
}
const richText = html => {const doc=new DOMParser().parseFromString(cleanRichHtml(html),"text/html");return (doc.body.textContent||"").replace(/\n{3,}/g,"\n\n").trim();};
const editorHtml = value => /<\/?(?:b|strong|i|em|mark|ul|ol|li|p|br|div)\b/i.test(String(value||""))?cleanRichHtml(value):esc(value||"").replace(/\r?\n/g,"<br>");
const richEditor = (id,value,placeholder) => `<div class="rich-editor"><div class="rich-toolbar" role="toolbar" aria-label="Formattazione testo"><button type="button" data-rich-command="bold" aria-label="Grassetto" title="Grassetto"><strong>B</strong></button><button type="button" data-rich-command="italic" aria-label="Corsivo" title="Corsivo"><em>I</em></button><span class="highlight-palette" role="group" aria-label="Colore evidenziatore">${Object.entries(HIGHLIGHT_COLORS).map(([name,hex])=>`<button type="button" class="highlight-swatch" data-rich-highlight="${name}" style="--swatch:${hex}" aria-label="Evidenzia in ${HIGHLIGHT_LABELS[name]}" title="${HIGHLIGHT_LABELS[name]}"></button>`).join("")}</span><button type="button" data-rich-command="insertUnorderedList" aria-label="Elenco puntato" title="Elenco puntato">•≡</button></div><div id="${id}" class="rich-input" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="${esc(placeholder)}">${editorHtml(value)}</div></div>`;
const COLOR_OPTIONS = {green:{label:"Verde",hex:"#5c8d62",pale:"#edf4ed"},blue:{label:"Blu",hex:"#5484bc",pale:"#edf3fa"},orange:{label:"Arancione",hex:"#d5804e",pale:"#fbf0e8"},purple:{label:"Viola",hex:"#8d6db0",pale:"#f3eef8"},red:{label:"Rosso",hex:"#ce6660",pale:"#faeeee"},yellow:{label:"Giallo",hex:"#c3a330",pale:"#f8f4df"}};
const colorStyle = (color,kind="dot") => {const value=COLOR_OPTIONS[color];return value?kind==="event"?`background:${value.pale};color:${value.hex};border-left:3px solid ${value.hex}`:`background:${value.hex}`:"";};
const colorField = selected => `<div class="form-field"><label for="f-color">Colore di classificazione</label><select id="f-color"><option value="">Nessun colore</option>${Object.entries(COLOR_OPTIONS).map(([key,value])=>`<option value="${key}" ${selected===key?"selected":""}>${value.label}</option>`).join("")}</select></div>`;
const uid = () => crypto.randomUUID();
const localDate = d => { const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");return `${y}-${m}-${day}`; };
const today = localDate(new Date());
const fmtDate = (s, opts={day:"numeric",month:"short"}) => s ? new Intl.DateTimeFormat("it-IT",opts).format(new Date(`${s}T12:00:00`)) : "";
let view="oggi", calendarMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1), toastTimer, taskTimerTicker;
let reminderTimer;
const toast = message => {const el=$("#toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2400);};
async function enableNotifications(){if(!("Notification" in window))return false;try{const permission=Notification.permission==="default"?await Notification.requestPermission():Notification.permission;return permission==="granted";}catch{return false;}}
async function checkDueReminders(){clearTimeout(reminderTimer);try{if("Notification" in window&&Notification.permission==="granted"){for(const store of ["tasks","events"]){for(const item of await all(store)){if(!item.reminderAt||item.reminderSent||(store==="tasks"&&item.done)||new Date(item.reminderAt).getTime()>Date.now())continue;const title=store==="events"?"Evento in calendario":"Attività da ricordare";const options={body:item.title||"Hai un promemoria",tag:`spazio-${store}-${item.id}`,data:{url:location.href}};let shown=false;try{const reg=await navigator.serviceWorker?.getRegistration();if(reg){await reg.showNotification(title,options);shown=true;}}catch{}if(!shown)try{new Notification(title,options);shown=true;}catch{}if(shown){item.reminderSent=true;await save(store,item);}}}}}catch(error){console.warn("Promemoria Spazio:",error);}reminderTimer=setTimeout(checkDueReminders,30000);}
function reminderInputValue(value){if(!value)return"";if(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))return value;const date=new Date(value);if(Number.isNaN(date.getTime()))return"";return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
const eventStarts=e=>e.startDate||e.date;
const eventEnds=e=>e.endDate||e.startDate||e.date;
const eventOccursOn=(e,date)=>!!eventStarts(e)&&eventStarts(e)<=date&&eventEnds(e)>=date;
const profileName=()=>localStorage.getItem("spazio-profile-name")?.trim()||"";
function updateProfileButton(){const button=$("#profile-button"),name=profileName();if(button){button.textContent=name?Array.from(name)[0].toLocaleUpperCase("it-IT"):"?";button.setAttribute("aria-label",name?`Profilo di ${name}`:"Imposta il tuo nome");button.title=name?`Profilo di ${name}`:"Imposta il tuo nome";}}
function openProfile(required=false){const d=$("#profile-dialog");d.innerHTML=`<form id="profile-form"><div class="dialog-header"><h2>${required?"Benvenuto in Spazio":"Il tuo profilo"}</h2>${required?"":"<button type=\"button\" class=\"small-icon\" data-profile-close aria-label=\"Chiudi\">×</button>"}</div><div class="dialog-body"><p style="margin-top:0;font-size:12px;color:#777d74">${required?"Come ti chiami? Useremo il tuo nome per salutarti nella home.":"Modifica il nome che appare nel saluto della home."}</p><div class="form-field"><label for="profile-name">Il tuo nome</label><input id="profile-name" maxlength="80" required autocomplete="given-name" value="${esc(profileName())}" placeholder="Scrivi il tuo nome"></div><p class="install-hint">Il nome viene salvato solo in questo browser.</p></div><div class="dialog-footer">${required?"":"<button type=\"button\" class=\"secondary-button\" data-profile-close>Annulla</button>"}<button class="primary-button" type="submit">${required?"Continua":"Salva"}</button></div></form>`;d.querySelectorAll("[data-profile-close]").forEach(b=>b.onclick=()=>d.close());d.oncancel=e=>{if(required)e.preventDefault();};$("#profile-form",d).onsubmit=e=>{e.preventDefault();const name=$("#profile-name",d).value.trim();if(!name)return;localStorage.setItem("spazio-profile-name",name);d.close();updateProfileButton();render();};d.showModal();setTimeout(()=>$("#profile-name",d)?.focus(),50);}
async function shareApp(){const data={title:"Spazio",text:"Ti condivido il link della mia app Spazio. Avrai il tuo spazio privato: i miei appunti non vengono condivisi.",url:location.origin+location.pathname};try{if(navigator.share){await navigator.share(data);return;}await navigator.clipboard.writeText(data.url);toast("Link dell’app copiato. Ognuno avrà il proprio spazio privato.");}catch(error){if(error?.name==="AbortError")return;window.prompt("Copia questo link per condividerlo",data.url);}}
const changeView = next => {view=next;document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view===view));$("#view-breadcrumb").textContent={oggi:"Oggi",calendario:"Calendario",attivita:"Attività",bacheca:"Bacheca",progetti:"Progetti",note:"Appunti",registrazioni:"Registrazioni"}[view];render();};
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>changeView(b.dataset.view)));

async function render(){
  const [notes,tasks,events,recordings,projects,timeEntries]=await Promise.all(STORES.map(all));
  $("#task-count").textContent=tasks.filter(t=>!t.done).length;
  const content=$("#content");
  if(view==="oggi") content.innerHTML=renderToday(notes,tasks,events,recordings);
  if(view==="calendario") content.innerHTML=renderCalendar(events,tasks);
  if(view==="attivita") content.innerHTML=renderTasks(tasks,projects);
  if(view==="bacheca") content.innerHTML=renderKanban(tasks,projects);
  if(view==="progetti") content.innerHTML=renderProjects(projects,tasks,timeEntries);
  if(view==="note") content.innerHTML=renderNotes(notes);
  if(view==="registrazioni") content.innerHTML=renderRecordings(recordings);
  updateProfileButton();
  bindContent();
  checkDueReminders();
}
const heading=(eyebrow,title,sub,action,label)=>`<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${sub}</p></div><button class="primary-button" data-action="${action}">＋ &nbsp;${label}</button></div>`;
const empty=(icon,text)=>`<div class="empty-state"><div class="empty-icon">${icon}</div>${text}</div>`;
const STATUS_LABELS={todo:"Da fare","in-progress":"In corso",done:"Completata"};
const projectName=(projectId,projects)=>projects.find(project=>project.id===projectId)?.title||"Senza progetto";
const timerControl=(task)=>`<span class="timer-value" data-time-spent="${Math.round(Number(task.timeSpentMs)||0)}" data-timer-start="${task.timerStartedAt?Date.parse(task.timerStartedAt):""}">${formatDuration(taskElapsedMs(task))}</span><button type="button" class="timer-button ${task.timerStartedAt?"is-running":""}" data-toggle-timer="${esc(task.id)}">${task.timerStartedAt?"■ Ferma":"▶ Avvia"}</button>`;
const taskRows=(tasks,limit=20)=>{const list=tasks.filter(t=>!t.done).sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999")).slice(0,limit);return list.length?list.map(t=>`<div class="task-row"><button class="circle-check" data-toggle-task="${t.id}" aria-label="Completa attività"></button><span class="color-dot" style="${colorStyle(t.color)}" title="${COLOR_OPTIONS[t.color]?.label||"Nessun colore"}"></span><span class="task-text">${esc(t.title)}</span><span class="task-due">${t.due?fmtDate(t.due):""}</span></div>`).join(""):empty("✓","Nessuna attività in sospeso. Bello così.");};
const eventRows=(events,date)=>{const list=events.filter(e=>eventOccursOn(e,date)).sort((a,b)=>(a.time||"").localeCompare(b.time||""));return list.length?list.map(e=>`<div class="event-row"><div class="event-time">${esc(e.time||"Tutto il giorno")}</div><div class="event-marker" style="background:${COLOR_OPTIONS[e.color]?.hex||"#d78d67"}"></div><div><div class="event-title">${esc(e.title)}</div><div class="event-caption">${esc(e.place||e.description||"")}</div></div></div>`).join(""):empty("◷","Nessun appuntamento in agenda.");};
function renderToday(notes,tasks,events,recordings){const d=new Date();const weekday=new Intl.DateTimeFormat("it-IT",{weekday:"long"}).format(d);const month=new Intl.DateTimeFormat("it-IT",{month:"long",year:"numeric"}).format(d);const recent=notes.sort((a,b)=>b.updated.localeCompare(a.updated)).slice(0,3);const name=profileName();const greeting=name?`Buongiorno, ${esc(name)}`:"Buongiorno";return `${heading(`${weekday.toLocaleUpperCase("it-IT")}  ·  IL TUO SPAZIO`,greeting,"Ecco cosa c’è in programma.","note","Nuovo appunto")}<div class="dashboard-grid"><section class="card"><div class="card-heading"><h2>La tua giornata</h2><button class="subtle-link" data-go="calendario">Apri calendario →</button></div><div class="date-banner"><div class="date-number">${d.getDate()}</div><div class="date-detail"><strong>${esc(weekday[0].toUpperCase()+weekday.slice(1))}</strong><span>${esc(month[0].toUpperCase()+month.slice(1))}</span></div></div>${eventRows(events,today)}</section><section class="card"><div class="card-heading"><h2>Da fare</h2><button class="subtle-link" data-go="attivita">Tutte →</button></div>${taskRows(tasks,5)}<button class="subtle-link" data-action="task" style="margin-top:9px">＋ Aggiungi un’attività</button></section></div><div class="grid two-col"><section class="card"><div class="card-heading"><h2>Appunti recenti</h2><button class="subtle-link" data-go="note">Vedi tutti →</button></div>${recent.length?recent.map(n=>`<div class="note-row" data-edit="notes:${n.id}"><div class="note-icon">▤</div><div><div class="note-title">${esc(n.title)}</div><div class="note-preview">${esc(richText(n.body).slice(0,90)||"Ancora nessun testo…")}</div></div></div>`).join(""):empty("▤","I tuoi appunti appariranno qui.")}</section><section class="card"><div class="card-heading"><h2>Registrazioni e trascrizioni</h2><button class="subtle-link" data-go="registrazioni">Apri →</button></div>${recordings.length?`<div class="note-row"><div class="note-icon">◉</div><div><div class="note-title">${recordings.length} ${recordings.length===1?"registrazione":"registrazioni"}</div><div class="note-preview">Importa trascrizioni e audio delle riunioni Teams.</div></div></div>`:empty("◉","Importa l’audio o la trascrizione di una riunione Teams.")}</section></div>`;}
function renderCalendar(events,tasks){
  const first=new Date(calendarMonth),year=first.getFullYear(),month=first.getMonth(),offset=(first.getDay()+6)%7,last=new Date(year,month+1,0).getDate(),prevDays=new Date(year,month,0).getDate(),days=[];
  for(let i=0;i<42;i++){
    let n=i-offset+1,dt,out=false;
    if(n<1){dt=new Date(year,month-1,prevDays+n);out=true;}else if(n>last){dt=new Date(year,month+1,n-last);out=true;}else dt=new Date(year,month,n);
    const iso=localDate(dt),dayEvents=events.filter(e=>eventOccursOn(e,iso)),dayTasks=tasks.filter(t=>t.due===iso).sort((a,b)=>Number(a.done)-Number(b.done));
    const items=[...dayEvents.map(e=>({kind:"event",title:e.title,time:e.time,id:e.id,color:e.color})),...dayTasks.map(t=>({kind:"task",title:t.title,id:t.id,done:t.done,color:t.color}))];
    const visible=items.slice(0,3).map(item=>item.kind==="task"?`<button type="button" class="day-task ${item.done?"done":""}" data-edit="tasks:${item.id}" title="${esc(item.title)}" style="--item-color:${COLOR_OPTIONS[item.color]?.hex||"#98775d"};--item-pale:${COLOR_OPTIONS[item.color]?.pale||"#f5efe8"}">${item.done?"✓":"□"} ${esc(item.title)}</button>`:`<button type="button" class="day-event" data-edit="events:${item.id}" title="${esc(item.title)}" style="${colorStyle(item.color,"event")}">${esc(item.time?item.time+" ":"")}${esc(item.title)}</button>`).join("");
    const more=items.length>3?`<div class="day-more">+${items.length-3}</div>`:"";
    days.push(`<div class="day-cell ${out?"outside":""}" data-new-event="${iso}"><div class="day-head"><div class="day-num ${iso===today?"today":""}">${dt.getDate()}</div><button type="button" class="day-add-task" data-new-task="${iso}" aria-label="Aggiungi attività il ${iso}" title="Aggiungi attività">＋</button></div>${visible}${more}</div>`);
  }
  const label=new Intl.DateTimeFormat("it-IT",{month:"long",year:"numeric"}).format(first);
  return `${heading("PIANIFICA","Calendario","Appuntamenti e attività con scadenza nello stesso calendario.","event","Nuovo evento")}<div class="toolbar"><div class="month-nav"><button data-month="-1" aria-label="Mese precedente">‹</button><strong>${esc(label[0].toUpperCase()+label.slice(1))}</strong><button data-month="1" aria-label="Mese successivo">›</button></div><button class="secondary-button" data-month="today">Oggi</button><button class="secondary-button" data-action="task">＋ Nuova attività</button></div><div class="calendar">${["Lun","Mar","Mer","Gio","Ven","Sab","Dom"].map(x=>`<div class="weekday">${x}</div>`).join("")}${days.join("")}</div>`;
}
function renderTasks(tasks,projects=[]){
  const active=tasks.filter(task=>taskStatus(task)!=="done").sort((a,b)=>(a.due||"9999").localeCompare(b.due||"9999"));
  const done=tasks.filter(task=>taskStatus(task)==="done");
  const rows=list=>list.length?`<div class="list-card">${list.map(task=>`<div class="list-entry"><button class="circle-check ${taskStatus(task)==="done"?"done":""}" data-toggle-task="${esc(task.id)}" aria-label="Completa attività">${taskStatus(task)==="done"?"✓":""}</button><span class="color-dot" style="${colorStyle(task.color)}" title="${COLOR_OPTIONS[task.color]?.label||"Nessun colore"}"></span><div class="entry-main"><div class="entry-title ${taskStatus(task)==="done"?"task-text done":""}">${esc(task.title)}</div><div class="entry-meta">${task.due?`Scadenza ${fmtDate(task.due,{day:"numeric",month:"long",year:"numeric"})}`:"Nessuna scadenza"} · ${esc(projectName(task.projectId,projects))} · ${timerControl(task)}</div>${task.description?`<div class="rich-preview">${cleanRichHtml(task.description)}</div>`:""}</div><button class="small-icon" data-edit="tasks:${esc(task.id)}" aria-label="Modifica">✎</button><button class="small-icon" data-delete="tasks:${esc(task.id)}" aria-label="Elimina">×</button></div>`).join("")}</div>`:empty("✓",list===active?"Nessuna attività in sospeso.":"Ancora nessuna attività completata.");
  return `${heading("LE TUE COSE DA FARE","Attività","Organizza le priorità, assegnale a un progetto e registra il tempo.","task","Nuova attività")}<div class="toolbar"><button class="secondary-button" data-go="bacheca">Apri bacheca Kanban →</button><button class="secondary-button" data-go="progetti">Apri progetti →</button></div><h2 class="section-title" style="margin:23px 0 12px">Da fare <span class="tag">${active.length}</span></h2>${rows(active)}<h2 class="section-title" style="margin:26px 0 12px">Completate <span class="tag">${done.length}</span></h2>${rows(done)}`;
}
function renderKanban(tasks,projects=[]){
  const statuses=["todo","in-progress","done"];
  const columns=statuses.map(status=>{
    const list=tasks.filter(task=>taskStatus(task)===status);
    const cards=list.length?list.map(task=>`<article class="kanban-card" draggable="true" data-kanban-card="${esc(task.id)}"><div class="kanban-card-top"><span class="color-dot" style="${colorStyle(task.color)}"></span><button class="small-icon" data-edit="tasks:${esc(task.id)}" aria-label="Modifica ${esc(task.title)}">✎</button></div><button class="kanban-title" data-edit="tasks:${esc(task.id)}">${esc(task.title)}</button><div class="entry-meta">${esc(projectName(task.projectId,projects))}${task.due?` · ${fmtDate(task.due,{day:"numeric",month:"short"})}`:""}</div><div class="kanban-card-footer">${timerControl(task)}<select aria-label="Sposta ${esc(task.title)}" data-task-status="${esc(task.id)}">${statuses.map(option=>`<option value="${option}" ${taskStatus(task)===option?"selected":""}>${STATUS_LABELS[option]}</option>`).join("")}</select></div></article>`).join(""):`<div class="kanban-empty">Trascina qui un’attività</div>`;
    return `<section class="kanban-column" data-drop-status="${status}"><header><h2>${STATUS_LABELS[status]}</h2><span class="tag">${list.length}</span></header><div class="kanban-cards">${cards}</div></section>`;
  }).join("");
  return `${heading("AVANZAMENTO","Bacheca Kanban","Sposta le attività tra le fasi trascinandole oppure usa il menu accessibile su ogni scheda.","task","Nuova attività")}<div class="toolbar"><button class="secondary-button" data-go="attivita">Elenco attività</button><button class="secondary-button" data-go="progetti">Progetti e Gantt</button></div><div class="kanban-board">${columns}</div>`;
}
function renderProjects(projects,tasks,timeEntries=[]){
  const cards=projects.length?projects.slice().sort((a,b)=>(b.updated||"").localeCompare(a.updated||"")).map(project=>{
    const items=tasks.filter(task=>task.projectId===project.id);
    const done=items.filter(task=>taskStatus(task)==="done").length;
    const duration=items.reduce((sum,task)=>sum+taskElapsedMs(task),0);
    const storedDuration=items.reduce((sum,task)=>sum+Math.max(0,Number(task.timeSpentMs)||0),0);
    const activeTask=items.find(task=>task.timerStartedAt);
    const gantt=buildGanttData(items);
    const planned=gantt.rows.map(row=>`<div class="gantt-row"><span class="gantt-title">${esc(row.title)}</span><span class="gantt-dates">${fmtDate(row.startDate)}${row.startDate===row.endDate?"":` – ${fmtDate(row.endDate)}`}</span><div class="gantt-track"><span class="gantt-bar status-${row.status}" style="left:${row.left}%;width:${row.width}%" title="${esc(row.title)} · ${fmtDate(row.startDate)} – ${fmtDate(row.endDate)}"></span></div></div>`).join("");
    const unplanned=items.filter(task=>!task.startDate&&!task.due).length;
    const timeline=gantt.rows.length?`<div class="gantt-wrap"><div class="gantt-scale"><span>Inizio ${fmtDate(gantt.rangeStart,{day:"numeric",month:"short"})}</span><span>Fine ${fmtDate(gantt.rangeEnd,{day:"numeric",month:"short"})}</span></div>${planned}</div>${unplanned?`<div class="install-hint">${unplanned} ${unplanned===1?"attività senza date":"attività senza date"}: aggiungi inizio o scadenza per visualizzarle.</div>`:""}`:empty("▱","Aggiungi inizio o scadenza alle attività per vederle nel Gantt.");
    return `<article class="project-card"><header class="project-card-header"><div><div class="eyebrow">PROGETTO</div><h2>${esc(project.title)}</h2><p>${esc(project.description||"Nessuna descrizione")}</p></div><div class="project-actions"><button class="small-icon" data-edit="projects:${esc(project.id)}" aria-label="Modifica progetto">✎</button><button class="small-icon" data-delete="projects:${esc(project.id)}" aria-label="Elimina progetto">×</button></div></header><div class="project-stats"><span>${done}/${items.length} attività completate</span><span><span class="timer-value" data-time-spent="${storedDuration}" data-timer-start="${activeTask?Date.parse(activeTask.timerStartedAt):""}">${formatDuration(duration)}</span> registrati</span></div><div class="project-progress"><span style="width:${items.length?done/items.length*100:0}%"></span></div><div class="gantt-heading"><h3>Programma</h3>${gantt.rows.length?`<span>${fmtDate(gantt.rangeStart)} – ${fmtDate(gantt.rangeEnd)}</span>`:""}</div>${timeline}<div class="project-footer"><button class="secondary-button" data-new-project-task="${esc(project.id)}">＋ Attività nel progetto</button><button class="subtle-link" data-go="bacheca">Apri bacheca →</button></div></article>`;
  }).join(""):`<section class="card">${empty("▦","Crea un progetto per raccogliere attività, scadenze e ore nello stesso posto.")}</section>`;
  const logged=tasks.reduce((sum,task)=>sum+taskElapsedMs(task),0);
  return `${heading("LAVORO ORGANIZZATO","Progetti","Gestisci piccoli progetti, controlla il tempo e pianifica le attività con un Gantt leggero.","project","Nuovo progetto")}<div class="project-summary"><div><strong>${projects.length}</strong><span>${projects.length===1?"progetto":"progetti"}</span></div><div><strong>${tasks.length}</strong><span>${tasks.length===1?"attività":"attività"}</span></div><div><strong class="timer-value" data-time-spent="${tasks.reduce((sum,task)=>sum+Math.max(0,Number(task.timeSpentMs)||0),0)}" data-timer-start="${tasks.find(task=>task.timerStartedAt)?Date.parse(tasks.find(task=>task.timerStartedAt).timerStartedAt):""}">${formatDuration(logged)}</strong><span>tempo registrato</span></div><div><strong>${timeEntries.length}</strong><span>sessioni registrate</span></div></div><div class="project-list">${cards}</div>`;
}
function renderNotes(notes){notes.sort((a,b)=>b.updated.localeCompare(a.updated));return `${heading("IL TUO TACCUINO","Appunti","Idee, decisioni e pensieri raccolti in un unico posto.","note","Nuovo appunto")}<div class="toolbar"><input class="search-field" id="note-filter" placeholder="Cerca nei tuoi appunti…" aria-label="Cerca appunti"></div><div id="note-list">${noteList(notes)}</div>`;}
function noteList(notes){return notes.length?`<div class="list-card">${notes.map(n=>`<div class="list-entry"><div class="note-icon">▤</div><div class="entry-main" data-edit="notes:${n.id}" style="cursor:pointer"><div class="entry-title">${esc(n.title)}</div><div class="entry-meta">Modificato ${fmtDate(n.updated.slice(0,10),{day:"numeric",month:"short"})}</div><div class="entry-preview">${esc(richText(n.body).slice(0,240))}</div></div><button class="small-icon" data-edit="notes:${n.id}" aria-label="Modifica">✎</button><button class="small-icon" data-delete="notes:${n.id}" aria-label="Elimina">×</button></div>`).join("")}</div>`:empty("▤","Nessun appunto ancora. Crea il primo.");}
function renderRecordings(records){records.sort((a,b)=>b.created.localeCompare(a.created));return `${heading("RIUNIONI E IDEE","Registrazioni","Organizza audio e trascrizioni, comprese quelle di Teams.","import-record","＋ &nbsp;Importa file")}<div class="record-banner"><div><strong>Importa da Microsoft Teams</strong><p>Carica l’audio o il file di trascrizione (.vtt o .txt) scaricato da Teams.</p></div><button class="secondary-button" data-action="import-record">Scegli file</button></div><div class="card" style="margin-bottom:17px"><div class="card-heading"><h2>Registra un audio</h2><span id="recording-clock" class="recording-time"></span></div><p style="font-size:11px;color:#858980;margin:0 0 14px">Registra con il microfono. Su PC puoi aggiungere anche l’audio del computer, ad esempio quello di Teams.</p><label style="display:flex;align-items:center;gap:9px;font-size:11px;color:#555c53;margin:0 0 14px"><input type="checkbox" id="record-system-audio"> Includi anche l’audio del computer</label><button class="primary-button" id="record-start">● &nbsp;Avvia registrazione</button><button class="danger-button" id="record-stop" hidden>■ &nbsp;Termina registrazione</button><div class="install-hint">Per l’audio del computer, nella finestra di condivisione scegli lo schermo e attiva “Condividi audio di sistema”. Il video dello schermo non viene registrato. La disponibilità dipende da browser e dispositivo; su Android potrebbe non essere supportata.</div></div><div class="list-card">${records.length?records.map(r=>`<div class="list-entry"><div class="note-icon">◉</div><div class="entry-main"><div class="entry-title">${esc(r.title)}</div><div class="entry-meta">${fmtDate(r.created.slice(0,10),{day:"numeric",month:"long",year:"numeric"})} · ${r.source==="teams"?"Importato da Teams":r.source==="microphone"?"Registrazione microfono":r.source==="computer"?"Audio PC e microfono":"File importato"}</div>${r.blob?`<audio class="recording-audio" controls preload="none" src="${URL.createObjectURL(r.blob)}"></audio>`:""}${r.transcript?`<details style="margin-top:9px"><summary style="font-size:11px;color:#54715b;cursor:pointer">Apri trascrizione (${r.transcript.length.toLocaleString("it-IT")} caratteri)</summary><div class="record-text">${esc(r.transcript)}</div></details>`:`<div class="entry-meta">Trascrizione non disponibile. Puoi aggiungerla modificando la scheda.</div>`}</div><button class="small-icon" data-edit="recordings:${r.id}" aria-label="Modifica">✎</button><button class="small-icon" data-delete="recordings:${r.id}" aria-label="Elimina">×</button></div>`).join(""):empty("◉","Qui appariranno audio e trascrizioni. Per le riunioni Teams, scarica gli elementi da Teams e importali qui.")}</div><div class="file-drop">Puoi importare registrazioni audio/video o trascrizioni <label for="record-file">Scegli un file</label><input hidden id="record-file" type="file" accept="audio/*,video/*,.vtt,.txt,.srt"></div>`;}
async function persistTaskTimer(task,entry=null){
  await captureSpaceHistory(entry?"Prima della registrazione del tempo":"Prima dell’avvio del timer");
  const database=await dbPromise;
  await new Promise((resolve,reject)=>{
    const stores=entry?["tasks","timeEntries"]:["tasks"];
    const transaction=database.transaction(stores,"readwrite");
    transaction.objectStore("tasks").put(task);
    if(entry)transaction.objectStore("timeEntries").put(entry);
    transaction.oncomplete=resolve;
    transaction.onerror=()=>reject(transaction.error);
    transaction.onabort=()=>reject(transaction.error||new Error("Aggiornamento timer interrotto"));
  });
  scheduleSpaceSyncSnapshot();
}
async function stopTaskTimer(task){
  if(!task?.timerStartedAt)return task;
  const started=Date.parse(task.timerStartedAt),ended=Date.now();
  const durationMs=Number.isFinite(started)?Math.max(0,ended-started):0;
  const startedAt=new Date(Number.isFinite(started)?started:ended).toISOString();
  const updated={...task,timeSpentMs:Math.max(0,Number(task.timeSpentMs)||0)+durationMs,timerStartedAt:"",updated:new Date(ended).toISOString()};
  const entry={id:`${task.id}:${startedAt}`,taskId:task.id,projectId:task.projectId||"",startedAt,endedAt:new Date(ended).toISOString(),durationMs};
  await persistTaskTimer(updated,entry);
  return updated;
}
async function toggleTaskTimer(id){
  const tasks=await all("tasks"),task=tasks.find(item=>item.id===id);
  if(!task)return;
  try{
    if(task.timerStartedAt){await stopTaskTimer(task);toast("Tempo registrato");}
    else{
      for(const running of tasks.filter(item=>item.timerStartedAt))await stopTaskTimer(running);
      task.timerStartedAt=new Date().toISOString();
      task.updated=new Date().toISOString();
      if(taskStatus(task)!=="in-progress"){task.status="in-progress";task.done=false;}
      await persistTaskTimer(task);
      toast("Timer avviato. L’attività precedente è stata fermata se era in corso.");
    }
    await render();
  }catch(error){toast(`Timer non aggiornato: ${String(error?.message||"errore").slice(0,90)}`);}
}
async function changeTaskStatus(id,status){
  const task=(await all("tasks")).find(item=>item.id===id);
  if(!task||!Object.hasOwn(STATUS_LABELS,status))return;
  try{
    task.status=status;task.done=status==="done";task.updated=new Date().toISOString();
    if(status==="done"&&task.timerStartedAt)Object.assign(task,await stopTaskTimer(task));
    await save("tasks",task);await render();
  }catch(error){toast(`Stato non aggiornato: ${String(error?.message||"errore").slice(0,90)}`);}
}
function bindContent(){
  document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>changeView(b.dataset.go));
  document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>{const a=b.dataset.action;if(a==='share-app')shareApp();else if(a==='import-record')$('#record-file')?.click();else openEntry(a);});
  document.querySelectorAll('[data-rich-command]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=e=>{e.preventDefault();const editor=b.closest('.rich-editor')?.querySelector('[contenteditable=true]');if(!editor)return;editor.focus();document.execCommand(b.dataset.richCommand,false,null);};});
  document.querySelectorAll('[data-rich-highlight]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=e=>{e.preventDefault();const editor=b.closest('.rich-editor')?.querySelector('[contenteditable=true]');if(!editor)return;editor.focus();document.execCommand('hiliteColor',false,HIGHLIGHT_COLORS[b.dataset.richHighlight]);}});
  document.querySelectorAll('[data-toggle-task]').forEach(b=>b.onclick=async()=>{const task=(await all('tasks')).find(item=>item.id===b.dataset.toggleTask);if(task)await changeTaskStatus(task.id,taskStatus(task)==="done"?"todo":"done");});
  document.querySelectorAll('[data-toggle-timer]').forEach(b=>b.onclick=()=>toggleTaskTimer(b.dataset.toggleTimer));
  document.querySelectorAll('[data-task-status]').forEach(select=>select.onchange=()=>changeTaskStatus(select.dataset.taskStatus,select.value));
  document.querySelectorAll('[data-kanban-card]').forEach(card=>card.ondragstart=event=>{event.dataTransfer?.setData("text/plain",card.dataset.kanbanCard);if(event.dataTransfer)event.dataTransfer.effectAllowed="move";card.classList.add("dragging");});
  document.querySelectorAll('[data-kanban-card]').forEach(card=>card.ondragend=()=>card.classList.remove("dragging"));
  document.querySelectorAll('[data-drop-status]').forEach(column=>{column.ondragover=event=>{event.preventDefault();column.classList.add("is-drop-target");};column.ondragleave=event=>{if(!column.contains(event.relatedTarget))column.classList.remove("is-drop-target");};column.ondrop=event=>{event.preventDefault();column.classList.remove("is-drop-target");const id=event.dataTransfer?.getData("text/plain");if(id)changeTaskStatus(id,column.dataset.dropStatus);};});
  document.querySelectorAll('[data-new-project-task]').forEach(button=>button.onclick=()=>openEntry('task',null,null,button.dataset.newProjectTask));
  document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=async()=>{const [s,id]=b.dataset.delete.split(':');if(!confirm('Eliminare questo elemento?'))return;if(s==='notes'||s==='tasks'){for(const file of (await all('attachments')).filter(a=>a.ownerStore===s&&a.ownerId===id))await remove('attachments',file.id);}if(s==='tasks'){for(const entry of (await all('timeEntries')).filter(item=>item.taskId===id))await remove('timeEntries',entry.id);}if(s==='projects'){for(const task of (await all('tasks')).filter(item=>item.projectId===id)){task.projectId="";await save('tasks',task);}for(const entry of (await all('timeEntries')).filter(item=>item.projectId===id)){entry.projectId="";await save('timeEntries',entry);}}await remove(s,id);toast('Elemento eliminato');render();});
  document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=e=>{e.stopPropagation();const [s,id]=b.dataset.edit.split(':');openEntry(s,id);});
  document.querySelectorAll('[data-month]').forEach(b=>b.onclick=()=>{if(b.dataset.month==='today')calendarMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);else calendarMonth.setMonth(calendarMonth.getMonth()+Number(b.dataset.month));render();});
  document.querySelectorAll('[data-new-event]').forEach(b=>b.onclick=()=>openEntry('event',null,b.dataset.newEvent));
  document.querySelectorAll('[data-new-task]').forEach(b=>b.onclick=e=>{e.stopPropagation();openEntry('task',null,b.dataset.newTask);});
  const nf=$('#note-filter');if(nf)nf.oninput=async()=>{$('#note-list').innerHTML=noteList((await all('notes')).filter(n=>(n.title+' '+richText(n.body)).toLocaleLowerCase('it').includes(nf.value.toLocaleLowerCase('it'))));bindContent();};
  const rf=$('#record-file');if(rf)rf.onchange=importRecording;
  const start=$('#record-start'),stop=$('#record-stop');if(start)start.onclick=startRecording;if(stop)stop.onclick=stopRecording;
  clearInterval(taskTimerTicker);
  const timerValues=document.querySelectorAll('.timer-value[data-timer-start]');
  const updateTimerLabels=()=>timerValues.forEach(element=>{const elapsed=Number(element.dataset.timeSpent)||0,start=Number(element.dataset.timerStart)||0;element.textContent=formatDuration(elapsed+(start?Math.max(0,Date.now()-start):0));});
  updateTimerLabels();
  if([...timerValues].some(element=>Number(element.dataset.timerStart)>0))taskTimerTicker=setInterval(updateTimerLabels,1000);
}

function openEntry(type,id=null,date=null,projectId=null){
  if(type==='notes')type='note';
  if(type==='tasks')type='task';
  if(type==='events')type='event';
  if(type==='projects')type='project';
  const store=type==='event'?'events':type==='task'?'tasks':type==='note'?'notes':type==='project'?'projects':type==='recording'||type==='recordings'?'recordings':type;
  const dialog=$('#entry-dialog');
  const load=id?all(store).then(rows=>rows.find(row=>row.id===id)):Promise.resolve(null);
  load.then(async item=>{
    const isNew=!item,title=item?.title||'',labels={note:'appunto',task:'attività',event:'evento',project:'progetto',recordings:'registrazione'},label=labels[type]||'elemento';
    const supportsAttachments=type==='note'||type==='task';
    let attached=supportsAttachments?(await all('attachments')).filter(a=>a.ownerStore===store&&a.ownerId===id):[];
    const recordings=supportsAttachments?(await all('recordings')).filter(r=>r.blob):[];
    const projects=type==='task'?await all('projects'):[];
    let staged=[],removed=new Set();
    const sizeText=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
    const attachmentList=()=>{const rows=[...attached.filter(a=>!removed.has(a.id)).map(a=>`<div class="attachment-row"><span>📎 ${esc(a.name)} <small>${sizeText(a.size||a.blob?.size||0)}</small></span><span><button type="button" data-download-file="${a.id}" aria-label="Scarica ${esc(a.name)}">↓</button><button type="button" data-remove-file="${a.id}" aria-label="Rimuovi ${esc(a.name)}">×</button></span></div>`),...staged.map((a,i)=>`<div class="attachment-row"><span>📎 ${esc(a.name)} <small>${sizeText(a.size||a.blob?.size||0)}</small></span><button type="button" data-remove-file="pending-${i}" aria-label="Rimuovi ${esc(a.name)}">×</button></div>`)];return rows.length?rows.join(""):`<div class="install-hint">Nessun allegato aggiunto.</div>`;};
    const attachmentField=()=>supportsAttachments?`<div class="form-field"><label>Allegati</label><input id="f-attachments" type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,audio/*"><div class="install-hint">Puoi allegare documenti Office, PDF e file audio. I file vengono salvati nel browser.</div>${recordings.length?`<div class="form-row"><select id="f-recording-attachment"><option value="">Scegli una registrazione già presente…</option>${recordings.map(r=>`<option value="${r.id}">${esc(r.title)}</option>`).join("")}</select><button type="button" class="secondary-button" id="add-recording-attachment">Allega audio</button></div>`:""}<div id="attachment-list">${attachmentList()}</div></div>`:"";
    let fields=`<div class="form-field"><label for="f-title">Titolo</label><input id="f-title" required maxlength="180" value="${esc(title)}" placeholder="Dai un titolo"></div>`;
    if(type==='note')fields+=`<div class="form-field"><label>Contenuto</label>${richEditor('f-body',item?.body||'','Scrivi il tuo appunto…')}</div>${attachmentField()}`;
    if(type==='task')fields+=`<div class="form-row"><div class="form-field"><label for="f-start-date">Inizio previsto</label><input id="f-start-date" type="date" value="${esc(item?.startDate||'')}"></div><div class="form-field"><label for="f-due">Scadenza</label><input id="f-due" type="date" value="${esc(item?.due||date||'')}"></div></div><div class="form-row"><div class="form-field"><label for="f-project">Progetto</label><select id="f-project"><option value="">Senza progetto</option>${projects.map(project=>`<option value="${esc(project.id)}" ${(item?.projectId||projectId)===project.id?"selected":""}>${esc(project.title)}</option>`).join("")}</select></div><div class="form-field"><label for="f-status">Stato</label><select id="f-status">${Object.entries(STATUS_LABELS).map(([key,label])=>`<option value="${key}" ${taskStatus(item||{})===key?"selected":""}>${label}</option>`).join("")}</select></div></div><div class="form-row"><div>${colorField(item?.color)}</div><div class="form-field"><label>Tempo registrato</label><div class="form-readonly">${formatDuration(taskElapsedMs(item||{}))}</div></div></div><div class="form-field"><label>Dettagli</label>${richEditor('f-description-editor',item?.description||'','Aggiungi dettagli all’attività…')}</div><div class="form-field"><label for="f-reminder">Promemoria</label><input id="f-reminder" type="datetime-local" value="${esc(reminderInputValue(item?.reminderAt))}"><div class="install-hint">Consenti le notifiche del browser. L’avviso arriva con l’app aperta; se era chiusa, viene recuperato quando la riapri.</div></div>${attachmentField()}`;
    if(type==='project')fields+=`<div class="form-field"><label for="f-project-description">Descrizione</label><textarea id="f-project-description" maxlength="1200" placeholder="Obiettivo e contesto del progetto">${esc(item?.description||'')}</textarea></div><div class="form-row"><div class="form-field"><label for="f-project-start">Data di inizio</label><input id="f-project-start" type="date" value="${esc(item?.startDate||'')}"></div><div class="form-field"><label for="f-project-due">Scadenza indicativa</label><input id="f-project-due" type="date" value="${esc(item?.due||'')}"></div></div>`;
    if(type==='event')fields+=`<div class="form-row"><div class="form-field"><label for="f-start-date">Dal giorno</label><input id="f-start-date" type="date" required value="${esc(eventStarts(item||{})||date||today)}"></div><div class="form-field"><label for="f-end-date">Al giorno</label><input id="f-end-date" type="date" required value="${esc(eventEnds(item||{})||date||today)}"></div></div><div class="form-row"><div class="form-field"><label for="f-time">Ora</label><input id="f-time" type="time" value="${esc(item?.time||'')}"></div><div>${colorField(item?.color)}</div></div><div class="form-field"><label for="f-description">Luogo o note</label><input id="f-description" value="${esc(item?.place||item?.description||'')}" placeholder="Facoltativo"></div><div class="form-field"><label for="f-reminder">Promemoria</label><input id="f-reminder" type="datetime-local" value="${esc(reminderInputValue(item?.reminderAt))}"><div class="install-hint">Consenti le notifiche del browser. L’avviso arriva con l’app aperta; se era chiusa, viene recuperato quando la riapri.</div></div>`;
    if(type==='recordings')fields+=`<div class="form-field"><label for="f-body">Trascrizione</label><textarea id="f-body" placeholder="Incolla o correggi la trascrizione…">${esc(item?.transcript||'')}</textarea><div class="install-hint">Le trascrizioni lunghe vengono salvate nel browser. Il testo deve arrivare da Teams o da un servizio di trascrizione.</div></div>`;
    dialog.innerHTML=`<form id="entry-form"><div class="dialog-header"><h2>${isNew?'Nuovo ':'Modifica '}${label}</h2><button type="button" class="small-icon" data-close aria-label="Chiudi">×</button></div><div class="dialog-body">${fields}</div><div class="dialog-footer"><button type="button" class="secondary-button" data-close>Annulla</button><button class="primary-button" type="submit">Salva</button></div></form>`;
    dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>dialog.close());
    bindContent();
    const list=$('#attachment-list',dialog),refreshAttachments=()=>{if(list){list.innerHTML=attachmentList();bindAttachmentButtons();}};
    function bindAttachmentButtons(){dialog.querySelectorAll('[data-remove-file]').forEach(b=>b.onclick=()=>{const key=b.dataset.removeFile;if(key.startsWith('pending-'))staged.splice(Number(key.slice(8)),1);else removed.add(key);refreshAttachments();});dialog.querySelectorAll('[data-download-file]').forEach(b=>b.onclick=()=>{const file=attached.find(a=>a.id===b.dataset.downloadFile);if(!file)return;const url=URL.createObjectURL(file.blob);const a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);});}
    if(supportsAttachments){bindAttachmentButtons();$('#f-attachments',dialog).onchange=e=>{staged.push(...Array.from(e.target.files||[]).map(file=>({name:file.name,size:file.size,type:file.type,blob:file})));e.target.value='';refreshAttachments();};$('#add-recording-attachment',dialog)?.addEventListener('click',async()=>{const rec=recordings.find(r=>r.id===$('#f-recording-attachment',dialog).value);if(!rec){toast('Scegli prima una registrazione');return;}staged.push({name:rec.title+(rec.blob.type?`.${rec.blob.type.split('/')[1]?.split(';')[0]||'audio'}`:'.audio'),size:rec.blob.size,type:rec.blob.type,blob:rec.blob,sourceRecordingId:rec.id});refreshAttachments();});}
    $('#entry-form',dialog).onsubmit=async e=>{
      e.preventDefault();
      const submit=$('.dialog-footer button[type="submit"]',dialog);submit.disabled=true;
      try{
        const saved={...(id?await all(store).then(rows=>rows.find(row=>row.id===id)):{}),id:id||uid(),title:$('#f-title').value.trim(),updated:new Date().toISOString()};
        if(type==='note')saved.body=cleanRichHtml($('#f-body').innerHTML);
        if(type==='task'){saved.startDate=$('#f-start-date').value;saved.due=$('#f-due').value;if(saved.startDate&&saved.due&&saved.due<saved.startDate){toast('La scadenza deve essere uguale o successiva alla data di inizio');submit.disabled=false;$('#f-due').focus();return;}saved.description=cleanRichHtml($('#f-description-editor').innerHTML);saved.status=$('#f-status').value;saved.done=saved.status==='done';saved.projectId=$('#f-project').value;saved.color=$('#f-color').value;saved.reminderAt=$('#f-reminder').value||'';}
        if(type==='event'){saved.startDate=$('#f-start-date').value;saved.endDate=$('#f-end-date').value;if(saved.endDate<saved.startDate){toast('La data finale deve essere uguale o successiva a quella iniziale');submit.disabled=false;$('#f-end-date').focus();return;}saved.date=saved.startDate;saved.time=$('#f-time').value;saved.place=$('#f-description').value;saved.color=$('#f-color').value;saved.reminderAt=$('#f-reminder').value||'';}
        if(type==='project'){saved.description=$('#f-project-description').value.trim();saved.startDate=$('#f-project-start').value;saved.due=$('#f-project-due').value;if(saved.startDate&&saved.due&&saved.due<saved.startDate){toast('La scadenza del progetto deve essere successiva alla data di inizio');submit.disabled=false;$('#f-project-due').focus();return;}}
        if(type==='recordings')saved.transcript=$('#f-body').value;
        if(!saved.title){submit.disabled=false;$('#f-title').focus();return;}
        saved.created=saved.created||new Date().toISOString();if(saved.reminderAt&&saved.reminderAt!==item?.reminderAt)saved.reminderSent=false;let notificationsAllowed=true;if(saved.reminderAt&&(!('Notification'in window)||Notification.permission!=='granted'))notificationsAllowed=await enableNotifications();await save(store,saved);for(const attachmentId of removed)await remove('attachments',attachmentId);for(const file of staged)await save('attachments',{id:uid(),ownerStore:store,ownerId:saved.id,name:file.name,type:file.type||'application/octet-stream',size:file.size||file.blob.size,blob:file.blob,sourceRecordingId:file.sourceRecordingId||null,created:new Date().toISOString()});dialog.close();toast(saved.reminderAt&&!notificationsAllowed?'Salvato. Per le notifiche, consenti l’accesso nelle impostazioni del browser.':'Salvato');render();
      }catch(error){submit.disabled=false;toast(`Non sono riuscito a salvare: ${String(error?.message||'controlla i campi').slice(0,90)}`);}
    };
    dialog.showModal();setTimeout(()=>$('#f-title')?.focus(),50);
  }).catch(error=>toast(`Impossibile aprire: ${String(error?.message||'errore').slice(0,90)}`));
}

let recorder=null,recordChunks=[],recordStarted=0,recordTimer,recordStreams=[],recordMixer=null;
async function startRecording(){
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){toast("Registrazione non supportata in questo browser");return;}
  const includeComputer=$("#record-system-audio")?.checked||false;
  let computerStream=null,microphoneStream=null,mixer=null;
  try{
    if(includeComputer){
      if(!navigator.mediaDevices.getDisplayMedia){toast("Questo browser non permette di acquisire l’audio del computer. Prova Chrome o Edge su PC.");return;}
      computerStream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true,systemAudio:"include",windowAudio:"system",selfBrowserSurface:"exclude",surfaceSwitching:"include"});
      if(!computerStream.getAudioTracks().some(track=>track.readyState==="live")){
        computerStream.getTracks().forEach(track=>track.stop());
        toast("Il browser non ha fornito l’audio: scegli lo schermo e attiva “Condividi audio di sistema”.");
        return;
      }
    }
    microphoneStream=await navigator.mediaDevices.getUserMedia({audio:true});
    let recordingStream=microphoneStream;
    if(computerStream){
      mixer=new AudioContext();
      await mixer.resume();
      const destination=mixer.createMediaStreamDestination();
      mixer.createMediaStreamSource(computerStream).connect(destination);
      mixer.createMediaStreamSource(microphoneStream).connect(destination);
      recordingStream=destination.stream;
    }
    recordStreams=[microphoneStream,...(computerStream?[computerStream]:[])];
    recordMixer=mixer;
    recorder=new MediaRecorder(recordingStream);
    recordChunks=[];
    recorder.ondataavailable=e=>{if(e.data.size)recordChunks.push(e.data);};
    recorder.onstop=async()=>{
      recordStreams.forEach(stream=>stream.getTracks().forEach(track=>track.stop()));
      if(recordMixer&&recordMixer.state!=="closed")await recordMixer.close();
      recordStreams=[];recordMixer=null;
      const blob=new Blob(recordChunks,{type:recorder.mimeType||"audio/webm"});
      const now=new Date().toISOString();
      await save("recordings",{id:uid(),title:`${includeComputer?"Audio PC e microfono":"Nota vocale"} ${new Date().toLocaleString("it-IT")}`,source:includeComputer?"computer":"microphone",created:now,updated:now,blob,transcript:""});
      toast("Registrazione salvata su questo dispositivo");
      render();
    };
    if(computerStream)computerStream.getVideoTracks().forEach(track=>track.addEventListener("ended",stopRecording,{once:true}));
    recorder.start(1000);
    recordStarted=Date.now();
    $("#record-start").hidden=true;$("#record-stop").hidden=false;
    $("#recording-clock").textContent="00:00";$("#recording-clock").classList.add("recording-live");
    recordTimer=setInterval(()=>{const n=Math.floor((Date.now()-recordStarted)/1000);$("#recording-clock").textContent=`${String(Math.floor(n/60)).padStart(2,"0")}:${String(n%60).padStart(2,"0")}`;},500);
  }catch(e){
    [microphoneStream,computerStream].filter(Boolean).forEach(stream=>stream.getTracks().forEach(track=>track.stop()));
    if(mixer&&mixer.state!=="closed")await mixer.close();
    recordStreams=[];recordMixer=null;
    toast(e.name==="NotAllowedError"?"Condivisione o accesso al microfono annullati.":includeComputer?"Non riesco ad acquisire l’audio del computer e del microfono.":"Non riesco ad accedere al microfono: controlla i permessi.");
  }
}
function stopRecording(){if(recorder?.state==="recording"){recorder.stop();clearInterval(recordTimer);}}
async function importRecording(e){const file=e.target.files?.[0];e.target.value="";if(!file)return;const ext=file.name.split(".").pop().toLowerCase();if(["vtt","txt","srt"].includes(ext)){let text=await file.text();text=text.replace(/^WEBVTT[^\n]*\n?/i,"").replace(/\d{2}:\d{2}:\d{2}[.,]\d{3}\s+-->[^\n]*\n/g,"").replace(/^\d+\s*$/gm,"").replace(/<[^>]+>/g,"").trim();const title=file.name.replace(/\.(vtt|txt|srt)$/i,"");await save("recordings",{id:uid(),title,source:/teams/i.test(file.name)?"teams":"import",created:new Date().toISOString(),updated:new Date().toISOString(),transcript:text});toast("Trascrizione importata");}else{await save("recordings",{id:uid(),title:file.name.replace(/\.[^.]+$/, ""),source:/teams/i.test(file.name)?"teams":"import",created:new Date().toISOString(),updated:new Date().toISOString(),blob:file,transcript:""});toast("File audio importato");}render();}

async function exportData(){const result={format:"spazio-export-v1",exportedAt:new Date().toISOString()};for(const s of STORES){result[s]=await all(s);if(s==="recordings")result[s]=result[s].map(({blob,...rest})=>rest);}const blob=new Blob([JSON.stringify(result,null,2)],{type:"application/json"});download(blob,`spazio-backup-${today}.json`);toast("Backup scaricato. Audio esclusi dal backup.");}
function download(blob,name){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
async function importData(e){const file=e.target.files?.[0];e.target.value="";if(!file)return;let importStarted=false;try{const data=JSON.parse(await file.text());if(data.format!=="spazio-export-v1")throw Error("Formato non valido");await captureSpaceHistory("Prima dell’importazione");historyCapturePaused=true;syncSnapshotCapturePaused=true;try{for(const s of STORES)for(const item of data[s]||[]){importStarted=true;await save(s,item);}}finally{historyCapturePaused=false;syncSnapshotCapturePaused=false;}if(importStarted)scheduleSpaceSyncSnapshot();toast("Dati importati");render();}catch{historyCapturePaused=false;syncSnapshotCapturePaused=false;if(importStarted)scheduleSpaceSyncSnapshot();toast("File di backup non valido");}}
$("#export-button").onclick=exportData;$("#import-file").onchange=importData;$("#history-button").onclick=openSpaceHistory;
$("#profile-dialog").addEventListener("submit", () => scheduleSpaceSyncSnapshot());
$("#profile-button").onclick=()=>openProfile();
$("#search-button").onclick=()=>{const d=$("#search-dialog");d.innerHTML=`<form method="dialog"><input class="search-input" id="global-search" placeholder="Cerca note e trascrizioni…"><div id="search-results" class="dialog-body" style="padding-top:0"></div></form>`;d.showModal();const input=$("#global-search");input.oninput=async()=>{const q=input.value.toLocaleLowerCase("it");const [notes,records]=await Promise.all([all("notes"),all("recordings")]);const matches=[...notes.map(n=>({type:"notes",id:n.id,title:n.title,text:richText(n.body)})),...records.map(r=>({type:"recordings",id:r.id,title:r.title,text:r.transcript||""}))].filter(x=>(x.title+" "+x.text).toLocaleLowerCase("it").includes(q)&&q);$("#search-results").innerHTML=matches.length?matches.slice(0,20).map(x=>`<div class="list-entry" data-result="${x.type}:${x.id}"><div class="entry-main"><div class="entry-title">${esc(x.title)}</div><div class="entry-meta">${x.type==="notes"?"Appunto":"Registrazione / trascrizione"}</div></div></div>`).join(""):q?empty("⌕","Nessun risultato."):"";document.querySelectorAll("[data-result]").forEach(x=>x.onclick=()=>{d.close();changeView(x.dataset.result.split(":")[0]);setTimeout(()=>openEntry(...x.dataset.result.split(":")),100);});};input.focus();};
if("serviceWorker" in navigator && (location.protocol==="https:"||location.hostname==="localhost"||location.hostname==="127.0.0.1"))navigator.serviceWorker.register("./sw.js").catch(()=>{});
async function beforeRemoteSpaceLoad(remoteItem) {
  const current = await readSpaceSnapshot();
  const hasLocalData = DATA_STORES.some(name => current[name].length > 0);
  if (!hasLocalData) return true;
  const title = remoteItem?.title || "lo Spazio online";
  if (!window.confirm(`Scaricare “${title}” sostituirà appunti, attività, progetti, registrazioni, tempi registrati, eventi e allegati presenti su questo dispositivo. Vuoi continuare?`)) return false;
  if (estimateHistoryBytes(current) > HISTORY_VERSION_BYTES) {
    window.alert("I dati locali sono troppo grandi per essere conservati nella cronologia. Esporta una copia prima di sostituirli.");
    return false;
  }
  const fingerprint = await historyFingerprint(current);
  const alreadyPreserved = (await listSpaceHistory()).some(version => version.fingerprint === fingerprint);
  if (!alreadyPreserved && !await captureSpaceHistory("Prima della sostituzione con la copia online")) {
    window.alert("Non sono riuscito a conservare una versione dei dati locali. La copia online non è stata applicata.");
    return false;
  }
  return true;
}
async function applyRemoteSpaceWorkspace(draft) {
  if (draft?.documentId !== SPACE_SYNC_DOCUMENT_ID || draft?.format !== "spazio-workspace-v1") {
    throw new Error("Il formato della copia online non è compatibile con questa versione di Spazio.");
  }
  const data = normalizeSpaceSnapshot(draft.data);
  localStorage.setItem("spazio-profile-name", String(draft.profileName || "").trim().slice(0, 80));
  await applySpaceSnapshot(data);
  await render();
}
draftSyncUI = installDraftSyncUI({
  store: spaceSyncStore,
  product: "spazio",
  getDocumentId: () => SPACE_SYNC_DOCUMENT_ID,
  flushLocalSave: async () => {
    clearTimeout(syncSnapshotTimer);
    return persistSpaceSyncSnapshot({ force: true });
  },
  beforeDocumentLoaded: beforeRemoteSpaceLoad,
  onDocumentLoaded: applyRemoteSpaceWorkspace,
  toolbarSelector: ".top-actions",
  beforeSelector: "#history-button",
  buttonClass: "secondary-button",
  onlineHeading: "SPAZIO ONLINE",
  descriptionText: "Quando attivi la sync viene caricato l’intero spazio: appunti, attività, progetti, tempi registrati, eventi, registrazioni, allegati e nome del profilo.",
  currentActionText: "Abilita e sincronizza il mio Spazio",
  syncAllText: "Sincronizza Spazio",
  emptyOnlineText: "Non ci sono ancora copie di Spazio online per questo account."
});
render();
const startSpaceWithName = async ({name}) => {
  if(name){localStorage.setItem("spazio-profile-name",name);updateProfileButton();scheduleSpaceSyncSnapshot();render();}
  return true;
};
const seedSpace = async ({name}, kind) => {
  await startSpaceWithName({name});
  const now=new Date().toISOString(),due=localDate(new Date(Date.now()+86400000)),today=localDate(new Date());
  if(kind==="demo"||kind==="weekly"){
    const tasks=kind==="demo"?[{title:"Scegli una priorità",due:today,color:"green"},{title:"Raccogli le idee del team",due,color:"blue"},{title:"Rivedi il piano della settimana",due:localDate(new Date(Date.now()+3*86400000)),color:"purple"}]:[{title:"Definisci tre priorità",due:today,color:"green"},{title:"Dedica un blocco al lavoro concentrato",due,color:"blue"},{title:"Fai il punto sui risultati",due:localDate(new Date(Date.now()+5*86400000)),color:"purple"}];
    const projectId=kind==="demo"?uid():"";
    if(projectId)await save("projects",{id:projectId,title:"Progetto di esempio",description:"Un progetto dimostrativo per provare le attività, la bacheca e il Gantt.",startDate:today,due:localDate(new Date(Date.now()+7*86400000)),created:now,updated:now});
    for(const task of tasks)await save("tasks",{id:uid(),...task,projectId,status:"todo",startDate:today,description:"",done:false,timeSpentMs:0,created:now,updated:now});
    await save("events",{id:uid(),title:kind==="demo"?"Punto della settimana":"Revisione settimanale",startDate:due,endDate:due,date:due,time:"10:00",place:"",description:"",color:"orange",created:now,updated:now});
  }
  if(kind==="demo")await save("notes",{id:uid(),title:"Idee e decisioni",body:"<h2>Obiettivo</h2><p>Qual è la cosa più importante da concludere?</p><h2>Decisioni</h2><ul><li>Una decisione da annotare</li><li>Una persona da coinvolgere</li></ul>",created:now,updated:now});
  if(kind==="meeting")await save("notes",{id:uid(),title:"Modello · Note di riunione",body:"<h2>Obiettivo</h2><p>[Perché ci incontriamo]</p><h2>Punti discussi</h2><ul><li>[Punto e contesto]</li></ul><h2>Decisioni</h2><p>[Decisione e motivazione]</p><h2>Azioni</h2><p>[Attività] · [Responsabile] · [Scadenza]</p>",created:now,updated:now});
  await render();
  return true;
};
installLaunchScreen({
  id:"spazio",title:"Benvenuto nel tuo Spazio",description:"Dai un nome al tuo spazio, riprendi il lavoro o parti da un esempio pronto.",
  nameField:{label:"Come vuoi chiamare il tuo spazio?",placeholder:"Es. Spazio personale o Team Aurora",value:profileName(),maxLength:80},
  actions:[
    {title:"Prova la versione demo",description:"Aggiunge note, attività e un appuntamento di esempio",icon:"✦",primary:true,run:values=>seedSpace(values,"demo")},
    {title:"Crea il tuo spazio",description:"Continua senza contenuti di esempio",icon:"+",run:startSpaceWithName},
    {title:"Importa un backup",description:"Carica dati esportati da Spazio",icon:"↑",run:values=>{void startSpaceWithName(values);$("#import-file").click();}}
  ],
  templates:[
    {title:"Piano settimanale",description:"Tre attività e un momento di revisione",icon:"▦",run:values=>seedSpace(values,"weekly")},
    {title:"Note di riunione",description:"Decisioni e azioni in una nota pronta",icon:"▤",run:values=>seedSpace(values,"meeting")}
  ],
  onResume:startSpaceWithName
});
installTutorial('Spazio', [
  'Usa il menu laterale per passare da Oggi, Calendario, Attività, Bacheca Kanban, Progetti, Appunti e Registrazioni.',
  'Crea progetti e attività; assegna un’attività a un progetto, impostane le date e spostala tra Da fare, In corso e Completate.',
  'Avvia il timer su un’attività per registrare il tempo. Se ne avvii un altro, il timer precedente viene fermato e salvato.',
  'La vista Progetti mostra avanzamento, ore registrate e un Gantt leggero basato su date di inizio e scadenza.',
  'Nel Calendario puoi organizzare eventi con date, orari e promemoria. Le notifiche dipendono dai permessi del dispositivo.',
  'Importa una trascrizione oppure registra audio dal microfono; l’audio del computer è disponibile solo se il browser lo consente.',
  'Esporta i tuoi dati per trasferirli o conservarne una copia. I contenuti restano in locale su questo dispositivo.'
], { buttonClass: 'icon-button', buttonLabel: '?' });
