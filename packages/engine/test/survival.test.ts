// Survival: waves made up as you play (Last Stand and Swarm in the Hangar Demo, Holdout in the Relay Station).
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, waveOf, type Sprite } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

function load(name: string): Pack {
  const dir = fileURLToPath(new URL(`../../../packs/${name}`, import.meta.url));
  const files = readPackDir(dir);
  const r = validatePack(files);
  if (!r.pack) throw new Error(`${name} does not load`);
  expect(r.messages.filter((m) => m.file.includes('last-stand') || m.file.includes('holdout') || m.file.includes('swarm'))).toEqual([]);
  return r.pack;
}
const hangar = load('hangar-demo');
const relay = load('relay-station');
const DT = 1 / 30;

/** Seeded random numbers. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const kinds = (g: Game) => g.level.scenes.map((s) => s.name!.replace(/^Wave \d+: /, ''));
const spawns = (g: Game, n: number) => g.level.scenes[n - 1]!.events.filter((e) => e.type === 'spawn');

describe('survival waves', () => {
  it('are made new each run: different seeds, different waves; the same seed, the same', () => {
    const a = new Game(hangar, 'last-stand', { random: seeded(1) });
    const b = new Game(hangar, 'last-stand', { random: seeded(2) });
    const c = new Game(hangar, 'last-stand', { random: seeded(1) });
    expect(kinds(a)).not.toEqual(kinds(b));
    expect(kinds(a)).toEqual(kinds(c));
    expect(a.level.scenes).toHaveLength(99);
    expect(waveOf(a.scene)).toBe(1);
  });

  it('come in kinds: an assault first, never the same kind twice running, a boss every fifth', () => {
    for (const seed of [1, 2, 3, 4]) {
      const g = new Game(relay, 'holdout', { random: seeded(seed) });
      const k = kinds(g);
      expect(k[0]).toBe('Assault');
      for (let i = 1; i < k.length; i++) expect(k[i]).not.toBe(k[i - 1]);
      expect(k[4]).toBe('Boss');
      expect(spawns(g, 5).map((e) => e.type === 'spawn' && e.actor)).toContain('hulk');
      expect(spawns(g, 10).map((e) => e.type === 'spawn' && e.actor)).toContain('crawler');
      expect(new Set(k).size).toBeGreaterThanOrEqual(5);
    }
    // The Hangar Demo's boss is the gunship, a flyer: it comes in at the arena's farthest air point.
    const h = new Game(hangar, 'last-stand', { random: seeded(1) });
    expect(kinds(h)[4]).toBe('Boss');
    const gun = spawns(h, 5).find((e) => e.type === 'spawn' && e.actor === 'gunship');
    expect(gun).toBeTruthy();
    const arena = h.level.survival!.arenas.find((a) => a.scene === h.level.scenes[4]!.id.split('#')[0]) ?? h.level.survival!.arenas[1]!;
    const air = arena.points.filter((p) => p.air);
    expect(air.some((p) => gun!.type === 'spawn' && p.at[0] === gun!.at[0] && p.at[1] === gun!.at[1])).toBe(true);
  });

  it('air raids are flyers, crowds bring crew, powder kegs barrels; supplies every third wave', () => {
    const g = new Game(hangar, 'last-stand', { random: seeded(7) });
    const k = kinds(g);
    const of = (n: number) => spawns(g, n).map((e) => (e.type === 'spawn' ? e.actor : ''));
    const air = k.indexOf('Air raid') + 1, crowd = k.indexOf('Crowd: watch your fire') + 1, keg = k.indexOf('Powder keg') + 1;
    expect(air && crowd && keg).toBeTruthy();
    expect(new Set(of(air))).toEqual(new Set(['drone']));
    expect(of(crowd).some((a) => a === 'worker' || a === 'tech')).toBe(true);
    expect(of(keg)).toContain('barrel');
    for (const n of [3, 6, 9]) expect(g.level.scenes[n - 1]!.events.some((e) => e.type === 'pickup' && e.pickup === 'health-pack')).toBe(true);
    expect(g.level.scenes[0]!.events.some((e) => e.type === 'pickup')).toBe(false);
  });

  it('a supply wave drops one supply for one player, and one on each half for two', () => {
    for (const [pack, id] of [[hangar, 'last-stand'], [hangar, 'swarm'], [relay, 'holdout']] as const) {
      for (const seed of [1, 7, 11]) {
        const g = new Game(pack, id, { random: seeded(seed) });
        const sv = g.level.survival!;
        for (const sc of g.level.scenes) {
          const supply = sc.events.filter((e) => e.type === 'pickup');
          if (!supply.length) continue;
          expect(supply.filter((e) => e.players === 1)).toHaveLength(1);
          const two = supply.filter((e) => e.players === 2).map((e) => (e.type === 'pickup' ? e.at[0] : NaN));
          expect(two).toHaveLength(2);
          expect(Math.min(...two)).toBeLessThan(0.5);
          expect(Math.max(...two)).toBeGreaterThan(0.5);
          for (const e of supply) expect(e.type === 'pickup' && e.pickup).toBe(sv.supply);
        }
      }
    }
  });

  it('grow stronger', () => {
    const g = new Game(relay, 'holdout', { random: seeded(3) });
    const foes = (n: number) => spawns(g, n).filter((e) => e.type === 'spawn' && ['trooper', 'gunner', 'wisp', 'brute'].includes(e.actor)).length;
    const early = foes(1) + foes(2), late = foes(21) + foes(22);
    expect(late).toBeGreaterThan(early * 2);
    // Brutes only from the fourth wave.
    expect([1, 2, 3].some((n) => spawns(g, n).some((e) => e.type === 'spawn' && e.actor === 'brute'))).toBe(false);
  });

  it('move to the next arena every three waves', () => {
    const g = new Game(hangar, 'last-stand', { random: seeded(1) });
    const headings = g.level.scenes.slice(0, 9).map((s) => s.station!.heading);
    expect(headings).toEqual([0, 0, 0, 120, 120, 120, 240, 240, 240]);
    expect(g.level.scenes[9]!.station!.heading).toBe(0);
  });
});

describe('a survival run', () => {
  /** Plays with a shooter who takes an enemy every 0.4 s and never runs dry; health kept up until `until` s. */
  function run(pack: Pack, level: string, until: number) {
    const g = new Game(pack, level, { random: seeded(5) });
    let next = 0;
    const aim = (s: Sprite): [number, number] => {
      const z = pack.actors.get(s.id)!.zones.at(-1)!;
      return [s.box.left + z.box![0] * s.box.w, s.box.top + z.box![1] * s.box.h];
    };
    for (let i = 0; i < until / DT && g.phase === 'playing'; i++) {
      g.update(DT);
      g.health = 100;
      if (g.time < next) continue;
      next = g.time + 0.4;
      g.ammo = 10;
      const s = g.sprites().find((s) => (s.kind === 'enemy' || s.kind === 'boss') && s.alpha > 0.9 && s.box.left > 0 && s.box.left + s.box.w < 1);
      if (s) g.strike(...aim(s));
    }
    return g;
  }

  it('goes on wave after wave, and down is the end, scored by the waves cleared', () => {
    const g = run(hangar, 'last-stand', 240);
    // A par time (a level made a survival level in the editor keeps its own) gives no clear-time bonus.
    g.level.par_time = 9999;
    const { cleared, current } = g.waves();
    expect(cleared).toBeGreaterThanOrEqual(5);
    expect(current).toBe(cleared + 1);
    // Shot down: the run ends there, no checkpoint.
    g.health = 1;
    (g as unknown as { hurt(n: number, p: unknown): void }).hurt(50, g.players[0]);
    expect(g.phase).toBe('complete');
    expect(g.summary!.survival).toEqual({ waves: cleared });
    expect(g.summary!.rank).toBe(cleared >= 6 ? 'C' : 'D');
    expect(g.summary!.par).toBe(0);
    expect(g.summary!.bonuses.map((b) => b.name)).not.toContain('Clear time');
  });

  it('Swarm: through the Hive Mother, with spore pods and drifters on the way', () => {
    const g = run(hangar, 'swarm', 300);
    expect(g.waves().cleared).toBeGreaterThanOrEqual(5);
    const actors = new Set(g.level.scenes.flatMap((s) => s.events.flatMap((e) => (e.type === 'spawn' ? [e.actor] : []))));
    for (const a of ['skitter', 'stalker', 'drifter', 'hive-mother']) expect(actors).toContain(a);
  });

  it('Holdout: through the first boss', () => {
    const g = run(relay, 'holdout', 300);
    expect(g.waves().cleared).toBeGreaterThanOrEqual(5);
  });
});
