const DATABASE_NAME = 'studio-suite-local';
const DATABASE_VERSION = 1;
const DRAFTS_STORE = 'drafts';
const activeKey = (product) => `studio-suite:active:${product}`;
const localDraftKey = (product, id) => `studio-suite:draft:${product}:${id}`;
const browserStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function createId() {
  return globalThis.crypto?.randomUUID?.() || `studio-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Lettura del salvataggio non riuscita.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () => reject(transaction.error || new Error('Salvataggio locale non riuscito.'));
  });
}

export function createLocalDraftStore({ product, legacyKey }) {
  if (!product) throw new Error('Il nome del prodotto è obbligatorio per il salvataggio locale.');
  let databasePromise;
  let saveQueue = Promise.resolve();

  function database() {
    if (!globalThis.indexedDB) return Promise.resolve(null);
    if (!databasePromise) {
      databasePromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
            const store = db.createObjectStore(DRAFTS_STORE, { keyPath: 'key' });
            store.createIndex('byProduct', 'product', { unique: false });
            store.createIndex('byProductAndSavedAt', ['product', 'savedAt'], { unique: false });
          }
        };
        request.onsuccess = () => {
          request.result.onversionchange = () => request.result.close();
          resolve(request.result);
        };
        request.onerror = () => reject(request.error || new Error('Archivio locale non disponibile.'));
        request.onblocked = () => reject(new Error('Chiudi le altre finestre della suite per aggiornare l’archivio locale.'));
      }).catch((error) => {
        databasePromise = null;
        throw error;
      });
    }
    return databasePromise;
  }

  async function getRecord(id) {
    const db = await database();
    if (!db) return null;
    const tx = db.transaction(DRAFTS_STORE, 'readonly');
    const done = transactionDone(tx);
    const [record] = await Promise.all([requestValue(tx.objectStore(DRAFTS_STORE).get(`${product}:${id}`)), done]);
    return record || null;
  }

  async function persistIndexedDb(snapshot, title) {
    const db = await database();
    if (!db) throw new Error('IndexedDB non è disponibile.');
    let savedRecord;
    const tx = db.transaction(DRAFTS_STORE, 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore(DRAFTS_STORE);
    const key = `${product}:${snapshot.documentId}`;
    const previousRequest = store.get(key);
    previousRequest.onsuccess = () => {
      const previous = previousRequest.result;
      savedRecord = {
        key,
        product,
        documentId: snapshot.documentId,
        schemaVersion: 1,
        revision: (previous?.revision || 0) + 1,
        title: String(title || snapshot.title || snapshot.name || 'Senza titolo').slice(0, 180),
        savedAt: new Date().toISOString(),
        sync: { status: 'local-only', remoteId: previous?.sync?.remoteId || null, lastSyncedAt: previous?.sync?.lastSyncedAt || null },
        content: snapshot
      };
      store.put(savedRecord);
    };
    await done;
    return savedRecord;
  }

  async function persistFallback(snapshot, title) {
    const id = snapshot.documentId;
    const storage = browserStorage();
    if (!storage) throw new Error('Salvataggio locale non disponibile nel browser.');
    const record = {
      product,
      documentId: id,
      schemaVersion: 1,
      revision: 1,
      title: String(title || snapshot.title || snapshot.name || 'Senza titolo').slice(0, 180),
      savedAt: new Date().toISOString(),
      sync: { status: 'local-only', remoteId: null, lastSyncedAt: null },
      content: snapshot
    };
    storage.setItem(localDraftKey(product, id), JSON.stringify(record));
    storage.setItem(activeKey(product), id);
    if (legacyKey) storage.setItem(legacyKey, JSON.stringify(snapshot));
    return { ...record, backend: 'localStorage' };
  }

  async function save(content, { title } = {}) {
    const snapshot = clone(content || {});
    snapshot.documentId ||= createId();
    try { browserStorage()?.setItem(activeKey(product), snapshot.documentId); } catch { /* IndexedDB resta utilizzabile. */ }
    const operation = saveQueue.catch(() => {}).then(async () => {
      try {
        const record = await persistIndexedDb(snapshot, title);
        try { if (legacyKey) browserStorage()?.removeItem(legacyKey); } catch { /* La bozza è già al sicuro in IndexedDB. */ }
        return { ...record, backend: 'indexedDB' };
      } catch (indexedDbError) {
        try { return await persistFallback(snapshot, title); }
        catch (fallbackError) {
          const error = new Error('Il salvataggio locale non è riuscito. Esporta una copia del documento.');
          error.cause = fallbackError || indexedDbError;
          throw error;
        }
      }
    });
    saveQueue = operation;
    return operation;
  }

  async function load(id) {
    if (!id) return null;
    try {
      const record = await getRecord(id);
      if (record?.content) return clone(record.content);
    } catch { /* Prova la copia locale di ripiego. */ }
    try {
      const raw = browserStorage()?.getItem(localDraftKey(product, id));
      const record = raw ? JSON.parse(raw) : null;
      return record?.content ? clone(record.content) : null;
    } catch { return null; }
  }

  async function loadActive(fallback = null) {
    let id = '';
    try { id = browserStorage()?.getItem(activeKey(product)) || ''; } catch { /* Storage può essere disabilitato. */ }
    if (id) {
      const current = await load(id);
      if (current) return current;
    }
    try {
      const db = await database();
      if (db) {
        const tx = db.transaction(DRAFTS_STORE, 'readonly');
        const done = transactionDone(tx);
        const request = tx.objectStore(DRAFTS_STORE).index('byProduct').getAll(product);
        const [records] = await Promise.all([requestValue(request), done]);
        const latest = records.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))[0];
        if (latest?.content) {
          try { browserStorage()?.setItem(activeKey(product), latest.documentId); } catch { /* L’attuale file resta aperto. */ }
          return clone(latest.content);
        }
      }
    } catch { /* Legacy storage rimane disponibile come ripiego. */ }
    if (legacyKey) {
      try {
        const legacy = JSON.parse(browserStorage()?.getItem(legacyKey) || 'null');
        if (legacy && typeof legacy === 'object') {
          legacy.documentId ||= createId();
          try { await save(legacy, { title: legacy.title || legacy.name }); } catch { /* Il renderer può comunque aprire la bozza legacy. */ }
          return clone(legacy);
        }
      } catch { /* Una bozza legacy corrotta non blocca un nuovo documento. */ }
    }
    return fallback ? clone(fallback) : null;
  }

  async function listRecent(limit = 50) {
    try {
      const db = await database();
      if (db) {
        const tx = db.transaction(DRAFTS_STORE, 'readonly');
        const done = transactionDone(tx);
        const [records] = await Promise.all([requestValue(tx.objectStore(DRAFTS_STORE).index('byProduct').getAll(product)), done]);
        return records.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt))).slice(0, limit);
      }
    } catch { /* Prova la copia localStorage. */ }
    try {
      const storage = browserStorage();
      const id = storage?.getItem(activeKey(product));
      const raw = id && storage?.getItem(localDraftKey(product, id));
      return raw ? [JSON.parse(raw)] : [];
    } catch { return []; }
  }

  return { load, loadActive, save, listRecent };
}
