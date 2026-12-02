const APP_CACHE_ID = new URL(self.registration.scope).pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root';
const CACHE_NAME = `studio-offline-shell-${APP_CACHE_ID}-v1`;
const OLD_CACHE_PREFIX = `studio-offline-shell-${APP_CACHE_ID}-`;
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon.svg'];
const STATIC_DESTINATIONS = new Set(['script', 'style', 'font', 'image', 'worker', 'manifest']);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(SHELL.map(path => cache.add(path).catch(() => null)));
    const index = await cache.match(new URL('./index.html', self.registration.scope));
    const html = await index?.text();
    if (html) {
      const references = [...html.matchAll(/\b(?:src|href)=["']([^"'#]+)["']/gi)].map(match => match[1]);
      const assets = references.map(value => new URL(value, self.registration.scope))
        .filter(url => url.origin === self.location.origin && /\.(?:m?js|css|wasm|svg|png|jpe?g|woff2?)(?:\?|$)/i.test(url.pathname + url.search));
      await Promise.all(assets.map(url => cache.add(url.href).catch(() => null)));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(OLD_CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const isNavigation = request.mode === 'navigate';
  const isStaticAsset = STATIC_DESTINATIONS.has(request.destination) || /\.wasm(?:\?|$)/i.test(url.pathname + url.search);
  if (!isNavigation && !isStaticAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') await cache.put(request, response.clone());
      return response;
    } catch {
      const cached = await cache.match(request) || await caches.match(request);
      if (cached) return cached;
      if (isNavigation) {
        const index = await cache.match(new URL('./index.html', self.registration.scope));
        if (index) return index;
      }
      return new Response('Questa risorsa non è disponibile offline.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
