// Enemies dropping pickups: an actor's drops (each with a chance, at most one), and a spawn's drop.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, type Sprite } from '../src/index.ts';

const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
function files(extra: Record<string, unknown> = {}) {
  const f = new Map<string, Uint8Array>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else f.set(relative(dir, p).split(sep).join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  for (const [k, v] of Object.entries(extra)) f.set(k, new TextEncoder().encode(JSON.stringify(v)));
  return f;
}
const grunt = JSON.parse(readFileSync(join(dir, 'actors/grunt.json'), 'utf8'));

function pack(spawn: Record<string, unknown> = {}, drops?: unknown[]) {
  const r = validatePack(
    files({
      ...(drops ? { 'actors/grunt.json': { ...grunt, drops } } : {}),
      'levels/arena.json': {
        schema: 1,
        id: 'arena',
        name: 'Arena',
        scenes: [{ id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'spawn', actor: 'grunt', at: [0.5, 0.65], ...spawn }, { t: 0.5, type: 'hold', until: 'clear', max_hold: 60 }, { t: 30, type: 'end_scene' }] }],
      },
    }),
  );
  return r;
}

const body = (s: Sprite): [number, number] => [s.box.left + 0.5 * s.box.w, s.box.top + 0.6 * s.box.h];

/** Plays until the grunt is up, shoots it dead, and returns the pickups on screen just after. */
function kill(random: number, spawn: Record<string, unknown> = {}, drops?: unknown[]) {
  const g = new Game(pack(spawn, drops).pack!, 'arena', { random: () => random });
  let killed = false;
  for (let i = 0; i < 60 * 10 && !killed; i++) {
    g.update(1 / 60);
    g.drain();
    g.health = g.rules.player.health;
    const e = g.sprites().find((s) => s.kind === 'enemy' && !s.animation.startsWith('die'));
    if (e && i % 10 === 0) {
      if (g.ammo === 0) g.press('reload', 0.95, 0.95);
      else killed = g.strike(...body(e)) === 'kill';
    }
  }
  expect(killed).toBe(true);
  g.update(1 / 60);
  return { g, picks: g.sprites().filter((s) => s.kind === 'pickup') };
}

describe('drops', () => {
  it("a spawn's drop always falls, standing on the ground where the enemy stood, and can be collected", () => {
    const { g, picks } = kill(0.99, { drop: 'health-pack' });
    expect(picks.map((p) => p.id)).toEqual(['health-pack']);
    const b = picks[0]!.box;
    expect(b.top + b.h).toBeCloseTo(0.65, 2);
    expect(b.left + b.w / 2).toBeCloseTo(0.5, 2);
    g.health = 50;
    expect(g.strike(b.left + b.w / 2, b.top + b.h / 2)).toBe('pickup');
    expect(g.health).toBe(75);
  });

  it("an actor's drops: the first whose chance comes up, at most one", () => {
    const drops = [{ pickup: 'shotgun', chance: 0.5 }, { pickup: 'health-pack' }];
    expect(kill(0.3, {}, drops).picks.map((p) => p.id)).toEqual(['shotgun']);
    expect(kill(0.7, {}, drops).picks.map((p) => p.id)).toEqual(['health-pack']);
    expect(kill(0.7, {}, [{ pickup: 'shotgun', chance: 0.5 }]).picks).toEqual([]);
    expect(kill(0.3).picks).toEqual([]);
  });

  it("a spawn's drop takes the place of the actor's drops", () => {
    expect(kill(0.1, { drop: 'health-pack' }, [{ pickup: 'shotgun' }]).picks.map((p) => p.id)).toEqual(['health-pack']);
  });

  it('the pack check finds drops naming no pickup', () => {
    const r = pack({ drop: 'nothing' }, [{ pickup: 'nope' }]);
    const refs = r.messages.filter((m) => m.code === 'ref/missing').map((m) => m.path);
    expect(refs.sort()).toEqual(['/drops/0/pickup', '/scenes/0/events/0/drop']);
  });
});
