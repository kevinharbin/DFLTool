#!/usr/bin/env node
// Exports our three.js actors as 3D models with their animations (src/models.js) into their packs:
// packs/<pack>/assets/models/<name>.glb, lists each in the pack's manifest and names it on the actors and
// pickups drawn with it.
//
//     node packages/art/models.mjs [grunt rifleman worker tech drone barrel shotgun grenade health-pack plate board]
//
// Like render.mjs, it builds them in headless Chromium. The clips are the animations of the model's
// sprite sheet in that pack (TARGETS below).
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packs = join(here, '../../packs');
/**
 * Each model: the packs it goes into, the sprite sheet whose animations are its clips (assets/sheets/<sheet>-sheet.json),
 * and the actors and pickups drawn with it, which name it.
 */
const BOTH = ['hangar-demo', 'basic-training'];
const TARGETS = {
  grunt: { packs: BOTH, sheet: 'grunt', actors: { 'hangar-demo': ['grunt'], 'basic-training': ['grunt', 'dummy'] } },
  rifleman: { packs: ['hangar-demo'], sheet: 'rifleman', actors: ['rifleman'] },
  worker: { packs: ['hangar-demo'], sheet: 'worker', actors: ['worker'] },
  tech: { packs: ['hangar-demo'], sheet: 'tech', actors: ['tech'] },
  drone: { packs: BOTH, sheet: 'drone', actors: ['drone'] },
  barrel: { packs: BOTH, sheet: 'barrel', actors: ['barrel'] },
  shotgun: { packs: BOTH, sheet: 'powerups', pickups: ['shotgun'] },
  grenade: { packs: BOTH, sheet: 'powerups', pickups: ['grenade'] },
  'health-pack': { packs: BOTH, sheet: 'pack', pickups: ['health-pack'] },
  plate: { packs: ['basic-training'], sheet: 'practice', actors: ['plate'] },
  board: { packs: ['basic-training'], sheet: 'practice', actors: ['no-shoot'] },
};
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TARGETS);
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
  const t = TARGETS[n];
  for (const packId of t.packs) {
    const pack = join(packs, packId);
    const sheet = JSON.parse(await readFile(join(pack, `assets/sheets/${t.sheet}-sheet.json`), 'utf8'));
    const b64 = await page.evaluate(([n, a]) => window.exportModel(n, a), [n, sheet.animations]);
    const file = `assets/models/${n}.glb`;
    await mkdir(join(pack, 'assets/models'), { recursive: true });
    const bytes = Buffer.from(b64, 'base64');
    await writeFile(join(pack, file), bytes);
    console.log(`${packId}/${file} ${(bytes.length / 1024).toFixed(0)} KB`);
    if (!manifests.has(packId)) manifests.set(packId, JSON.parse(await readFile(join(pack, 'manifest.json'), 'utf8')));
    const m = manifests.get(packId);
    const png = m.assets.find((a) => a.file === sheet.image);
    if (!m.assets.some((a) => a.file === file)) m.assets.push({ file, license: png?.license ?? 'CC0-1.0', author: png?.author ?? 'DFLTool', origin: png?.origin ?? 'ai', attribution: 'Built from code in packages/art (src/models.js)' });
    // The actors drawn with it name the model: a line of its own before their animations, the rest as written.
    const actors = Array.isArray(t.actors) ? t.actors : (t.actors?.[packId] ?? []);
    for (const id of actors) {
      const f = join(pack, `actors/${id}.json`);
      const text = await readFile(f, 'utf8');
      if (!JSON.parse(text).model) await writeFile(f, text.replace(/^(\s*)"animations":/m, `$1"model": "${file}",\n$1"animations":`));
    }
    // And the pickups: a line after their id.
    if (t.pickups) {
      const f = join(pack, 'pickups.json');
      let text = await readFile(f, 'utf8');
      for (const id of t.pickups) {
        const p = JSON.parse(text).pickups.find((p) => p.id === id);
        if (p && !p.model) text = text.replace(new RegExp(`^(\\s*)"id": "${id}",$`, 'm'), `$1"id": "${id}",\n$1"model": "${file}",`);
      }
      await writeFile(f, text);
    }
  }
}
for (const [p, m] of manifests) await writeFile(join(packs, p, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');
await browser.close();
server.close();
