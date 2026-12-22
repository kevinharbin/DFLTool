import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { laserTint, validatePack } from '@dfl/schema';
import { routeCam } from '@dfl/engine';

import { levelText, MESSAGE_SWATCHES, moveStart, newEvent, travelRoute, newLevel, pathDepths, pinDepths, startOf, pointerTarget, sceneSpan, shiftEvent, sortEvents, spawnPos, EVENT_TYPES, type Ev, type SceneJ } from '../src/editor/model.ts';

const scene = (events: Ev[]): SceneJ => ({ id: 's', background: [{ image: 'a.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events });

describe('editor model', () => {
  it('places a spawn along its path, then along a later move from where it was', () => {
    const s = scene([
      { t: 1, type: 'spawn', actor: 'a', at: [0, 0.5], tag: 'x', path: [{ t: 0, x: 0, y: 0.5 }, { t: 2, x: 1, y: 0.5 }] },
      { t: 2, type: 'move', target: 'x', path: [{ t: 1, x: 0.5, y: 0 }] },
    ]);
    const sp = s.events[0]!;
    expect(spawnPos(s, sp, 1).x).toBeCloseTo(0);
    expect(spawnPos(s, sp, 1.5).x).toBeCloseTo(0.25);
    // At the move (t 2) it is at x 0.5, and goes to (0.5, 0) over one second.
    expect(spawnPos(s, sp, 2).x).toBeCloseTo(0.5);
    expect(spawnPos(s, sp, 2.5).y).toBeCloseTo(0.25);
    expect(spawnPos(s, sp, 9).y).toBeCloseTo(0);
  });

  it('keeps the order of events at the same time when sorting', () => {
    const s = scene([
      { t: 3, type: 'sound', sfx: 'a' },
      { t: 1, type: 'sound', sfx: 'b' },
      { t: 1, type: 'sound', sfx: 'c' },
    ]);
    sortEvents(s);
    expect(s.events.map((e) => e.sfx)).toEqual(['b', 'c', 'a']);
  });

  it('moves a path with its spawn point', () => {
    const e: Ev = { t: 0, type: 'spawn', at: [0.1, 0.2], path: [{ t: 0, x: 0.1, y: 0.2 }] };
    shiftEvent(e, 0.1, -0.1);
    expect(e.at).toEqual([0.2, 0.1]);
    expect((e.path as { x: number }[])[0]!.x).toBe(0.2);
  });

  it('dragging a spawn moves its start and leaves the rest of its path fixed', () => {
    const e: Ev = { t: 0, type: 'spawn', at: [0.1, 0.2], path: [{ t: 0, x: 0.1, y: 0.2 }, { t: 2, x: 0.6, y: 0.2 }, { t: 4, x: 0.6, y: 0.5 }] };
    moveStart(e, 0.1, -0.1);
    expect(e.at).toEqual([0.2, 0.1]);
    expect(e.path).toEqual([{ t: 0, x: 0.2, y: 0.1 }, { t: 2, x: 0.6, y: 0.2 }, { t: 4, x: 0.6, y: 0.5 }]);
    // A path that starts later does not begin at the spawn point: none of it moves.
    const f: Ev = { t: 0, type: 'spawn', at: [0.1, 0.2], path: [{ t: 1, x: 0.1, y: 0.2 }, { t: 3, x: 0.5, y: 0.2 }] };
    moveStart(f, 0.1, 0);
    expect((f.path as { x: number }[]).map((k) => k.x)).toEqual([0.1, 0.5]);
  });

  it('reads validator pointers', () => {
    expect(pointerTarget('/scenes/2/events/5/actor')).toEqual({ scene: 2, event: 5 });
    expect(pointerTarget('/scenes/0/camera/1')).toEqual({ scene: 0, camera: 1 });
    expect(pointerTarget('/name')).toBeNull();
  });

  it('spans the scene to past its last event', () => {
    expect(sceneSpan(scene([{ t: 14, type: 'message', text: 'x', duration: 3 }]))).toBe(19);
    expect(sceneSpan({ ...scene([]), duration: 30 })).toBe(30);
  });

  it('makes new levels and events that pass the pack check', () => {
    const dir = resolve(import.meta.dirname, '../../../packs/hangar-demo');
    const files = new Map<string, Uint8Array>();
    const add = (f: string) => files.set(f, readFileSync(resolve(dir, f)));
    const walk = (sub: string) => {
      for (const n of readdirSync(resolve(dir, sub), { withFileTypes: true })) {
        const p = sub ? `${sub}/${n.name}` : n.name;
        if (n.isDirectory()) walk(p);
        else add(p);
      }
    };
    walk('');
    const r0 = validatePack(files);
    const pack = r0.pack!;
    const ids = {
      actors: [...pack.actors.keys()],
      enemies: [...pack.actors.values()].filter((a) => a.kind === 'enemy').map((a) => a.id),
      pickups: pack.pickups?.pickups.map((p) => p.id) ?? [],
      weapons: pack.weapons?.weapons.map((w) => w.id) ?? [],
      grenades: !!pack.weapons?.grenade,
      sfx: Object.keys(pack.audio?.sfx ?? {}),
      music: Object.keys(pack.audio?.music ?? {}),
      particles: Object.keys(pack.particles?.presets ?? {}),
      sheets: [...pack.sheets.values()].map((s) => ({ id: s.id, anims: Object.keys(s.animations) })),
    };
    const first = pack.levels.get('level-1')!;
    const lv = newLevel('test-level', 'Test', first.scenes[0]!.background);
    const sc = lv.scenes[0]!;
    sc.events.push({ ...newEvent('spawn', 1, sc, ids), tag: 'a1' });
    for (const t of EVENT_TYPES) if (t !== 'spawn' && t !== 'end_scene') sc.events.push(newEvent(t, 2, sc, ids));
    sc.events.push(newEvent('end_scene', 9, sc, ids));
    files.set('levels/test-level.json', new TextEncoder().encode(levelText(lv)));
    const r = validatePack(files);
    const errors = r.messages.filter((m) => m.severity === 'error');
    expect(errors).toEqual([]);
  });
});

describe('message swatches', () => {
  it('leave out the strong reds and greens the laser detector looks for', () => {
    for (const c of MESSAGE_SWATCHES) expect([c, laserTint(c)]).toEqual([c, null]);
  });
});

describe('path depths', () => {
  it("a point without its own depth takes the point before's, as the game does; the first takes the spawn's", () => {
    const path = [{ t: 0, x: 0.5, y: 0.6 }, { t: 5, x: 0.5, y: 0.7, depth: 0.3 }, { t: 6, x: 0.6, y: 0.7 }];
    expect(pathDepths(path, 0.8)).toEqual([0.8, 0.3, 0.3]);
    pinDepths(path, 0.8);
    expect(path.map((p) => p.depth)).toEqual([0.8, 0.3, 0.3]);
  });

  it('an actor shows first at its path start when the path starts at once, else where it spawns', () => {
    expect(startOf({ at: [0.45, 0.65], depth: 0.55, path: [{ t: 0, x: 0.62, y: 0.65 }] })).toEqual({ at: [0.62, 0.65], depth: 0.55 });
    expect(startOf({ at: [0.45, 0.65], depth: 0.55, path: [{ t: 1, x: 0.62, y: 0.65, depth: 0.4 }] })).toEqual({ at: [0.45, 0.65], depth: 0.55 });
    expect(startOf({ at: [0.45, 0.65] })).toEqual({ at: [0.45, 0.65], depth: 0.5 });
  });

  it('travels from one station to the next as the game does: through the way\'s via points, own way for a branch', () => {
    const sc = (id: string, at: [number, number], extra: Record<string, unknown> = {}): SceneJ => ({ ...scene([]), id, station: { at, heading: 0, ...extra } });
    const level = { id: 'l', name: 'L', world: { kit: 'canyon', speed: 5 }, scenes: [sc('a', [0, 0]), sc('b', [0, 40], { via: [[10, 20]] }), sc('c', [0, 80], { arrive_from: { a: { via: [[-10, 40]] } } })] };
    expect(travelRoute({ ...level, world: undefined }, 0, 1)).toBeNull();
    const r = travelRoute(level, 0, 1)!;
    expect(r.speed).toBe(5);
    const start = routeCam(r, 0), end = routeCam(r, r.time);
    expect([start.x, start.z]).toEqual([0, 0]);
    expect(end.x).toBeCloseTo(0);
    expect(end.z).toBeCloseTo(40);
    // Through its via point: east of the straight line on the way.
    expect(Math.max(...Array.from({ length: 50 }, (_, k) => routeCam(r, (r.time * k) / 49).x))).toBeGreaterThan(5);
    // A branch's own way (arrive_from) goes west.
    const b = travelRoute(level, 0, 2)!;
    expect(Math.min(...Array.from({ length: 50 }, (_, k) => routeCam(b, (b.time * k) / 49).x))).toBeLessThan(-5);
  });
});
