import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const apps = {
  pdf: { folder: '', publicDir: 'src/renderer/public', name: 'Studio PDF', shortName: 'PDF', letter: 'P', color: '#5965d9', background: '#f3f5f8' },
  documenti: { folder: 'apps/studio-documenti', publicDir: 'src/renderer/public', name: 'Studio Documenti', shortName: 'Documenti', letter: 'D', color: '#2d7eea', background: '#f3f5f8' },
  fogli: { folder: 'apps/studio-fogli', publicDir: 'src/renderer/public', name: 'Studio Fogli', shortName: 'Fogli', letter: 'F', color: '#199568', background: '#f3f5f7' },
  immagini: { folder: 'apps/studio-immagini', publicDir: 'src/renderer/renderer-public', name: 'Studio Immagini', shortName: 'Immagini', letter: 'I', color: '#7656d8', background: '#f2f4f6' },
  social: { folder: 'apps/studio-social', publicDir: 'src/renderer/public', name: 'Studio Social', shortName: 'Social', letter: 'S', color: '#db5e89', background: '#f5f7f9' },
  presentazioni: { folder: 'apps/studio-presentazioni', publicDir: 'src/renderer/public', name: 'Studio Presentazioni', shortName: 'Slide', letter: 'P', color: '#7c67de', background: '#111722' },
  video: { folder: 'apps/studio-video', publicDir: 'src/renderer/public', name: 'Studio Video', shortName: 'Video', letter: 'V', color: '#e26a4f', background: '#f2f4f7' },
  dashboard: { folder: 'apps/studio-dashboard', publicDir: '.', name: 'Studio Suite', shortName: 'Studio', letter: 'S', color: '#177c5b', background: '#f5f7f8' },
  quicktools: { folder: 'apps/studio-quick-tools', publicDir: 'src/renderer/public', name: 'Quick Tools', shortName: 'Quick Tools', letter: 'Q', color: '#5e63d7', background: '#f4f5f8' },
  design: { folder: 'apps/studio-design', publicDir: 'src/renderer/public', name: 'Design Studio', shortName: 'Design', letter: 'D', color: '#ce6d51', background: '#f4f5f8' },
  audio: { folder: 'apps/studio-audio', publicDir: 'src/renderer/public', name: 'Audio Studio', shortName: 'Audio', letter: 'A', color: '#328b81', background: '#f4f5f8' },
  meeting: { folder: 'apps/studio-meeting', publicDir: 'src/renderer/public', name: 'Meeting Studio', shortName: 'Meeting', letter: 'M', color: '#4673ad', background: '#f4f5f8' }
};

const appId = process.argv[2];
const app = apps[appId];
if (!app) throw new Error(`Specifica un prodotto supportato: ${Object.keys(apps).join(', ')}`);

const output = resolve(repositoryRoot, app.folder, app.publicDir);
await mkdir(output, { recursive: true });
await copyFile(resolve(repositoryRoot, 'packages/studio-core/src/offline-service-worker.js'), resolve(output, 'sw.js'));

const manifest = {
  id: './',
  name: app.name,
  short_name: app.shortName,
  description: `${app.name}: lavora con i tuoi contenuti anche senza connessione.`,
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: app.background,
  theme_color: app.color,
  lang: 'it',
  icons: [{ src: './icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }]
};
await writeFile(resolve(output, 'manifest.webmanifest'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="116" fill="${app.color}"/><text x="256" y="338" text-anchor="middle" font-family="Arial,sans-serif" font-size="270" font-weight="800" fill="#fff">${app.letter}</text></svg>\n`;
await writeFile(resolve(output, 'icon.svg'), icon, 'utf8');
console.log(`Offline web shell preparata per ${app.name} in ${output}`);
