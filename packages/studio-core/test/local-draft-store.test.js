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
