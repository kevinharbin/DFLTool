#!/usr/bin/env node
// Exports our three.js actors as 3D models with their animations (src/models.js) into their packs:
// packs/hangar-demo/assets/models/<name>.glb, and lists each in the pack's manifest.
//
//     node packages/art/models.mjs [grunt rifleman worker tech drone barrel]
//
// Like render.mjs, it builds them in headless Chromium. The clips are the animations of the pack's
// sprite sheet of the same name (assets/sheets/<name>-sheet.json).
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packs = join(here, '../../packs');
const PACK = { grunt: 'hangar-demo', rifleman: 'hangar-demo', worker: 'hangar-demo', tech: 'hangar-demo', drone: 'hangar-demo', barrel: 'hangar-demo' };
/** Actors that use each model, when not just the one of the same name. */
const ACTORS = {};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PACK);
const types = { '.html': 'text/html', '.js': 'text/javascript' };

const { chromium } = createRequire(import.meta.url)('playwright');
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
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(`http://localhost:${server.address().port}/page.html`);
await page.waitForFunction(() => window.ready, null, { timeout: 30000 });

const manifests = new Map();
for (const n of names) {
  const pack = join(packs, PACK[n]);
  const sheet = JSON.parse(await readFile(join(pack, `assets/sheets/${n}-sheet.json`), 'utf8'));
  const b64 = await page.evaluate(([n, a]) => window.exportModel(n, a), [n, sheet.animations]);
  const file = `assets/models/${n}.glb`;
  await mkdir(join(pack, 'assets/models'), { recursive: true });
  const bytes = Buffer.from(b64, 'base64');
  await writeFile(join(pack, file), bytes);
  console.log(`${PACK[n]}/${file} ${(bytes.length / 1024).toFixed(0)} KB, ${Object.keys(sheet.animations).length} clips`);
  if (!manifests.has(PACK[n])) manifests.set(PACK[n], JSON.parse(await readFile(join(pack, 'manifest.json'), 'utf8')));
  const m = manifests.get(PACK[n]);
  const png = m.assets.find((a) => a.file === `assets/sheets/${n}.png`);
  if (!m.assets.some((a) => a.file === file)) m.assets.push({ file, license: png?.license ?? 'CC0-1.0', author: png?.author ?? 'DFLTool', origin: png?.origin ?? 'ai', attribution: 'Built from code in packages/art (src/models.js)' });
  // The actors drawn with this sheet name the model.
  for (const id of ACTORS[n] ?? [n]) {
    const f = join(pack, `actors/${id}.json`);
    const text = await readFile(f, 'utf8');
    // A line of its own before the animations, leaving the rest of the file as it is written.
    if (!JSON.parse(text).model) await writeFile(f, text.replace(/^(\s*)"animations":/m, `$1"model": "${file}",\n$1"animations":`));
  }
}
for (const [p, m] of manifests) await writeFile(join(packs, p, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');
await browser.close();
server.close();
