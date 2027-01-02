#!/usr/bin/env node
// Exports our three.js actors as 3D models with their animations (src/models.js) into the core library:
// packs/core/assets/models/<name>.glb, lists each in core's manifest and names it on the actors and
// pickups drawn with it, so every pack that uses them has them.
//
//     node packages/art/models.mjs [grunt rifleman worker tech drone barrel shotgun grenade health-pack plate board]
//
// Like render.mjs, it builds them in headless Chromium. The clips are the animations of the model's
// sprite sheet (TARGETS below).
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packs = join(here, '../../packs');
/**
 * Each model: the sprite sheet whose animations are its clips (assets/sheets/<sheet>-sheet.json), and the
 * actors and pickups drawn with it, which name it. packs: where it goes, core unless given; use: another pack
 * whose actors and pickups name it (a pack takes a core file it names).
 */
const TARGETS = {
  grunt: { sheet: 'grunt', actors: ['grunt', 'dummy'] },
  rifleman: { sheet: 'rifleman', actors: ['rifleman'] },
  worker: { sheet: 'worker', actors: ['worker'] },
  tech: { sheet: 'tech', actors: ['tech'] },
  drone: { sheet: 'drone', actors: ['drone'] },
  gunship: { sheet: 'gunship', actors: ['gunship'] },
  skitter: { sheet: 'skitter', actors: ['skitter'] },
  stalker: { sheet: 'stalker', actors: ['stalker'] },
  drifter: { sheet: 'drifter', actors: ['drifter'] },
  'spore-pod': { sheet: 'spore-pod', actors: ['spore-pod'] },
  'hive-mother': { sheet: 'hive-mother', actors: ['hive-mother'] },
  lancer: { sheet: 'alien-items', pickups: ['lancer'] },
  barrel: { sheet: 'barrel', actors: ['barrel'] },
  shotgun: { sheet: 'powerups', pickups: ['shotgun'] },
  grenade: { sheet: 'powerups', pickups: ['grenade'] },
  'health-pack': { sheet: 'pack', pickups: ['health-pack'] },
  plate: { sheet: 'practice', actors: ['plate'] },
  board: { sheet: 'practice', actors: ['no-shoot'] },
  'paper-classic': { sheet: 'targets', actors: ['paper-classic'] },
  'paper-defensive': { sheet: 'targets', actors: ['paper-defensive'] },
  'no-shoot-classic': { sheet: 'targets', actors: ['no-shoot-classic'] },
  'no-shoot-defensive': { sheet: 'targets', actors: ['no-shoot-defensive'] },
  popper: { sheet: 'targets', actors: ['popper'] },
  'range-plate': { sheet: 'targets', actors: ['plate'], use: 'range-day' },
  duck: { sheet: 'duck', actors: ['duck', 'duck-left'] },
  'duck-gold': { sheet: 'duck-gold', actors: ['duck-gold', 'duck-gold-left'] },
  rabbit: { sheet: 'rabbit', actors: ['rabbit', 'rabbit-left'] },
  bottle: { sheet: 'bottle', actors: ['bottle'] },
  bandit: { sheet: 'bandit', actors: ['bandit'] },
  pal: { sheet: 'pal', actors: ['pal'] },
  ...Object.fromEntries(['blue', 'silver', 'violet', 'yellow'].map((k) => [`balloon-${k}`, { sheet: `balloon-${k}`, actors: [`balloon-${k}`] }])),
  ...Object.fromEntries(['slate', 'brown', 'gold'].map((k) => [`bird-${k}`, { sheet: `bird-${k}`, actors: [`bird-${k}`] }])),
  ...Object.fromEntries(['sky', 'violet', 'sunny'].map((k) => [`toon-bird-${k}`, { sheet: `toon-bird-${k}`, actors: [`toon-bird-${k}`] }])),
  clay: { sheet: 'clay', actors: ['clay'] },
  trooper: { sheet: 'trooper', actors: ['trooper'] },
  gunner: { sheet: 'gunner', actors: ['gunner'] },
  brute: { sheet: 'brute', actors: ['brute'] },
  wisp: { sheet: 'wisp', actors: ['wisp'] },
  hulk: { sheet: 'hulk', actors: ['hulk'] },
  crawler: { sheet: 'crawler', actors: ['crawler'] },
  valve: { sheet: 'switch', actors: ['valve'] },
  medkit: { sheet: 'items', pickups: ['medkit'] },
  armor: { sheet: 'items', pickups: ['armor'] },
  'armor-light': { sheet: 'items', pickups: ['armor-light'] },
  'armor-heavy': { sheet: 'items', pickups: ['armor-heavy'] },
  breacher: { sheet: 'items', pickups: ['breacher'] },
  // Relay Station's: its shotgun and grenade are drawn from core's items sheet and their models go in core,
  // named by Relay Station's pickups (use); its barrel has its own sheet, and its model goes in Relay Station.
  'relay-shotgun': { sheet: 'items', pickups: ['shotgun'], use: 'relay-station' },
  'relay-grenade': { sheet: 'items', pickups: ['grenade'], use: 'relay-station' },
  'relay-barrel': { sheet: 'barrel', actors: ['barrel'], packs: ['relay-station'] },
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
  for (const packId of t.packs ?? ['core']) {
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
    const actors = t.actors ?? [];
    const named = t.use ? join(packs, t.use) : pack;
    for (const id of actors) {
      const f = join(named, `actors/${id}.json`);
      const text = await readFile(f, 'utf8');
      if (!JSON.parse(text).model) await writeFile(f, text.replace(/^(\s*)"animations":/m, `$1"model": "${file}",\n$1"animations":`));
    }
    // And the pickups: a line after their id.
    if (t.pickups) {
      const f = join(named, 'pickups.json');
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
