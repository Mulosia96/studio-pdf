const DATABASE_NAME = 'studio-suite-local';
const DATABASE_VERSION = 1;
const DRAFTS_STORE = 'drafts';
const HISTORY_LIMIT = 20;
const HISTORY_VERSION_BYTES = 5 * 1024 * 1024;
const HISTORY_TOTAL_BYTES = 20 * 1024 * 1024;
const SUITE_PRODUCTS = ['pdf', 'immagini', 'video', 'documenti', 'fogli', 'presentazioni', 'social', 'spazio'];
const activeKey = (product) => `studio-suite:active:${product}`;
const localDraftKey = (product, id) => `studio-suite:draft:${product}:${id}`;
const historyKey = (product, id) => `studio-suite:history:${product}:${id}`;
const historyRecordKey = (product, id, revision) => `${product}:history:${id}:${revision}`;

function estimateBytes(value, seen = new WeakSet()) {
  if (value == null) return 0;
  if (typeof value === 'string') return value.length * 2;
  if (typeof value === 'number' || typeof value === 'boolean') return 8;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return value.size;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength;
  if (typeof value !== 'object' || seen.has(value)) return 0;
  seen.add(value);
  if (Array.isArray(value)) return value.reduce((total, item) => total + estimateBytes(item, seen), 0);
  return Object.entries(value).reduce((total, [key, child]) => total + key.length * 2 + estimateBytes(child, seen), 0);
}

function limitHistoryVersions(records) {
  let total = 0;
  const kept = [];
  for (const record of [...records].sort((left, right) => Number(right.revision) - Number(left.revision))) {
    const size = estimateBytes(record.content);
    if (kept.length >= HISTORY_LIMIT || size > HISTORY_VERSION_BYTES || total + size > HISTORY_TOTAL_BYTES) continue;
    kept.push(record);
    total += size;
  }
  return kept;
}
const browserStorage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function encodeFallback(value) {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    const bytes = new Uint8Array(await value.arrayBuffer());
    return {
      __studioDraftBlob: true,
      type: value.type || '',
      name: typeof File !== 'undefined' && value instanceof File ? value.name : null,
      lastModified: typeof File !== 'undefined' && value instanceof File ? value.lastModified : null,
      data: bytesToBase64(bytes)
    };
  }
  if (value instanceof ArrayBuffer) return { __studioDraftArrayBuffer: true, data: bytesToBase64(new Uint8Array(value)) };
  if (ArrayBuffer.isView(value)) {
    return {
      __studioDraftTypedArray: true,
      type: value.constructor.name,
      data: bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
    };
  }
  if (value instanceof Date) return { __studioDraftDate: true, value: value.toISOString() };
  if (value instanceof Map) return { __studioDraftMap: true, entries: await Promise.all([...value.entries()].map(async ([key, child]) => [await encodeFallback(key), await encodeFallback(child)])) };
  if (value instanceof Set) return { __studioDraftSet: true, values: await Promise.all([...value].map(encodeFallback)) };
  if (Array.isArray(value)) return Promise.all(value.map(encodeFallback));
  if (!value || typeof value !== 'object') return value;
  const encoded = {};
  for (const [key, child] of Object.entries(value)) encoded[key] = await encodeFallback(child);
  return encoded;
}

async function decodeFallback(value) {
  if (!value || typeof value !== 'object') return value;
  if (value.__studioDraftBlob === true && typeof value.data === 'string') {
    const bytes = base64ToBytes(value.data);
    if (value.name && typeof File !== 'undefined') return new File([bytes], value.name, { type: value.type || '', lastModified: Number(value.lastModified) || Date.now() });
    return new Blob([bytes], { type: value.type || '' });
  }
  if (value.__studioDraftArrayBuffer === true && typeof value.data === 'string') return base64ToBytes(value.data).buffer;
  if (value.__studioDraftTypedArray === true && typeof value.data === 'string') {
    const bytes = base64ToBytes(value.data);
    if (value.type === 'DataView') return new DataView(bytes.buffer);
    const Constructor = globalThis[value.type];
    if (typeof Constructor !== 'function' || !Constructor.BYTES_PER_ELEMENT || bytes.byteLength % Constructor.BYTES_PER_ELEMENT) return bytes;
    return new Constructor(bytes.buffer);
  }
  if (value.__studioDraftDate === true && typeof value.value === 'string') return new Date(value.value);
  if (value.__studioDraftMap === true && Array.isArray(value.entries)) return new Map(await Promise.all(value.entries.map(async ([key, child]) => [await decodeFallback(key), await decodeFallback(child)])));
  if (value.__studioDraftSet === true && Array.isArray(value.values)) return new Set(await Promise.all(value.values.map(decodeFallback)));
  if (Array.isArray(value)) return Promise.all(value.map(decodeFallback));
  const decoded = {};
  for (const [key, child] of Object.entries(value)) decoded[key] = await decodeFallback(child);
  return decoded;
}

function createId() {
  return globalThis.crypto?.randomUUID?.() || `studio-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function nextSyncState(previous) {
  const sync = previous?.sync || { status: 'local-only', remoteId: null, remoteVersion: null, lastSyncedAt: null, syncedLocalRevision: null };
  return {
    ...sync,
    status: ['synced', 'error'].includes(sync.status) ? 'pending' : sync.status,
    lastError: null
  };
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
      if (previous?.content && estimateBytes(previous.content) <= HISTORY_VERSION_BYTES) {
        store.put({ ...previous, key: historyRecordKey(product, snapshot.documentId, previous.revision), kind: 'history' });
      }
      savedRecord = {
        key,
        product,
        documentId: snapshot.documentId,
        schemaVersion: 1,
        revision: (previous?.revision || 0) + 1,
        title: String(title || snapshot.title || snapshot.name || 'Senza titolo').slice(0, 180),
        savedAt: new Date().toISOString(),
        sync: nextSyncState(previous),
        content: snapshot
      };
      store.put(savedRecord);
      const historyRequest = store.index('byProduct').getAll(product);
      historyRequest.onsuccess = () => {
        const versions = historyRequest.result.filter((record) => record.kind === 'history' && record.documentId === snapshot.documentId);
        const retained = new Set(limitHistoryVersions(versions).map((record) => record.key));
        versions.filter((record) => !retained.has(record.key)).forEach((record) => store.delete(record.key));
      };
    };
    await done;
    return savedRecord;
  }

  async function persistFallback(snapshot, title) {
    const id = snapshot.documentId;
    const storage = browserStorage();
    if (!storage) throw new Error('Salvataggio locale non disponibile nel browser.');
    const key = localDraftKey(product, id);
    let previous = null;
    try { previous = JSON.parse(storage.getItem(key) || 'null'); } catch { /* Una copia danneggiata riparte dalla revisione iniziale. */ }
    if (previous?.content) {
      const versionKey = historyKey(product, id);
      let versions = [];
      try {
        const stored = JSON.parse(storage.getItem(versionKey) || '[]');
        if (Array.isArray(stored)) versions = stored;
      } catch { /* Una cronologia danneggiata non blocca il salvataggio corrente. */ }
      versions = limitHistoryVersions([
        { ...previous, kind: 'history' },
        ...versions.filter((version) => Number(version.revision) !== Number(previous.revision))
      ]);
      try { storage.setItem(versionKey, JSON.stringify(versions)); } catch { /* La cronologia non deve impedire il salvataggio principale. */ }
    }
    const record = {
      product,
      documentId: id,
      schemaVersion: 1,
      revision: (Number(previous?.revision) || 0) + 1,
      title: String(title || snapshot.title || snapshot.name || 'Senza titolo').slice(0, 180),
      savedAt: new Date().toISOString(),
      sync: nextSyncState(previous),
      content: await encodeFallback(snapshot)
    };
    storage.setItem(key, JSON.stringify(record));
    try { storage.setItem(activeKey(product), id); } catch { /* La bozza resta leggibile dal suo identificativo. */ }
    try { if (legacyKey) storage.setItem(legacyKey, JSON.stringify(snapshot)); } catch { /* La copia legacy non deve bloccare il salvataggio principale. */ }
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
      return record?.content ? clone(await decodeFallback(record.content)) : null;
    } catch { return null; }
  }

  async function getDraftRecord(id) {
    if (!id) return null;
    let indexedRecord = null;
    let fallbackRecord = null;
    try { indexedRecord = await getRecord(id); } catch { /* Prova il ripiego localStorage. */ }
    try {
      const raw = browserStorage()?.getItem(localDraftKey(product, id));
      const record = raw ? JSON.parse(raw) : null;
      if (record?.content) fallbackRecord = { ...record, content: await decodeFallback(record.content) };
    } catch { /* Una copia di ripiego danneggiata non rende irraggiungibile IndexedDB. */ }
    const records = [indexedRecord, fallbackRecord].filter((record) => record?.content);
    const newest = records.reduce((current, candidate) => {
      if (!current) return candidate;
      if (String(candidate.savedAt || '') > String(current.savedAt || '')) return candidate;
      if (candidate.savedAt === current.savedAt && Number(candidate.revision) > Number(current.revision)) return candidate;
      return current;
    }, null);
    return newest ? clone(newest) : null;
  }

  async function updateSyncState(id, patch = {}) {
    if (!id || !patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Identificativo e stato di sincronizzazione non validi.');
    const allowed = new Set(['status', 'remoteId', 'remoteVersion', 'lastSyncedAt', 'syncedLocalRevision', 'lastError', 'conflict']);
    const entries = Object.entries(patch);
    if (entries.some(([key]) => !allowed.has(key))) throw new Error('Il campo di sincronizzazione non è supportato.');
    if (patch.status && !['local-only', 'pending', 'synced', 'conflict', 'error'].includes(patch.status)) throw new Error('Stato di sincronizzazione non valido.');

    const current = await getDraftRecord(id);
    if (!current) return null;
    const sync = { ...(current.sync || { status: 'local-only' }), ...patch };
    let updated = false;
    const failures = [];

    try {
      const db = await database();
      if (db) {
        let found = false;
        const tx = db.transaction(DRAFTS_STORE, 'readwrite');
        const done = transactionDone(tx);
        const store = tx.objectStore(DRAFTS_STORE);
        const request = store.get(`${product}:${id}`);
        request.onsuccess = () => {
          if (!request.result) return;
          found = true;
          store.put({ ...request.result, sync: { ...(request.result.sync || { status: 'local-only' }), ...patch } });
        };
        await done;
        updated ||= found;
      }
    } catch (error) { failures.push(error); }

    try {
      const storage = browserStorage();
      const key = localDraftKey(product, id);
      const raw = storage?.getItem(key);
      const record = raw ? JSON.parse(raw) : null;
      if (record?.content) {
        storage.setItem(key, JSON.stringify({ ...record, sync: { ...(record.sync || { status: 'local-only' }), ...patch } }));
        updated = true;
      }
    } catch (error) { failures.push(error); }

    if (!updated) {
      const error = new Error('Lo stato di sincronizzazione locale non è stato salvato.');
      error.cause = failures.at(-1) || null;
      throw error;
    }
    return { ...current, sync };
  }

  async function loadActive(fallback = null) {
    let id = '';
    try { id = browserStorage()?.getItem(activeKey(product)) || ''; } catch { /* Storage può essere disabilitato. */ }
    if (id) {
      const current = await load(id);
      if (current) return current;
    }
    const [latest] = await listRecent(1);
    if (latest?.content) {
      try { browserStorage()?.setItem(activeKey(product), latest.documentId); } catch { /* L’attuale file resta aperto. */ }
      return clone(latest.content);
    }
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
    const records = [];
    try {
      const db = await database();
      if (db) {
        const tx = db.transaction(DRAFTS_STORE, 'readonly');
        const done = transactionDone(tx);
        const [indexedRecords] = await Promise.all([requestValue(tx.objectStore(DRAFTS_STORE).index('byProduct').getAll(product)), done]);
        records.push(...indexedRecords.filter((record) => record.kind !== 'history'));
      }
    } catch { /* Integra le copie locali di ripiego. */ }
    try {
      const storage = browserStorage();
      if (storage) {
        const prefix = `studio-suite:draft:${product}:`;
        for (let index = 0; index < storage.length; index += 1) {
          const key = storage.key(index);
          if (!key?.startsWith(prefix)) continue;
          try {
            const record = JSON.parse(storage.getItem(key) || 'null');
            if (record?.content) records.push({ ...record, content: await decodeFallback(record.content) });
          } catch { /* Salta solo la bozza danneggiata. */ }
        }
      }
    } catch { /* IndexedDB resta comunque consultabile. */ }
    const uniqueRecords = new Map();
    records.forEach((record) => {
      const current = uniqueRecords.get(record.documentId);
      if (!current || String(record.savedAt) > String(current.savedAt) || (record.savedAt === current.savedAt && Number(record.revision) > Number(current.revision))) {
        uniqueRecords.set(record.documentId, record);
      }
    });
    return [...uniqueRecords.values()].sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt))).slice(0, Math.max(0, Number(limit) || 0));
  }

  async function listSuiteRecent(limit = 50) {
    const records = [];
    try {
      const db = await database();
      if (db) {
        const tx = db.transaction(DRAFTS_STORE, 'readonly');
        const done = transactionDone(tx);
        const index = tx.objectStore(DRAFTS_STORE).index('byProduct');
        const requests = SUITE_PRODUCTS.map((productId) => requestValue(index.getAll(productId)));
        const groups = await Promise.all([...requests, done]);
        records.push(...groups.slice(0, SUITE_PRODUCTS.length).flat().filter((record) => record.kind !== 'history'));
      }
    } catch { /* Integra le copie locali di ripiego. */ }

    try {
      const storage = browserStorage();
      if (storage) {
        for (const productId of SUITE_PRODUCTS) {
          const prefix = `studio-suite:draft:${productId}:`;
          for (let index = 0; index < storage.length; index += 1) {
            const key = storage.key(index);
            if (!key?.startsWith(prefix)) continue;
            try {
              const record = JSON.parse(storage.getItem(key) || 'null');
              if (record?.content && record.product === productId) records.push(record);
            } catch { /* Salta solo la bozza danneggiata. */ }
          }
        }
      }
    } catch { /* Le bozze IndexedDB restano comunque consultabili. */ }

    const uniqueRecords = new Map();
    records.forEach((record) => {
      if (!SUITE_PRODUCTS.includes(record.product) || !record.documentId || !record.content) return;
      const key = `${record.product}:${record.documentId}`;
      const current = uniqueRecords.get(key);
      if (!current || String(record.savedAt || '') > String(current.savedAt || '') || (record.savedAt === current.savedAt && Number(record.revision) > Number(current.revision))) {
        uniqueRecords.set(key, record);
      }
    });
    return [...uniqueRecords.values()]
      .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')))
      .slice(0, Math.max(0, Number(limit) || 0))
      .map((record) => ({
        product: record.product,
        documentId: record.documentId,
        title: String(record.title || 'Senza titolo').slice(0, 180),
        savedAt: record.savedAt || '',
        revision: Number(record.revision) || 0,
        syncStatus: record.sync?.status || 'local-only'
      }));
  }

  async function listHistory(id, limit = HISTORY_LIMIT) {
    if (!id) return [];
    const records = [];
    try {
      const db = await database();
      if (db) {
        const tx = db.transaction(DRAFTS_STORE, 'readonly');
        const done = transactionDone(tx);
        const [indexedRecords] = await Promise.all([requestValue(tx.objectStore(DRAFTS_STORE).index('byProduct').getAll(product)), done]);
        records.push(...indexedRecords.filter((record) => record.kind === 'history' && record.documentId === id));
      }
    } catch { /* Prova la cronologia locale di ripiego. */ }
    try {
      const raw = browserStorage()?.getItem(historyKey(product, id));
      const versions = raw ? JSON.parse(raw) : [];
      if (Array.isArray(versions)) {
        for (const version of versions) {
          if (version?.content) records.push({ ...version, content: await decodeFallback(version.content) });
        }
      }
    } catch { /* Una cronologia danneggiata non impedisce di aprire il documento. */ }
    const unique = new Map();
    records.forEach((record) => {
      const revision = Number(record.revision);
      if (Number.isFinite(revision) && !unique.has(revision)) unique.set(revision, record);
    });
    return [...unique.values()]
      .sort((left, right) => Number(right.revision) - Number(left.revision))
      .slice(0, Math.max(0, Number(limit) || 0));
  }

  async function restoreHistory(id, revision) {
    const version = (await listHistory(id, HISTORY_LIMIT)).find((record) => Number(record.revision) === Number(revision));
    if (!version) return null;
    const content = clone(version.content);
    content.documentId = id;
    await save(content, { title: version.title });
    return content;
  }

  return { load, loadActive, save, listRecent, listSuiteRecent, listHistory, restoreHistory, getDraftRecord, updateSyncState };
}
