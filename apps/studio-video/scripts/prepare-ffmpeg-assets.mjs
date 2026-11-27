import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(projectRoot, 'node_modules', '@ffmpeg', 'core', 'dist', 'umd');
const destination = path.join(projectRoot, 'src', 'renderer', 'src', 'vendor');

await mkdir(destination, { recursive: true });
for (const file of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
  await copyFile(path.join(source, file), path.join(destination, file));
}
