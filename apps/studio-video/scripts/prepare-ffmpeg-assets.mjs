import { access, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceCandidates = [
  path.join(projectRoot, 'node_modules', '@ffmpeg', 'core', 'dist', 'umd'),
  path.resolve(projectRoot, '..', '..', 'node_modules', '@ffmpeg', 'core', 'dist', 'umd'),
];
const destination = path.join(projectRoot, 'src', 'renderer', 'src', 'vendor');

let source;
for (const candidate of sourceCandidates) {
  try {
    await access(path.join(candidate, 'ffmpeg-core.js'));
    await access(path.join(candidate, 'ffmpeg-core.wasm'));
    source = candidate;
    break;
  } catch {
    // Try the next package location (workspace installs keep dependencies at the root).
  }
}

if (!source) {
  throw new Error('Pacchetto @ffmpeg/core non trovato: installare le dipendenze del workspace Studio Video.');
}

await mkdir(destination, { recursive: true });
for (const file of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
  await copyFile(path.join(source, file), path.join(destination, file));
}
