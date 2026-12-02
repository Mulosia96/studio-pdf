import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const workerSource = await readFile(new URL('../src/offline-service-worker.js', import.meta.url), 'utf8');

function createWorkerHarness() {
  const scope = 'https://studio.example.test/fogli/';
  const listeners = new Map();
  const cacheData = new Map();
  let online = true;
  let skipWaitingCalled = false;
  let clientsClaimed = false;

  const normalizedKey = request => new URL(typeof request === 'string' || request instanceof URL ? request : request.url, scope).href;
  const responseFor = async request => {
    if (!online) throw new TypeError('Network is offline');
    const url = new URL(typeof request === 'string' ? request : request.url, scope);
    if (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
      return new Response('<link rel="stylesheet" href="./assets/app.css"><script type="module" src="./assets/app.js"></script>', { headers: { 'Content-Type': 'text/html' } });
    }
    if (url.pathname.endsWith('/assets/app.css')) return new Response('body { color: green; }', { headers: { 'Content-Type': 'text/css' } });
    if (url.pathname.endsWith('/assets/app.js')) return new Response('window.studioOfflineReady = true;', { headers: { 'Content-Type': 'text/javascript' } });
    if (url.pathname.endsWith('/manifest.webmanifest')) return new Response('{"name":"Studio"}', { headers: { 'Content-Type': 'application/manifest+json' } });
    if (url.pathname.endsWith('/icon.svg')) return new Response('<svg></svg>', { headers: { 'Content-Type': 'image/svg+xml' } });
    return new Response('Not found', { status: 404 });
  };

  const caches = {
    async open(name) {
      if (!cacheData.has(name)) cacheData.set(name, new Map());
      const entries = cacheData.get(name);
      return {
        async add(request) {
          const response = await responseFor(request);
          if (!response.ok) throw new Error('HTTP response non valido');
          entries.set(normalizedKey(request), response.clone());
        },
        async put(request, response) { entries.set(normalizedKey(request), response.clone()); },
        async match(request) { return entries.get(normalizedKey(request))?.clone(); }
      };
    },
    async keys() { return [...cacheData.keys()]; },
    async delete(name) { return cacheData.delete(name); },
    async match(request) {
      const key = normalizedKey(request);
      for (const entries of cacheData.values()) if (entries.has(key)) return entries.get(key).clone();
      return undefined;
    }
  };

  const self = {
    location: new URL(scope),
    registration: { scope },
    clients: { claim: async () => { clientsClaimed = true; } },
    addEventListener(type, handler) { listeners.set(type, handler); },
    skipWaiting: async () => { skipWaitingCalled = true; }
  };
  runInNewContext(workerSource, { self, caches, fetch: responseFor, URL, Set, Promise, Response });
  return {
    listeners, caches,
    setOnline(value) { online = value; },
    get skipWaitingCalled() { return skipWaitingCalled; },
    get clientsClaimed() { return clientsClaimed; }
  };
}

test('pre-cache, aggiorna e serve app e risorse statiche quando la rete manca', async () => {
  const worker = createWorkerHarness();
  await worker.caches.open('studio-offline-shell-fogli-v0');
  await worker.caches.open('studio-offline-shell-documenti-v1');
  await worker.caches.open('studio-spazio-shell-v1');

  let installPromise;
  worker.listeners.get('install')({ waitUntil(promise) { installPromise = promise; } });
  await installPromise;
  assert.equal(worker.skipWaitingCalled, true);

  const shellCache = await worker.caches.open('studio-offline-shell-fogli-v1');
  assert.ok(await shellCache.match('https://studio.example.test/fogli/index.html'));
  assert.ok(await shellCache.match('https://studio.example.test/fogli/assets/app.js'));
  assert.ok(await shellCache.match('https://studio.example.test/fogli/assets/app.css'));

  let activatePromise;
  worker.listeners.get('activate')({ waitUntil(promise) { activatePromise = promise; } });
  await activatePromise;
  assert.equal(worker.clientsClaimed, true);
  assert.deepEqual(await worker.caches.keys(), ['studio-offline-shell-documenti-v1', 'studio-spazio-shell-v1', 'studio-offline-shell-fogli-v1']);

  const scriptRequest = { method: 'GET', url: 'https://studio.example.test/fogli/assets/app.js', mode: 'cors', destination: 'script' };
  let responsePromise;
  worker.setOnline(false);
  worker.listeners.get('fetch')({ request: scriptRequest, respondWith(promise) { responsePromise = promise; } });
  assert.equal(await (await responsePromise).text(), 'window.studioOfflineReady = true;');

  const navigationRequest = { method: 'GET', url: 'https://studio.example.test/fogli/', mode: 'navigate', destination: 'document' };
  worker.listeners.get('fetch')({ request: navigationRequest, respondWith(promise) { responsePromise = promise; } });
  const offlinePage = await responsePromise;
  assert.equal(offlinePage.status, 200);
  assert.match(await offlinePage.text(), /Studio|stylesheet|app\.js/i);
});
