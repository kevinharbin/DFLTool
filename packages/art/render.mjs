// Renders the demo pack's enemy sheets: serves this folder, opens page.html in headless Chromium
// (WebGL through SwiftShader works) and writes each sheet's PNG into the pack.
// Usage: pnpm --filter @dfl/art render [grunt drone bolt barriers]   (Playwright with Chromium must be installed)
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../packs/hangar-demo/assets/sheets');
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['grunt', 'drone', 'bolt', 'barriers'];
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
  await writeFile(join(out, `${n}.png`), Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${n}.png ${((Date.now() - t) / 1000).toFixed(1)} s`);
}
await browser.close();
server.close();
