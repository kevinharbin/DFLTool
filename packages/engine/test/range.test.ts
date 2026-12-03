// The range-day pack: practical-shooting targets that score every hit by zone, no-shoots, steel,
// and a wall whose port lets shots through to the target behind it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, RELOAD_SPOT, type Sprite } from '../src/index.ts';

function loadRange(): Pack {
  const dir = fileURLToPath(new URL('../../../packs/range-day', import.meta.url));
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
  if (!r.pack) throw new Error('range-day does not load');
  expect(r.messages).toEqual([]);
  return r.pack;
}
const pack = loadRange();
const DT = 1 / 60;

/** Screen point of the centre of a sprite's zone. */
function aim(s: Sprite, zone = 0): [number, number] {
  const z = pack.actors.get(s.id)!.zones[zone]!;
  const [u, v] = z.box ? [z.box[0], z.box[1]] : [z.points!.reduce((a, p) => a + p[0], 0) / z.points!.length, z.points!.reduce((a, p) => a + p[1], 0) / z.points!.length];
  return [s.box.left + u * s.box.w, s.box.top + v * s.box.h];
}
/** Screen point at target meters (x, y above the target's bottom edge) on a paper target. */
const onPaper = (s: Sprite, x: number, y: number): [number, number] => [s.box.left + ((x + 0.6667) / 1.3333) * s.box.w, s.box.top + ((1.96 - 0.98 - y) / 2) * s.box.h];

/** Random numbers all 0: the start beep comes at its earliest, 2.4 s in. */
function started(): Game {
  const g = new Game(pack, 'stage-1', { random: () => 0 });
  for (let i = 0; i < 4 * 60; i++) g.update(DT);
  return g;
}
const sprites = (g: Game, id: string) => g.sprites().filter((s) => s.id === id && !s.animation.endsWith('-turn') && !s.animation.endsWith('-fall'));

describe('practical-shooting targets', () => {
  it('score every hit by zone: A 5, C 3, D 1; paper takes two hits', () => {
    const g = started();
    const papers = sprites(g, 'paper-classic').sort((a, b) => a.box.left - b.box.left);
    const [p1, p2] = papers;
    let before = g.score;
    expect(g.strike(...onPaper(p1!, 0, 0.35))).toBe('hit'); // body A
    expect(g.score - before).toBe(5);
    before = g.score;
    expect(g.strike(...onPaper(p1!, 0.12, 0.1))).toBe('kill'); // C, second hit neutralizes it
    expect(g.score - before).toBe(3);
    before = g.score;
    expect(g.strike(...onPaper(p2!, 0.2, 0.3))).toBe('hit'); // D
    expect(g.score - before).toBe(1);
  });

  it('a no-shoot costs 10', () => {
    const g = started();
    g.strike(...aim(sprites(g, 'paper-classic')[0]!)); // some points to lose
    const ns = sprites(g, 'no-shoot-classic')[0]!;
    const before = g.score;
    expect(g.strike(ns.box.left + ns.box.w / 2, ns.box.top + ns.box.h * 0.3)).toBe('friendly');
    expect(g.score).toBe(Math.max(0, before - 10));
  });

  it('steel falls to one hit', () => {
    const g = started();
    const before = g.score;
    expect(g.strike(...aim(sprites(g, 'popper')[0]!))).toBe('kill');
    expect(g.strike(...aim(sprites(g, 'plate')[0]!))).toBe('kill');
    expect(g.score - before).toBe(10);
  });

  it('a wall blocks shots except through its port', () => {
    const g = started();
    const wall = g.sprites().find((s) => s.kind === 'barrier' && s.animation === 'port-wall')!;
    expect(g.strike(wall.box.left + wall.box.w * 0.25, wall.box.top + wall.box.h * 0.6)).toBe('cover');
    // The target behind the wall: its A zone shows through the port.
    const behind = sprites(g, 'paper-classic').find((s) => s.depth > 0.8)!;
    const [x, y] = onPaper(behind, 0, 0.35);
    const u = (x - wall.box.left) / wall.box.w, v = (y - wall.box.top) / wall.box.h;
    expect(Math.abs(u - 0.545)).toBeLessThan(0.1);
    expect(Math.abs(v - 0.382)).toBeLessThan(0.085);
    expect(g.strike(x, y)).toBe('hit');
  });

  it('a clean run shoots both positions and never a no-shoot', () => {
    const g = new Game(pack, 'stage-1', { random: () => 0 });
    for (let f = 0; f < 60 * 60 && g.phase === 'playing'; f++) {
      g.update(DT);
      if (f % 8) continue;
      if (g.ammo === 0) {
        if (!g.reloading) g.strike(RELOAD_SPOT.left + 0.05, RELOAD_SPOT.top + 0.05);
        continue;
      }
      const t = g.sprites().find((s) => s.kind === 'target' && s.alpha === 1 && !s.animation.endsWith('-show') && !s.animation.endsWith('-turn') && !s.animation.endsWith('-fall'));
      if (!t) continue;
      // Paper behind the wall: through the port; the rest: centre of A or the steel.
      g.strike(...(t.id.startsWith('paper-classic') ? onPaper(t, 0, 0.35) : aim(t)));
    }
    expect(g.phase).toBe('complete');
    const s = g.summary!;
    expect(s.kills).toBe(11); // 3 paper and 2 steel at the start box; 3 paper, 2 steel and the swinger at the second position
    expect(s.score).toBeGreaterThanOrEqual(70); // 7 paper x 2 hits, 4 steel, at 5 for A; the moving swinger may take a C
    const m = s.match!;
    expect(m.style).toBe('hit_factor');
    expect([m.misses, m.noShoots, m.penalties]).toEqual([0, 0, 0]);
    expect(m.points).toBe(s.score);
    expect(m.hitFactor).toBeCloseTo(m.points / m.time, 3);
    expect(m.splits).toHaveLength(s.shots - 1);
    expect(m.first).toBeGreaterThan(0);
  });
});

describe('match scoring', () => {
  it('waits for the beep: shots before it do not count, and the timer starts at it', () => {
    const g = new Game(pack, 'stage-1', { random: () => 0 });
    for (let i = 0; i < 60; i++) g.update(DT);
    expect(g.hud().standby).toBe(true);
    expect(g.messages.map((m) => m.text)).toEqual(['Shooter ready', 'Standby']);
    // Targets already stand there, but a shot now is ignored and uses no round.
    expect(sprites(g, 'paper-classic').length).toBe(3);
    expect(g.strike(...aim(sprites(g, 'popper')[0]!))).toBe('ignored');
    let beeped = false;
    for (let i = 0; i < 120; i++) {
      g.update(DT);
      if (g.drain().some((o) => o.type === 'tone' && o.name === 'beep')) beeped = true;
    }
    expect(beeped).toBe(true);
    expect(g.hud().standby).toBe(false);
    expect(g.hud().stageTime).toBeGreaterThan(0);
    expect(g.hud().timeLeft).toBeGreaterThan(19);
    expect(g.strike(...aim(sprites(g, 'popper')[0]!))).toBe('kill');
  });

  it('hit factor: targets left standing are misses, a no-shoot is a penalty and no wound', () => {
    const g = started();
    const p = sprites(g, 'paper-classic').sort((a, b) => a.box.left - b.box.left)[0]!;
    g.strike(...onPaper(p, 0, 0.35));
    g.strike(...onPaper(p, 0, 0.35));
    const ns = sprites(g, 'no-shoot-classic')[0]!;
    g.strike(ns.box.left + ns.box.w / 2, ns.box.top + ns.box.h * 0.3);
    expect(g.health).toBe(g.rules.player.health);
    for (let i = 0; i < 60 * 60 && g.phase === 'playing'; i++) g.update(DT);
    const m = g.summary!.match!;
    // 18 hits needed over both positions (paper 2, steel 1); 2 made.
    expect(m.misses).toBe(16);
    expect(m.noShoots).toBe(1);
    expect(m.zones).toEqual({ A: 2 });
    expect(m.points).toBe(10);
    expect(m.penalties).toBe(16 * 10 + 10);
    expect(m.hitFactor).toBe(0); // never below zero
  });

  it('time plus: time, points down and penalties make the final time', () => {
    const g = new Game(pack, 'stage-2', { random: () => 0 });
    for (let i = 0; i < 4 * 60; i++) g.update(DT);
    const t = sprites(g, 'paper-defensive').sort((a, b) => a.box.left - b.box.left)[1]!;
    expect(g.strike(...onPaper(t, 0, 0.36))).toBe('hit'); // -0
    for (let i = 0; i < 30; i++) g.update(DT);
    expect(g.strike(...onPaper(t, 0.2, 0.05))).toBe('kill'); // -3
    for (let i = 0; i < 60 * 60 && g.phase === 'playing'; i++) g.update(DT);
    const m = g.summary!.match!;
    expect(m.style).toBe('time_plus');
    expect(m.pointsDown).toBe(3);
    expect(m.misses).toBe(8); // 3 paper x 2 + 2 plates
    expect(m.first).toBeCloseTo(1.6, 1); // the beep comes at 2.4 s, the first shot at 4
    expect(m.time).toBeCloseTo(2.1, 1);
    expect(m.final).toBeCloseTo(m.time + 3 + 8 * 5, 2);
    expect(m.splits).toEqual([0.5]);
  });
});
