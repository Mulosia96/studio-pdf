import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FORMAT = 'studio-sync-backup';
const VERSION = 1;

function isWithin(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function recordRelativePath(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}\/[a-f0-9]{64}\/[a-f0-9]{64}\.json$/.test(value);
}

function resolveRecord(root, relative) {
  if (!recordRelativePath(relative)) throw new Error(`Percorso di record non valido nell'archivio: ${relative}`);
  return path.join(root, ...relative.split('/'));
}

async function assertDirectory(directory, label) {
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`${label} deve essere una cartella reale, non un collegamento.`);
}

async function assertMissing(destination) {
  try {
    await lstat(destination);
    throw new Error(`La destinazione esiste già: ${destination}`);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function collectRecords(root) {
  await assertDirectory(root, 'La cartella dati');
  const records = [];
  async function visit(directory, relativeParts = []) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const childPath = path.join(directory, entry.name);
      const nextParts = [...relativeParts, entry.name];
      if (entry.isSymbolicLink()) throw new Error(`Il backup non accetta collegamenti simbolici: ${childPath}`);
      if (entry.isDirectory()) {
        await visit(childPath, nextParts);
        continue;
      }
      if (!entry.isFile()) throw new Error(`Tipo di file non supportato nel datastore: ${childPath}`);
      const relative = nextParts.join('/');
      if (!recordRelativePath(relative)) throw new Error(`File inatteso nella cartella dati: ${relative}`);
      const bytes = await readFile(childPath);
      records.push({ path: relative, bytes, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
  }
  await visit(root);
  return records.sort((left, right) => left.path.localeCompare(right.path));
}

async function createStagingDirectory(destination) {
  const parent = path.dirname(destination);
  await mkdir(parent, { recursive: true });
  const staging = `${destination}.tmp-${randomUUID()}`;
  await mkdir(staging, { recursive: false });
  return staging;
}

export async function createBackup(dataDirectory, backupDirectory, { now = () => new Date().toISOString() } = {}) {
  const source = path.resolve(dataDirectory);
  const destination = path.resolve(backupDirectory);
  if (isWithin(source, destination) || isWithin(destination, source)) {
    throw new Error('La cartella di backup e la cartella dati devono essere separate e non contenute l’una nell’altra.');
  }
  const records = await collectRecords(source);
  await assertMissing(destination);
  const staging = await createStagingDirectory(destination);
  try {
    await mkdir(path.join(staging, 'data'), { recursive: true });
    for (const record of records) {
      const output = resolveRecord(path.join(staging, 'data'), record.path);
      await mkdir(path.dirname(output), { recursive: true });
      await writeFile(output, record.bytes, { flag: 'wx' });
    }
    const manifest = {
      format: FORMAT,
      version: VERSION,
      createdAt: now(),
      files: records.map(({ path: relative, size, sha256 }) => ({ path: relative, size, sha256 }))
    };
    await writeFile(path.join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
    await rename(staging, destination);
    return manifest;
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export async function restoreBackup(backupDirectory, dataDirectory) {
  const source = path.resolve(backupDirectory);
  const destination = path.resolve(dataDirectory);
  if (isWithin(source, destination) || isWithin(destination, source)) {
    throw new Error('La cartella di ripristino e l’archivio devono essere separate e non contenute l’una nell’altra.');
  }
  await assertDirectory(source, 'L’archivio');
  const entries = await readdir(source, { withFileTypes: true });
  const manifestEntry = entries.find((entry) => entry.name === 'manifest.json');
  const dataEntry = entries.find((entry) => entry.name === 'data');
  if (entries.length !== 2 || !manifestEntry?.isFile() || manifestEntry.isSymbolicLink() || !dataEntry?.isDirectory() || dataEntry.isSymbolicLink()) {
    throw new Error('L’archivio deve contenere solo manifest.json e la cartella data.');
  }
  const manifestPath = path.join(source, 'manifest.json');
  const manifestInfo = await lstat(manifestPath);
  if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink()) throw new Error('Il manifest deve essere un file regolare.');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!manifest || manifest.format !== FORMAT || manifest.version !== VERSION || !Array.isArray(manifest.files)) {
    throw new Error('Manifest dell’archivio non valido o non supportato.');
  }
  const expected = new Map();
  for (const item of manifest.files) {
    if (!item || !recordRelativePath(item.path) || !Number.isSafeInteger(item.size) || item.size < 0 || !/^[a-f0-9]{64}$/.test(item.sha256) || expected.has(item.path)) {
      throw new Error('Manifest dell’archivio contiene un record non valido.');
    }
    expected.set(item.path, item);
  }
  const backupData = path.join(source, 'data');
  const records = await collectRecords(backupData);
  if (records.length !== expected.size) throw new Error('I file dell’archivio non corrispondono al manifest.');
  for (const record of records) {
    const item = expected.get(record.path);
    if (!item || item.size !== record.size || item.sha256 !== record.sha256) {
      throw new Error(`Integrità non valida per il record: ${record.path}`);
    }
  }
  await assertMissing(destination);
  const staging = await createStagingDirectory(destination);
  try {
    for (const record of records) {
      const output = resolveRecord(staging, record.path);
      await mkdir(path.dirname(output), { recursive: true });
      await writeFile(output, record.bytes, { flag: 'wx' });
    }
    await rename(staging, destination);
    return { restoredFiles: records.length, createdAt: manifest.createdAt };
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === thisFile) {
  const [, , command, source, destination] = process.argv;
  try {
    if (command === 'create' && source && destination) {
      const manifest = await createBackup(source, destination);
      console.log(`Backup verificabile creato: ${destination} (${manifest.files.length} file).`);
    } else if (command === 'restore' && source && destination) {
      const result = await restoreBackup(source, destination);
      console.log(`Ripristino completato: ${destination} (${result.restoredFiles} file).`);
    } else {
      throw new Error('Uso: node src/backup.js create <cartella-dati> <nuova-cartella-backup> | restore <cartella-backup> <nuova-cartella-dati>');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
