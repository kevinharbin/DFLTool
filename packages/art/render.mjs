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
// Where each picture goes: the sheets and backgrounds of the two demo packs.
const OUT = {
  grunt: 'hangar-demo/assets/sheets',
  rifleman: 'hangar-demo/assets/sheets',
  drone: 'hangar-demo/assets/sheets',
  worker: 'hangar-demo/assets/sheets',
  tech: 'hangar-demo/assets/sheets',
  bolt: 'hangar-demo/assets/sheets',
  barriers: 'hangar-demo/assets/sheets',
  powerups: 'hangar-demo/assets/sheets',
  barrel: 'hangar-demo/assets/sheets',
  'duck': 'midway/assets/sheets',
  'duck-gold': 'midway/assets/sheets',
  'rabbit': 'midway/assets/sheets',
  'bottle': 'midway/assets/sheets',
  'bandit': 'midway/assets/sheets',
  'pal': 'midway/assets/sheets',
  'balloon-blue': 'midway/assets/sheets',
  'balloon-yellow': 'midway/assets/sheets',
  'balloon-violet': 'midway/assets/sheets',
  'balloon-silver': 'midway/assets/sheets',
  'counter': 'midway/assets/sheets',
  'midway-ducks': 'midway/assets/images',
  'midway-shelves': 'midway/assets/images',
  'midway-alley': 'midway/assets/images',
  'midway-sky': 'midway/assets/images',
  targets: 'range-day/assets/sheets',
  walls: 'range-day/assets/sheets',
  props: 'range-day/assets/sheets',
  'range-bay': 'range-day/assets/images',
  'range-bay-near': 'range-day/assets/images',
  'bird-slate': 'marsh-flight/assets/sheets',
  'bird-brown': 'marsh-flight/assets/sheets',
  'bird-gold': 'marsh-flight/assets/sheets',
  clay: 'marsh-flight/assets/sheets',
  'marsh-dawn': 'marsh-flight/assets/images',
  'marsh-dawn-near': 'marsh-flight/assets/images',
  cornfield: 'marsh-flight/assets/images',
  'cornfield-near': 'marsh-flight/assets/images',
  'lake-dusk': 'marsh-flight/assets/images',
  'lake-dusk-near': 'marsh-flight/assets/images',
  'toon-bird-sky': 'marsh-flight/assets/sheets',
  'toon-bird-violet': 'marsh-flight/assets/sheets',
  'toon-bird-sunny': 'marsh-flight/assets/sheets',
  'toon-marsh': 'marsh-flight/assets/images',
  'toon-marsh-near': 'marsh-flight/assets/images',
  'toon-corn': 'marsh-flight/assets/images',
  'toon-corn-near': 'marsh-flight/assets/images',
  'toon-lake': 'marsh-flight/assets/images',
  'toon-lake-near': 'marsh-flight/assets/images',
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
