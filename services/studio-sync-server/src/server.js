import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_LIST_ITEMS = 200;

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
  for (const [token, accountId] of entries) {
    if (typeof token !== 'string' || token.length < 32 || typeof accountId !== 'string' || !accountId.trim()) {
      throw new Error('Ogni token deve avere almeno 32 caratteri e un account ID non vuoto.');
    }
    result.set(token, accountId.trim());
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
  dataDir,
  allowedOrigins = [],
  maxBodyBytes = 25 * 1024 * 1024,
  now = () => new Date().toISOString()
} = {}) {
  const tokenMap = normalizeTokens(tokens);
  if (typeof dataDir !== 'string' || !dataDir.trim()) throw new Error('La cartella dati del servizio è obbligatoria.');
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1024) throw new Error('Il limite del corpo deve essere almeno 1024 byte.');
  const root = path.resolve(dataDir);
  const originAllowlist = new Set(allowedOrigins.filter((origin) => typeof origin === 'string' && origin));
  const locks = new Map();

  function authenticate(request) {
    const header = request.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) throw new HttpError(401, 'unauthorized', 'Token mancante o non valido.');
    const supplied = match[1];
    let accountId = null;
    for (const [token, account] of tokenMap) if (safeEqual(token, supplied)) accountId = account;
    if (!accountId) throw new HttpError(401, 'unauthorized', 'Token mancante o non valido.');
    return accountId;
  }

  function applyCors(request, response) {
    const origin = request.headers.origin;
    if (!origin) return;
    if (!originAllowlist.has(origin)) throw new HttpError(403, 'origin_not_allowed', 'Origine browser non autorizzata.');
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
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
      const accountId = authenticate(request);
      if (request.method === 'GET' && url.pathname === '/v1/drafts') {
        const product = url.searchParams.get('product') || '';
        if (!validIdentifier(product)) throw new HttpError(400, 'invalid_product', 'Prodotto non valido.');
        const records = await listRecords(accountId, product);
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
        const record = await readRecord(accountId, product, documentId);
        if (!record) throw new HttpError(404, 'not_found');
        responseJson(response, 200, record, { ETag: etag(record.version) });
        return;
      }
      if (request.method !== 'PUT') throw new HttpError(405, 'method_not_allowed');

      const body = await readJsonBody(request, maxBodyBytes);
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.title !== 'string' || !body.content || typeof body.content !== 'object') {
        throw new HttpError(400, 'invalid_draft', 'Titolo e contenuto della bozza sono obbligatori.');
      }
      const title = body.title.slice(0, 180);
      const expectedCreate = request.headers['if-none-match'] === '*';
      const expectedMatch = request.headers['if-match'];
      if (!expectedCreate && !expectedMatch) throw new HttpError(428, 'precondition_required', 'Usa If-None-Match per creare o If-Match per aggiornare.');
      if (expectedCreate && expectedMatch) throw new HttpError(400, 'invalid_precondition', 'Non combinare If-Match e If-None-Match.');

      const file = recordPath(accountId, product, documentId);
      const result = await serializeFile(file, async () => {
        const current = await readRecord(accountId, product, documentId);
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
        await writeRecord(accountId, record);
        return record;
      });
      responseJson(response, 200, result, { ETag: etag(result.version) });
    } catch (error) {
      if (response.headersSent) { response.destroy(); return; }
      const status = Number(error.status) || 500;
      responseJson(response, status, {
        error: error.code || 'internal_error',
        message: status >= 500 ? 'Errore interno del servizio.' : error.message
      }, error.code === 'version_conflict' ? { 'Cache-Control': 'no-store' } : {});
    }
  });
  return server;
}

function parseTokenConfiguration(value) {
  try { return JSON.parse(value || '{}'); }
  catch { throw new Error('STUDIO_SYNC_TOKENS deve contenere JSON valido.'); }
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  try {
    const tokens = parseTokenConfiguration(process.env.STUDIO_SYNC_TOKENS);
    const allowedOrigins = (process.env.STUDIO_SYNC_ALLOWED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean);
    const dataDir = process.env.STUDIO_SYNC_DATA_DIR || path.resolve(path.dirname(thisFile), '..', 'data');
    const host = process.env.STUDIO_SYNC_HOST || '127.0.0.1';
    const port = Number(process.env.PORT || process.env.STUDIO_SYNC_PORT || 8787);
    const server = createSyncServer({ tokens, dataDir, allowedOrigins });
    server.listen(port, host, () => console.log(`Studio Sync Server in ascolto su http://${host}:${port}`));
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
