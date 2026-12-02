import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_LIST_ITEMS = 200;
const DRAFT_PERMISSIONS = Object.freeze(['drafts:read', 'drafts:write', 'drafts:delete']);
const DEFAULT_PERMISSIONS = Object.freeze([...DRAFT_PERMISSIONS]);

class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

function normalizeTokens(tokens) {
  const entries = tokens instanceof Map ? [...tokens.entries()] : Object.entries(tokens || {});
  const result = new Map();
  for (const [token, configured] of entries) {
    if (typeof token !== 'string' || token.length < 32) {
      throw new Error('Ogni token deve avere almeno 32 caratteri e un account ID non vuoto.');
    }
    const principal = typeof configured === 'string' ? { accountId: configured } : configured;
    if (!principal || typeof principal !== 'object' || typeof principal.accountId !== 'string' || !principal.accountId.trim()) {
      throw new Error('Ogni token deve avere almeno 32 caratteri e un account ID non vuoto.');
    }
    const permissions = principal.permissions ?? principal.scopes ?? DEFAULT_PERMISSIONS;
    if (!Array.isArray(permissions) || permissions.some((permission) => !DRAFT_PERMISSIONS.includes(permission))) {
      throw new Error('I permessi del token non sono validi.');
    }
    const products = principal.products == null ? null : principal.products;
    if (products !== null && (!Array.isArray(products) || !products.length || products.some((product) => !validIdentifier(product)))) {
      throw new Error('I prodotti autorizzati del token non sono validi.');
    }
    const expiresAtMs = principal.expiresAt == null ? null : Date.parse(principal.expiresAt);
    if (principal.expiresAt != null && !Number.isFinite(expiresAtMs)) throw new Error('La scadenza del token non è valida.');
    const expiresAt = expiresAtMs == null ? null : new Date(expiresAtMs).toISOString();
    const tokenHash = hashed(token);
    result.set(tokenHash, {
      id: principal.id || `configured-${tokenHash.slice(0, 20)}`,
      tokenHash,
      accountId: principal.accountId.trim(),
      permissions: [...new Set(permissions)],
      products: products ? [...new Set(products)] : null,
      expiresAt,
      revokedAt: principal.revokedAt || null,
      createdAt: principal.createdAt || null
    });
  }
  if (!result.size) throw new Error('Configura almeno un token in STUDIO_SYNC_TOKENS.');
  return result;
}

function validIdentifier(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value) && value !== '.' && value !== '..';
}

function hashed(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function etag(version) {
  return `"${version}"`;
}

async function readJsonBody(request, maxBodyBytes) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) throw new HttpError(413, 'payload_too_large', 'La bozza supera il limite del servizio.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new HttpError(400, 'invalid_json', 'Il corpo della richiesta non è JSON valido.'); }
}

function responseJson(response, status, value, headers = {}) {
  const body = JSON.stringify(value);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  response.end(body);
}

export function createSyncServer({
  tokens,
  adminToken = process.env.STUDIO_SYNC_ADMIN_TOKEN,
  dataDir,
  allowedOrigins = [],
  maxBodyBytes = 25 * 1024 * 1024,
  maxDraftsPerAccount = 200,
  maxAccountBytes = 512 * 1024 * 1024,
  maxRequestsPerMinute = 600,
  now = () => new Date().toISOString()
} = {}) {
  const tokenMap = normalizeTokens(tokens);
  if (typeof dataDir !== 'string' || !dataDir.trim()) throw new Error('La cartella dati del servizio è obbligatoria.');
  if (adminToken != null && (typeof adminToken !== 'string' || adminToken.length < 32)) {
    throw new Error('STUDIO_SYNC_ADMIN_TOKEN deve contenere almeno 32 caratteri.');
  }
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1024) throw new Error('Il limite del corpo deve essere almeno 1024 byte.');
  if (!Number.isSafeInteger(maxDraftsPerAccount) || maxDraftsPerAccount < 1) throw new Error('Il limite bozze per account deve essere positivo.');
  if (!Number.isSafeInteger(maxAccountBytes) || maxAccountBytes < 1024) throw new Error('Il limite dati per account deve essere almeno 1024 byte.');
  if (!Number.isSafeInteger(maxRequestsPerMinute) || maxRequestsPerMinute < 1) throw new Error('Il limite richieste per minuto deve essere positivo.');
  const root = path.resolve(dataDir);
  const credentialsFile = path.join(root, 'credentials.json');
  const adminTokenHash = adminToken ? hashed(adminToken) : null;
  const originAllowlist = new Set(allowedOrigins.filter((origin) => typeof origin === 'string' && origin));
  const locks = new Map();
  const requestWindows = new Map();
  let credentialStoreLoaded = false;
  let credentialStoreLoad;
  let credentialMutation = Promise.resolve();

  async function loadCredentialStore() {
    if (credentialStoreLoaded) return;
    if (!credentialStoreLoad) {
      credentialStoreLoad = (async () => {
        let saved;
        try { saved = JSON.parse(await readFile(credentialsFile, 'utf8')); }
        catch (error) {
          if (error.code === 'ENOENT') saved = null;
          else throw new Error('Archivio credenziali non leggibile.');
        }
        if (saved != null) {
          if (saved.version !== 1 || !Array.isArray(saved.credentials)) throw new Error('Archivio credenziali non valido.');
          for (const entry of saved.credentials) {
            if (!entry || typeof entry.tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(entry.tokenHash)
              || !validIdentifier(entry.id) || !validIdentifier(entry.accountId)
              || !Array.isArray(entry.permissions) || entry.permissions.some((permission) => !DRAFT_PERMISSIONS.includes(permission))
              || (entry.products != null && (!Array.isArray(entry.products) || !entry.products.length || entry.products.some((product) => !validIdentifier(product))))
              || (entry.expiresAt != null && !Number.isFinite(Date.parse(entry.expiresAt)))
              || (entry.revokedAt != null && !Number.isFinite(Date.parse(entry.revokedAt)))) {
              throw new Error('Archivio credenziali non valido.');
            }
            tokenMap.set(entry.tokenHash, {
              id: entry.id,
              tokenHash: entry.tokenHash,
              accountId: entry.accountId,
              permissions: [...new Set(entry.permissions)],
              products: entry.products ? [...new Set(entry.products)] : null,
              expiresAt: entry.expiresAt || null,
              revokedAt: entry.revokedAt || null,
              createdAt: entry.createdAt || null
            });
          }
        }
        credentialStoreLoaded = true;
      })();
    }
    await credentialStoreLoad;
  }

  async function persistCredentials(next) {
    await mkdir(root, { recursive: true });
    const temporary = `${credentialsFile}.${process.pid}.${randomUUID()}.tmp`;
    const content = JSON.stringify({ version: 1, credentials: [...next.values()] });
    await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    await rename(temporary, credentialsFile);
  }

  function updateCredentials(task) {
    const current = credentialMutation.catch(() => {}).then(async () => {
      await loadCredentialStore();
      const next = new Map([...tokenMap].map(([hash, entry]) => [hash, {
        ...entry,
        permissions: [...entry.permissions],
        products: entry.products ? [...entry.products] : null
      }]));
      const result = await task(next);
      await persistCredentials(next);
      tokenMap.clear();
      for (const [hash, entry] of next) tokenMap.set(hash, entry);
      return result;
    });
    credentialMutation = current.then(() => undefined, () => undefined);
    return current;
  }

  function applyRateLimit(accountId, response) {
    const nowMs = Date.now();
    const window = Math.floor(nowMs / 60_000);
    const key = hashed(accountId);
    let usage = requestWindows.get(key);
    if (!usage || usage.window !== window) {
      usage = { window, count: 0 };
      requestWindows.set(key, usage);
    }
    const resetSeconds = Math.max(1, Math.ceil(((window + 1) * 60_000 - nowMs) / 1000));
    if (usage.count >= maxRequestsPerMinute) {
      response.setHeader('X-RateLimit-Limit', String(maxRequestsPerMinute));
      response.setHeader('X-RateLimit-Remaining', '0');
      response.setHeader('X-RateLimit-Reset', String(Math.ceil((window + 1) * 60)));
      response.setHeader('Retry-After', String(resetSeconds));
      throw new HttpError(429, 'rate_limit_exceeded', 'Troppe richieste. Riprova dopo il tempo indicato da Retry-After.');
    }
    usage.count += 1;
    response.setHeader('X-RateLimit-Limit', String(maxRequestsPerMinute));
    response.setHeader('X-RateLimit-Remaining', String(maxRequestsPerMinute - usage.count));
    response.setHeader('X-RateLimit-Reset', String(Math.ceil((window + 1) * 60)));
  }

  function authorizeAdmin(request) {
    if (!adminTokenHash) throw new HttpError(404, 'not_found');
    const header = request.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match || !safeEqual(adminTokenHash, hashed(match[1]))) throw new HttpError(401, 'unauthorized', 'Credenziale amministrativa non valida.');
  }

  async function authenticate(request) {
    const header = request.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) throw new HttpError(401, 'unauthorized', 'Token mancante o non valido.');
    await loadCredentialStore();
    const principal = tokenMap.get(hashed(match[1]));
    if (!principal || principal.revokedAt) throw new HttpError(401, 'unauthorized', 'Token mancante o non valido.');
    if (principal.expiresAt && Date.parse(principal.expiresAt) <= Date.parse(now())) {
      throw new HttpError(401, 'credential_expired', 'La credenziale è scaduta. Chiedi all’amministratore di crearne una nuova.');
    }
    return principal;
  }

  function requirePermission(principal, permission, product = null) {
    if (!principal.permissions.includes(permission)) throw new HttpError(403, 'permission_denied', 'Questa credenziale non consente l’operazione richiesta.');
    if (product && principal.products && !principal.products.includes(product)) {
      throw new HttpError(403, 'product_not_allowed', 'Questa credenziale non consente l’accesso al prodotto richiesto.');
    }
  }

  function credentialSummary({ tokenHash, ...credential }) {
    return { ...credential };
  }

  async function createCredential(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body) || !validIdentifier(body.accountId)) {
      throw new HttpError(400, 'invalid_credential', 'accountId è obbligatorio e deve essere valido.');
    }
    const permissions = body.permissions;
    if (!Array.isArray(permissions) || !permissions.length || permissions.some((permission) => !DRAFT_PERMISSIONS.includes(permission))) {
      throw new HttpError(400, 'invalid_permissions', `Scegli uno o più permessi: ${DRAFT_PERMISSIONS.join(', ')}.`);
    }
    let products = null;
    if (body.products !== undefined && body.products !== null) {
      if (!Array.isArray(body.products) || !body.products.length || body.products.length > 32 || body.products.some((product) => !validIdentifier(product))) {
        throw new HttpError(400, 'invalid_products', 'products deve contenere identificativi di prodotto validi.');
      }
      products = [...new Set(body.products)];
    }
    const expiresMs = Date.parse(body.expiresAt);
    const nowMs = Date.parse(now());
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs || expiresMs > nowMs + 366 * 24 * 60 * 60 * 1000) {
      throw new HttpError(400, 'invalid_expiration', 'expiresAt deve essere nel futuro e non oltre 366 giorni.');
    }
    const token = randomBytes(32).toString('hex');
    const tokenHash = hashed(token);
    const credential = {
      id: randomUUID(),
      tokenHash,
      accountId: body.accountId,
      permissions: [...new Set(permissions)],
      products,
      expiresAt: new Date(expiresMs).toISOString(),
      revokedAt: null,
      createdAt: now()
    };
    await updateCredentials((next) => {
      if ([...next.values()].some((item) => item.id === credential.id)) throw new HttpError(409, 'credential_exists');
      next.set(tokenHash, credential);
    });
    return { credential: credentialSummary(credential), token };
  }

  async function revokeCredential(credentialId) {
    if (!validIdentifier(credentialId)) throw new HttpError(400, 'invalid_credential_id');
    return updateCredentials((next) => {
      const credential = [...next.values()].find((item) => item.id === credentialId);
      if (!credential) throw new HttpError(404, 'credential_not_found');
      if (!credential.revokedAt) credential.revokedAt = now();
      return credentialSummary(credential);
    });
  }

  function applyCors(request, response) {
    const origin = request.headers.origin;
    if (!origin) return;
    if (!originAllowlist.has(origin)) throw new HttpError(403, 'origin_not_allowed', 'Origine browser non autorizzata.');
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, If-Match, If-None-Match');
    response.setHeader('Access-Control-Max-Age', '600');
  }

  function recordPath(accountId, product, documentId) {
    return path.join(root, hashed(accountId), hashed(product), `${hashed(documentId)}.json`);
  }

  async function readRecord(accountId, product, documentId) {
    try { return JSON.parse(await readFile(recordPath(accountId, product, documentId), 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function writeRecord(accountId, record) {
    const file = recordPath(accountId, record.product, record.documentId);
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(record), { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, file);
  }

  function serializeFile(file, task) {
    const previous = locks.get(file) || Promise.resolve();
    const current = previous.catch(() => {}).then(task);
    const tail = current.then(() => undefined, () => undefined).finally(() => {
      if (locks.get(file) === tail) locks.delete(file);
    });
    locks.set(file, tail);
    return current;
  }

  async function listRecords(accountId, product) {
    const folder = path.join(root, hashed(accountId), hashed(product));
    let names;
    try { names = await readdir(folder); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const records = [];
    for (const name of names.filter((item) => item.endsWith('.json'))) {
      try {
        const record = JSON.parse(await readFile(path.join(folder, name), 'utf8'));
        if (record.product === product) records.push(record);
      } catch { /* Una voce danneggiata non nasconde le altre bozze. */ }
    }
    return records.sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt))).slice(0, MAX_LIST_ITEMS);
  }

  async function accountUsage(accountId) {
    const accountFolder = path.join(root, hashed(accountId));
    let products;
    try { products = await readdir(accountFolder, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return { drafts: 0, bytes: 0 }; throw error; }
    let drafts = 0, bytes = 0;
    for (const product of products.filter((entry) => entry.isDirectory())) {
      const folder = path.join(accountFolder, product.name);
      let files;
      try { files = await readdir(folder, { withFileTypes: true }); }
      catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      for (const file of files.filter((entry) => entry.isFile() && entry.name.endsWith('.json'))) {
        const info = await stat(path.join(folder, file.name));
        drafts += 1;
        bytes += info.size;
      }
    }
    return { drafts, bytes };
  }

  const server = createServer(async (request, response) => {
    try {
      applyCors(request, response);
      if (request.method === 'OPTIONS') {
        response.writeHead(204);
        response.end();
        return;
      }
      const url = new URL(request.url || '/', 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/healthz') {
        responseJson(response, 200, { status: 'ok' });
        return;
      }
      if (url.pathname === '/v1/admin/credentials') {
        authorizeAdmin(request);
        if (request.method === 'GET') {
          await loadCredentialStore();
          responseJson(response, 200, {
            items: [...tokenMap.values()].map(credentialSummary).sort((a, b) => a.id.localeCompare(b.id))
          });
          return;
        }
        if (request.method === 'POST') {
          const created = await createCredential(await readJsonBody(request, Math.min(maxBodyBytes, 16 * 1024)));
          responseJson(response, 201, created);
          return;
        }
        throw new HttpError(405, 'method_not_allowed');
      }
      const adminCredentialPath = /^\/v1\/admin\/credentials\/([^/]+)$/.exec(url.pathname);
      if (adminCredentialPath) {
        authorizeAdmin(request);
        if (request.method !== 'DELETE') throw new HttpError(405, 'method_not_allowed');
        let credentialId;
        try { credentialId = decodeURIComponent(adminCredentialPath[1]); }
        catch { throw new HttpError(400, 'invalid_credential_id'); }
        responseJson(response, 200, { credential: await revokeCredential(credentialId) });
        return;
      }

      const principal = await authenticate(request);
      applyRateLimit(principal.accountId, response);
      if (request.method === 'GET' && url.pathname === '/v1/session') {
        responseJson(response, 200, {
          accountId: principal.accountId,
          permissions: principal.permissions,
          products: principal.products,
          expiresAt: principal.expiresAt
        });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/v1/drafts') {
        const product = url.searchParams.get('product') || '';
        if (!validIdentifier(product)) throw new HttpError(400, 'invalid_product', 'Prodotto non valido.');
        requirePermission(principal, 'drafts:read', product);
        const records = await listRecords(principal.accountId, product);
        responseJson(response, 200, { items: records.map(({ content, ...metadata }) => metadata) });
        return;
      }

      const segments = url.pathname.split('/').filter(Boolean);
      if (segments.length !== 4 || segments[0] !== 'v1' || segments[1] !== 'drafts') throw new HttpError(404, 'not_found');
      let product;
      let documentId;
      try {
        product = decodeURIComponent(segments[2]);
        documentId = decodeURIComponent(segments[3]);
      } catch { throw new HttpError(400, 'invalid_identifier', 'Identificativo non valido.'); }
      if (!validIdentifier(product) || !validIdentifier(documentId)) throw new HttpError(400, 'invalid_identifier', 'Identificativo non valido.');

      if (request.method === 'GET') {
        requirePermission(principal, 'drafts:read', product);
        const record = await readRecord(principal.accountId, product, documentId);
        if (!record) throw new HttpError(404, 'not_found');
        responseJson(response, 200, record, { ETag: etag(record.version) });
        return;
      }
      if (request.method === 'DELETE') {
        requirePermission(principal, 'drafts:delete', product);
        const expectedMatch = request.headers['if-match'];
        if (!expectedMatch) throw new HttpError(428, 'precondition_required', 'Usa If-Match con la versione remota da cancellare.');
        const file = recordPath(principal.accountId, product, documentId);
        await serializeFile(`account:${hashed(principal.accountId)}`, async () => {
          const current = await readRecord(principal.accountId, product, documentId);
          if (!current) throw new HttpError(404, 'not_found');
          if (etag(current.version) !== expectedMatch) throw new HttpError(409, 'version_conflict', 'La bozza remota è stata aggiornata.');
          await unlink(file);
        });
        response.writeHead(204, { 'Cache-Control': 'no-store' });
        response.end();
        return;
      }
      if (request.method !== 'PUT') throw new HttpError(405, 'method_not_allowed');
      requirePermission(principal, 'drafts:write', product);

      const body = await readJsonBody(request, maxBodyBytes);
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.title !== 'string' || !body.content || typeof body.content !== 'object') {
        throw new HttpError(400, 'invalid_draft', 'Titolo e contenuto della bozza sono obbligatori.');
      }
      const title = body.title.slice(0, 180);
      const expectedCreate = request.headers['if-none-match'] === '*';
      const expectedMatch = request.headers['if-match'];
      if (!expectedCreate && !expectedMatch) throw new HttpError(428, 'precondition_required', 'Usa If-None-Match per creare o If-Match per aggiornare.');
      if (expectedCreate && expectedMatch) throw new HttpError(400, 'invalid_precondition', 'Non combinare If-Match e If-None-Match.');

      const file = recordPath(principal.accountId, product, documentId);
      const result = await serializeFile(`account:${hashed(principal.accountId)}`, async () => {
        const current = await readRecord(principal.accountId, product, documentId);
        const matches = expectedCreate ? !current : Boolean(current && etag(current.version) === expectedMatch);
        if (!matches) throw new HttpError(409, 'version_conflict', 'La bozza remota è stata aggiornata.');
        const record = {
          product,
          documentId,
          remoteId: documentId,
          title,
          content: body.content,
          version: String((Number(current?.version) || 0) + 1),
          updatedAt: now()
        };
        const usage = await accountUsage(principal.accountId);
        const currentBytes = current ? (await stat(file)).size : 0;
        const nextCount = usage.drafts + (current ? 0 : 1);
        const nextBytes = usage.bytes - currentBytes + Buffer.byteLength(JSON.stringify(record));
        if (nextCount > maxDraftsPerAccount || nextBytes > maxAccountBytes) {
          throw new HttpError(413, 'account_quota_exceeded', 'L’account ha raggiunto il limite di bozze o di spazio del servizio.');
        }
        await writeRecord(principal.accountId, record);
        return record;
      });
      responseJson(response, 200, result, { ETag: etag(result.version) });
    } catch (error) {
      if (response.headersSent) { response.destroy(); return; }
      const status = Number(error.status) || 500;
      responseJson(response, status, {
        error: error.code || 'internal_error',
        message: status >= 500 ? 'Errore interno del servizio.' : error.message
      }, {
        ...(error.code === 'version_conflict' ? { 'Cache-Control': 'no-store' } : {}),
        ...(error.code === 'rate_limit_exceeded' ? {
          'Retry-After': response.getHeader('Retry-After') || '60',
          'X-RateLimit-Limit': String(maxRequestsPerMinute),
          'X-RateLimit-Remaining': '0'
        } : {})
      });
    }
  });
  return server;
}

function parseTokenConfiguration(value) {
  try { return JSON.parse(value || '{}'); }
  catch { throw new Error('STUDIO_SYNC_TOKENS deve contenere JSON valido.'); }
}

function parseOptionalInteger(value) {
  return value == null || value === '' ? undefined : Number(value);
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  try {
    const tokens = parseTokenConfiguration(process.env.STUDIO_SYNC_TOKENS);
    const allowedOrigins = (process.env.STUDIO_SYNC_ALLOWED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean);
    const dataDir = process.env.STUDIO_SYNC_DATA_DIR || path.resolve(path.dirname(thisFile), '..', 'data');
    const host = process.env.STUDIO_SYNC_HOST || '127.0.0.1';
    const port = Number(process.env.PORT || process.env.STUDIO_SYNC_PORT || 8787);
    const server = createSyncServer({
      tokens,
      dataDir,
      allowedOrigins,
      maxBodyBytes: parseOptionalInteger(process.env.STUDIO_SYNC_MAX_BODY_BYTES),
      maxDraftsPerAccount: parseOptionalInteger(process.env.STUDIO_SYNC_MAX_DRAFTS_PER_ACCOUNT),
      maxAccountBytes: parseOptionalInteger(process.env.STUDIO_SYNC_MAX_ACCOUNT_BYTES),
      maxRequestsPerMinute: parseOptionalInteger(process.env.STUDIO_SYNC_MAX_REQUESTS_PER_MINUTE)
    });
    server.listen(port, host, () => console.log(`Studio Sync Server in ascolto su http://${host}:${port}`));
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
