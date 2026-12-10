import { createDraftSyncEngine, createHttpDraftSyncAdapter } from './draft-sync.js';

export function installDraftSyncUI({
  store,
  product,
  getDocumentId,
  flushLocalSave = async () => {},
  onDocumentLoaded = () => {},
  beforeDocumentLoaded = async () => true,
  onStatus = () => {},
  toolbarSelector = '.top-actions',
  beforeSelector = '#saveButton',
  buttonClass = 'button quiet',
  onlineHeading = 'BOZZE ONLINE',
  descriptionText = 'Collega un server Studio Sync. I contenuti restano sul dispositivo finché non scegli di sincronizzarli.',
  currentActionText = 'Abilita e sincronizza questa bozza',
  syncAllText = 'Sincronizza bozze abilitate',
  emptyOnlineText = 'Non ci sono ancora bozze online per questo prodotto.'
}) {
  const toolbar = document.querySelector(toolbarSelector);
  if (!toolbar) throw new Error('La barra del prodotto non è disponibile per i controlli di sincronizzazione.');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${buttonClass} draft-sync-open`;
  button.textContent = '↥ Sincronizza';
  button.setAttribute('aria-haspopup', 'dialog');

  const dialog = document.createElement('dialog');
  dialog.className = 'draft-sync-dialog';
  dialog.setAttribute('aria-labelledby', 'draftSyncTitle');
  dialog.innerHTML = `
    <section class="draft-sync-panel">
      <header class="draft-sync-heading">
        <div><span class="draft-sync-eyebrow">${onlineHeading}</span><h2 id="draftSyncTitle">Sincronizzazione</h2></div>
        <button type="button" class="draft-sync-close" aria-label="Chiudi">×</button>
      </header>
      <p class="draft-sync-description">${descriptionText}</p>
      <label class="draft-sync-field">Indirizzo del servizio
        <input data-sync-url type="url" inputmode="url" placeholder="https://sync.example.com" autocomplete="url" />
      </label>
      <label class="draft-sync-field">Token di accesso
        <input data-sync-token type="password" autocomplete="off" spellcheck="false" placeholder="Token fornito dall’amministratore" />
      </label>
      <label class="draft-sync-remember" data-sync-remember-wrap hidden>
        <input data-sync-remember type="checkbox" />
        <span>Ricorda il token su questo dispositivo</span>
      </label>
      <div class="draft-sync-security" data-sync-security>Il token resta in memoria per questa sessione e non viene salvato nel documento o nel browser.</div>
      <div class="draft-sync-actions">
        <button type="button" class="button primary" data-sync-connect>Connetti</button>
        <button type="button" class="button quiet" data-sync-disconnect disabled>Disconnetti</button>
      </div>
      <div class="draft-sync-state" data-sync-state role="status" aria-live="polite">Non connesso</div>
      <div class="draft-sync-actions">
        <button type="button" class="button primary" data-sync-current disabled>${currentActionText}</button>
        <button type="button" class="button quiet" data-sync-all disabled>${syncAllText}</button>
      </div>
      <div class="draft-sync-actions">
        <button type="button" class="button quiet" data-sync-refresh disabled>Aggiorna elenco online</button>
      </div>
      <ul class="draft-sync-list" data-sync-list aria-label="Contenuti online"></ul>
      <div class="draft-sync-conflict" data-sync-conflict hidden>
      <p>La copia è cambiata anche online. Scegli quale versione mantenere.</p>
        <div class="draft-sync-actions">
          <button type="button" class="button quiet" data-sync-keep-local>Mantieni questa copia</button>
          <button type="button" class="button primary" data-sync-keep-remote>Usa la copia online</button>
        </div>
      </div>
      <p class="draft-sync-prototype">Modalità server self-hosted di prova. Non usare dati riservati: account gestiti, cifratura dei documenti e hosting pubblico non sono ancora disponibili.</p>
    </section>`;
  toolbar.insertBefore(button, toolbar.querySelector(beforeSelector));
  document.body.append(dialog);

  const $ = (selector) => dialog.querySelector(selector);
  const urlInput = $('[data-sync-url]');
  const tokenInput = $('[data-sync-token]');
  const rememberWrap = $('[data-sync-remember-wrap]');
  const rememberInput = $('[data-sync-remember]');
  const securityNote = $('[data-sync-security]');
  const stateLabel = $('[data-sync-state]');
  const syncCurrentButton = $('[data-sync-current]');
  const syncAllButton = $('[data-sync-all]');
  const refreshButton = $('[data-sync-refresh]');
  const disconnectButton = $('[data-sync-disconnect]');
  const remoteList = $('[data-sync-list]');
  const conflictPanel = $('[data-sync-conflict]');
  let engine = null;
  let remoteItems = new Map();
  let conflictDocumentId = null;
  let saveTimer = null;
  let disposed = false;
  let savedCredential = null;
  let releaseActiveToken = () => {};
  const credentialBridge = ({
    pdf: window.pdfApp,
    documenti: window.studioDocumenti,
    fogli: window.studioFogli,
    immagini: window.studioImages,
    presentazioni: window.studioPresentazioni,
    social: window.studioSocial,
    spazio: window.studioSpazio,
    video: window.studioVideo
  })[product];
  const canRememberCredential = Boolean(
    credentialBridge?.getSyncCredentialStatus
    && credentialBridge?.getSavedSyncCredential
    && credentialBridge?.saveSyncCredential
    && credentialBridge?.clearSyncCredential
  );
  rememberWrap.hidden = !canRememberCredential;

  function normalizeServiceUrl(value) {
    try { return new URL(value).href.replace(/\/+$/, ''); } catch { return ''; }
  }

  function showState(message, tone = 'normal') {
    stateLabel.textContent = message;
    stateLabel.dataset.tone = tone;
    onStatus(message, tone);
  }

  async function loadSavedCredential() {
    if (!canRememberCredential) return;
    const urlBeforeLookup = urlInput.value;
    const tokenBeforeLookup = tokenInput.value;
    try {
      const availability = await credentialBridge.getSyncCredentialStatus();
      rememberInput.disabled = !availability?.available;
      securityNote.textContent = availability?.available
        ? 'Se attivato, il token viene cifrato e protetto dal portachiavi del sistema operativo. Nel browser web resta solo in memoria.'
        : `${availability?.reason || 'Portachiavi del sistema non disponibile.'} Il token resterà solo in memoria.`;
      if (!availability?.available) {
        rememberInput.checked = false;
        savedCredential = null;
        return;
      }
      if (engine || urlInput.value !== urlBeforeLookup || tokenInput.value !== tokenBeforeLookup) return;
      const result = await credentialBridge.getSavedSyncCredential();
      if (result?.credential) {
        savedCredential = result.credential;
        urlInput.value = result.credential.baseUrl;
        tokenInput.value = result.credential.token;
        rememberInput.checked = true;
        tokenInput.placeholder = 'Token protetto salvato su questo dispositivo';
      } else {
        savedCredential = null;
        rememberInput.checked = false;
      }
    } catch (error) {
      rememberInput.checked = false;
      rememberInput.disabled = true;
      securityNote.textContent = `${error.message || 'Credenziale protetta non leggibile.'} Il token resterà solo in memoria.`;
    }
  }

  async function clearSavedCredential() {
    if (!canRememberCredential) return;
    try {
      await credentialBridge.clearSyncCredential();
      savedCredential = null;
      tokenInput.placeholder = 'Token fornito dall’amministratore';
      securityNote.textContent = 'Token memorizzato rimosso da questo dispositivo. La connessione resta attiva fino alla chiusura dell’app.';
    } catch (error) {
      showState(error.message || 'Impossibile rimuovere il token salvato.', 'error');
    }
  }

  function showResult(result) {
    conflictPanel.hidden = result?.status !== 'conflict';
    if (result?.status === 'conflict') {
      conflictDocumentId = result.documentId;
      showState('Conflitto: scegli la versione da mantenere.', 'warning');
    } else if (result?.status === 'synced') {
      showState(result.direction === 'download' ? 'Copia locale aggiornata dal server.' : 'Copia sincronizzata.', 'success');
    } else if (result?.status === 'pending') {
      showState(result.retryAfterMs != null
        ? `Rete occupata. Nuovo tentativo tra ${Math.max(1, Math.ceil(result.retryAfterMs / 1000))} s.`
        : 'Connessione non riuscita. Il tentativo verrà ripetuto automaticamente.', 'warning');
    } else if (result?.status === 'error') {
      showState(`Sincronizzazione sospesa: ${result.error}`, 'error');
    } else if (result?.status === 'local-only') {
      showState('Questa copia è ancora solo sul dispositivo.', 'normal');
    } else if (result?.status) {
      showState(result.status === 'missing-local' ? 'Apri o crea una bozza prima di sincronizzarla.' : result.status, 'warning');
    }
    return result;
  }

  async function connect() {
    const baseUrl = urlInput.value.trim();
    const enteredToken = tokenInput.value.trim();
    if (!enteredToken) {
      showState('Inserisci il token di accesso.', 'error');
      return;
    }
    showState('Verifica del servizio…');
    try {
      let candidateToken = enteredToken;
      const remote = createHttpDraftSyncAdapter({ baseUrl, getAccessToken: async () => candidateToken });
      const candidate = createDraftSyncEngine({ product, store, remote });
      await candidate.listRemote();
      let credentialWarning = '';
      if (canRememberCredential && rememberInput.checked) {
        try {
          await credentialBridge.saveSyncCredential(baseUrl, enteredToken);
          savedCredential = { baseUrl: normalizeServiceUrl(baseUrl), token: enteredToken };
          securityNote.textContent = 'Token cifrato e ricordato nel portachiavi del sistema operativo per questo servizio.';
        } catch (error) {
          credentialWarning = ` Connessione attiva; il token non è stato memorizzato: ${error.message}`;
        }
      } else if (canRememberCredential) {
        try {
          await credentialBridge.clearSyncCredential();
          savedCredential = null;
        } catch (error) {
          credentialWarning = ` Connessione attiva; il token salvato non è stato rimosso: ${error.message}`;
        }
      }
      engine?.stopRetryScheduler();
      releaseActiveToken();
      engine = candidate;
      releaseActiveToken = () => { candidateToken = ''; };
      tokenInput.value = '';
      syncCurrentButton.disabled = false;
      syncAllButton.disabled = false;
      refreshButton.disabled = false;
      disconnectButton.disabled = false;
      tokenInput.placeholder = rememberInput.checked && savedCredential ? 'Token protetto salvato' : 'Connesso fino alla chiusura dell’app';
      showState(credentialWarning || 'Connesso. Solo i contenuti abilitati vengono caricati.', credentialWarning ? 'warning' : 'success');
      await engine.resumePendingRetries();
      await refreshRemoteDrafts();
    } catch (error) {
      showState(error.message || 'Impossibile collegarsi al servizio.', 'error');
    }
  }

  function disconnect() {
    engine?.stopRetryScheduler();
    engine = null;
    releaseActiveToken();
    releaseActiveToken = () => {};
    tokenInput.value = '';
    savedCredential = null;
    remoteItems = new Map();
    remoteList.replaceChildren();
    syncCurrentButton.disabled = true;
    syncAllButton.disabled = true;
    refreshButton.disabled = true;
    disconnectButton.disabled = true;
    tokenInput.placeholder = 'Token fornito dall’amministratore';
    conflictPanel.hidden = true;
    showState('Disconnesso. Le bozze restano sul dispositivo.');
  }

  async function syncCurrent() {
    if (!engine) return;
    try {
      await flushLocalSave();
      const documentId = getDocumentId();
      let record = documentId ? await store.getDraftRecord(documentId) : null;
      if (!record) {
        showState('Salva prima il contenuto sul dispositivo.', 'warning');
        return;
      }
      if (['local-only', 'error'].includes(record.sync?.status)) await engine.enableSync(documentId);
      const result = await engine.syncDocument(documentId);
      showResult(result);
      await refreshRemoteDrafts();
    } catch (error) {
      showState(error.message || 'Sincronizzazione non riuscita.', 'error');
    }
  }

  async function refreshRemoteDrafts() {
    if (!engine) return;
    try {
      const items = await engine.listRemote();
      remoteItems = new Map(items.map((item) => [String(item.documentId), item]));
      remoteList.replaceChildren();
      if (!items.length) {
        const empty = document.createElement('li');
        empty.className = 'draft-sync-empty';
        empty.textContent = emptyOnlineText;
        remoteList.append(empty);
      }
      for (const item of items) {
        const row = document.createElement('li');
        row.className = 'draft-sync-entry';
        const details = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = item.title || 'Senza titolo';
        const meta = document.createElement('small');
        meta.textContent = item.updatedAt ? new Date(item.updatedAt).toLocaleString('it-IT') : item.documentId;
        details.append(title, meta);
        const download = document.createElement('button');
        download.type = 'button';
        download.className = 'button quiet';
        download.textContent = 'Scarica e apri';
        download.addEventListener('click', () => downloadRemote(String(item.documentId)));
        const actions = document.createElement('div');
        actions.className = 'draft-sync-entry-actions';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'button quiet draft-sync-delete';
        remove.textContent = 'Elimina online';
        remove.disabled = item.version == null || String(item.version).trim() === '';
        remove.setAttribute('aria-label', `Elimina online ${item.title || 'bozza senza titolo'}`);
        remove.addEventListener('click', () => deleteRemote(String(item.documentId)));
        actions.append(download, remove);
        row.append(details, actions);
        remoteList.append(row);
      }
    } catch (error) {
      showState(error.message || 'Impossibile leggere l’elenco online.', 'error');
    }
  }

  async function downloadRemote(documentId) {
    if (!engine || !remoteItems.has(documentId)) return;
    try {
      if (await beforeDocumentLoaded(remoteItems.get(documentId)) === false) return;
      const result = await engine.downloadRemote(documentId);
      if (result.status === 'downloaded') {
        const draft = await store.load(documentId);
        if (draft) onDocumentLoaded(draft);
        showState('Copia scaricata e aperta.', 'success');
      } else {
        showState('Esiste già una bozza locale con questo identificativo.', 'warning');
      }
    } catch (error) {
      showState(error.message || 'Download non riuscito.', 'error');
    }
  }

  async function deleteRemote(documentId) {
    const item = remoteItems.get(documentId);
    if (!engine || !item || item.version == null || String(item.version).trim() === '') return;
    const title = item.title || 'Senza titolo';
    if (!window.confirm(`Eliminare definitivamente la copia online “${title}”? La copia locale sul dispositivo resterà intatta.`)) return;
    try {
      showState('Eliminazione della copia online…');
      const result = await engine.deleteRemote(documentId, item.version);
      if (result.status === 'conflict') {
        showResult(result);
        await refreshRemoteDrafts();
        return;
      }
      showState(result.status === 'already-missing'
        ? 'La copia online era già assente. La copia locale resta sul dispositivo.'
        : result.localPreserved
          ? 'Copia online eliminata. La copia locale resta sul dispositivo.'
          : 'Copia online eliminata.', 'success');
      await refreshRemoteDrafts();
    } catch (error) {
      showState(error.message || 'Impossibile eliminare la copia online.', 'error');
    }
  }

  async function syncAll() {
    if (!engine) return;
    showState('Sincronizzazione dei contenuti abilitati…');
    try {
      await flushLocalSave();
      const results = await engine.syncAll();
      const failed = results.find((result) => result.status === 'conflict')
        || results.find((result) => ['pending', 'error'].includes(result.status));
      if (failed) showResult(failed);
      else showState(`${results.filter((result) => result.status === 'synced').length} contenuti sincronizzati.`, 'success');
      await refreshRemoteDrafts();
    } catch (error) {
      showState(error.message || 'Sincronizzazione non riuscita.', 'error');
    }
  }

  function notifyLocalSave(record) {
    if (!engine || record?.sync?.status !== 'pending' || disposed) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (!engine) return;
      try {
        const latest = await store.getDraftRecord(record.documentId);
        if (latest?.sync?.status !== 'pending') return;
        showResult(await engine.syncDocument(record.documentId));
      }
      catch (error) { showState(error.message || 'Sincronizzazione non riuscita.', 'error'); }
    }, 900);
  }

  async function resolveConflict(choice) {
    if (!engine || !conflictDocumentId) return;
    const resolvedDocumentId = conflictDocumentId;
    try {
      if (choice === 'keep-remote' && await beforeDocumentLoaded(remoteItems.get(resolvedDocumentId)) === false) return;
      const result = await engine.resolveConflict(resolvedDocumentId, choice);
      if (choice === 'keep-remote' && result.status === 'synced' && resolvedDocumentId === getDocumentId()) {
        const draft = await store.load(resolvedDocumentId);
        if (draft) onDocumentLoaded(draft);
      }
      conflictDocumentId = null;
      showResult(result);
      await refreshRemoteDrafts();
    } catch (error) {
      showState(error.message || 'Risoluzione del conflitto non riuscita.', 'error');
    }
  }

  button.addEventListener('click', () => dialog.showModal());
  button.addEventListener('click', () => { void loadSavedCredential(); });
  urlInput.addEventListener('input', () => {
    if (!savedCredential || normalizeServiceUrl(urlInput.value) === normalizeServiceUrl(savedCredential.baseUrl)) return;
    savedCredential = null;
    tokenInput.value = '';
    tokenInput.placeholder = 'Indirizzo cambiato: inserisci il token del servizio';
    showState('L’indirizzo è cambiato: per sicurezza reinserisci il token prima di connetterti.', 'warning');
  });
  rememberInput.addEventListener('change', () => {
    if (!rememberInput.checked && savedCredential) void clearSavedCredential();
  });
  $('[data-sync-connect]').addEventListener('click', connect);
  $('[data-sync-disconnect]').addEventListener('click', disconnect);
  $('[data-sync-current]').addEventListener('click', syncCurrent);
  $('[data-sync-all]').addEventListener('click', syncAll);
  $('[data-sync-refresh]').addEventListener('click', refreshRemoteDrafts);
  $('[data-sync-keep-local]').addEventListener('click', () => resolveConflict('keep-local'));
  $('[data-sync-keep-remote]').addEventListener('click', () => resolveConflict('keep-remote'));
  dialog.querySelector('.draft-sync-close').addEventListener('click', () => dialog.close());
  const handleOnline = () => { if (engine) void syncAll(); };
  window.addEventListener('online', handleOnline);
  window.addEventListener('pagehide', () => { disposed = true; clearTimeout(saveTimer); engine?.stopRetryScheduler(); }, { once: true });

  return {
    open: () => dialog.showModal(),
    notifyLocalSave,
    dispose() {
      disposed = true;
      clearTimeout(saveTimer);
      window.removeEventListener('online', handleOnline);
      engine?.stopRetryScheduler();
      releaseActiveToken();
      dialog.remove();
      button.remove();
    }
  };
}
