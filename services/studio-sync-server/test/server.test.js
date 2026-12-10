import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSyncServer } from '../src/server.js';

async function withServer(t, options = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'studio-sync-server-'));
  const config = {
    tokens: { 'alpha-secret-token-1234567890123456': 'account-a', 'bravo-secret-token-6543210987654321': 'account-b' },
    dataDir,
    allowedOrigins: ['https://studio.example.test'],
    ...options
  };
  let server = createSyncServer(config);
  let baseUrl;
  async function listen() {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
    return baseUrl;
  }
  await listen();
  t.after(async () => {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return {
    get baseUrl() { return baseUrl; },
    dataDir,
    async restart() {
      await new Promise((resolve) => server.close(resolve));
      server = createSyncServer(config);
      return listen();
    }
  };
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

test('emette credenziali con permessi e prodotti, ne applica la scadenza e le revoca anche dopo riavvio', async (t) => {
  let currentTime = new Date('2026-12-02T12:00:00.000Z');
  const adminToken = 'admin-secret-token-0123456789abcdef0123456789abcdef';
  const server = await withServer(t, { adminToken, now: () => currentTime.toISOString() });
  const adminAuth = { Authorization: `Bearer ${adminToken}` };
  const unauthorizedAdmin = await fetch(`${server.baseUrl}/v1/admin/credentials`, {
    headers: { Authorization: 'Bearer wrong-admin-token' }
  });
  assert.equal(unauthorizedAdmin.status, 401);

  const createdResponse = await fetch(`${server.baseUrl}/v1/admin/credentials`, {
    method: 'POST',
    headers: { ...adminAuth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accountId: 'user-c',
      permissions: ['drafts:read'],
      products: ['fogli'],
      expiresAt: '2026-12-02T13:00:00.000Z'
    })
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.match(created.token, /^[a-f0-9]{64}$/);
  assert.equal(created.credential.accountId, 'user-c');
  assert.deepEqual(created.credential.permissions, ['drafts:read']);
  assert.deepEqual(created.credential.products, ['fogli']);

  const session = await fetch(`${server.baseUrl}/v1/session`, { headers: auth(created.token) });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).accountId, 'user-c');
  const deniedWrite = await fetch(`${server.baseUrl}/v1/drafts/fogli/new-draft`, {
    method: 'PUT', headers: { ...auth(created.token), 'If-None-Match': '*', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'No', content: { cells: [] } })
  });
  assert.equal(deniedWrite.status, 403);
  assert.equal((await deniedWrite.json()).error, 'permission_denied');
  const deniedProduct = await fetch(`${server.baseUrl}/v1/drafts?product=immagini`, { headers: auth(created.token) });
  assert.equal(deniedProduct.status, 403);
  assert.equal((await deniedProduct.json()).error, 'product_not_allowed');

  const persisted = JSON.parse(await readFile(path.join(server.dataDir, 'credentials.json'), 'utf8'));
  assert.ok(persisted.credentials.some((entry) => entry.tokenHash === createHash('sha256').update(created.token).digest('hex')));
  assert.equal(JSON.stringify(persisted).includes(created.token), false);

  currentTime = new Date('2026-12-02T13:01:00.000Z');
  const expired = await fetch(`${server.baseUrl}/v1/session`, { headers: auth(created.token) });
  assert.equal(expired.status, 401);
  assert.equal((await expired.json()).error, 'credential_expired');

  const revoked = await fetch(`${server.baseUrl}/v1/admin/credentials/${created.credential.id}`, {
    method: 'DELETE', headers: adminAuth
  });
  assert.equal(revoked.status, 200);
  assert.ok((await revoked.json()).credential.revokedAt);
  const afterRevocation = await fetch(`${server.baseUrl}/v1/session`, { headers: auth(created.token) });
  assert.equal(afterRevocation.status, 401);

  const restartedUrl = await server.restart();
  const list = await fetch(`${restartedUrl}/v1/admin/credentials`, { headers: adminAuth });
  assert.equal(list.status, 200);
  const restored = await list.json();
  const restoredCredential = restored.items.find((item) => item.id === created.credential.id);
  assert.ok(restoredCredential?.revokedAt);
  const afterRestart = await fetch(`${restartedUrl}/v1/session`, { headers: auth(created.token) });
  assert.equal(afterRestart.status, 401);
});
