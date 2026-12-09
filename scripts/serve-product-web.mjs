import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const routes = {
  pdf: '',
  documenti: 'apps/studio-documenti',
  fogli: 'apps/studio-fogli',
  immagini: 'apps/studio-immagini',
  video: 'apps/studio-video',
  presentazioni: 'apps/studio-presentazioni',
  social: 'apps/studio-social',
  spazio: 'apps/studio-spazio',
  'quick-tools': 'apps/studio-quick-tools',
  design: 'apps/studio-design',
  audio: 'apps/studio-audio',
  meeting: 'apps/studio-meeting'
}

const product = process.argv[2]
if (!routes[product] && product !== 'pdf') throw new Error(`Prodotto non riconosciuto: ${product || '(mancante)'}`)
const appRoot = resolve(repositoryRoot, routes[product])
function runNode(args, cwd = repositoryRoot) {
  const result = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', env: process.env })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}

const electronVite = resolve(repositoryRoot, 'node_modules/electron-vite/bin/electron-vite.js')
if (product === 'pdf') {
  runNode(['scripts/prepare-ocr-assets.mjs'])
  runNode(['scripts/prepare-offline-shell.mjs', 'pdf'])
} else {
  if (product === 'immagini') runNode(['scripts/prepare-image-assets.mjs'], appRoot)
  if (product !== 'spazio') runNode(['../../scripts/prepare-offline-shell.mjs', product === 'quick-tools' ? 'quicktools' : product], appRoot)
  if (product === 'video') runNode(['scripts/prepare-ffmpeg-assets.mjs'], appRoot)
}
runNode([electronVite, 'build'], appRoot)

process.argv[2] = resolve(appRoot, 'out/renderer')
await import('./serve-web-static.mjs')
