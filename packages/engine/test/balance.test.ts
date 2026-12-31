// The two-player balance score (spec 6.9): a level that puts everything on one half scores low and says
// which half, the same level with every spawn mirrored scores high, and levels without a split screen have none.
import { fileURLToPath } from 'node:url';
import { validatePack, type Level, type LevelEvent, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { balanceBand, balanceReport, estimatePar, Game, hasBalance } from '../src/index.ts';
import { resolveRules } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { FLAT } from '../../schema/test/helpers.ts';

const pack: Pack = validatePack(readPackDir(fileURLToPath(new URL('../../../packs/midway', import.meta.url)))).pack!;
/** Popup Alley as one player plays it: its two-player copies left out, and nothing marked for one player. */
const shipped = pack.levels.get('popup-alley')!;
const base: Level = {
  ...shipped,
  scenes: shipped.scenes.map((s) => ({ ...s, events: s.events.filter((e) => !('players' in e) || e.players !== 2).map((e) => {
        const c = { ...e } as LevelEvent & { players?: 1 | 2 };
        delete c.players;
        return c;
      }) })),
};

type Spawn = Extract<LevelEvent, { type: 'spawn' }>;
/** The spawn moved to the other half: its place and every point of its path. */
function mirrored(e: Spawn): Spawn {
  return { ...e, at: [1 - e.at[0], e.at[1]], ...(e.path ? { path: e.path.map((k) => ({ ...k, x: 1 - k.x })) } : {}) };
}
/** The spawn moved across by dx: its place and every point of its path. */
function moved(e: Spawn, dx: number): Spawn {
  return { ...e, at: [e.at[0] + dx, e.at[1]], ...(e.path ? { path: e.path.map((k) => ({ ...k, x: k.x + dx })) } : {}) };
}
/** On the divider (a center on it counts for the right half, as in the game). */
const middle = (e: Spawn) => Math.abs(e.at[0] - 0.5) < 0.01;
/** A copy of the level, as its own level of the pack, with each spawn event changed by f (one event or several). */
function variant(id: string, f: (e: Spawn) => Spawn[]): { pack: Pack; level: Level } {
  const level: Level = { ...base, id, scenes: base.scenes.map((s) => ({ ...s, events: s.events.flatMap((e): LevelEvent[] => (e.type === 'spawn' ? f(e) : [e])) })) };
  return { pack: { ...pack, levels: new Map(pack.levels).set(id, level) }, level };
}

describe('two-player balance score', () => {
  it('scores a level with everything on the left half low, and says so', () => {
    const v = variant('all-left', (e) => [middle(e) ? moved(e, -0.05) : e.at[0] > 0.5 ? mirrored(e) : e]);
    const r = balanceReport(v.pack, 'all-left');
    expect(r.score).toBeLessThan(40);
    expect(r.band).toBe('unbalanced');
    const m = r.runs[1]!.metrics;
    expect(m.threat.right).toBe(0);
    expect(m.ammo.right).toBe(0);
    expect(r.warnings.map((w) => w.text)).toContain('The left half has the enemies longest (100%).');
    // Each scene that leans is named, with a spawn of that scene to mirror.
    const s = r.suggestions.find((x) => x.event !== undefined)!;
    expect(s.text).toMatch(/add a two-player copy of event \d+ .* on the right half .*2 only/);
    expect(v.level.scenes[s.scene]!.events[s.event!]!.type).toBe('spawn');
  });

  it('scores the same level with every spawn mirrored as balanced', () => {
    const v = variant('both-sides', (e) => (middle(e) ? [moved(e, -0.05), moved(e, 0.05)] : [e, mirrored(e)]));
    const r = balanceReport(v.pack, 'both-sides');
    expect(r.score).toBeGreaterThanOrEqual(95);
    expect(r.band).toBe('balanced');
    for (const run of r.runs) expect(run.metrics.threat.ratio).toBeGreaterThan(0.95);
    expect(r.suggestions.filter((x) => x.event !== undefined)).toEqual([]);
  });

  it('gives the same result each time, for each difficulty', () => {
    const a = balanceReport(pack, 'popup-alley'), b = balanceReport(pack, 'popup-alley');
    expect(a).toEqual(b);
    expect(a.runs.map((r) => r.difficulty)).toEqual(['easy', 'normal', 'hard']);
    expect(a.score).toBe(Math.min(...a.runs.map((r) => r.score)));
    expect(a.band).toBe(balanceBand(a.score));
  });

  it('counts the enemies that come only for two players: a one-sided level with two-player copies on the other half is balanced', () => {
    // Everything on the left, and a copy of each on the right for two players only.
    const v = variant('extras', (e) => {
      const left = middle(e) ? moved(e, -0.05) : e.at[0] > 0.5 ? mirrored(e) : e;
      return [left, { ...mirrored(left), players: 2 }];
    });
    const r = balanceReport(v.pack, 'extras');
    expect(r.score).toBeGreaterThanOrEqual(95);
    expect(r.band).toBe('balanced');
    const m = r.runs[1]!.metrics;
    expect(m.threat.right).toBeGreaterThan(0);
    expect(m.ammo.ratio).toBeGreaterThan(0.95);
    // Without the copies the same level is one-sided.
    const bare = variant('bare', (e) => [middle(e) ? moved(e, -0.05) : e.at[0] > 0.5 ? mirrored(e) : e]);
    expect(balanceReport(bare.pack, 'bare').score).toBeLessThan(40);
  });

  it('a one-player game leaves out the two-player events, and a two-player game the one-player ones', () => {
    const v = variant('split-only', (e) => [{ ...e, players: 2 }]);
    const w = variant('solo-only', (e) => [{ ...e, players: 1 }]);
    const run = (p: Pack, id: string, players: 1 | 2) => {
      const g = new Game(p, id, { players, unhurt: true, random: () => 0.5 });
      const seen = new Set<number>();
      for (let t = 0; t < 120 && g.phase === 'playing'; t += 0.1) {
        g.update(0.1);
        for (const s of g.places()) if (s.kind !== 'pickup') seen.add(s.uid);
        if (g.stall()) g.skipWait();
      }
      return seen.size;
    };
    expect(run(v.pack, 'split-only', 1)).toBe(0);
    expect(run(v.pack, 'split-only', 2)).toBeGreaterThan(10);
    expect(run(w.pack, 'solo-only', 2)).toBe(0);
    expect(run(w.pack, 'solo-only', 1)).toBeGreaterThan(10);
    // The estimated par counts what each game has.
    const rules = resolveRules(pack.rules, v.level);
    expect(estimatePar(v.pack, v.level, rules, 2)).toBe(estimatePar({ ...pack, levels: new Map(pack.levels).set(base.id, base) }, base, rules, 1));
    expect(estimatePar(v.pack, v.level, rules, 1)).toBeLessThan(estimatePar(v.pack, v.level, rules, 2));
  });

  it('warns about a pickup across the middle, which either player can take, and not about one per half', () => {
    // The test level: scene 1 has a shotgun in the middle, for one player only, and a two-player one on each half (events 6 to 8).
    const flat = validatePack(readPackDir(fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url)), { extra: FLAT })).pack!;
    const level = flat.levels.get('level-1')!;
    const across = (p: Pack, id: string) => balanceReport(p, id).warnings.filter((w) => w.text.includes('across the middle'));
    expect(across(flat, 'level-1')).toEqual([]);
    // The same shotgun for every game, with no copies.
    const shared: Level = {
      ...level,
      id: 'shared-pick',
      scenes: level.scenes.map((s, i) => (i ? s : { ...s, events: s.events.filter((_e, k) => k !== 6 && k !== 7).map((e, k) => (k === 5 ? { ...e, players: undefined } : e)) })),
    };
    const p = { ...flat, levels: new Map(flat.levels).set(shared.id, shared) };
    expect(across(p, shared.id).map((w) => [w.scene, w.text])).toEqual([[0, 'Scene 1: the shotgun pickup (event 6) sits across the middle, so either player can take it.']]);
    expect(balanceReport(p, shared.id).suggestions.map((s) => s.text)).toContain('Scene 1: set the shotgun pickup (event 6) to 1 player only and add a two-player one squarely on each half.');
  });

  it('has no score for a level that does not play on a split screen', () => {
    expect(hasBalance(pack, base)).toBe(true);
    expect(hasBalance(pack, { ...base, modes: ['one'] })).toBe(false);
  });

  it('bands: 85 and above balanced, 70 to 84 slight skew, below 70 unbalanced', () => {
    expect([100, 85, 84, 70, 69, 0].map(balanceBand)).toEqual(['balanced', 'balanced', 'slight skew', 'slight skew', 'unbalanced', 'unbalanced']);
  });
});

describe('measuring one number of players with another', () => {
  it('eventsFor plays one player\'s events with two players on the screen', () => {
    const v = variant('mixed', (e) => [{ ...e, players: 1 }, { ...mirrored(e), players: 2 }]);
    const seen = (eventsFor: 1 | 2) => {
      const g = new Game(v.pack, 'mixed', { players: 2, eventsFor, unhurt: true, random: () => 0.5 });
      // Where each actor is first seen, by its center across the screen.
      const first = new Map<number, number>();
      for (let t = 0; t < 60 && g.phase === 'playing'; t += 0.1) {
        g.update(0.1);
        for (const s of g.places()) if (s.kind !== 'pickup' && !first.has(s.uid)) first.set(s.uid, s.box.left + s.box.w / 2);
        if (g.stall()) g.skipWait();
      }
      return [...first.values()];
    };
    // Each game's events and no others: the one-player ones, then their mirror images for two.
    const a = seen(1), b = seen(2);
    expect(a.length).toBeGreaterThan(5);
    expect(b.length).toBe(a.length);
    const mean = (v: number[]) => v.reduce((p, q) => p + q, 0) / v.length;
    expect(mean(a) + mean(b)).toBeCloseTo(1, 1);
    const one = balanceReport(v.pack, 'mixed', 1), two = balanceReport(v.pack, 'mixed', 2);
    expect(one.layout).toBe(1);
    expect(two.layout).toBe(2);
  });

  it('an unhurt game counts expected damage, with no dice: the same for any roll', () => {
    // The test level's grunts and drones shoot back.
    const flat = validatePack(readPackDir(fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url)), { extra: FLAT })).pack!;
    const dmg = (roll: number) => {
      const g = new Game(flat, 'level-1', { players: 2, unhurt: true, random: () => roll });
      let total = 0;
      for (let t = 0; t < 60 && g.phase === 'playing'; t += 0.1) {
        g.update(0.1);
        for (const e of g.drain()) if (e.type === 'damage') total += e.amount;
        if (g.stall()) g.skipWait();
      }
      return total;
    };
    expect(dmg(0.5)).toBeGreaterThan(0);
    expect(dmg(0.01)).toBeCloseTo(dmg(0.99));
  });
});
