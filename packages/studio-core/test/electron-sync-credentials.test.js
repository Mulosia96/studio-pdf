import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createSecureSyncCredentialStore, normalizeSyncServiceUrl, registerSecureSyncCredentialHandlers } from '../src/electron-sync-credentials.js';

function makeSafeStorage(options = {}) {
  return {
    async isAsyncEncryptionAvailable() { return options.available !== false; },
    getSelectedStorageBackend() { return options.backend || 'gnome_libsecret'; },
    async encryptStringAsync(value) { return Buffer.from(`sealed:${value}`, 'utf8'); },
    async decryptStringAsync(value) {
      const decoded = Buffer.from(value).toString('utf8');
      assert.match(decoded, /^sealed:/);
      return { result: decoded.slice('sealed:'.length), shouldReEncrypt: false, isTemporarilyUnavailable: false };
    }
  };
}

async function makeStore(t, options = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'studio-credentials-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const store = createSecureSyncCredentialStore({
    app: { getPath: () => directory },
    safeStorage: makeSafeStorage(options),
    product: 'documenti',
    platform: options.platform || 'win32'
  });
  return { directory, store };
}

test('salva il token solo cifrato, lo lega al servizio e consente di dimenticarlo', async (t) => {
  const { directory, store } = await makeStore(t);
  assert.deepEqual(await store.status(), { available: true, reason: '' });
  await store.save('https://sync.example.test/', 'token-segreto-di-prova');

  const file = await readFile(path.join(directory, 'studio-sync-credential-documenti.json'), 'utf8');
  assert.equal(file.includes('token-segreto-di-prova'), false);
  assert.equal(JSON.parse(file).baseUrl, 'https://sync.example.test');
  assert.deepEqual((await store.load()).credential, { baseUrl: 'https://sync.example.test', token: 'token-segreto-di-prova' });
  await store.clear();
  assert.deepEqual((await store.load()).credential, null);
});

test('non salva il token quando Linux usa il backend basic_text o il portachiavi non è disponibile', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'studio-credentials-linux-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const app = { getPath: () => directory };
  const linuxStore = createSecureSyncCredentialStore({ app, safeStorage: makeSafeStorage({ backend: 'basic_text' }), product: 'documenti', platform: 'linux' });
  assert.equal((await linuxStore.status()).available, false);
  await assert.rejects(() => linuxStore.save('https://sync.example.test', 'token-segreto'), /portachiavi Linux protetto/);
  assert.deepEqual((await linuxStore.load()).credential, null);

  const unavailable = createSecureSyncCredentialStore({ app, safeStorage: makeSafeStorage({ available: false }), product: 'fogli', platform: 'win32' });
  await assert.rejects(() => unavailable.save('https://sync.example.test', 'token-segreto'), /non è disponibile/);
});

test('valida gli URL di sync prima di associare una credenziale', () => {
  assert.equal(normalizeSyncServiceUrl('https://sync.example.test/path/'), 'https://sync.example.test/path');
  assert.equal(normalizeSyncServiceUrl('http://127.0.0.1:8787/'), 'http://127.0.0.1:8787');
  assert.throws(() => normalizeSyncServiceUrl('http://sync.example.test'), /HTTPS/);
  assert.throws(() => normalizeSyncServiceUrl('https://user:pass@sync.example.test'), /credenziali/);
  assert.throws(() => normalizeSyncServiceUrl('https://sync.example.test/?token=secret'), /query/);
});

test('limita l’IPC delle credenziali alla finestra principale dell’app', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'studio-credentials-ipc-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const frame = {};
  const handlers = new Map();
  const ipcMain = { handle: (name, callback) => handlers.set(name, callback), removeHandler: (name) => handlers.delete(name) };
  const BrowserWindow = { getAllWindows: () => [{ webContents: { mainFrame: frame } }] };
  const dispose = registerSecureSyncCredentialHandlers({
    app: { getPath: () => directory }, safeStorage: makeSafeStorage(), ipcMain, BrowserWindow, product: 'pdf'
  });
  const get = handlers.get('studio-sync-credential:pdf:get');
  assert.deepEqual((await get({ senderFrame: frame })).credential, null);
  await assert.rejects(() => get({ senderFrame: {} }), /non autorizzata/);
  dispose();
  assert.equal(handlers.size, 0);
});
