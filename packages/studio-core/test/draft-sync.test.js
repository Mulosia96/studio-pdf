import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {
  createDraftSyncEngine,
  createHttpDraftSyncAdapter,
  DraftSyncConflictError,
  DraftSyncHttpError,
  decodeDraftPayload,
  encodeDraftPayload
} from '../src/draft-sync.js';
import { createLocalDraftStore } from '../src/local-draft-store.js';
import { createSyncServer } from '../../../services/studio-sync-server/src/server.js';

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

function makeRemote() {
  const records = new Map();
  const calls = [];
  const keyOf = ({ product, documentId }) => `${product}:${documentId}`;
  const copy = (value) => structuredClone(value);
  return {
    calls,
    async get(identity) {
      calls.push({ method: 'get', ...identity });
      const record = records.get(keyOf(identity));
      return record ? copy(record) : null;
    },
    async list({ product }) {
      calls.push({ method: 'list', product });
      return [...records.values()].filter((record) => record.product === product).map(({ content, ...metadata }) => copy(metadata));
    },
    async put(input) {
      calls.push({ method: 'put', ...input });
      const key = keyOf(input);
      const current = records.get(key);
      const matches = input.expectedVersion == null ? !current : current?.version === String(input.expectedVersion);
      if (!matches) throw new DraftSyncConflictError('Versione remota cambiata.', current ? copy(current) : null);
      const version = String((Number(current?.version) || 0) + 1);
      const record = {
        product: input.product,
        documentId: input.documentId,
        remoteId: `remote-${input.documentId}`,
        title: input.title,
        content: copy(input.content),
        version,
        updatedAt: new Date().toISOString()
      };
      records.set(key, record);
      return copy({ remoteId: record.remoteId, documentId: record.documentId, version, updatedAt: record.updatedAt });
    }
  };
}

function makeRetryClock() {
  const timers = new Map();
  let nextId = 0;
  return {
    setTimeout(callback, delayMs) {
      const id = ++nextId;
      timers.set(id, { callback, delayMs });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    get delays() { return [...timers.values()].map(({ delayMs }) => delayMs); },
    async runNext() {
      const [id, timer] = [...timers.entries()].sort((a, b) => a[1].delayMs - b[1].delayMs || a[0] - b[0])[0] || [];
      if (id === undefined) throw new Error('Nessun retry pianificato.');
      timers.delete(id);
      await timer.callback();
    }
  };
}

test('mantiene local-only finché l’utente non abilita la sincronizzazione', async () => {
  const store = createLocalDraftStore({ product: 'documenti' });
  const remote = makeRemote();
  const engine = createDraftSyncEngine({ product: 'documenti', store, remote });
  await store.save({ documentId: 'draft-local', body: 'Solo sul dispositivo' });

  assert.deepEqual(await engine.syncAll(), []);
  assert.equal(remote.calls.length, 0);
  assert.equal((await store.getDraftRecord('draft-local')).sync.status, 'local-only');
});

test('carica una bozza dopo l’opt-in e rende successive modifiche pendenti', async () => {
  const store = createLocalDraftStore({ product: 'documenti' });
  const remote = makeRemote();
  const engine = createDraftSyncEngine({ product: 'documenti', store, remote });
  await store.save({ documentId: 'draft-upload', body: 'Versione uno' }, { title: 'Relazione' });

  assert.equal((await engine.enableSync('draft-upload')).status, 'pending');
  const first = await engine.syncDocument('draft-upload');
  assert.deepEqual({ status: first.status, direction: first.direction, version: first.version }, { status: 'synced', direction: 'upload', version: '1' });
  assert.equal((await store.getDraftRecord('draft-upload')).sync.status, 'synced');

  await store.save({ documentId: 'draft-upload', body: 'Versione due' }, { title: 'Relazione' });
  assert.equal((await store.getDraftRecord('draft-upload')).sync.status, 'pending');
  assert.equal((await engine.syncDocument('draft-upload')).direction, 'upload');
  assert.equal((await remote.get({ product: 'documenti', documentId: 'draft-upload' })).version, '2');
});

test('ripristina Blob e typed array quando scarica una bozza su un nuovo dispositivo', async () => {
  const remote = makeRemote();
  const firstStore = createLocalDraftStore({ product: 'video' });
  const firstEngine = createDraftSyncEngine({ product: 'video', store: firstStore, remote });
  const file = new Blob([Uint8Array.of(0, 1, 2, 255)], { type: 'video/mp4' });
  await firstStore.save({ documentId: 'draft-media', asset: file, samples: new Uint16Array([10, 500]) }, { title: 'Clip' });
  await firstEngine.enableSync('draft-media');
  await firstEngine.syncDocument('draft-media');

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() });
  const secondStore = createLocalDraftStore({ product: 'video' });
  const secondEngine = createDraftSyncEngine({ product: 'video', store: secondStore, remote });
  assert.equal((await secondEngine.downloadRemote('draft-media')).status, 'downloaded');
  const downloaded = await secondStore.load('draft-media');
  assert.ok(downloaded.asset instanceof Blob);
  assert.deepEqual([...new Uint8Array(await downloaded.asset.arrayBuffer())], [0, 1, 2, 255]);
  assert.ok(downloaded.samples instanceof Uint16Array);
  assert.deepEqual([...downloaded.samples], [10, 500]);
});

test('scarica le modifiche remote solo se la copia locale non è cambiata', async () => {
  const store = createLocalDraftStore({ product: 'fogli' });
  const remote = makeRemote();
  const engine = createDraftSyncEngine({ product: 'fogli', store, remote });
  await store.save({ documentId: 'sheet-one', body: 'Locale' });
  await engine.enableSync('sheet-one');
  await engine.syncDocument('sheet-one');
  const record = await store.getDraftRecord('sheet-one');
  await remote.put({
    product: 'fogli', documentId: 'sheet-one', title: 'Aggiornata online',
    content: await encodeDraftPayload({ documentId: 'sheet-one', body: 'Remoto' }),
    expectedVersion: record.sync.remoteVersion
  });

  const result = await engine.syncDocument('sheet-one');
  assert.equal(result.direction, 'download');
  assert.equal((await store.load('sheet-one')).body, 'Remoto');
  assert.equal((await store.getDraftRecord('sheet-one')).sync.status, 'synced');
});

test('se entrambi i lati cambiano, registra il conflitto senza sovrascrivere', async () => {
  const store = createLocalDraftStore({ product: 'documenti' });
  const remote = makeRemote();
  const engine = createDraftSyncEngine({ product: 'documenti', store, remote });
  await store.save({ documentId: 'draft-conflict', body: 'Base' });
  await engine.enableSync('draft-conflict');
  await engine.syncDocument('draft-conflict');
  const record = await store.getDraftRecord('draft-conflict');
  await store.save({ documentId: 'draft-conflict', body: 'Modifica locale' });
  await remote.put({
    product: 'documenti', documentId: 'draft-conflict', title: 'Senza titolo',
    content: await encodeDraftPayload({ documentId: 'draft-conflict', body: 'Modifica remota' }),
    expectedVersion: record.sync.remoteVersion
  });

  const conflict = await engine.syncDocument('draft-conflict');
  assert.equal(conflict.status, 'conflict');
  assert.equal(conflict.reason, 'both-sides-changed');
  assert.equal((await store.load('draft-conflict')).body, 'Modifica locale');
  assert.equal((await engine.resolveConflict('draft-conflict', 'keep-remote')).status, 'synced');
  assert.equal((await store.load('draft-conflict')).body, 'Modifica remota');
});

test('permette di mantenere la copia locale con un aggiornamento remoto condizionale', async () => {
  const store = createLocalDraftStore({ product: 'presentazioni' });
  const remote = makeRemote();
  const engine = createDraftSyncEngine({ product: 'presentazioni', store, remote });
  await store.save({ documentId: 'slide-one', text: 'Base' });
  await engine.enableSync('slide-one');
  await engine.syncDocument('slide-one');
  const record = await store.getDraftRecord('slide-one');
  await store.save({ documentId: 'slide-one', text: 'Scelta locale' });
  await remote.put({
    product: 'presentazioni', documentId: 'slide-one', title: 'Senza titolo',
    content: await encodeDraftPayload({ documentId: 'slide-one', text: 'Scelta remota' }),
    expectedVersion: record.sync.remoteVersion
  });
  assert.equal((await engine.syncDocument('slide-one')).status, 'conflict');

  assert.equal((await engine.resolveConflict('slide-one', 'keep-local')).status, 'synced');
  assert.equal((await remote.get({ product: 'presentazioni', documentId: 'slide-one' })).content.text, 'Scelta locale');
  assert.equal((await store.getDraftRecord('slide-one')).sync.status, 'synced');
});

test('non sovrascrive una bozza remota esistente al primo opt-in', async () => {
  const store = createLocalDraftStore({ product: 'fogli' });
  const remote = makeRemote();
  const engine = createDraftSyncEngine({ product: 'fogli', store, remote });
  await remote.put({ product: 'fogli', documentId: 'same-id', title: 'Remota', content: { documentId: 'same-id', body: 'Remota' }, expectedVersion: null });
  await store.save({ documentId: 'same-id', body: 'Locale' });
  await engine.enableSync('same-id');

  const result = await engine.syncDocument('same-id');
  assert.equal(result.status, 'conflict');
  assert.equal(result.reason, 'remote-exists-on-first-sync');
  assert.equal((await remote.get({ product: 'fogli', documentId: 'same-id' })).content.body, 'Remota');
});

test('l’API HTTP usa bearer token e versioni ETag condizionali', async () => {
  const calls = [];
  const responses = [
    new Response(JSON.stringify({ documentId: 'draft-http', remoteId: 'draft-http', version: '3' }), { status: 200, headers: { etag: '"3"' } }),
    new Response(JSON.stringify({ error: 'version_conflict', current: { version: '4' } }), { status: 409 }),
    new Response(JSON.stringify({ error: 'rate_limit_exceeded' }), { status: 429, headers: { 'retry-after': '4' } })
  ];
  const adapter = createHttpDraftSyncAdapter({
    baseUrl: 'https://sync.example.test/',
    getAccessToken: async () => 'token-test',
    fetchImpl: async (url, options) => { calls.push({ url: String(url), options }); return responses.shift(); }
  });

  await adapter.put({ product: 'fogli', documentId: 'draft-http', title: 'Budget', content: {}, expectedVersion: null });
  assert.equal(calls[0].options.headers.Authorization, 'Bearer token-test');
  assert.equal(calls[0].options.headers['If-None-Match'], '*');
  await assert.rejects(() => adapter.put({ product: 'fogli', documentId: 'draft-http', title: 'Budget', content: {}, expectedVersion: '3' }), (error) => error instanceof DraftSyncConflictError);
  assert.equal(calls[1].options.headers['If-Match'], '"3"');
  await assert.rejects(() => adapter.put({ product: 'fogli', documentId: 'draft-http', title: 'Budget', content: {}, expectedVersion: '4' }), (error) => {
    assert.ok(error instanceof DraftSyncHttpError);
    assert.equal(error.status, 429);
    assert.equal(error.retryAfterMs, 4000);
    return true;
  });
  assert.throws(() => createHttpDraftSyncAdapter({ baseUrl: 'http://sync.example.test', getAccessToken: async () => 'x' }), /HTTPS/);
});

test('mantiene in coda gli errori temporanei e ferma quelli permanenti finché i dati cambiano', async () => {
  const store = createLocalDraftStore({ product: 'documenti' });
  const remote = makeRemote();
  const successfulPut = remote.put.bind(remote);
  const retryClock = makeRetryClock();
  const engine = createDraftSyncEngine({ product: 'documenti', store, remote, retry: { setTimeout: retryClock.setTimeout, clearTimeout: retryClock.clearTimeout } });
  await store.save({ documentId: 'draft-retry', body: 'Contenuto iniziale' });
  await engine.enableSync('draft-retry');

  remote.put = async () => { throw new DraftSyncHttpError(429, 'rate_limit_exceeded', null, 2500); };
  const retryable = await engine.syncDocument('draft-retry');
  assert.equal(retryable.status, 'pending');
  assert.equal(retryable.retryable, true);
  assert.equal(retryable.retryAfterMs, 2500);
  assert.equal((await store.getDraftRecord('draft-retry')).sync.status, 'pending');
  assert.deepEqual(retryClock.delays, [2500]);

  remote.put = async () => { throw new DraftSyncHttpError(413, 'payload_too_large'); };
  const permanent = await engine.syncDocument('draft-retry');
  assert.equal(permanent.status, 'error');
  assert.equal(permanent.retryable, false);
  assert.equal((await engine.syncDocument('draft-retry')).status, 'error');

  remote.put = successfulPut;
  await store.save({ documentId: 'draft-retry', body: 'Contenuto ridotto' });
  assert.equal((await store.getDraftRecord('draft-retry')).sync.status, 'pending');
  assert.equal((await engine.syncDocument('draft-retry')).status, 'synced');
  assert.deepEqual(retryClock.delays, []);
  engine.stopRetryScheduler();
});

test('riprende le bozze pendenti all’avvio e riprova dopo Retry-After', async () => {
  const store = createLocalDraftStore({ product: 'fogli' });
  const remote = makeRemote();
  const retryClock = makeRetryClock();
  const engine = createDraftSyncEngine({
    product: 'fogli', store, remote,
    retry: { setTimeout: retryClock.setTimeout, clearTimeout: retryClock.clearTimeout, initialDelayMs: 1000 }
  });
  await store.save({ documentId: 'draft-resume', cells: [['Totale', 10]] });
  await engine.enableSync('draft-resume');

  remote.get = async () => { throw new DraftSyncHttpError(429, 'rate_limit_exceeded', null, 3000); };
  const first = await engine.syncDocument('draft-resume');
  assert.equal(first.status, 'pending');
  assert.deepEqual(retryClock.delays, [3000]);

  remote.get = async () => null;
  await retryClock.runNext();
  assert.equal((await store.getDraftRecord('draft-resume')).sync.status, 'synced');
  assert.deepEqual(retryClock.delays, []);
  engine.stopRetryScheduler();
});

test('riprende al riavvio le bozze locali rimaste in coda senza un timer persistente', async () => {
  const store = createLocalDraftStore({ product: 'documenti' });
  const remote = makeRemote();
  const retryClock = makeRetryClock();
  await store.save({ documentId: 'draft-startup', body: 'Da sincronizzare' });
  await store.updateSyncState('draft-startup', { status: 'pending', lastError: 'Dispositivo offline.' });
  const engine = createDraftSyncEngine({
    product: 'documenti', store, remote,
    retry: { setTimeout: retryClock.setTimeout, clearTimeout: retryClock.clearTimeout }
  });

  assert.equal(await engine.resumePendingRetries(), 1);
  assert.deepEqual(retryClock.delays, [250]);
  await retryClock.runNext();
  assert.equal((await store.getDraftRecord('draft-startup')).sync.status, 'synced');
  engine.stopRetryScheduler();
});

test('sincronizza via HTTP reale con il server self-hosted e scarica su un altro archivio locale', async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'studio-sync-e2e-'));
  const server = createSyncServer({
    tokens: { 'integration-secret-token-1234567890123456': 'integration-account' },
    dataDir
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const remote = createHttpDraftSyncAdapter({
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    getAccessToken: async () => 'integration-secret-token-1234567890123456'
  });
  const firstStore = createLocalDraftStore({ product: 'fogli' });
  const firstEngine = createDraftSyncEngine({ product: 'fogli', store: firstStore, remote });
  await firstStore.save({ documentId: 'cross-device', cells: [['Totale', 125]] }, { title: 'Bilancio' });
  await firstEngine.enableSync('cross-device');
  assert.equal((await firstEngine.syncDocument('cross-device')).status, 'synced');
  assert.equal((await remote.list({ product: 'fogli' })).length, 1);

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() });
  const secondStore = createLocalDraftStore({ product: 'fogli' });
  const secondEngine = createDraftSyncEngine({ product: 'fogli', store: secondStore, remote });
  assert.equal((await secondEngine.downloadRemote('cross-device')).status, 'downloaded');
  assert.deepEqual((await secondStore.load('cross-device')).cells, [['Totale', 125]]);
});

test('serializza Blob, file, date, buffer e oggetti riservati senza perderne i tipi', async () => {
  const file = typeof File === 'undefined' ? new Blob(['file']) : new File(['file'], 'clip.mp4', { type: 'video/mp4', lastModified: 123 });
  const source = {
    file,
    date: new Date('2026-12-01T10:00:00.000Z'),
    bytes: new Uint8Array([5, 6, 7]),
    reserved: { __studioSuiteSyncPayload: 'user-value', other: true }
  };
  const restored = await decodeDraftPayload(await encodeDraftPayload(source));
  assert.ok(restored.file instanceof Blob);
  if (typeof File !== 'undefined') assert.equal(restored.file.name, 'clip.mp4');
  assert.equal(restored.date.toISOString(), source.date.toISOString());
  assert.deepEqual([...restored.bytes], [5, 6, 7]);
  assert.deepEqual(restored.reserved, source.reserved);
});
