import { cp, mkdir, rm } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outputRoot = resolve(repositoryRoot, 'dist')
const apps = [
  { folder: '', route: 'pdf', package: 'root' },
  { folder: 'apps/studio-documenti', route: 'documenti', package: 'studio-documenti' },
  { folder: 'apps/studio-fogli', route: 'fogli', package: 'studio-fogli' },
  { folder: 'apps/studio-immagini', route: 'immagini', package: 'studio-immagini' },
  { folder: 'apps/studio-video', route: 'video', package: 'studio-video' },
  { folder: 'apps/studio-presentazioni', route: 'presentazioni', package: 'studio-presentazioni' },
  { folder: 'apps/studio-social', route: 'social', package: 'studio-social' },
  { folder: 'apps/studio-spazio', route: 'spazio', package: 'studio-spazio' },
  { folder: 'apps/studio-quick-tools', route: 'quick-tools', package: 'studio-quick-tools' },
  { folder: 'apps/studio-design', route: 'design', package: 'studio-design' },
  { folder: 'apps/studio-audio', route: 'audio', package: 'studio-audio' },
  { folder: 'apps/studio-meeting', route: 'meeting', package: 'studio-meeting' }
]

function runNode(args, cwd = repositoryRoot) {
  console.log(`\n> node ${args.join(' ')}`)
  const result = spawnSync(process.execPath, args, {
    cwd,
    stdio: 'inherit',
    env: process.env
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Build non riuscita (${result.status ?? result.signal}).`)
}

const electronVite = resolve(repositoryRoot, 'node_modules/electron-vite/bin/electron-vite.js')
runNode(['scripts/prepare-ocr-assets.mjs'])
runNode(['scripts/prepare-offline-shell.mjs', 'pdf'])
runNode([electronVite, 'build'])

for (const app of apps.slice(1)) {
  const appRoot = resolve(repositoryRoot, app.folder)
  if (app.package === 'studio-immagini') runNode(['scripts/prepare-image-assets.mjs'], appRoot)
  if (app.package !== 'studio-spazio') runNode(['../../scripts/prepare-offline-shell.mjs', app.route === 'quick-tools' ? 'quicktools' : app.route], appRoot)
  if (app.package === 'studio-video') runNode(['scripts/prepare-ffmpeg-assets.mjs'], appRoot)
  runNode([electronVite, 'build'], appRoot)
}

if (!outputRoot.startsWith(`${repositoryRoot}${sep}`)) throw new Error('Percorso di output non valido.')
await rm(outputRoot, { recursive: true, force: true })
await mkdir(outputRoot, { recursive: true })

const dashboardRoot = resolve(repositoryRoot, 'apps/studio-dashboard')
for (const file of ['index.html', 'manifest.webmanifest', 'icon.svg', 'sw.js', 'offline-register.js']) {
  await cp(resolve(dashboardRoot, file), resolve(outputRoot, file))
}

for (const app of apps) {
  const renderer = resolve(repositoryRoot, app.folder, 'out/renderer')
  const destination = resolve(outputRoot, app.route)
  await mkdir(destination, { recursive: true })
  await cp(renderer, destination, { recursive: true })
}

console.log(`\nSuite web pronta in ${outputRoot} (${apps.length} prodotti + dashboard).`)
