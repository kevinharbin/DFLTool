// Renders the demo pack's enemy sheets: serves this folder, opens page.html in headless Chromium
// (WebGL through SwiftShader works) and writes each sheet's PNG into the pack.
// Usage: pnpm --filter @dfl/art render [grunt rifleman drone bolt barriers barrel powerups targets walls props range-bay range-bay-near bird-slate ... lake-dusk-near]   (Playwright with Chromium must be installed)
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packs = join(here, '../../packs');
// Where each picture goes: the core library (packs/core), which every pack draws its sheets and backgrounds from.
const OUT = {
  grunt: 'core/assets/sheets',
  rifleman: 'core/assets/sheets',
  drone: 'core/assets/sheets',
  gunship: 'core/assets/sheets',
  skitter: 'core/assets/sheets',
  stalker: 'core/assets/sheets',
  drifter: 'core/assets/sheets',
  'spore-pod': 'core/assets/sheets',
  'hive-mother': 'core/assets/sheets',
  spit: 'core/assets/sheets',
  'alien-items': 'core/assets/sheets',
  worker: 'core/assets/sheets',
  tech: 'core/assets/sheets',
  bolt: 'core/assets/sheets',
  barriers: 'core/assets/sheets',
  powerups: 'core/assets/sheets',
  barrel: 'core/assets/sheets',
  'duck': 'core/assets/sheets',
  'duck-gold': 'core/assets/sheets',
  'rabbit': 'core/assets/sheets',
  'bottle': 'core/assets/sheets',
  'bandit': 'core/assets/sheets',
  'pal': 'core/assets/sheets',
  'balloon-blue': 'core/assets/sheets',
  'balloon-yellow': 'core/assets/sheets',
  'balloon-violet': 'core/assets/sheets',
  'balloon-silver': 'core/assets/sheets',
  'counter': 'core/assets/sheets',
  'midway-ducks': 'core/assets/images',
  'midway-shelves': 'core/assets/images',
  'midway-alley': 'core/assets/images',
  'midway-sky': 'core/assets/images',
  targets: 'core/assets/sheets',
  walls: 'core/assets/sheets',
  props: 'core/assets/sheets',
  'range-bay': 'core/assets/images',
  'range-bay-near': 'core/assets/images',
  'bird-slate': 'core/assets/sheets',
  'bird-brown': 'core/assets/sheets',
  'bird-gold': 'core/assets/sheets',
  clay: 'core/assets/sheets',
  'marsh-dawn': 'core/assets/images',
  'marsh-dawn-near': 'core/assets/images',
  cornfield: 'core/assets/images',
  'cornfield-near': 'core/assets/images',
  'lake-dusk': 'core/assets/images',
  'lake-dusk-near': 'core/assets/images',
  'toon-bird-sky': 'core/assets/sheets',
  'toon-bird-violet': 'core/assets/sheets',
  'toon-bird-sunny': 'core/assets/sheets',
  'toon-marsh': 'core/assets/images',
  'toon-marsh-near': 'core/assets/images',
  'toon-corn': 'core/assets/images',
  'toon-corn-near': 'core/assets/images',
  'toon-lake': 'core/assets/images',
  'toon-lake-near': 'core/assets/images',
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(OUT);
const types = { '.html': 'text/html', '.js': 'text/javascript' };

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is needed: npm i -g playwright && npx playwright install chromium');
  process.exit(1);
}

const server = createServer(async (q, r) => {
  try {
    const p = join(here, decodeURIComponent(q.url.split('?')[0]));
    if (!p.startsWith(here)) throw new Error('outside');
    const body = await readFile(p);
    r.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' });
    r.end(body);
  } catch {
    r.writeHead(404);
    r.end();
  }
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
await page.goto(`http://localhost:${port}/page.html`);
await page.waitForFunction(() => window.ready, null, { timeout: 30000 });
for (const n of names) {
  const t = Date.now();
  const url = await page.evaluate((n) => window.renderSheet(n), n);
  await mkdir(join(packs, OUT[n]), { recursive: true });
  await writeFile(join(packs, OUT[n], `${n}.png`), Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${n}.png ${((Date.now() - t) / 1000).toFixed(1)} s`);
}
await browser.close();
server.close();
