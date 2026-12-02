import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const searchRoots = ['apps', 'packages', 'services', 'test'];
const ignoredDirectories = new Set(['.git', 'dist', 'node_modules', 'out', 'release']);
const testFiles = [];

async function collectTests(directory, insideTestDirectory = false) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }

  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await collectTests(path, insideTestDirectory || entry.name.toLowerCase() === 'test');
      continue;
    }
    if (insideTestDirectory && entry.isFile() && entry.name.endsWith('.test.js')) testFiles.push(path);
  }
}

for (const searchRoot of searchRoots) await collectTests(resolve(root, searchRoot), searchRoot === 'test');
testFiles.sort((left, right) => left.localeCompare(right));

if (!testFiles.length) {
  console.error('Nessun file *.test.js trovato nei moduli della suite.');
  process.exitCode = 1;
} else {
  console.log(`Eseguo ${testFiles.length} file di test della suite Studio.`);
  const result = spawnSync(process.execPath, ['--test', ...testFiles.map((path) => relative(root, path))], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
