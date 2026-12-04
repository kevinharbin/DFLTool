// Flying targets: an escape time, a scene's own shots, a fall when hit, and a level quota with its tally.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game } from '../src/index.ts';

const bird = {
  schema: 1,
  id: 'bird',
  kind: 'target',
  sprite: { sheet: 'drone-sheet', anchor: [0.5, 0.5], height: 0.2 },
  animations: { idle: 'idle' },
  health: 1,
  points: 100,
  zones: [{ name: 'body', shape: 'rect', box: [0.5, 0.5, 1, 1] }],
  die_fall: { pause: 0.3, speed: 2 },
};

type Sc = { events: unknown[]; shots?: number };
function load(scenes: Sc[], quota?: number) {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const files = new Map<string, Uint8Array>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else files.set(relative(dir, p).split(sep).join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  files.set('actors/bird.json', enc(bird));
  const level = {
    schema: 1,
    id: 'marsh',
    name: 'Marsh',
    ...(quota !== undefined ? { quota } : {}),
    scenes: scenes.map((s, i) => ({ id: `w${i}`, background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], ...s })),
  };
  files.set('levels/marsh.json', enc(level));
  const r = validatePack(files);
  return { pack: r.pack!, errors: r.messages.filter((m) => m.severity === 'error') };
}

const spawn = (escape = 2, x = 0.5) => ({ t: 0, type: 'spawn', actor: 'bird', at: [x, 0.5], depth: 0.5, escape });
const wave = (n = 1, shots = 3): Sc => ({ shots, events: [...Array.from({ length: n }, (_, k) => spawn(2, 0.3 + 0.4 * k)), { t: 0.1, type: 'hold', until: 'clear', max_hold: 20 }, { t: 0.2, type: 'end_scene', goto: 'next' }] });
const run = (g: Game, s: number) => {
  for (let k = 0; k < s * 60; k++) g.update(1 / 60);
};
const birds = (g: Game) => g.sprites().filter((s) => s.id === 'bird');

describe('flying targets', () => {
  it('fly up and away after their escape time, and the tally counts it as a miss', () => {
    const { pack, errors } = load([wave(1)], 1);
    expect(errors).toEqual([]);
    const g = new Game(pack, 'marsh');
    run(g, 1);
    const y0 = birds(g)[0]!.box.top;
    run(g, 1.4);
    expect(birds(g)[0]!.box.top).toBeLessThan(y0 - 0.15);
    // Gone, not shootable, and the scene clears: a missed quota puts the player down.
    run(g, 2);
    expect(birds(g)).toEqual([]);
    expect(g.phase).toBe('down');
    expect(g.failed).toMatch(/hit 0 of 1; you needed 1/);
    g.restart();
    expect(g.phase).toBe('playing');
    expect(g.hud().tally!.marks).toEqual([]);
  });

  it('hang, then drop when hit, and count as a hit', () => {
    const { pack } = load([wave(1)], 1);
    const g = new Game(pack, 'marsh');
    run(g, 0.5);
    const b = birds(g)[0]!.box;
    expect(g.strike(b.left + b.w / 2, b.top + b.h / 2)).toBe('kill');
    run(g, 0.2);
    expect(birds(g)[0]!.box.top).toBeCloseTo(b.top, 3);
    run(g, 0.4);
    expect(birds(g)[0]!.box.top).toBeGreaterThan(b.top + 0.1);
    expect(g.hud().tally).toEqual({ marks: ['hit'], total: 1, quota: 1 });
    run(g, 2);
    expect(g.phase).toBe('complete');
    expect(g.summary!.tally).toEqual({ hits: 1, total: 1, quota: 1 });
  });

  it('get only the scene\'s shots, with no reloading; the rest fly off when they run out', () => {
    const { pack } = load([wave(2, 2), { events: [{ t: 0, type: 'hold', until: 'time', time: 1 }] }]);
    const g = new Game(pack, 'marsh');
    run(g, 0.2);
    expect([g.ammo, g.magazine]).toEqual([2, 2]);
    expect(g.strike(0.97, 0.95)).toBe('ignored');
    g.strike(0.5, 0.05);
    g.strike(0.5, 0.05);
    expect(g.ammo).toBe(0);
    run(g, 0.1);
    expect(g.hud().tally).toBeNull();
    // Both flew off at once, long before their escape time; the next scene has the full magazine.
    run(g, 2.3);
    expect(g.sceneIndex).toBe(1);
    expect(g.ammo).toBe(g.rules.player.magazine);
  });

  it('checks that the quota can be met', () => {
    expect(load([wave(1)], 2).errors.map((m) => m.code)).toEqual(['level/quota-too-high']);
  });
});
