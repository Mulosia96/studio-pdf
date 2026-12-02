import test from 'node:test';
import assert from 'node:assert/strict';
import { registerOfflineShell } from '../src/offline-shell.js';

const replaceWindow = value => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value });
  return () => previous ? Object.defineProperty(globalThis, 'window', previous) : delete globalThis.window;
};

test('salta la registrazione quando non si trova nel browser', async () => {
  const restore = replaceWindow(undefined);
  try { assert.equal(await registerOfflineShell(), null); }
  finally { restore(); }
});

test('salta la registrazione negli URL file delle app desktop', async () => {
  let called = false;
  const restore = replaceWindow({ location: { protocol: 'file:', href: 'file:///studio/index.html' }, navigator: { serviceWorker: { register: () => { called = true; } } } });
  try {
    assert.equal(await registerOfflineShell(), null);
    assert.equal(called, false);
  } finally { restore(); }
});

test('non registra la cache web nel renderer Electron di sviluppo', async () => {
  let called = false;
  const restore = replaceWindow({ location: { protocol: 'http:', href: 'http://127.0.0.1:5173/' }, navigator: { userAgent: 'Mozilla/5.0 Electron/45.5.0', serviceWorker: { register: () => { called = true; } } } });
  try {
    assert.equal(await registerOfflineShell(), null);
    assert.equal(called, false);
  } finally { restore(); }
});

test('registra il service worker e il suo ambito per il browser web', async () => {
  let calledWith;
  const restore = replaceWindow({ location: { protocol: 'https:', href: 'https://studio.example.com/fogli/index.html' }, navigator: { userAgent: 'Mozilla/5.0 Chrome/140', serviceWorker: { register: async (...args) => { calledWith = args; return { active: true }; } } } });
  try {
    const registration = await registerOfflineShell();
    assert.equal(registration.active, true);
    assert.deepEqual(calledWith, ['https://studio.example.com/fogli/sw.js', { scope: '/fogli/', updateViaCache: 'none' }]);
  } finally { restore(); }
});
