import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBackup, restoreBackup } from '../src/backup.js';

const recordPath = path.join('a'.repeat(64), 'b'.repeat(64), `${'c'.repeat(64)}.json`);

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-sync-backup-test-'));
  const data = path.join(root, 'data');
  await mkdir(path.dirname(path.join(data, recordPath)), { recursive: true });
  await writeFile(path.join(data, recordPath), JSON.stringify({ product: 'fogli', documentId: 'budget-1', version: '2' }));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return { root, data, backup: path.join(root, 'backup'), restored: path.join(root, 'restored') };
}

test('crea un backup con manifest SHA-256 e ripristina i dati byte per byte', async (t) => {
  const { data, backup, restored } = await fixture(t);
  const manifest = await createBackup(data, backup, { now: () => '2026-12-02T10:00:00.000Z' });
  assert.equal(manifest.format, 'studio-sync-backup');
  assert.equal(manifest.files.length, 1);
  assert.equal(manifest.files[0].path, recordPath.split(path.sep).join('/'));
  const result = await restoreBackup(backup, restored);
  assert.equal(result.restoredFiles, 1);
  assert.deepEqual(await readFile(path.join(restored, recordPath)), await readFile(path.join(data, recordPath)));
});

test('crea e ripristina correttamente un archivio dati vuoto', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-sync-empty-backup-test-'));
  const data = path.join(root, 'data');
  const backup = path.join(root, 'backup');
  const restored = path.join(root, 'restored');
  await mkdir(data);
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const manifest = await createBackup(data, backup);
  assert.equal(manifest.files.length, 0);
  assert.deepEqual(await restoreBackup(backup, restored), { restoredFiles: 0, createdAt: manifest.createdAt });
});

test('rifiuta un backup alterato dopo la generazione del manifest', async (t) => {
  const { data, backup, restored } = await fixture(t);
  await createBackup(data, backup);
  await writeFile(path.join(backup, 'data', recordPath), '{"manomesso":true}');
  await assert.rejects(restoreBackup(backup, restored), /Integrità non valida/);
});

test('rifiuta file aggiunti fuori dal contenuto dichiarato nel manifest', async (t) => {
  const { data, backup, restored } = await fixture(t);
  await createBackup(data, backup);
  await writeFile(path.join(backup, 'unexpected.txt'), 'extra');
  await assert.rejects(restoreBackup(backup, restored), /solo manifest.json e la cartella data/);
});

test('rifiuta percorsi di manifest che possono uscire dalla cartella di ripristino', async (t) => {
  const { data, backup, restored } = await fixture(t);
  const manifest = await createBackup(data, backup);
  manifest.files[0].path = '../outside.json';
  await writeFile(path.join(backup, 'manifest.json'), JSON.stringify(manifest));
  await assert.rejects(restoreBackup(backup, restored), /record non valido/);
});

test('non sovrascrive una cartella dati o un backup esistente', async (t) => {
  const { data, backup, restored } = await fixture(t);
  await createBackup(data, backup);
  await assert.rejects(createBackup(data, backup), /esiste già/);
  await mkdir(restored);
  await assert.rejects(restoreBackup(backup, restored), /esiste già/);
});

test('rifiuta destinazioni annidate nella cartella dati o nell’archivio', async (t) => {
  const { data, backup } = await fixture(t);
  await assert.rejects(createBackup(data, path.join(data, 'nested-backup')), /devono essere separate/);
  await createBackup(data, backup);
  await assert.rejects(restoreBackup(backup, path.join(backup, 'restored-data')), /devono essere separate/);
});
