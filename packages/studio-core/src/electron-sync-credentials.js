import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const SCHEMA_VERSION = 1;

export function normalizeSyncServiceUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Indirizzo del servizio non valido.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Inserisci un indirizzo valido per il servizio di sincronizzazione.'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('Il servizio di sincronizzazione deve usare HTTPS; HTTP è ammesso solo in locale.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error('L’indirizzo del servizio non può contenere credenziali, query o frammenti.');
  }
  return url.href.replace(/\/+$/, '');
}

function safeProductId(value) {
  if (typeof value !== 'string' || !/^[a-z0-9-]{2,40}$/.test(value)) throw new Error('Prodotto non valido per la credenziale di sincronizzazione.');
  return value;
}

export function createSecureSyncCredentialStore({ app, safeStorage, product, fs = { mkdir, readFile, rename, unlink, writeFile }, platform = process.platform }) {
  if (!app?.getPath || !safeStorage || typeof safeStorage.isAsyncEncryptionAvailable !== 'function') {
    throw new Error('Archivio credenziali protetto non disponibile in questa app desktop.');
  }
  const productId = safeProductId(product);
  let queue = Promise.resolve();

  function serialize(task) {
    const operation = queue.catch(() => {}).then(task);
    queue = operation.catch(() => {});
    return operation;
  }

  function filePath() {
    return path.join(app.getPath('userData'), `studio-sync-credential-${productId}.json`);
  }

  async function getAvailability() {
    let available = false;
    try { available = await safeStorage.isAsyncEncryptionAvailable(); } catch { /* Il provider OS può essere temporaneamente indisponibile. */ }
    if (!available) return { available: false, reason: 'Il portachiavi del sistema operativo non è disponibile.' };
    if (platform === 'linux') {
      let backend = 'unknown';
      try { backend = safeStorage.getSelectedStorageBackend?.() || 'unknown'; } catch { /* Ambiente Linux senza backend rilevabile. */ }
      if (backend === 'basic_text' || backend === 'unknown') {
        return { available: false, reason: 'Per ricordare il token serve un portachiavi Linux protetto (GNOME Keyring o KWallet). In questa sessione il token resterà solo in memoria.' };
      }
    }
    return { available: true, reason: '' };
  }

  async function writeEncryptedRecord(record) {
    const target = filePath();
    const folder = path.dirname(target);
    const temporary = `${target}.${randomUUID()}.tmp`;
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    await fs.writeFile(temporary, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
    try {
      await fs.rename(temporary, target);
    } catch (error) {
      try { await fs.unlink(temporary); } catch { /* La pulizia non deve nascondere l’errore originale. */ }
      throw error;
    }
    try { await fs.chmod?.(target, 0o600); } catch { /* Windows applica i permessi tramite ACL del profilo utente. */ }
  }

  async function readEncryptedRecord() {
    try {
      const raw = await fs.readFile(filePath(), 'utf8');
      const record = JSON.parse(raw);
      if (record?.schemaVersion !== SCHEMA_VERSION || record?.product !== productId || typeof record?.baseUrl !== 'string' || typeof record?.token !== 'string') {
        throw new Error('Il file della credenziale protetta non è valido. Eliminalo e collega nuovamente il servizio.');
      }
      const baseUrl = normalizeSyncServiceUrl(record.baseUrl);
      const encrypted = Buffer.from(record.token, 'base64');
      if (encrypted.length === 0 || encrypted.toString('base64') !== record.token) throw new Error('La credenziale protetta non è valida. Eliminala e collega nuovamente il servizio.');
      return { baseUrl, encrypted };
    } catch (error) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }
  }

  return {
    async status() {
      return getAvailability();
    },
    async load() {
      return serialize(async () => {
        const availability = await getAvailability();
        if (!availability.available) return { ...availability, credential: null };
        const record = await readEncryptedRecord();
        if (!record) return { ...availability, credential: null };
        const decrypted = await safeStorage.decryptStringAsync(record.encrypted);
        if (decrypted?.isTemporarilyUnavailable) {
          return { available: true, temporarilyUnavailable: true, reason: 'Il portachiavi del sistema è momentaneamente bloccato.', credential: null };
        }
        const token = decrypted?.result;
        if (typeof token !== 'string' || !token.trim()) throw new Error('Il token protetto non può essere letto. Eliminalo e collega nuovamente il servizio.');
        if (decrypted.shouldReEncrypt) {
          const rotated = await safeStorage.encryptStringAsync(token);
          await writeEncryptedRecord({ schemaVersion: SCHEMA_VERSION, product: productId, baseUrl: record.baseUrl, token: Buffer.from(rotated).toString('base64') });
        }
        return { ...availability, credential: { baseUrl: record.baseUrl, token } };
      });
    },
    async save(baseUrlValue, tokenValue) {
      return serialize(async () => {
        const availability = await getAvailability();
        if (!availability.available) throw new Error(availability.reason || 'Il portachiavi del sistema non è disponibile.');
        const baseUrl = normalizeSyncServiceUrl(baseUrlValue);
        if (typeof tokenValue !== 'string' || !tokenValue.trim() || tokenValue.length > 4096) throw new Error('Il token di sincronizzazione non è valido.');
        const encrypted = await safeStorage.encryptStringAsync(tokenValue);
        if (!(encrypted instanceof Uint8Array) || encrypted.byteLength === 0) throw new Error('Il token non è stato cifrato dal sistema operativo.');
        await writeEncryptedRecord({ schemaVersion: SCHEMA_VERSION, product: productId, baseUrl, token: Buffer.from(encrypted).toString('base64') });
        return { saved: true };
      });
    },
    async clear() {
      return serialize(async () => {
        try { await fs.unlink(filePath()); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
        return { cleared: true };
      });
    }
  };
}

export function registerSecureSyncCredentialHandlers({ app, safeStorage, ipcMain, BrowserWindow, product }) {
  if (!ipcMain?.handle || !BrowserWindow?.getAllWindows) throw new Error('IPC non disponibile per l’archivio credenziali.');
  const store = createSecureSyncCredentialStore({ app, safeStorage, product });
  const prefix = `studio-sync-credential:${safeProductId(product)}`;
  const handlers = new Map([
    [`${prefix}:status`, (_event) => store.status()],
    [`${prefix}:get`, (_event) => store.load()],
    [`${prefix}:save`, (_event, baseUrl, token) => store.save(baseUrl, token)],
    [`${prefix}:clear`, (_event) => store.clear()]
  ]);
  for (const [channel, handler] of handlers) {
    ipcMain.handle(channel, async (event, ...args) => {
      const trusted = BrowserWindow.getAllWindows().some((window) => window.webContents?.mainFrame === event.senderFrame);
      if (!trusted) throw new Error('Richiesta non autorizzata.');
      return handler(event, ...args);
    });
  }
  return () => { for (const channel of handlers.keys()) ipcMain.removeHandler?.(channel); };
}
