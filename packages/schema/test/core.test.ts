import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { coreNeeds, validatePack, withCore, type PackFiles } from '../src/index.ts';
import { readFiles, readPackDir } from '../src/node.ts';

const PACKS = fileURLToPath(new URL('../../../packs', import.meta.url));
// Every pack folder under packs/ (a pack added there is checked too), besides core itself.
const BUILT_IN = readdirSync(PACKS).filter((d) => d !== 'core' && existsSync(`${PACKS}/${d}/manifest.json`));
const core = readFiles(`${PACKS}/core`);
const dec = new TextDecoder();
const json = (files: PackFiles, f: string) => JSON.parse(dec.decode(files.get(f)));
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

/** A pack with one level that spawns the given actors: just enough to load. */
function tiny(actors: string[], extra: Record<string, unknown> = {}): PackFiles {
  const files: PackFiles = new Map();
  files.set('manifest.json', enc({ schema: 1, id: 'tiny', name: 'Tiny', version: '1.0.0', author: 'Test', engine_min: '0.1.0', modes: ['one'], strings: ['main'], assets: [] }));
  files.set('strings/main.json', enc({ schema: 1, id: 'main', name: 'Main', start: 'a', nodes: [{ id: 'a', level: 'l1', end: true }] }));
  files.set('levels/l1.json', enc({
    schema: 1, id: 'l1', name: 'One',
    scenes: [{ id: 's1', background: [{ image: 'assets/images/hangar-far.png', depth: 1 }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: actors.map((a, i) => ({ t: 0.5 + i, type: 'spawn', actor: a, at: [0.5, 0.6] })) }],
  }));
  for (const [f, v] of Object.entries(extra)) files.set(f, enc(v));
  return files;
}

describe('core library', () => {
  it('every built-in pack loads with the core items it uses, with no messages', () => {
    for (const p of BUILT_IN) expect(validatePack(readPackDir(`${PACKS}/${p}`)).messages, p).toEqual([]);
  });

  it('the core library checks clean on its own: no string of levels needed, no pack size limit', () => {
    expect(validatePack(core).messages).toEqual([]);
    // Another pack still needs the strings its manifest lists.
    const files = tiny(['grunt']);
    const m = JSON.parse(new TextDecoder().decode(files.get('manifest.json')));
    files.set('manifest.json', new TextEncoder().encode(JSON.stringify({ ...m, strings: [...m.strings, 'library'] })));
    expect(validatePack(withCore(files, core)).messages.map((x) => x.code)).toContain('ref/missing');
  });

  it('every core item loads: core merged whole into a small pack has no errors', () => {
    const r = validatePack(withCore(tiny(['grunt']), core, { all: true }));
    expect(r.messages.filter((m) => m.severity === 'error')).toEqual([]);
    // Everything is there: actors from every built-in pack, one place.
    for (const a of ['grunt', 'plate', 'duck', 'clay', 'trooper', 'paper-classic']) expect(r.pack!.actors.has(a), a).toBe(true);
  });

  // (A license text stays beside the files of the pack it still covers.)
  it('no built-in pack keeps a copy of a core file', () => {
    for (const p of BUILT_IN) {
      for (const [f, b] of readFiles(`${PACKS}/${p}`)) {
        const c = core.get(f);
        if (c && f !== 'manifest.json' && !f.startsWith('LICENSE')) expect(Buffer.compare(Buffer.from(c), Buffer.from(b)), `${p}/${f}`).not.toBe(0);
      }
    }
  });

  it('takes only what the pack uses, and what that uses in turn', () => {
    const m = withCore(tiny(['grunt']), core);
    expect(m.has('actors/grunt.json')).toBe(true);
    // The grunt's sheet and its picture, the bolt it fires.
    expect(m.has('assets/sheets/grunt-sheet.json')).toBe(true);
    expect(m.has('assets/sheets/grunt.png')).toBe(true);
    // Nothing it does not name.
    expect(m.has('actors/duck.json')).toBe(false);
    expect(m.has('assets/sheets/duck.png')).toBe(false);
    // Its credits come along.
    expect(json(m, 'manifest.json').assets.map((a: { file: string }) => a.file)).toContain('assets/sheets/grunt.png');
    expect(validatePack(m).messages.filter((x) => x.severity === 'error')).toEqual([]);
  });

  it("the pack's own item wins over core's", () => {
    const relay = readPackDir(`${PACKS}/relay-station`);
    expect(json(relay, 'actors/barrel.json')).toEqual(json(readFiles(`${PACKS}/relay-station`), 'actors/barrel.json'));
    // A pickup of its own beside core's others, in one pickups.json.
    const own = { id: 'grenade', type: 'grenade', value: 1, sprite: { sheet: 'powerups', animation: 'grenade' }, lifetime: 3 };
    const m = withCore(tiny(['grunt'], { 'pickups.json': { schema: 1, id: 'pickups', pickups: [own] } }), core);
    const list = json(m, 'pickups.json').pickups;
    expect(list.filter((p: { id: string }) => p.id === 'grenade')).toEqual([own]);
  });

  it('coreNeeds lists the files to fetch: with them alone, the pack loads', () => {
    const pack = readFiles(`${PACKS}/hangar-demo`);
    const json = new Map([...core].filter(([f]) => f.endsWith('.json')));
    const need = coreNeeds(pack, json, core.keys());
    expect(need).toContain('assets/sheets/grunt.png');
    expect(need).not.toContain('assets/sheets/duck.png');
    const some = new Map([...core].filter(([f]) => need.includes(f)));
    expect(validatePack(withCore(pack, some)).messages).toEqual([]);
  });
});
