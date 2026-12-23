// Midway Nights, the carnival pack: every level loads clean, a steady shooter who leaves the rabbits
// and pals alone wins every stall, and one who shoots nothing does not.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, type Sprite } from '../src/index.ts';

function load(): Pack {
  const dir = fileURLToPath(new URL('../../../packs/midway', import.meta.url));
  const files = new Map<string, Uint8Array>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else files.set(relative(dir, p).split(sep).join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  const r = validatePack(files);
  if (!r.pack) throw new Error('midway does not load');
  expect(r.messages).toEqual([]);
  return r.pack;
}
const pack = load();
const DT = 1 / 30;
const LEVELS = ['duck-row', 'milk-bottles', 'popup-alley', 'balloon-release', 'grand-midway'];

/** The middle of a sprite's first zone. */
function aim(s: Sprite): [number, number] {
  const z = pack.actors.get(s.id)!.zones.at(-1)!;
  return [s.box.left + z.box![0] * s.box.w, s.box.top + z.box![1] * s.box.h];
}
const inView = ([x, y]: [number, number]) => x > 0.02 && x < 0.98 && y > 0.02 && y < 0.95;

/** Plays a level to its end: every reaction s, the shooter takes one target in view (or reloads when dry). */
function play(id: string, reaction: number | null) {
  const g = new Game(pack, id, { random: () => 0.5 });
  let next = 0, friendlies = 0;
  for (let i = 0; i < 30 * 600 && g.phase === 'playing'; i++) {
    g.update(DT);
    if (reaction === null || g.time < next) continue;
    next = g.time + reaction;
    if (g.ammo === 0) {
      g.press('reload', 0.95, 0.95);
      continue;
    }
    const s = g.sprites().find((s) => s.kind === 'target' && s.alpha > 0.9 && !s.animation.match(/down|topple|pop/) && inView(aim(s)));
    if (!s) continue;
    const r = g.strike(...aim(s));
    if (r === 'friendly') friendlies++;
  }
  return { g, friendlies };
}

describe('Midway Nights', () => {
  for (const id of LEVELS) {
    it(`${id}: a steady shooter wins it without hitting a rabbit or a pal`, () => {
      const { g, friendlies } = play(id, 0.45);
      expect(g.phase).toBe('complete');
      expect(friendlies).toBe(0);
      const t = g.summary!.tally!;
      expect(t.hits).toBeGreaterThanOrEqual(t.quota);
      expect(t.quota).toBeGreaterThan(t.total * 0.4);
    });
  }

  it('ducks sliding off the end of their rail and balloons gone over the top get no "Got away"', () => {
    for (const id of ['duck-row', 'balloon-release']) {
      const g = new Game(pack, id, { random: () => 0.5 });
      let seen = 0;
      for (let i = 0; i < 30 * 30; i++) {
        g.update(DT);
        if (g.messages.some((m) => m.text === 'Got away')) seen++;
      }
      expect(g.hud().tally!.marks.filter((m) => m === 'miss').length).toBeGreaterThan(5);
      expect(seen).toBe(0);
    }
  });

  it('a bandit that ducks back behind the counter unshot does', () => {
    const g = new Game(pack, 'popup-alley', { random: () => 0.5 });
    let seen = false;
    for (let i = 0; i < 30 * 12 && !seen; i++) {
      g.update(DT);
      seen = g.messages.some((m) => m.text === 'Got away');
    }
    expect(seen).toBe(true);
  });

  it('shooting nothing fails the quota', () => {
    const { g } = play('duck-row', null);
    expect(g.phase).toBe('down');
    expect(g.failed).toMatch(/you needed/);
  });

  it('pop-up cards hide behind the counter until they rise', () => {
    const g = new Game(pack, 'popup-alley', { random: () => 0.5 });
    // The first card, the moment it appears: still down behind the counter.
    const cardOf = () => g.sprites().find((s) => s.id === 'bandit' || s.id === 'pal');
    for (let i = 0; i < 120 * 10 && !cardOf(); i++) g.update(1 / 120);
    const card = cardOf()!;
    const counter = g.sprites().find((s) => s.kind === 'barrier')!;
    expect(card.box.top).toBeGreaterThan(counter.box.top);
    expect(g.strike(card.box.left + card.box.w / 2, counter.box.top + 0.05)).toBe('cover');
    for (let i = 0; i < 0.4 * 30; i++) g.update(DT);
    const up = g.sprites().find((s) => s.id === card.id)!;
    expect(up.box.top + up.box.h * 0.68).toBeLessThan(counter.box.top + 0.01);
  });
});
