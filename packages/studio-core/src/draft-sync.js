const PAYLOAD_MARKER = '__studioSuiteSyncPayload';
const SYNCABLE_STATES = new Set(['pending', 'synced']);

export class DraftSyncConflictError extends Error {
  constructor(message = 'La bozza remota è cambiata.', currentRecord = null) {
    super(message);
    this.name = 'DraftSyncConflictError';
    this.code = 'DRAFT_SYNC_CONFLICT';
    this.currentRecord = currentRecord;
  }
}

export class DraftSyncHttpError extends Error {
  constructor(status, message, body = null, retryAfterMs = null) {
    super(message || `Il servizio di sincronizzazione ha risposto con HTTP ${status}.`);
    this.name = 'DraftSyncHttpError';
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
}

function toBase64(bytes) {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  }
  if (globalThis.Buffer) return globalThis.Buffer.from(bytes).toString('base64');
  throw new Error('Codifica binaria non disponibile in questo ambiente.');
}

function fromBase64(value) {
  if (typeof atob === 'function') {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
  if (globalThis.Buffer) return new Uint8Array(globalThis.Buffer.from(value, 'base64'));
  throw new Error('Decodifica binaria non disponibile in questo ambiente.');
}

async function encodeValue(value, seen) {
  if (value === undefined) return { [PAYLOAD_MARKER]: 'undefined' };
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) throw new Error('La bozza contiene un riferimento circolare non sincronizzabile.');
  seen.add(value);
  try {
    if (typeof Blob !== 'undefined' && value instanceof Blob) {
      const file = typeof File !== 'undefined' && value instanceof File;
      return {
        [PAYLOAD_MARKER]: 'blob',
        type: value.type || '',
        name: file ? value.name : null,
        lastModified: file ? value.lastModified : null,
        data: toBase64(new Uint8Array(await value.arrayBuffer()))
      };
    }
    if (value instanceof ArrayBuffer) return { [PAYLOAD_MARKER]: 'array-buffer', data: toBase64(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value)) {
      return {
        [PAYLOAD_MARKER]: 'typed-array',
        type: value.constructor.name,
        data: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength))
      };
    }
    if (value instanceof Date) return { [PAYLOAD_MARKER]: 'date', value: value.toISOString() };
    if (value instanceof Map) {
      return { [PAYLOAD_MARKER]: 'map', entries: await Promise.all([...value.entries()].map(async ([key, child]) => [await encodeValue(key, seen), await encodeValue(child, seen)])) };
    }
    if (value instanceof Set) return { [PAYLOAD_MARKER]: 'set', values: await Promise.all([...value].map((child) => encodeValue(child, seen))) };
    if (Array.isArray(value)) return Promise.all(value.map((child) => encodeValue(child, seen)));
    const entries = await Promise.all(Object.entries(value).map(async ([key, child]) => [key, await encodeValue(child, seen)]));
    if (Object.hasOwn(value, PAYLOAD_MARKER)) return { [PAYLOAD_MARKER]: 'object', entries };
    return Object.fromEntries(entries);
  } finally {
    seen.delete(value);
  }
}

export async function encodeDraftPayload(value) {
  return encodeValue(value, new WeakSet());
}

async function decodeValue(value) {
  if (Array.isArray(value)) return Promise.all(value.map(decodeValue));
  if (!value || typeof value !== 'object') return value;
  const marker = value[PAYLOAD_MARKER];
  if (marker === 'undefined') return undefined;
  if (marker === 'date') return new Date(value.value);
  if (marker === 'blob') {
    const bytes = fromBase64(value.data || '');
    if (value.name && typeof File !== 'undefined') return new File([bytes], value.name, { type: value.type || '', lastModified: Number(value.lastModified) || Date.now() });
    return new Blob([bytes], { type: value.type || '' });
  }
  if (marker === 'array-buffer') return fromBase64(value.data || '').buffer;
  if (marker === 'typed-array') {
    const bytes = fromBase64(value.data || '');
    if (value.type === 'DataView') return new DataView(bytes.buffer);
    const Constructor = globalThis[value.type];
    if (typeof Constructor !== 'function' || !Constructor.BYTES_PER_ELEMENT) throw new Error(`Tipo binario non supportato: ${value.type}.`);
    if (bytes.byteLength % Constructor.BYTES_PER_ELEMENT) throw new Error('Dati binari non validi nella bozza sincronizzata.');
    return new Constructor(bytes.buffer);
  }
  if (marker === 'map') return new Map(await Promise.all((value.entries || []).map(async ([key, child]) => [await decodeValue(key), await decodeValue(child)])));
  if (marker === 'set') return new Set(await Promise.all((value.values || []).map(decodeValue)));
  if (marker === 'object') return Object.fromEntries(await Promise.all((value.entries || []).map(async ([key, child]) => [key, await decodeValue(child)])));
  return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, child]) => [key, await decodeValue(child)])));
}

export async function decodeDraftPayload(value) {
  return decodeValue(value);
}

function normalizeVersion(value) {
  return value == null ? null : String(value).replace(/^"|"$/g, '');
}

function responseVersion(response, body) {
  return normalizeVersion(body?.version || response.headers.get('etag'));
}

function parseRetryAfter(value, now = Date.now()) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 24 * 60 * 60 * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.min(Math.max(0, date - now), 24 * 60 * 60 * 1000) : null;
}

export function createHttpDraftSyncAdapter({ baseUrl, getAccessToken, fetchImpl = globalThis.fetch }) {
  if (typeof baseUrl !== 'string' || typeof getAccessToken !== 'function' || typeof fetchImpl !== 'function') {
    throw new Error('URL, fornitore del token e fetch sono necessari per la sincronizzazione remota.');
  }
  const origin = new URL(baseUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && loopback)) {
    throw new Error('Il servizio di sincronizzazione deve usare HTTPS; HTTP è ammesso solo in locale.');
  }
  if (origin.search || origin.hash) throw new Error('La URL del servizio non può contenere query o frammenti.');
  const root = origin.href.replace(/\/+$/, '');

  async function request(path, { method = 'GET', body, expectedVersion, createOnly = false } = {}) {
    const token = await getAccessToken();
    if (typeof token !== 'string' || !token.trim()) throw new DraftSyncHttpError(401, 'Accedi al servizio di sincronizzazione.');
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (createOnly) headers['If-None-Match'] = '*';
    else if (expectedVersion != null) headers['If-Match'] = `"${normalizeVersion(expectedVersion)}"`;
    const response = await fetchImpl(`${root}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    if (response.status === 404) return null;
    if (response.status === 204) return { version: responseVersion(response, null) };
    const result = await response.json().catch(() => null);
    if (response.status === 409 || response.status === 412) {
      throw new DraftSyncConflictError('La versione remota è cambiata durante la sincronizzazione.', result?.current || null);
    }
    if (!response.ok) throw new DraftSyncHttpError(response.status, result?.error || undefined, result, parseRetryAfter(response.headers.get('retry-after')));
    if (!result || typeof result !== 'object') throw new DraftSyncHttpError(response.status, 'Risposta del servizio di sincronizzazione non valida.');
    return { ...result, version: responseVersion(response, result) };
  }

  return {
    async get({ product, documentId }) {
      return request(`/v1/drafts/${encodeURIComponent(product)}/${encodeURIComponent(documentId)}`);
    },
    async list({ product }) {
      const result = await request(`/v1/drafts?product=${encodeURIComponent(product)}`);
      if (!result) return [];
      if (!Array.isArray(result.items)) throw new DraftSyncHttpError(200, 'Elenco remoto delle bozze non valido.', result);
      return result.items;
    },
    async put({ product, documentId, title, content, expectedVersion }) {
      const result = await request(`/v1/drafts/${encodeURIComponent(product)}/${encodeURIComponent(documentId)}`, {
        method: 'PUT',
        body: { title, content },
        expectedVersion,
        createOnly: expectedVersion == null
      });
      if (!result?.version) throw new DraftSyncHttpError(200, 'Il servizio non ha restituito una versione remota.');
      return result;
    },
    async delete({ product, documentId, expectedVersion }) {
      if (expectedVersion == null || !normalizeVersion(expectedVersion)) {
        throw new Error('La cancellazione remota richiede una versione del contenuto. Aggiorna l’elenco online e riprova.');
      }
      const result = await request(`/v1/drafts/${encodeURIComponent(product)}/${encodeURIComponent(documentId)}`, {
        method: 'DELETE',
        expectedVersion
      });
      return result === null
        ? { deleted: false, alreadyMissing: true }
        : { deleted: true, alreadyMissing: false };
    }
  };
}

export function createDraftSyncEngine({
  product,
  store,
  remote,
  now = () => new Date().toISOString(),
  retry = {}
}) {
  if (!product || !store?.getDraftRecord || !store?.updateSyncState || !store?.save || !store?.listRecent) {
    throw new Error('Prodotto e archivio locale con supporto sync sono necessari.');
  }
  if (!remote?.get || !remote?.list || !remote?.put) throw new Error('Il servizio remoto deve supportare get, list e put.');
  const queues = new Map();
  const retryTimers = new Map();
  const retryAttempts = new Map();
  const scheduleTimeout = retry.setTimeout || globalThis.setTimeout;
  const cancelTimeout = retry.clearTimeout || globalThis.clearTimeout;
  const initialRetryDelayMs = Math.max(250, Number(retry.initialDelayMs) || 1000);
  const maxRetryDelayMs = Math.max(initialRetryDelayMs, Number(retry.maxDelayMs) || 5 * 60 * 1000);

  function clearRetry(documentId, { resetAttempt = false } = {}) {
    const timer = retryTimers.get(documentId);
    if (timer !== undefined) cancelTimeout(timer);
    retryTimers.delete(documentId);
    if (resetAttempt) retryAttempts.delete(documentId);
  }

  function scheduleRetry(documentId, retryAfterMs = null) {
    clearRetry(documentId);
    const attempt = (retryAttempts.get(documentId) || 0) + 1;
    retryAttempts.set(documentId, attempt);
    const backoffMs = Math.min(maxRetryDelayMs, initialRetryDelayMs * (2 ** Math.min(attempt - 1, 16)));
    const serverDelayMs = Number(retryAfterMs);
    // A small floor prevents a Retry-After: 0 response from creating a tight retry loop.
    const delayMs = Number.isFinite(serverDelayMs) && serverDelayMs >= 0
      ? Math.min(24 * 60 * 60 * 1000, Math.max(250, serverDelayMs))
      : backoffMs;
    const timer = scheduleTimeout(() => {
      retryTimers.delete(documentId);
      return serialize(documentId, () => syncNow(documentId))
        .then((result) => observeSyncResult(documentId, result))
        .catch(() => {
          // Local persistence failures must not become unhandled timer rejections.
          retryAttempts.delete(documentId);
        });
    }, delayMs);
    timer?.unref?.();
    retryTimers.set(documentId, timer);
    return delayMs;
  }

  function observeSyncResult(documentId, result) {
    if (result?.status === 'pending' && result.retryable) scheduleRetry(documentId, result.retryAfterMs);
    else clearRetry(documentId, { resetAttempt: true });
    return result;
  }

  function serialize(documentId, task) {
    const previous = queues.get(documentId) || Promise.resolve();
    const current = previous.catch(() => {}).then(task);
    const tail = current.then(() => undefined, () => undefined).finally(() => {
      if (queues.get(documentId) === tail) queues.delete(documentId);
    });
    queues.set(documentId, tail);
    return current;
  }

  async function markConflict(local, reason, remoteRecord = null) {
    const detectedAt = now();
    const conflict = { reason, remoteVersion: normalizeVersion(remoteRecord?.version), detectedAt };
    await store.updateSyncState(local.documentId, {
      status: 'conflict',
      remoteId: remoteRecord?.remoteId || remoteRecord?.documentId || local.sync?.remoteId || local.documentId,
      remoteVersion: conflict.remoteVersion || local.sync?.remoteVersion || null,
      conflict,
      lastError: null
    });
    return { status: 'conflict', documentId: local.documentId, ...conflict };
  }

  async function markSynced(documentId, localRevision, remoteRecord) {
    const version = normalizeVersion(remoteRecord?.version);
    if (!version) throw new Error('Il servizio remoto non ha restituito la versione della bozza.');
    return store.updateSyncState(documentId, {
      status: 'synced',
      remoteId: remoteRecord.remoteId || remoteRecord.documentId || documentId,
      remoteVersion: version,
      syncedLocalRevision: Number(localRevision),
      lastSyncedAt: now(),
      lastError: null,
      conflict: null
    });
  }

  async function pushLocal(local, expectedVersion) {
    try {
      const result = await remote.put({
        product,
        documentId: local.documentId,
        title: local.title,
        content: await encodeDraftPayload(local.content),
        expectedVersion
      });
      await markSynced(local.documentId, local.revision, result);
      return { status: 'synced', direction: 'upload', documentId: local.documentId, version: normalizeVersion(result.version) };
    } catch (error) {
      if (error instanceof DraftSyncConflictError || error?.code === 'DRAFT_SYNC_CONFLICT') {
        const latest = error.currentRecord || await remote.get({ product, documentId: local.documentId });
        return markConflict(local, 'remote-changed-during-upload', latest);
      }
      throw error;
    }
  }

  async function pullRemote(local, remoteRecord) {
    const content = await decodeDraftPayload(remoteRecord.content);
    if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('Il contenuto remoto della bozza non è valido.');
    content.documentId = local.documentId;
    const saved = await store.save(content, { title: remoteRecord.title || local.title });
    await markSynced(local.documentId, saved.revision, remoteRecord);
    return { status: 'synced', direction: 'download', documentId: local.documentId, version: normalizeVersion(remoteRecord.version) };
  }

  async function syncNow(documentId) {
    let local = await store.getDraftRecord(documentId);
    if (!local) return { status: 'missing-local', documentId };
    const status = local.sync?.status || 'local-only';
    if (status === 'local-only') return { status: 'local-only', documentId };
    if (status === 'conflict') return { status: 'conflict', documentId, ...local.sync.conflict };
    if (status === 'error') return { status: 'error', documentId, error: local.sync.lastError || 'La sincronizzazione richiede un intervento.' };
    if (!SYNCABLE_STATES.has(status)) return { status: 'local-only', documentId };

    try {
      const remoteRecord = await remote.get({ product, documentId });
      const baseVersion = normalizeVersion(local.sync?.remoteVersion);
      const localRevision = Number(local.revision) || 0;
      const syncedLocalRevision = Number(local.sync?.syncedLocalRevision);
      const localChanged = baseVersion === null || !Number.isFinite(syncedLocalRevision) || localRevision !== syncedLocalRevision;

      if (!remoteRecord) {
        if (baseVersion !== null) return markConflict(local, 'remote-deleted');
        return await pushLocal(local, null);
      }
      const remoteVersion = normalizeVersion(remoteRecord.version);
      if (!remoteVersion) throw new Error('Il servizio remoto non ha restituito la versione della bozza.');
      if (baseVersion === null) return markConflict(local, 'remote-exists-on-first-sync', remoteRecord);

      const remoteChanged = remoteVersion !== baseVersion;
      if (remoteChanged && localChanged) return markConflict(local, 'both-sides-changed', remoteRecord);
      if (remoteChanged) return await pullRemote(local, remoteRecord);
      if (!localChanged) {
        if (status !== 'synced') await markSynced(documentId, localRevision, remoteRecord);
        return { status: 'synced', direction: 'none', documentId, version: remoteVersion };
      }
      return await pushLocal(local, remoteVersion);
    } catch (error) {
      if (error instanceof DraftSyncConflictError || error?.code === 'DRAFT_SYNC_CONFLICT') {
        const latest = error.currentRecord || await remote.get({ product, documentId }).catch(() => null);
        return markConflict(local, 'remote-changed-during-sync', latest);
      }
      const message = String(error?.message || 'Errore di rete.').slice(0, 240);
      const code = Number(error?.status);
      const retryable = !Number.isInteger(code) || [408, 425, 429].includes(code) || code >= 500;
      const status = retryable ? 'pending' : 'error';
      await store.updateSyncState(documentId, { status, lastError: message });
      return {
        status,
        documentId,
        error: message,
        retryable,
        ...(Number.isFinite(error?.retryAfterMs) ? { retryAfterMs: error.retryAfterMs } : {})
      };
    }
  }

  async function syncDocument(documentId) {
    if (!documentId) throw new Error('La bozza da sincronizzare è obbligatoria.');
    clearRetry(documentId, { resetAttempt: true });
    return observeSyncResult(documentId, await serialize(documentId, () => syncNow(documentId)));
  }

  async function syncAll() {
    const records = await store.listRecent(10000);
    const eligible = records.filter((record) => SYNCABLE_STATES.has(record.sync?.status));
    const results = [];
    for (const record of eligible) results.push(await syncDocument(record.documentId));
    return results;
  }

  async function resumePendingRetries() {
    const records = await store.listRecent(10000);
    const pending = records.filter((record) => record.sync?.status === 'pending');
    for (const record of pending) scheduleRetry(record.documentId, 0);
    return pending.length;
  }

  function stopRetryScheduler() {
    for (const documentId of retryTimers.keys()) clearRetry(documentId, { resetAttempt: true });
  }

  async function enableSync(documentId) {
    const local = await store.getDraftRecord(documentId);
    if (!local) return { status: 'missing-local', documentId };
    if (local.sync?.status === 'conflict') return { status: 'conflict', documentId, ...local.sync.conflict };
    const updated = await store.updateSyncState(documentId, {
      status: local.sync?.status === 'synced' ? 'synced' : 'pending',
      lastError: null
    });
    return { status: updated?.sync?.status || 'pending', documentId };
  }

  async function listRemote() {
    const items = await remote.list({ product });
    return Array.isArray(items) ? items : [];
  }

  async function downloadRemote(documentId, { overwrite = false } = {}) {
    if (!documentId) throw new Error('La bozza remota da scaricare è obbligatoria.');
    return serialize(documentId, async () => {
      const local = await store.getDraftRecord(documentId);
      if (local && !overwrite) return { status: 'local-exists', documentId };
      const remoteRecord = await remote.get({ product, documentId });
      if (!remoteRecord) return { status: 'missing-remote', documentId };
      const content = await decodeDraftPayload(remoteRecord.content);
      if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('Il contenuto remoto della bozza non è valido.');
      content.documentId = documentId;
      const saved = await store.save(content, { title: remoteRecord.title || local?.title });
      await markSynced(documentId, saved.revision, remoteRecord);
      return { status: 'downloaded', documentId, version: normalizeVersion(remoteRecord.version) };
    });
  }

  async function resolveConflict(documentId, choice) {
    if (!['keep-local', 'keep-remote'].includes(choice)) throw new Error('Scegli se mantenere la bozza locale o quella remota.');
    return serialize(documentId, async () => {
      const local = await store.getDraftRecord(documentId);
      if (!local) return { status: 'missing-local', documentId };
      if (local.sync?.status !== 'conflict') return syncNow(documentId);
      const remoteRecord = await remote.get({ product, documentId });
      if (choice === 'keep-remote') {
        if (!remoteRecord) return { status: 'missing-remote', documentId };
        return pullRemote(local, remoteRecord);
      }
      return pushLocal(local, normalizeVersion(remoteRecord?.version));
    });
  }

  async function deleteRemote(documentId, expectedVersion) {
    if (!documentId) throw new Error('La bozza remota da cancellare è obbligatoria.');
    const version = normalizeVersion(expectedVersion);
    if (!version) throw new Error('La cancellazione remota richiede una versione del contenuto. Aggiorna l’elenco online e riprova.');
    if (typeof remote.delete !== 'function') throw new Error('Il servizio remoto non supporta la cancellazione condizionale.');
    clearRetry(documentId, { resetAttempt: true });
    return serialize(documentId, async () => {
      const local = await store.getDraftRecord(documentId);
      try {
        const result = await remote.delete({ product, documentId, expectedVersion: version });
        if (local) {
          await store.updateSyncState(documentId, {
            status: 'local-only',
            remoteId: null,
            remoteVersion: null,
            lastSyncedAt: null,
            syncedLocalRevision: null,
            lastError: null,
            conflict: null
          });
        }
        clearRetry(documentId, { resetAttempt: true });
        return {
          status: result?.alreadyMissing ? 'already-missing' : 'deleted',
          documentId,
          localPreserved: Boolean(local)
        };
      } catch (error) {
        if (error instanceof DraftSyncConflictError || error?.code === 'DRAFT_SYNC_CONFLICT') {
          const latest = error.currentRecord || await remote.get({ product, documentId }).catch(() => null);
          if (local) return markConflict(local, 'remote-changed-during-delete', latest);
          return {
            status: 'conflict',
            documentId,
            reason: 'remote-changed-during-delete',
            remoteVersion: normalizeVersion(latest?.version),
            detectedAt: now()
          };
        }
        throw error;
      }
    });
  }

  return { enableSync, syncDocument, syncAll, resumePendingRetries, stopRetryScheduler, listRemote, downloadRemote, resolveConflict, deleteRemote };
}
