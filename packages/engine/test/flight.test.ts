// Flying targets: an escape time, a scene's own shots, a fall when hit, and a level quota with its tally.
import { FLAT } from '../../schema/test/helpers.ts';
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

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
  movement: { type: 'fly' },
};
// The same, on foot: it runs off sideways instead.
const walker = { ...bird, id: 'walker', die_fall: undefined, movement: { type: 'walk' } };

type Sc = { events: unknown[]; shots?: number };
function load(scenes: Sc[], quota?: number) {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const files = readPackDir(dir, { extra: FLAT });
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  files.set('actors/bird.json', enc(bird));
  files.set('actors/walker.json', enc(walker));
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

  it('a missed quota goes back to the start of the level, not to the last scene\'s start', () => {
    const { pack } = load([wave(1), wave(1)], 2);
    const g = new Game(pack, 'marsh');
    run(g, 12);
    expect(g.phase).toBe('down');
    expect(g.failed).toMatch(/hit 0 of 2/);
    g.restart();
    expect([g.phase, g.sceneIndex]).toEqual(['playing', 0]);
  });

  it('going down plays the scene again from its start, with the score from its start', () => {
    // Scene 0: a bird to shoot. Scene 1: a row of grunts that hit every time (random 0; each fires once, for
    // 10), and nobody shoots back.
    const grunts = { events: Array.from({ length: 12 }, (_, k) => 0.1 + k * 0.07).map((x) => ({ t: 0, type: 'spawn', actor: 'grunt', at: [x, 0.7], depth: 0.5 })).concat([{ t: 0.1, type: 'hold', until: 'clear', max_hold: 120 } as never]) };
    const { pack, errors } = load([wave(1), grunts]);
    expect(errors).toEqual([]);
    const g = new Game(pack, 'marsh', { random: () => 0 });
    run(g, 0.6);
    const b = birds(g)[0]!;
    g.strike(b.box.left + b.box.w / 2, b.box.top + b.box.h / 2);
    const scored = g.score;
    expect(scored).toBeGreaterThan(0);
    for (let k = 0; k < 120 * 60 && g.phase === 'playing'; k++) g.update(1 / 60);
    expect([g.phase, g.sceneIndex]).toEqual(['down', 1]);
    g.restart();
    expect([g.phase, g.sceneIndex, g.sceneClock, g.score, g.health]).toEqual(['playing', 1, 0, scored, 100]);
  });

  it('on foot, run off sideways out of the nearer side, along the ground', () => {
    const on = (x: number) => ({ t: 0, type: 'spawn', actor: 'walker', at: [x, 0.6], depth: 0.5, escape: 1 });
    const { pack, errors } = load([{ events: [on(0.35), on(0.8), { t: 0.1, type: 'hold', until: 'clear', max_hold: 20 }] }]);
    expect(errors).toEqual([]);
    const g = new Game(pack, 'marsh');
    const walkers = () => g.sprites().filter((s) => s.id === 'walker').sort((a, b) => a.box.left - b.box.left);
    run(g, 1);
    const [l0, r0] = walkers().map((s) => s.box);
    run(g, 0.6);
    const [l1, r1] = walkers().map((s) => s.box);
    // Sideways, not up: the left one goes left, the right one right, both at the same height.
    expect(l1!.left).toBeLessThan(l0!.left - 0.1);
    expect(r1!.left).toBeGreaterThan(r0!.left + 0.1);
    expect(l1!.top).toBeCloseTo(l0!.top, 6);
    expect(r1!.top).toBeCloseTo(r0!.top, 6);
    // Off the picture before the escape is over, then gone.
    run(g, 1.2);
    const [l2, r2] = walkers().map((s) => s.box);
    expect(l2!.left + l2!.w).toBeLessThan(0);
    expect(r2!.left).toBeGreaterThan(1);
    run(g, 0.5);
    expect(walkers()).toEqual([]);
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

  it('with a burst, drop a short way, then burst in their die effect and are gone', () => {
    const { pack } = load([wave(1)], 1);
    pack.actors.set('bird', { ...pack.actors.get('bird')!, die_fall: { pause: 0.1, speed: 1, burst: 0.4 }, effects: { die: 'burst' } });
    const g = new Game(pack, 'marsh');
    run(g, 0.5);
    const b = birds(g)[0]!.box;
    g.strike(b.left + b.w / 2, b.top + b.h / 2);
    g.drain();
    run(g, 0.35);
    expect(birds(g)[0]!.box.top).toBeGreaterThan(b.top + 0.03);
    expect(g.drain().some((e) => e.type === 'effect')).toBe(false);
    run(g, 0.2);
    expect(birds(g)).toEqual([]);
    const fx = g.drain().filter((e) => e.type === 'effect');
    expect(fx).toHaveLength(1);
    expect((fx[0] as { y: number }).y).toBeGreaterThan(b.top + b.h / 2 + 0.03);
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

  it('fly their paths faster or slower with the difficulty: Marsh Flight sets path speed 0.8 on easy and 1.25 on hard', () => {
    const pack = validatePack(readPackDir(fileURLToPath(new URL('../../../packs/marsh-flight', import.meta.url)))).pack!;
    expect(['easy', 'normal', 'hard'].map((d) => pack.rules?.difficulty?.[d as 'easy']?.speed_mult ?? 1)).toEqual([0.8, 1, 1.25]);
    // One bird on a straight path, 1 picture width in 4 s, no escape: where it is after 1 s at each difficulty.
    const { pack: p2 } = load([{ events: [{ t: 0, type: 'spawn', actor: 'bird', at: [0.1, 0.5], depth: 0.5, path: [{ t: 0, x: 0.1, y: 0.5 }, { t: 4, x: 0.9, y: 0.5 }] }, { t: 0.1, type: 'hold', until: 'clear', max_hold: 20 }] }]);
    p2.rules = { ...p2.rules, difficulty: { easy: { speed_mult: 0.8 }, hard: { speed_mult: 1.25 } } } as typeof p2.rules;
    const at = (difficulty: 'easy' | 'normal' | 'hard') => {
      const g = new Game(p2, 'marsh', { difficulty });
      run(g, 1);
      const b = birds(g)[0]!.box;
      return b.left + b.w / 2;
    };
    const [easy, normal, hard] = [at('easy'), at('normal'), at('hard')];
    expect(normal).toBeCloseTo(0.3, 2);
    expect(easy).toBeCloseTo(0.1 + 0.2 * 0.8, 2);
    expect(hard).toBeCloseTo(0.1 + 0.2 * 1.25, 2);
  });
});
