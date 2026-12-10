import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createLocalDraftStore } from '../src/local-draft-store.js';

class MemoryStorage {
  values = new Map();
  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] ?? null; }
  getItem(key) { return this.values.get(String(key)) ?? null; }
  setItem(key, value) { this.values.set(String(key), String(value)); }
  removeItem(key) { this.values.delete(String(key)); }
}

class MemoryIndexedDbFactory {
  constructor() { this.stores = new Map(); }

  open() {
    const database = {
      objectStoreNames: { contains: (name) => this.stores.has(name) },
      createObjectStore: (name, { keyPath }) => {
        const definition = { keyPath, records: new Map() };
        this.stores.set(name, definition);
        return { createIndex() {} };
      },
      transaction: (name) => {
        const definition = this.stores.get(name);
        const tx = { oncomplete: null, onabort: null, onerror: null, pending: 0 };
        const schedule = (callback) => {
          tx.pending += 1;
          queueMicrotask(() => {
            try { callback(); }
            finally {
              tx.pending -= 1;
              if (!tx.pending) queueMicrotask(() => { if (!tx.pending) tx.oncomplete?.(); });
            }
          });
        };
        const request = (read) => {
          const result = { result: undefined, onsuccess: null, onerror: null };
          schedule(() => {
            result.result = read();
            result.onsuccess?.({ target: result });
          });
          return result;
        };
        const store = {
          get: (key) => request(() => definition.records.get(key)),
          put: (record) => {
            schedule(() => definition.records.set(record[definition.keyPath], record));
            return { result: record[definition.keyPath] };
          },
          delete: (key) => { schedule(() => definition.records.delete(key)); },
          index: () => ({
            getAll: (product) => request(() => [...definition.records.values()].filter((record) => record.product === product))
          })
        };
        tx.objectStore = () => store;
        return tx;
      }
    };
    const request = { result: database, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
    queueMicrotask(() => {
      request.onupgradeneeded?.({ target: request });
      request.onsuccess?.({ target: request });
    });
    return request;
  }
}

let previousStorage;
let previousIndexedDb;

beforeEach(() => {
  previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  previousIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
});

afterEach(() => {
  if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
  else delete globalThis.localStorage;
  if (previousIndexedDb) Object.defineProperty(globalThis, 'indexedDB', previousIndexedDb);
  else delete globalThis.indexedDB;
});

test('ripiega su localStorage e incrementa la revisione della stessa bozza', async () => {
  const store = createLocalDraftStore({ product: 'documenti' });
  const first = await store.save({ documentId: 'draft-a', body: 'Prima versione' }, { title: 'Relazione' });
  const second = await store.save({ documentId: 'draft-a', body: 'Modificata' }, { title: 'Relazione' });

  assert.equal(first.backend, 'localStorage');
  assert.equal(first.revision, 1);
  assert.equal(second.revision, 2);
  assert.deepEqual(await store.load('draft-a'), { documentId: 'draft-a', body: 'Modificata' });
  assert.equal((await store.loadActive()).body, 'Modificata');
});

test('suggerisce di esportare una copia se falliscono entrambi gli archivi locali', async () => {
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  const store = createLocalDraftStore({ product: 'documenti' });

  await assert.rejects(
    store.save({ documentId: 'draft-full', body: 'Testo da salvare' }),
    (error) => {
      assert.equal(error.message, 'Il salvataggio locale non è riuscito. Esporta una copia del documento.');
      assert.equal(error.cause?.message, 'QuotaExceededError');
      return true;
    }
  );
});

test('elenca le bozze non attive nel ripiego localStorage', async () => {
  const store = createLocalDraftStore({ product: 'fogli' });
  await store.save({ documentId: 'draft-a', name: 'Budget' });
  await store.save({ documentId: 'draft-b', name: 'Previsioni' });

  const records = await store.listRecent();
  assert.equal(records.length, 2);
  assert.deepEqual(new Set(records.map((record) => record.documentId)), new Set(['draft-a', 'draft-b']));
  assert.equal(records[0].sync.status, 'local-only');
});

test('non include nel catalogo le bozze danneggiate', async () => {
  const storage = globalThis.localStorage;
  storage.setItem('studio-suite:draft:presentazioni:corrotta', '{');
  const store = createLocalDraftStore({ product: 'presentazioni' });
  await store.save({ documentId: 'draft-ok', name: 'Piano' });

  const records = await store.listRecent();
  assert.deepEqual(records.map((record) => record.documentId), ['draft-ok']);
});

test('preserva file binari nel ripiego localStorage', async () => {
  const store = createLocalDraftStore({ product: 'video' });
  const file = new Blob(['media di prova'], { type: 'video/mp4' });
  const original = new Uint8Array(await file.arrayBuffer());
  await store.save({ documentId: 'draft-video', manifest: { assets: [{ id: 'asset-1', file }] } });

  const restored = await store.load('draft-video');
  const restoredFile = restored.manifest.assets[0].file;
  assert.ok(restoredFile instanceof Blob);
  assert.equal(restoredFile.type, 'video/mp4');
  assert.deepEqual(new Uint8Array(await restoredFile.arrayBuffer()), original);
  assert.equal((await store.loadActive()).manifest.assets[0].file.size, file.size);
});

test('salva e riapre bozze IndexedDB mantenendo revisione e catalogo recenti', async () => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new MemoryIndexedDbFactory() });
  const store = createLocalDraftStore({ product: 'documenti' });

  const first = await store.save({ documentId: 'draft-idb', body: 'Prima bozza' }, { title: 'Relazione' });
  const second = await store.save({ documentId: 'draft-idb', body: 'Bozza aggiornata' }, { title: 'Relazione' });
  const recent = await store.listRecent();

  assert.equal(first.backend, 'indexedDB');
  assert.equal(first.revision, 1);
  assert.equal(second.revision, 2);
  assert.deepEqual(await store.load('draft-idb'), { documentId: 'draft-idb', body: 'Bozza aggiornata' });
  assert.equal((await store.loadActive()).body, 'Bozza aggiornata');
  assert.equal(recent.length, 1);
  assert.equal(recent[0].revision, 2);
});

test('elenca i progetti recenti degli otto prodotti senza esporre il contenuto', async () => {
  const documenti = createLocalDraftStore({ product: 'documenti' });
  const fogli = createLocalDraftStore({ product: 'fogli' });
  await documenti.save({ documentId: 'doc-1', body: 'Testo riservato' }, { title: 'Relazione' });
  await fogli.save({ documentId: 'sheet-1', cells: [['Dato riservato']] }, { title: 'Bilancio' });

  const recent = await documenti.listSuiteRecent();
  assert.deepEqual(new Set(recent.map((record) => `${record.product}:${record.documentId}`)), new Set(['documenti:doc-1', 'fogli:sheet-1']));
  assert.deepEqual(new Set(recent.map((record) => record.title)), new Set(['Relazione', 'Bilancio']));
  assert.ok(recent.every((record) => !Object.hasOwn(record, 'content')));
  assert.ok(recent.every((record) => record.syncStatus === 'local-only'));
});

test('il catalogo IndexedDB multi-prodotto deduplica fallback, distingue prodotti ed esclude la cronologia', async () => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new MemoryIndexedDbFactory() });
  const documenti = createLocalDraftStore({ product: 'documenti' });
  const immagini = createLocalDraftStore({ product: 'immagini' });
  await documenti.save({ documentId: 'same-id', value: 'doc' }, { title: 'Documento' });
  await immagini.save({ documentId: 'same-id', value: 'image' }, { title: 'Immagine' });
  globalThis.localStorage.setItem('studio-suite:draft:documenti:same-id', JSON.stringify({
    product: 'documenti', documentId: 'same-id', title: 'Copia obsoleta', revision: 1,
    savedAt: '2000-01-01T00:00:00.000Z', content: { value: 'obsoleta' }
  }));
  await documenti.save({ documentId: 'only-history', value: 1 }, { title: 'Cronologia' });
  await documenti.save({ documentId: 'only-history', value: 2 }, { title: 'Cronologia' });

  const recent = await documenti.listSuiteRecent();
  assert.deepEqual(new Set(recent.map((record) => `${record.product}:${record.documentId}`)), new Set(['documenti:same-id', 'immagini:same-id', 'documenti:only-history']));
  assert.equal(recent.find((record) => record.documentId === 'same-id' && record.product === 'documenti').title, 'Documento');
  assert.equal(recent.find((record) => record.documentId === 'same-id' && record.product === 'immagini').title, 'Immagine');
  assert.ok(recent.every((record) => record.title !== 'Copia obsoleta'));
  assert.ok(recent.every((record) => !Object.hasOwn(record, 'content')));
});

test('migra la bozza legacy nel salvataggio IndexedDB senza perderne il contenuto', async () => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new MemoryIndexedDbFactory() });
  const legacy = { name: 'Documento precedente', html: '<p>Da conservare</p>' };
  globalThis.localStorage.setItem('documento-legacy', JSON.stringify(legacy));
  const store = createLocalDraftStore({ product: 'documenti', legacyKey: 'documento-legacy' });

  const restored = await store.loadActive();
  const recent = await store.listRecent();

  assert.equal(restored.html, legacy.html);
  assert.ok(restored.documentId);
  assert.equal(globalThis.localStorage.getItem('documento-legacy'), null);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].documentId, restored.documentId);
  assert.equal(recent[0].content.html, legacy.html);
  assert.equal(recent[0].revision, 1);
});

test('serializza salvataggi ravvicinati preservando revisioni e ultima bozza', async () => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new MemoryIndexedDbFactory() });
  const store = createLocalDraftStore({ product: 'fogli' });

  const saves = await Promise.all([
    store.save({ documentId: 'draft-queue', body: 'Versione 1' }),
    store.save({ documentId: 'draft-queue', body: 'Versione 2' }),
    store.save({ documentId: 'draft-queue', body: 'Versione 3' })
  ]);

  assert.deepEqual(saves.map((record) => record.revision), [1, 2, 3]);
  assert.equal((await store.load('draft-queue')).body, 'Versione 3');
});


test('mantiene una cronologia recuperabile nel fallback localStorage', async () => {
  const store = createLocalDraftStore({ product: 'documenti' });
  await store.save({ documentId: 'draft-history', body: 'Prima versione' }, { title: 'Relazione' });
  await store.save({ documentId: 'draft-history', body: 'Versione corrente' }, { title: 'Relazione' });

  const versions = await store.listHistory('draft-history');
  assert.equal(versions.length, 1);
  assert.equal(versions[0].revision, 1);
  assert.equal(versions[0].content.body, 'Prima versione');

  const restored = await store.restoreHistory('draft-history', 1);
  assert.equal(restored.body, 'Prima versione');
  assert.equal((await store.load('draft-history')).body, 'Prima versione');
  assert.equal((await store.listRecent()).length, 1);
  assert.equal((await store.listHistory('draft-history'))[0].content.body, 'Versione corrente');
});

test('mantiene la cronologia in IndexedDB senza mostrare le versioni come bozze separate', async () => {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new MemoryIndexedDbFactory() });
  const store = createLocalDraftStore({ product: 'fogli' });
  await store.save({ documentId: 'draft-history-idb', value: 1 });
  await store.save({ documentId: 'draft-history-idb', value: 2 });

  const versions = await store.listHistory('draft-history-idb');
  assert.equal(versions.length, 1);
  assert.equal(versions[0].revision, 1);
  assert.equal(versions[0].content.value, 1);
  assert.equal((await store.listRecent()).length, 1);

  const restored = await store.restoreHistory('draft-history-idb', 1);
  assert.equal(restored.value, 1);
  assert.equal((await store.load('draft-history-idb')).value, 1);
  assert.deepEqual((await store.listHistory('draft-history-idb')).map((version) => version.revision), [2, 1]);
});

test('limita la cronologia a venti versioni per bozza', async () => {
  const store = createLocalDraftStore({ product: 'presentazioni' });
  for (let value = 1; value <= 25; value += 1) {
    await store.save({ documentId: 'draft-history-limit', value });
  }

  const versions = await store.listHistory('draft-history-limit');
  assert.equal(versions.length, 20);
  assert.equal(versions[0].revision, 24);
  assert.equal(versions.at(-1).revision, 5);
});
