const STYLE_ID = 'studio-draft-history-styles';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .studio-history-button{border:1px solid #d5deea;border-radius:8px;padding:8px 11px;background:#fff;color:#23364b;font:inherit;font-size:12px;font-weight:650;white-space:nowrap;cursor:pointer}
    .studio-history-button:hover{background:#f2f6fa}
    .studio-history-dialog{width:min(620px,calc(100vw - 32px));max-height:82vh;padding:22px;border:1px solid #d8e1eb;border-radius:16px;background:#fff;color:#203148;box-shadow:0 24px 80px #10243b38}
    .studio-history-dialog::backdrop{background:#15263a70;backdrop-filter:blur(2px)}
    .studio-history-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
    .studio-history-heading h2{margin:4px 0 0;font-size:21px}
    .studio-history-eyebrow{color:#718197;font-size:10px;font-weight:750;letter-spacing:.11em}
    .studio-history-close{width:34px;height:34px;border:0;border-radius:9px;background:#f1f4f8;color:#35465d;font-size:22px;cursor:pointer}
    .studio-history-description{margin:12px 0;color:#6b7b90;font-size:12px;line-height:1.55}
    .studio-history-list{display:grid;gap:8px;max-height:52vh;overflow:auto;margin:14px 0}
    .studio-history-entry{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px;border:1px solid #e0e7ef;border-radius:10px;background:#fbfcfe}
    .studio-history-entry>div{display:grid;gap:4px;min-width:0}
    .studio-history-entry strong{overflow:hidden;color:#25364c;font-size:13px;text-overflow:ellipsis;white-space:nowrap}
    .studio-history-entry span{color:#77869a;font-size:11px}
    .studio-history-empty{padding:20px;text-align:center;color:#718197;font-size:12px}
    .studio-history-feedback{min-height:17px;margin:6px 0;color:#b14242;font-size:12px}
    .studio-history-footer{display:flex;justify-content:flex-end}
    .studio-history-close-footer{border:1px solid #d5deea;border-radius:8px;padding:8px 12px;background:#fff;color:#34475e;font:inherit;font-size:12px;cursor:pointer}
    @media(max-width:560px){.studio-history-dialog{padding:16px}.studio-history-entry{align-items:flex-start;flex-direction:column}.studio-history-entry button{width:100%}}
  `;
  document.head.append(style);
}

export function installDraftHistoryUI({ store, productLabel, getDocumentId, getTitle, onRestore, setStatus }) {
  const host = document.querySelector('.top-actions, .topbar-actions');
  if (!host || !store || typeof getDocumentId !== 'function' || typeof onRestore !== 'function') return null;
  ensureStyles();

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'studio-history-button';
  trigger.textContent = 'Versioni';
  trigger.title = 'Apri la cronologia locale';
  trigger.setAttribute('aria-haspopup', 'dialog');
  host.insertBefore(trigger, host.firstChild);

  const dialog = document.createElement('dialog');
  dialog.className = 'studio-history-dialog';
  dialog.setAttribute('aria-labelledby', 'studio-history-title');
  dialog.innerHTML = `
    <form method="dialog">
      <div class="studio-history-heading">
        <div><span class="studio-history-eyebrow">CRONOLOGIA LOCALE · ${productLabel}</span><h2 id="studio-history-title">Versioni precedenti</h2></div>
        <button class="studio-history-close" type="submit" aria-label="Chiudi">×</button>
      </div>
      <p class="studio-history-description">Puoi ripristinare una versione salvata. La versione attuale verrà conservata prima del ripristino.</p>
      <div class="studio-history-list" aria-live="polite"></div>
      <p class="studio-history-feedback" role="status"></p>
      <div class="studio-history-footer"><button class="studio-history-close-footer" type="submit">Chiudi</button></div>
    </form>`;
  document.body.append(dialog);

  const list = dialog.querySelector('.studio-history-list');
  const feedback = dialog.querySelector('.studio-history-feedback');

  async function showHistory() {
    feedback.textContent = '';
    list.replaceChildren();
    const documentId = getDocumentId();
    if (!documentId) {
      const empty = document.createElement('p');
      empty.className = 'studio-history-empty';
      empty.textContent = 'Apri o crea un documento per consultare le versioni.';
      list.append(empty);
      return;
    }
    const versions = await store.listHistory(documentId);
    if (!versions.length) {
      const empty = document.createElement('p');
      empty.className = 'studio-history-empty';
      empty.textContent = 'Le versioni precedenti compariranno dopo il prossimo salvataggio.';
      list.append(empty);
      return;
    }
    for (const version of versions) {
      const entry = document.createElement('article');
      entry.className = 'studio-history-entry';
      const details = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = version.title || getTitle?.() || 'Senza titolo';
      const date = document.createElement('span');
      const savedAt = new Date(version.savedAt);
      date.textContent = `Revisione ${version.revision} · ${Number.isNaN(savedAt.getTime()) ? 'data non disponibile' : new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium', timeStyle: 'short' }).format(savedAt)}`;
      details.append(title, date);
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'studio-history-close-footer';
      restore.textContent = 'Ripristina';
      restore.addEventListener('click', async () => {
        if (!window.confirm(`Ripristinare la revisione ${version.revision}? La versione attuale verrà conservata.`)) return;
        restore.disabled = true;
        feedback.textContent = '';
        try {
          const content = structuredClone(version.content);
          const applied = await onRestore(content, version);
          if (applied === false) return;
          const saved = await store.save(content, { title: version.title || getTitle?.() || 'Senza titolo' });
          dialog.close();
          const message = `Revisione ${version.revision} ripristinata e salvata in locale · revisione ${saved.revision}.`;
          setStatus?.(message);
          trigger.focus();
        } catch (error) {
          feedback.textContent = error.message || 'Ripristino della versione non riuscito.';
        } finally {
          restore.disabled = false;
        }
      });
      entry.append(details, restore);
      list.append(entry);
    }
  }

  trigger.addEventListener('click', async () => {
    try {
      await showHistory();
      if (!dialog.open) dialog.showModal();
    } catch (error) {
      setStatus?.(error.message || 'Cronologia locale non disponibile.');
    }
  });
  return { button: trigger, dialog, refresh: showHistory };
}
