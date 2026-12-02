import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSyncServer } from '../src/server.js';

async function withServer(t, options = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'studio-sync-server-'));
  const server = createSyncServer({
    tokens: { 'alpha-secret-token-1234567890123456': 'account-a', 'bravo-secret-token-6543210987654321': 'account-b' },
    dataDir,
    allowedOrigins: ['https://studio.example.test'],
    ...options
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return { baseUrl: `http://127.0.0.1:${address.port}`, dataDir };
}

function auth(token = 'alpha-secret-token-1234567890123456') {
  return { Authorization: `Bearer ${token}` };
}

test('protegge le bozze per account e richiede precondizioni sulle scritture', async (t) => {
  const { baseUrl } = await withServer(t);
  const health = await fetch(`${baseUrl}/healthz`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const unauthorized = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`);
  assert.equal(unauthorized.status, 401);

  const created = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`, {
    method: 'PUT', headers: { ...auth(), 'If-None-Match': '*', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Budget', content: { documentId: 'draft-1', cells: [['Voce']] } })
  });
  assert.equal(created.status, 200);
  assert.equal(created.headers.get('etag'), '"1"');
  assert.equal((await created.json()).version, '1');

  const hidden = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`, { headers: auth('bravo-secret-token-6543210987654321') });
  assert.equal(hidden.status, 404);

  const required = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`, {
    method: 'PUT', headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Senza precondizione', content: { documentId: 'draft-1' } })
  });
  assert.equal(required.status, 428);

  const stale = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`, {
    method: 'PUT', headers: { ...auth(), 'If-Match': '"0"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Conflitto', content: { documentId: 'draft-1' } })
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, 'version_conflict');

  const updated = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`, {
    method: 'PUT', headers: { ...auth(), 'If-Match': '"1"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Budget aggiornato', content: { documentId: 'draft-1', cells: [['Totale']] } })
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.headers.get('etag'), '"2"');
  const listed = await fetch(`${baseUrl}/v1/drafts?product=fogli`, { headers: auth() });
  assert.deepEqual((await listed.json()).items.map((item) => [item.documentId, item.version]), [['draft-1', '2']]);
});

test('cancella una bozza solo con la versione corrente e isola la cancellazione per account', async (t) => {
  const { baseUrl } = await withServer(t);
  const created = await fetch(`${baseUrl}/v1/drafts/fogli/draft-delete`, {
    method: 'PUT', headers: { ...auth(), 'If-None-Match': '*', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Da cancellare', content: { cells: [['X']] } })
  });
  assert.equal(created.status, 200);

  const missingVersion = await fetch(`${baseUrl}/v1/drafts/fogli/draft-delete`, { method: 'DELETE', headers: auth() });
  assert.equal(missingVersion.status, 428);
  const staleVersion = await fetch(`${baseUrl}/v1/drafts/fogli/draft-delete`, {
    method: 'DELETE', headers: { ...auth(), 'If-Match': '"0"' }
  });
  assert.equal(staleVersion.status, 409);

  const removed = await fetch(`${baseUrl}/v1/drafts/fogli/draft-delete`, {
    method: 'DELETE', headers: { ...auth(), 'If-Match': '"1"' }
  });
  assert.equal(removed.status, 204);
  assert.equal(await removed.text(), '');

  const gone = await fetch(`${baseUrl}/v1/drafts/fogli/draft-delete`, { headers: auth() });
  assert.equal(gone.status, 404);
  const hidden = await fetch(`${baseUrl}/v1/drafts/fogli/draft-delete`, {
    headers: auth('bravo-secret-token-6543210987654321')
  });
  assert.equal(hidden.status, 404);
});

test('applica limiti per account a numero di bozze e byte senza perdere la versione precedente', async (t) => {
  const countLimited = await withServer(t, { maxDraftsPerAccount: 1 });
  const first = await fetch(`${countLimited.baseUrl}/v1/drafts/fogli/first`, {
    method: 'PUT', headers: { ...auth(), 'If-None-Match': '*', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Prima', content: { cells: [['A']] } })
  });
  assert.equal(first.status, 200);
  const second = await fetch(`${countLimited.baseUrl}/v1/drafts/fogli/second`, {
    method: 'PUT', headers: { ...auth(), 'If-None-Match': '*', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Seconda', content: { cells: [['B']] } })
  });
  assert.equal(second.status, 413);
  assert.equal((await second.json()).error, 'account_quota_exceeded');
  const allowedUpdate = await fetch(`${countLimited.baseUrl}/v1/drafts/fogli/first`, {
    method: 'PUT', headers: { ...auth(), 'If-Match': '"1"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Prima aggiornata', content: { cells: [['C']] } })
  });
  assert.equal(allowedUpdate.status, 200);

  const byteLimited = await withServer(t, { maxAccountBytes: 1200 });
  const stored = await fetch(`${byteLimited.baseUrl}/v1/drafts/video/large`, {
    method: 'PUT', headers: { ...auth(), 'If-None-Match': '*', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Video', content: { payload: 'x'.repeat(800) } })
  });
  assert.equal(stored.status, 200);
  const tooLarge = await fetch(`${byteLimited.baseUrl}/v1/drafts/video/large`, {
    method: 'PUT', headers: { ...auth(), 'If-Match': '"1"', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Video aggiornato', content: { payload: 'y'.repeat(1600) } })
  });
  assert.equal(tooLarge.status, 413);
  assert.equal((await tooLarge.json()).error, 'account_quota_exceeded');
  const unchanged = await fetch(`${byteLimited.baseUrl}/v1/drafts/video/large`, { headers: auth() });
  assert.equal(unchanged.status, 200);
  assert.equal((await unchanged.json()).version, '1');
});

test('limita le richieste per account, restituisce Retry-After e isola le quote', async (t) => {
  const { baseUrl } = await withServer(t, { maxRequestsPerMinute: 2 });
  assert.equal((await fetch(`${baseUrl}/healthz`)).status, 200);
  const url = `${baseUrl}/v1/drafts?product=fogli`;
  const first = await fetch(url, { headers: auth() });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('x-ratelimit-limit'), '2');
  assert.equal(first.headers.get('x-ratelimit-remaining'), '1');
  const second = await fetch(url, { headers: auth() });
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('x-ratelimit-remaining'), '0');

  const limited = await fetch(url, { headers: auth() });
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, 'rate_limit_exceeded');
  assert.match(limited.headers.get('retry-after') || '', /^\d+$/);
  assert.equal(limited.headers.get('x-ratelimit-remaining'), '0');

  const otherAccount = await fetch(url, { headers: auth('bravo-secret-token-6543210987654321') });
  assert.equal(otherAccount.status, 200);
});

test('applica CORS alle origini configurate e rifiuta quelle non autorizzate', async (t) => {
  const { baseUrl } = await withServer(t);
  const allowed = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`, {
    method: 'OPTIONS', headers: { Origin: 'https://studio.example.test', 'Access-Control-Request-Method': 'PUT' }
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://studio.example.test');
  assert.match(allowed.headers.get('access-control-allow-methods') || '', /DELETE/);

  const rejected = await fetch(`${baseUrl}/v1/drafts/fogli/draft-1`, {
    headers: { Origin: 'https://other.example.test', ...auth() }
  });
  assert.equal(rejected.status, 403);
});

test('valida identificativi e applica il limite di dimensione del corpo', async (t) => {
  const { baseUrl } = await withServer(t, { maxBodyBytes: 1024 });
  const invalid = await fetch(`${baseUrl}/v1/drafts/%2e%2e/draft-1`, { headers: auth() });
  assert.ok([400, 404].includes(invalid.status));

  const large = await fetch(`${baseUrl}/v1/drafts/video/draft-large`, {
    method: 'PUT', headers: { ...auth(), 'If-None-Match': '*', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Video', content: { payload: 'x'.repeat(2048) } })
  });
  assert.equal(large.status, 413);
});
