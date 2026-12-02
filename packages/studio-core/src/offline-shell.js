export async function registerOfflineShell() {
  const browser = globalThis.window;
  const serviceWorker = browser?.navigator?.serviceWorker;
  const location = browser?.location;
  if (!serviceWorker || !location || !['https:', 'http:'].includes(location.protocol)) return null;
  if (/Electron\//i.test(browser.navigator.userAgent || '')) return null;

  try {
    const script = new URL('./sw.js', location.href);
    const scope = new URL('./', location.href);
    return await serviceWorker.register(script.href, { scope: scope.pathname, updateViaCache: 'none' });
  } catch {
    return null;
  }
}
