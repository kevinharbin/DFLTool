// 3D world levels: scenes laid out in front of stations, the camera travelling the route between them.
import { FLAT } from '../../schema/test/helpers.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sceneLinks, validatePack, type Pack, type Sheet } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { blastZone, coverPolys, Game, sceneOfWorld, scenePoint, groundY, inPoly, legOf, levelPaths, levelRoute, makeRoute, project, projectScene, projectWorld, propCoverAt, RELOAD_SPOT, routeCam, sceneCam, spriteBox, spriteBox3, stationCam, unprojectScene, type Cam3, type Outgoing } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

function loadDemo(extra: Record<string, unknown> = {}): { pack: Pack | null; messages: { code: string; severity: string }[] } {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const files = readPackDir(dir, { extra: FLAT });
  for (const [f, v] of Object.entries(extra)) files.set(f, new TextEncoder().encode(JSON.stringify(v)));
  const r = validatePack(files);
  return { pack: r.pack, messages: r.messages };
}

const W = { speed: 6, turn_rate: 90, eye: 1.7, fov: 55 };
const station = (x: number, z: number, heading = 0) => stationCam({ at: [x, z], heading, pitch: 0, via: [] }, W);
const sheet = { grid: { frame_w: 100, frame_h: 200 } } as unknown as Sheet;

describe('world projection', () => {
  it('sceneOfWorld is the reverse of scenePoint, and null behind the station or out of depth reach', () => {
    const f = station(12, -40, 135);
    for (const [x, y, d] of [[0.5, 0.5, 0.5], [0.2, 0.7, 0.1], [0.9, 0.3, 0.9], [0.4, 0.66, 0.45]] as const) {
      const q = sceneOfWorld(f, scenePoint(f, x, y, d))!;
      expect(q.x).toBeCloseTo(x, 9);
      expect(q.y).toBeCloseTo(y, 9);
      expect(q.depth).toBeCloseTo(d, 9);
    }
    const behind = scenePoint(f, 0.5, 0.5, 0.5);
    expect(sceneOfWorld(f, [2 * f.x - behind[0], behind[1], 2 * f.z - behind[2]])).toBeNull();
    const far = scenePoint(f, 0.5, 0.5, 1);
    expect(sceneOfWorld(f, [f.x + (far[0] - f.x) * 1.5, far[1], f.z + (far[2] - f.z) * 1.5])).toBeNull();
  });

  it('from its station, a scene looks exactly as it would flat', () => {
    const f = station(12, -40, 135);
    for (const [x, y, d] of [[0.5, 0.5, 0.5], [0.2, 0.7, 0.1], [0.9, 0.3, 0.9], [0.4, 0.66, 0.45]] as const) {
      const a = projectScene(f, f, x, y, d), b = project({ x: 0.5, y: 0.5, zoom: 1 }, x, y, d);
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.y).toBeCloseTo(b.y, 9);
      const ba = spriteBox3(f, f, sheet, x, y, d, 0.3), bb = spriteBox({ x: 0.5, y: 0.5, zoom: 1 }, sheet, x, y, d, 0.3);
      expect([ba.left, ba.top, ba.w, ba.h].map((v) => v.toFixed(9))).toEqual([bb.left, bb.top, bb.w, bb.h].map((v) => v.toFixed(9)));
    }
  });

  it('a camera key moves the camera, and nearer things shift more', () => {
    const f = station(0, 0);
    const cam = sceneCam(f, { x: 0.6, y: 0.5, zoom: 1 });
    expect(cam.x).toBeGreaterThan(f.x);
    const near = projectScene(cam, f, 0.5, 0.5, 0.1).x, far = projectScene(cam, f, 0.5, 0.5, 0.9).x;
    expect(near).toBeLessThan(far);
    expect(far).toBeLessThan(0.5);
  });

  it('a screen point unprojects back to the scene position', () => {
    const f = station(5, 5, 30);
    const cam: Cam3 = { ...f, x: f.x + 1.3, z: f.z - 2, yaw: f.yaw + 0.2, zoom: 1.2 };
    const p = projectScene(cam, f, 0.3, 0.62, 0.4);
    const q = unprojectScene(cam, f, p.x, p.y, 0.4);
    expect(q.x).toBeCloseTo(0.3, 9);
    expect(q.y).toBeCloseTo(0.62, 9);
  });

  it('things behind the camera are off screen', () => {
    const f = station(0, 0);
    const behind: Cam3 = { ...f, z: 40 };
    expect(projectScene(behind, f, 0.5, 0.5, 0.5).k).toBe(0);
  });

  it('ground y puts feet on the floor at eye height below', () => {
    const f = station(0, 0);
    // Level gaze: 1.7 m below the eye at 10 m (depth 0.5), with a 55 degree view.
    expect(groundY(f, 0.5)).toBeCloseTo(0.5 + 1.7 / (2 * 10 * Math.tan((27.5 * Math.PI) / 180)), 9);
    expect(groundY(f, 0.1)).toBeGreaterThan(groundY(f, 0.9));
  });
});

describe('routes', () => {
  it('a straight run takes its length at speed, plus the ramps, and ends at the station', () => {
    const r = makeRoute(station(0, 0), station(0, 30), [], 6, 90);
    expect(r.turnIn).toBe(0);
    expect(r.time).toBeCloseTo(0.8 + 30 / 6, 6);
    const mid = routeCam(r, r.time / 2);
    expect(mid.z).toBeCloseTo(15, 0);
    const end = routeCam(r, r.time);
    expect([end.x, end.z, end.yaw]).toEqual([0, 30, 0]);
  });

  it('turning on the spot takes the angle over the turn rate', () => {
    const r = makeRoute(station(0, 0, 0), station(0, 0, 90), [], 6, 90);
    expect(r.travel).toBe(0);
    expect(r.time).toBeCloseTo(1, 6);
    expect(routeCam(r, 0.5).yaw).toBeCloseTo(Math.PI / 4, 6);
    expect(routeCam(r, 1).yaw).toBeCloseTo(Math.PI / 2, 6);
  });

  it('turns toward the way first, faces along it, then turns to the new heading', () => {
    const r = makeRoute(station(0, 0, 0), station(20, 0, 180), [], 5, 90);
    expect(r.turnIn).toBeCloseTo(1, 6); // north to east
    expect(r.turnOut).toBeCloseTo(1, 6); // east to south
    const mid = routeCam(r, r.turnIn + r.travel / 2);
    expect(mid.yaw).toBeCloseTo(Math.PI / 2, 2);
    expect(mid.x).toBeCloseTo(10, 0);
  });

  it('passes through its via points', () => {
    const r = makeRoute(station(0, 0), station(0, 40), [[10, 20]], 6, 90);
    const near = Array.from({ length: 200 }, (_, i) => routeCam(r, (r.time * i) / 199)).some((c) => Math.hypot(c.x - 10, c.z - 20) < 0.6);
    expect(near).toBe(true);
  });
});

describe('world levels', () => {
  it('the demo world levels load with no problems', () => {
    const { pack, messages } = loadDemo();
    expect(messages).toEqual([]);
    for (const id of ['canyon-run', 'hangar-turns', 'city-blocks']) expect(pack!.levels.get(id)?.world).toBeTruthy();
  });

  it('every scene needs a station; a flat scene needs a background', () => {
    const base = { schema: 1, name: 'T', scenes: [{ id: 'a', camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [] }] };
    const { messages } = loadDemo({ 'levels/w.json': { ...base, id: 'w', world: { kit: 'canyon' } }, 'levels/f.json': { ...base, id: 'f' } });
    expect(messages.map((m) => m.code)).toEqual(expect.arrayContaining(['world/no-station', 'scene/no-background']));
  });

  it('clearing a scene travels to the next station, ignoring shots on the way, and arrives at its camera', () => {
    const { pack } = loadDemo();
    const g = new Game(pack!, 'canyon-run', { random: () => 0.99 });
    const DT = 1 / 60;
    let travelled = false;
    for (let f = 0; f < 60 * 90 && g.sceneIndex === 0; f++) {
      g.update(DT);
      if (f % 6) continue;
      if (g.ammo === 0) g.strike(RELOAD_SPOT.left + 0.05, RELOAD_SPOT.top + 0.05);
      const t = g.sprites().find((s) => s.kind === 'enemy' && s.alpha === 1);
      if (t) g.strike(t.box.left + t.box.w / 2, t.box.top + t.box.h * 0.4);
    }
    expect(g.sceneIndex).toBe(1);
    const tr = g.transition();
    expect(tr?.kind).toBe('travel');
    expect(g.strike(0.5, 0.5)).toBe('ignored');
    // The HUD says so: the rounds and pickups are shown muted until the camera arrives.
    expect(g.hud().holdFire).toBe(true);
    const start = g.cam3()!;
    while (g.transition()) {
      g.update(DT);
      travelled ||= Math.hypot(g.cam3()!.x - start.x, g.cam3()!.z - start.z) > 10;
    }
    expect(travelled).toBe(true);
    const at = g.cam3()!, want = g.frame()!;
    expect(at.x).toBeCloseTo(want.x, 6);
    expect(at.z).toBeCloseTo(want.z, 6);
    expect(at.yaw).toBeCloseTo(want.yaw, 6);
    expect(g.hud().holdFire).toBe(false);
  });

  it('a prop in the line of fire stops shots at what is behind it', () => {
    const f = station(0, 0);
    // A crate 6 m ahead: a shot at it meets it about 5.35 m out; over it or beside it, nothing.
    const crate = [{ type: 'crate', at: [0, 6] as [number, number], heading: 0, scale: 1 }];
    const p = projectWorld(f, [0, 0.6, 6]);
    expect(propCoverAt(f, crate, p.x, p.y)).toBeCloseTo(5.35, 1);
    expect(propCoverAt(f, crate, p.x, 0.2)).toBe(Infinity);
    expect(propCoverAt(f, crate, 0.9, p.y)).toBe(Infinity);
    // Turned and scaled: a container lying across the view is wide, and twice the size is twice as tall.
    const c = [{ type: 'container', at: [0, 12] as [number, number], heading: 90, scale: 2 }];
    expect(propCoverAt(f, c, projectWorld(f, [5, 1, 12]).x, projectWorld(f, [5, 1, 12]).y)).toBeLessThan(12);
    expect(propCoverAt(f, c, projectWorld(f, [0, 4.8, 12]).x, projectWorld(f, [0, 4.8, 12]).y)).toBeLessThan(12);

    // In a game: an enemy crouched behind a crate is cover low down, and a hit over the top.
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon', props: crate },
      scenes: [{ id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'spawn', actor: 'grunt', at: [0.5, groundY(f, 0.5)], depth: 0.5 }, { t: 0.1, type: 'hold', until: 'clear', max_hold: 30 }] }],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w');
    for (let k = 0; k < 120; k++) g.update(1 / 60);
    const s = g.sprites().find((x) => x.id === 'grunt')!;
    expect(s.dist).toBeCloseTo(10, 6);
    const cx = s.box.left + s.box.w / 2;
    expect(g.strike(cx, s.box.top + s.box.h * 0.85)).toBe('cover');
    expect(['hit', 'kill']).toContain(g.strike(cx, s.box.top + s.box.h * 0.25));
  });

  it('cover polygons show exactly where shots meet a prop', () => {
    // Several props, turned and scaled, some reaching behind the camera; seen from a few cameras.
    const props = [
      { type: 'crate', at: [0, 6] as [number, number], heading: 0, scale: 1 },
      { type: 'container', at: [3, 12] as [number, number], heading: 70, scale: 1.5 },
      { type: 'wreck', at: [-6, 20] as [number, number], heading: 200, scale: 1 },
      { type: 'tree', at: [1.5, 2] as [number, number], heading: 0, scale: 1 },
      { type: 'car', at: [0.5, -1] as [number, number], heading: 30, scale: 1 },
    ];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let inside = 0, n = 0;
    for (const cam of [station(0, 0), { ...station(1, 0, 20), pitch: -0.15, zoom: 1.6 }, { ...station(-2, 3, -30), y: 3 }]) {
      for (const dist of [4, 9, 15, 40]) {
        const polys = coverPolys(cam, props, dist);
        for (let i = 0; i < 1500; i++) {
          const x = rnd(), y = rnd(), d = propCoverAt(cam, props, x, y);
          // Skip points right on an edge, where rounding may go either way.
          if (Math.abs(d - dist) < 0.02) continue;
          const shown = polys.some((p) => inPoly(p, x, y));
          if (shown !== d < dist) {
            const near = [-1e-3, 1e-3].some((e) => polys.some((p) => inPoly(p, x + e, y)) !== shown || polys.some((p) => inPoly(p, x, y + e)) !== shown);
            if (!near) expect({ x, y, d, dist, shown }).toBe('consistent');
          }
          inside += shown ? 1 : 0;
          n++;
        }
      }
    }
    // Some of the screen is covered and some is not.
    expect(inside).toBeGreaterThan(n * 0.05);
    expect(inside).toBeLessThan(n * 0.95);
  });

  it("a barrel's blast reaches its radius in meters all round, and its zone on the map is that circle", () => {
    const f = station(0, 0);
    // The barrel 10 m ahead; grunts around it at spots in the world ([x, z] m): beside it, in front, and
    // out of reach to the side and straight behind it (where, on screen, it is right over the barrel).
    const at = (x: number, z: number) => sceneOfWorld(f, [x, 0, z])!;
    const spots: [number, number, boolean][] = [[1.5, 10, true], [-1.2, 11, true], [1, 8.6, true], [4.5, 10, false], [0, 16, false], [-3.2, 12.5, false]];
    const spawn = (actor: string, x: number, z: number) => {
      const q = at(x, z);
      return { t: 0, type: 'spawn', actor, at: [q.x, q.y], depth: q.depth };
    };
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon', props: [] },
      scenes: [{ id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [spawn('barrel', 0, 10), ...spots.map(([x, z]) => spawn('grunt', x, z)), { t: 0.1, type: 'hold', until: 'clear', max_hold: 30 }] }],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const def = pack!.actors.get('barrel')!;
    expect(def.explode!.radius_m).toBe(2.5);
    const b0 = at(0, 10);
    const zone = blastZone(f, b0.x, b0.y, b0.depth, def.explode!.radius_m!);
    const inside = (p: [number, number]) => {
      let c = false;
      for (let i = 0, j = zone.length - 1; i < zone.length; j = i++) {
        const [xi, zi] = zone[i]!, [xj, zj] = zone[j]!;
        if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c;
      }
      return c;
    };
    // The zone on the map: the circle round it, the near grunts' feet inside, the far ones' outside.
    for (const [x, z, hit] of spots) expect([x, z, inside([x, z])]).toEqual([x, z, hit && Math.hypot(x, z - 10) < 2.5]);
    const g = new Game(pack!, 'w', { random: () => 0.99 });
    for (let k = 0; k < 30; k++) g.update(1 / 60);
    const b = g.sprites().find((s) => s.id === 'barrel')!;
    expect(g.strike(b.box.left + b.box.w / 2, b.box.top + 0.755 * b.box.h)).toBe('kill');
    for (let k = 0; k < 60; k++) g.update(1 / 60);
    // The grunts in reach died; the ones out of reach did not, the one behind it on screen included.
    expect(g.kills).toBe(spots.filter((s) => s[2]).length);
  });

  it('a blast does not go through walls, columns or barriers', () => {
    const f = station(0, 0);
    const at = (x: number, z: number) => sceneOfWorld(f, [x, 0, z])!;
    const spawn = (actor: string, x: number, z: number, tag?: string) => {
      const q = at(x, z);
      return { t: 0, type: 'spawn', actor, at: [q.x, q.y], depth: q.depth, ...(tag ? { tag } : {}) };
    };
    // The barrel 12 m out; grunts 1.8 m off it: in the open, behind a column, behind a wall, behind a barrier.
    const bar = at(-0.9, 13.1);
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon', props: [{ type: 'pillar', at: [0.9, 12], heading: 0, scale: 1 }] },
      scenes: [{
        id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }],
        barriers: [{ sprite: { sheet: 'barriers-sheet', animation: 'concrete' }, at: [bar.x, bar.y], depth: bar.depth, height: 0.3 }],
        events: [spawn('barrel', 0, 12), spawn('grunt', -1.7, 11, 'open'), spawn('grunt', 1.8, 12, 'column'), spawn('grunt', 0.9, 13.5, 'wall'), spawn('grunt', -1.6, 14, 'barrier'), { t: 0.1, type: 'hold', until: 'clear', max_hold: 30 }],
      }],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w', { random: () => 0.99 });
    g.setOccluders([[[0.3, 13], [1.5, 13]]]);
    for (let k = 0; k < 30; k++) g.update(1 / 60);
    const b = g.sprites().find((s) => s.id === 'barrel')!;
    expect(g.strike(b.box.left + b.box.w / 2, b.box.top + 0.755 * b.box.h)).toBe('kill');
    for (let k = 0; k < 60; k++) g.update(1 / 60);
    // Only the one in the open.
    expect(g.kills).toBe(1);
  });

  it('a grenade still on its fuse as the camera travels on goes off on the way, where it landed', () => {
    const f = station(0, 0);
    const q = sceneOfWorld(f, [0, 0, 10])!;
    // The next station is 30 m behind, facing the other way: its own grunt stands at the same spot on the picture.
    const lv = {
      schema: 1, id: 'w', name: 'W', loadout: { grenades: 1 }, world: { kit: 'canyon', props: [] },
      scenes: [
        { id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'spawn', actor: 'grunt', at: [q.x, q.y], depth: q.depth }, { t: 1.2, type: 'end_scene' }] },
        { id: 'b', station: { at: [0, -30], heading: 180 }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'spawn', actor: 'grunt', at: [q.x, q.y], depth: q.depth, escape: 30 }, { t: 0.5, type: 'hold', until: 'clear', max_hold: 30 }] },
      ],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w', { random: () => 0.99 });
    const travelling = () => (g as unknown as { trans: { kind: string } | null }).trans?.kind === 'travel';
    const out: Outgoing[] = [];
    const step = (n: number) => {
      for (let k = 0; k < n; k++) {
        g.update(1 / 60);
        out.push(...g.drain());
      }
    };
    step(60);
    expect(g.press('grenade', 0.1, 1.08)).toBe('arm');
    const s = g.sprites().find((x) => x.id === 'grunt')!;
    expect(g.strike(s.box.left + s.box.w / 2, s.box.top + 0.6 * s.box.h)).toBe('grenade');
    step(18); // the scene ends; the camera sets off
    expect(travelling()).toBe(true);
    expect(g.kills).toBe(0);
    step(30); // the fuse runs out on the way
    expect(g.kills).toBe(1);
    expect(out.filter((o) => o.type === 'tone' && o.name === 'explode')).toHaveLength(1);
    step(600); // at the next station, its grunt is untouched
    expect(travelling()).toBe(false);
    expect(g.kills).toBe(1);
    expect(g.sprites().filter((x) => x.id === 'grunt' && !x.animation.startsWith('die'))).toHaveLength(1);
  });

  it('a grenade bursts on what it lands on and reaches round it in meters, not whatever is behind it on screen', () => {
    const f = station(0, 0);
    const at = (x: number, z: number) => sceneOfWorld(f, [x, 0, z])!;
    const spawn = (tag: string, x: number, z: number) => {
      const q = at(x, z);
      return { t: 0, type: 'spawn', actor: 'grunt', tag, at: [q.x, q.y], depth: q.depth };
    };
    // A grunt 10 m out, one 1.6 m beside it, and one 9 m straight behind it: on screen, just above it.
    const lv = {
      schema: 1, id: 'w', name: 'W', loadout: { grenades: 2 }, world: { kit: 'canyon', props: [] },
      scenes: [{ id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [spawn('near', 0, 10), spawn('side', 1.6, 10), spawn('back', 0, 19), { t: 0.1, type: 'hold', until: 'clear', max_hold: 30 }] }],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w', { random: () => 0.99 });
    for (let k = 0; k < 30; k++) g.update(1 / 60);
    const sp = g.sprites().filter((s) => s.id === 'grunt').sort((a, b) => a.depth - b.depth);
    const near = sp[0]!, back = sp[2]!;
    // On screen the one behind overlaps the near one's box, or nearly: the old rule would have caught it.
    expect(Math.abs(back.box.left + back.box.w / 2 - (near.box.left + near.box.w / 2))).toBeLessThan(0.02);
    expect(g.press('grenade', 0.05, 0.95)).toBe('arm');
    expect(g.strike(near.box.left + near.box.w / 2, near.box.top + near.box.h * 0.4)).toBe('grenade');
    const out: { type: string; r?: number }[] = [];
    for (let k = 0; k < 60; k++) {
      g.update(1 / 60);
      out.push(...(g.drain() as { type: string; r?: number }[]));
    }
    expect(g.kills).toBe(2);
    // Once the two have fallen and gone, the one behind is the one left.
    for (let k = 0; k < 240; k++) g.update(1 / 60);
    const left = g.sprites().filter((s) => s.id === 'grunt' && s.alpha > 0.9);
    expect(left.map((s) => Math.round(s.depth * 100) / 100)).toEqual([Math.round(back.depth * 100) / 100]);
    // Its ring on screen: 3 m at 10 m off, about 0.29 of the picture's height.
    const ring = out.find((o) => o.type === 'blast')!;
    expect(ring.r).toBeCloseTo(3 / (2 * 10 * Math.tan((55 * Math.PI) / 360)), 1);
  });

  it('an enemy behind a prop stays down out of sight and pops up to shoot', () => {
    const f = station(0, 0);
    const grunt = JSON.parse(readFileSync(fileURLToPath(new URL('../../../packs/core/actors/grunt.json', import.meta.url)), 'utf8'));
    const sniper = { ...grunt, id: 'sniper', attack: { ...grunt.attack, delay: 2, repeat: 3, accuracy: 0 } };
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon', props: [{ type: 'crate', at: [0, 7.5], heading: 0, scale: 1.3 }] },
      scenes: [{ id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'spawn', actor: 'sniper', at: [0.5, groundY(f, 0.5)], depth: 0.5 }, { t: 0.1, type: 'hold', until: 'clear', max_hold: 30 }] }],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv, 'actors/sniper.json': sniper });
    const g = new Game(pack!, 'w');
    const run = (s: number) => { for (let k = 0; k < s * 60; k++) g.update(1 / 60); };
    const head = () => {
      const s = g.sprites().find((x) => x.id === 'sniper')!;
      return { s, y: (s.clipBottom ?? s.box.top + s.box.h) - s.box.h * 0.85 };
    };
    const at = () => g.sprites().find((x) => x.id === 'sniper')!;
    run(1);
    // Waiting: down behind the crate, drawn lower and cut off where its feet were; a shot at its head height hits the crate.
    const down = at();
    expect(down.clipBottom).toBeDefined();
    expect(down.box.top + down.box.h).toBeGreaterThan(down.clipBottom! + 0.01);
    // Where its head was is empty sky now; where its head is, the crate is in the way.
    const h = head();
    expect(g.strike(h.s.box.left + h.s.box.w / 2, h.y)).toBe('miss');
    expect(g.strike(down.box.left + down.box.w / 2, down.box.top + down.box.h * 0.15)).toBe('cover');
    // Just before it shoots it is up, and a head shot finds it.
    run(1.5);
    const up = at();
    expect(up.clipBottom).toBeUndefined();
    const h2 = head();
    expect(['hit', 'kill']).toContain(g.strike(h2.s.box.left + h2.s.box.w / 2, h2.y));
  });

  it('an enemy behind a prop crouches, stands up to shoot and crouches again', () => {
    const f = station(0, 0);
    const grunt = JSON.parse(readFileSync(fileURLToPath(new URL('../../../packs/core/actors/grunt.json', import.meta.url)), 'utf8'));
    const sniper = { ...grunt, id: 'sniper', attack: { ...grunt.attack, damage: 0, delay: 2, repeat: 3, accuracy: 0 } };
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon', props: [{ type: 'crate', at: [0, 7.5], heading: 0, scale: 1.3 }] },
      scenes: [{ id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'spawn', actor: 'sniper', at: [0.5, groundY(f, 0.5)], depth: 0.5 }, { t: 0.1, type: 'hold', until: 'clear', max_hold: 30 }] }],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv, 'actors/sniper.json': sniper });
    const g = new Game(pack!, 'w');
    const seen: string[] = [];
    for (let k = 0; k < 4 * 60; k++) {
      g.update(1 / 60);
      const a = g.sprites().find((x) => x.id === 'sniper')!.animation;
      if (seen.at(-1) !== a) seen.push(a);
    }
    const from = seen.indexOf('crouch');
    expect(seen.slice(from)).toEqual(['crouch', 'rise', 'idle', 'attack', 'idle', 'sink', 'crouch']);
  });

  it('what a scene leaves stays where it was as the camera travels on, then goes', () => {
    const f = station(0, 0);
    const grunt = JSON.parse(readFileSync(fileURLToPath(new URL('../../../packs/core/actors/grunt.json', import.meta.url)), 'utf8'));
    const slow = { ...grunt, id: 'slow', attack: { ...grunt.attack, delay: 2.5, accuracy: 1, damage: 50 } };
    const g0 = groundY(f, 0.5);
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon' },
      scenes: [
        { id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [
          { t: 0, type: 'spawn', actor: 'slow', at: [0.35, g0], depth: 0.5, tag: 'k' },
          { t: 0, type: 'spawn', actor: 'slow', at: [0.65, g0], depth: 0.5, tag: 'alive' },
          { t: 0, type: 'pickup', pickup: 'health-pack', at: [0.5, 0.75], depth: 0.4, lifetime: 30 },
          { t: 0.8, type: 'end_scene', goto: 'next' },
        ] },
        { id: 'b', station: { at: [0, 40] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'hold', until: 'time', time: 20 }] },
      ],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv, 'actors/slow.json': slow });
    const g = new Game(pack!, 'w');
    const run = (sec: number) => { for (let k = 0; k < sec * 60; k++) g.update(1 / 60); };
    // Past its spawn animation, so it can be shot.
    run(0.6);
    const k = g.sprites().find((s) => s.id === 'slow' && s.box.left < 0.4)!;
    expect(g.strike(k.box.left + k.box.w / 2, k.box.top + k.box.h * 0.5)).not.toBe('miss');
    run(0.3);
    expect(g.sceneIndex).toBe(1);
    // Just after leaving: the body, the one still standing (fading) and the pickup are all still drawn.
    const now = g.sprites();
    expect(now.filter((s) => s.id === 'slow')).toHaveLength(2);
    const alive = now.find((s) => s.id === 'slow' && s.alpha < 1 && s.alpha > 0);
    expect(alive).toBeDefined();
    const pk = now.find((s) => s.kind === 'pickup')!;
    expect(pk).toBeDefined();
    expect(pk).toBeDefined();
    run(1.2);
    expect(g.sprites().filter((s) => s.id === 'slow' && s.alpha > 0 && !(s.animation.startsWith('die')))).toHaveLength(0);
    // Long past them: all gone, and the player was never hurt.
    run(8);
    expect(g.sprites().filter((s) => s.id === 'slow' || s.kind === 'pickup')).toEqual([]);
    expect(g.health).toBe(g.rules.player.health);
  });

  it('a pickup left behind can be shot from the next station while it is still in view', () => {
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon' },
      scenes: [
        { id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'pickup', pickup: 'health-pack', at: [0.5, 0.6], depth: 0.9, lifetime: 30 }, { t: 0.2, type: 'end_scene', goto: 'next' }] },
        // A few meters on and turned a little: the pickup, far off before, is still ahead.
        { id: 'b', station: { at: [1, 6], heading: 5 }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'hold', until: 'time', time: 20 }] },
      ],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w');
    for (let k = 0; k < 6 * 60; k++) g.update(1 / 60);
    expect(g.transition()).toBeNull();
    const pk = g.sprites().find((s) => s.kind === 'pickup')!;
    expect(pk).toBeDefined();
    expect(g.strike(pk.box.left + pk.box.w / 2, pk.box.top + pk.box.h / 2)).toBe('pickup');
  });

  it('a checkpoint restart or a cut leaves nothing behind', () => {
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon' },
      scenes: [
        { id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'pickup', pickup: 'health-pack', at: [0.5, 0.75], depth: 0.4, lifetime: 30 }, { t: 0.2, type: 'end_scene', goto: 'next' }] },
        { id: 'b', station: { at: [0, 40] }, enter: { type: 'cut' }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'hold', until: 'time', time: 5 }] },
      ],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w');
    for (let k = 0; k < 30; k++) g.update(1 / 60);
    expect(g.sceneIndex).toBe(1);
    expect(g.sprites().filter((s) => s.kind === 'pickup')).toEqual([]);
  });

  it('flat levels have no 3D camera', () => {
    const { pack } = loadDemo();
    const g = new Game(pack!, 'level-1');
    expect(g.cam3()).toBeNull();
    expect(g.isWorld).toBe(false);
  });
});

describe('branching ways', () => {
  const sc = (id: string, at: [number, number], events: unknown[] = [], extra: Record<string, unknown> = {}) => ({ id, station: { at, via: [], ...extra }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events });
  const end = (goto: string) => ({ t: 0, type: 'end_scene', goto });
  const sprite = { sheet: 'pack-sheet', animation: 'idle' };
  const choice = { t: 0, type: 'choice', targets: [{ id: 'l', at: [0.3, 0.5], sprite, goto: 'left' }, { id: 'r', at: [0.7, 0.5], sprite, goto: 'right' }] };
  // A fork: from a, left or right, both rejoining at d.
  const fork = [
    sc('a', [0, 0], [choice]),
    sc('left', [-30, 30], [end('d')]),
    sc('right', [30, 30], [], { via: [[30, 10]] }),
    sc('d', [0, 60], [], { arrive_from: { left: { via: [[-30, 50]] } } }),
  ];

  it('scenes lead on by running into the next, and by every goto', () => {
    expect(sceneLinks(fork as never)).toEqual([[1, 2], [3], [3], []]);
  });

  it('an end_scene without a goto leads to the next scene, as the game plays it', () => {
    const run = [sc('a', [0, 0], [{ t: 1, type: 'end_scene' }]), sc('b', [0, 20], [{ t: 1, type: 'end_scene', goto: 'end' }]), sc('c', [0, 40], [])];
    expect(sceneLinks(run as never)).toEqual([[1], [], []]);
  });

  it('each way has its own via points: arrive_from for a branch, via from the scene before in the list, else straight', () => {
    const scenes = fork as never;
    expect(legOf(scenes, 1, 3).via).toEqual([[-30, 50]]);
    expect(legOf(scenes, 2, 3).via).toEqual([]);
    expect(legOf(scenes, 1, 2).via).toEqual([[30, 10]]);
    expect(legOf(scenes, 0, 2).via).toEqual([]);
  });

  it('the editor\'s raw level, with empty via lists left out, still gives every way', () => {
    const raw = [{ id: 'a', events: [], station: { at: [0, 0] } }, { id: 'b', events: [], station: { at: [0, 30] } }, { id: 'c', events: [], station: { at: [20, 50], arrive_from: { a: { speed: 9 } } } }];
    expect(legOf(raw as never, 0, 1).via).toEqual([]);
    expect(legOf(raw as never, 0, 2)).toEqual({ via: [], speed: 9 });
    expect(levelPaths(raw as never)).toHaveLength(1);
  });

  it('a level that runs scene after scene is one path, the same as the route', () => {
    const line = [sc('a', [0, 0]), sc('b', [0, 30], [], { via: [[10, 15]] }), sc('c', [20, 50])];
    const paths = levelPaths(line as never);
    expect(paths).toHaveLength(1);
    expect(paths[0]!.pts).toEqual(levelRoute(line as never));
    expect(paths[0]!.open).toEqual([true, true]);
  });

  it('a fork and a rejoin give a path per way, meeting at their stations', () => {
    const paths = levelPaths(fork as never);
    // Each branch is one path from the fork through its station to the rejoin.
    expect(paths).toHaveLength(2);
    for (const p of paths) {
      expect(p.pts[0]).toEqual([0, 0]);
      expect(p.pts[p.pts.length - 1]).toEqual([0, 60]);
    }
    expect(paths.map((p) => p.pts.some((q) => q[0] === -30 && q[1] === 30))).toEqual([true, false]);
    // The scenery runs on past the start and the finish once, not once per branch.
    expect(paths.map((p) => p.open)).toEqual([[true, true], [false, false]]);
    // A fork in the middle: no open end there.
    const mid = levelPaths([sc('s', [0, -30]), ...fork] as never);
    expect(mid.filter((p) => p.open[0] || p.open[1])).toHaveLength(2);
    expect(mid.find((p) => p.pts[0]![1] === -30)!.open).toEqual([true, false]);
  });

  it('a goto travels its own way: through the arrive_from via points', () => {
    const lv = { schema: 1, id: 'w', name: 'W', world: { kit: 'canyon' }, scenes: [
      sc('a', [0, 0], [end('c')]),
      sc('b', [0, 40], [{ t: 0, type: 'hold', until: 'time', time: 20 }]),
      sc('c', [40, 0], [{ t: 0, type: 'hold', until: 'time', time: 20 }], { arrive_from: { a: { via: [[20, 25]] } } }),
    ] };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w');
    g.update(1 / 60);
    expect(g.sceneIndex).toBe(2);
    let near = Infinity;
    while (g.transition()) {
      g.update(1 / 60);
      near = Math.min(near, Math.hypot(g.cam3()!.x - 20, g.cam3()!.z - 25));
    }
    expect(near).toBeLessThan(0.5);
  });

  it('the pack check flags ways that cannot be travelled and branches that run into each other', () => {
    const lv = { schema: 1, id: 'w', name: 'W', world: { kit: 'canyon' }, scenes: [
      sc('a', [0, 0], [choice]),
      // No end_scene: runs on into right as well.
      sc('left', [-30, 30]),
      sc('right', [30, 30], [end('d')], { via: [[30, 10]] }),
      sc('d', [0, 60], [], { arrive_from: { nowhere: { via: [] }, a: { via: [] } } }),
      // The way from d to e passes over a's station.
      sc('e', [0, -30], [], { via: [[0, 1]] }),
    ] };
    const { messages } = loadDemo({ 'levels/w.json': lv });
    const codes = messages.map((m) => m.code);
    expect(codes).toEqual(expect.arrayContaining(['ref/scene', 'world/arrive-from-unused', 'world/branch-runs-on', 'world/way-over-station']));
    // right's via is the way from left, and left does lead there (by running on), so that via is used.
    expect(codes).not.toContain('world/via-unused');
    const lv2 = { ...lv, scenes: [lv.scenes[0], { ...lv.scenes[1], events: [end('d')] }, lv.scenes[2], lv.scenes[3]] };
    const codes2 = loadDemo({ 'levels/w.json': lv2 }).messages.map((m) => m.code);
    expect(codes2).toContain('world/via-unused');
    expect(codes2).not.toContain('world/branch-runs-on');
  });
});

describe('placed actors', () => {
  const f2 = station(0, 30);
  /** Two scenes 30 m apart; a barrel placed at the second, 10 m past its station. */
  const level = (more: Record<string, unknown> = {}) => {
    const q = sceneOfWorld(f2, [0, 0, 40])!;
    return {
      schema: 1, id: 'w', name: 'W', world: { kit: 'canyon', props: [] },
      scenes: [
        { id: 'a', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'hold', until: 'time', time: 3 }, { t: 3, type: 'end_scene' }] },
        { id: 'b', station: { at: [0, 30] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0.5, type: 'spawn', actor: 'barrel', at: [q.x, q.y], depth: q.depth, placed: true, ...more }, { t: 0, type: 'hold', until: 'time', time: 30 }] },
      ],
    };
  };
  const run = (g: Game, s: number) => {
    for (let k = 0; k < s * 60; k++) g.update(1 / 60);
  };

  it('stand in the world from the start: seen far ahead before the camera gets there, and still there when it does', () => {
    const { pack, messages } = loadDemo({ 'levels/w.json': level() });
    expect(messages.filter((m) => m.severity === 'error')).toEqual([]);
    const g = new Game(pack!, 'w');
    run(g, 0.1);
    expect(g.sceneIndex).toBe(0);
    const far = g.sprites().find((s) => s.id === 'barrel')!;
    // 40 m off, small, straight ahead.
    expect(far.dist).toBeCloseTo(40, 0);
    expect(far.box.left + far.box.w / 2).toBeCloseTo(0.5, 2);
    run(g, 12);
    expect(g.sceneIndex).toBe(1);
    const near = g.sprites().filter((s) => s.id === 'barrel');
    expect(near).toHaveLength(1);
    expect(near[0]!.uid).toBe(far.uid);
    expect(near[0]!.dist).toBeCloseTo(10, 0);
  });

  it('can be shot from afar, before its scene, and is gone when the camera gets there', () => {
    const { pack } = loadDemo({ 'levels/w.json': level() });
    const g = new Game(pack!, 'w');
    run(g, 0.1);
    const b = g.sprites().find((s) => s.id === 'barrel')!;
    expect(g.strike(b.box.left + b.box.w / 2, b.box.top + 0.755 * b.box.h)).toBe('kill');
    run(g, 2);
    expect(g.sprites().filter((s) => s.id === 'barrel')).toEqual([]);
    run(g, 12);
    expect(g.sceneIndex).toBe(1);
    expect(g.sprites().filter((s) => s.id === 'barrel')).toEqual([]);
  });

  it('a placed enemy waits where its path starts, does nothing until its spawn time, then acts as just appeared', () => {
    const q = sceneOfWorld(f2, [0, 0, 40])!;
    const path = [{ t: 0, x: q.x, y: q.y }, { t: 1, x: q.x + 0.15, y: q.y }];
    const lv = level({ actor: 'grunt', t: 4, path });
    // Its scene's clock runs on to the spawn time (a hold would stop it).
    lv.scenes[1]!.events[1] = { t: 6, type: 'hold', until: 'time', time: 30 };
    const { pack, messages } = loadDemo({ 'levels/w.json': lv });
    expect(messages.filter((m) => m.severity === 'error')).toEqual([]);
    const g = new Game(pack!, 'w', { random: () => 0.1 });
    const out: Outgoing[] = [];
    const step = (sec: number) => {
      for (let k = 0; k < sec * 60; k++) {
        g.update(1 / 60);
        out.push(...g.drain());
      }
    };
    const grunt = () => g.sprites().find((x) => x.id === 'grunt')!;
    const fired = () => out.filter((o) => o.type === 'damage' || o.type === 'near_miss' || (o.type === 'tone' && o.name === 'whiz')).length;
    step(0.1);
    const uid = grunt().uid;
    // Seen from the first station, far ahead; it stands still and holds its fire there and all the way over.
    const mid = () => grunt().box.left + grunt().box.w / 2;
    const x0 = mid();
    step(2);
    expect(mid()).toBeCloseTo(x0, 6);
    while (g.sceneIndex === 0 || (g as unknown as { trans: unknown }).trans) step(0.25);
    step(3.5); // its scene's clock: up to just before its spawn time
    expect(fired()).toBe(0);
    const before = mid();
    step(1.5); // woken at 4 s: it walks its path
    expect(grunt().uid).toBe(uid);
    expect(mid()).toBeGreaterThan(before + 0.05);
    expect(fired()).toBe(0);
    step(6); // and attacks after its delay, as one that had just appeared
    expect(fired()).toBeGreaterThan(0);
  });

  it('a hold until clear before its spawn time does not wait for a placed enemy still waiting', () => {
    const lv = level({ actor: 'grunt', t: 2 });
    (lv.scenes[1]!.events as unknown[])[1] = { t: 0, type: 'hold', until: 'clear', max_hold: 30 };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w', { random: () => 0.1 });
    while (g.sceneIndex === 0 || (g as unknown as { trans: unknown }).trans) run(g, 0.25);
    // Woken at 2 s (not after the 30 s max_hold): it attacks after its delay.
    run(g, 8);
    expect(g.health).toBeLessThan(g.rules.player.health);
  });

  it('a placed enemy shot before its scene is a kill, scored as fast as can be', () => {
    const { pack } = loadDemo({ 'levels/w.json': level({ actor: 'grunt', t: 4 }) });
    const g = new Game(pack!, 'w');
    for (let k = 0; k < 6; k++) g.update(1 / 60);
    g.drain();
    const s = g.sprites().find((x) => x.id === 'grunt')!;
    let r = '';
    for (let n = 0; n < 5 && r !== 'kill'; n++) r = g.strike(s.box.left + s.box.w / 2, s.box.top + 0.6 * s.box.h);
    expect(r).toBe('kill');
    expect(g.kills).toBe(1);
    expect(g.drain().find((o) => o.type === 'points')).toMatchObject({ label: expect.stringContaining('fast') });
    run(g, 20);
    expect(g.sceneIndex).toBe(1);
    expect(g.sprites().filter((x) => x.id === 'grunt' && !x.animation.startsWith('die'))).toEqual([]);
  });

  it('behind a wall (the built set, seen from above) it does not show, and cannot be shot', () => {
    const { pack } = loadDemo({ 'levels/w.json': level() });
    const g = new Game(pack!, 'w');
    run(g, 0.1);
    expect(g.sprites().some((s) => s.id === 'barrel')).toBe(true);
    // A wall across the way, 20 m out; one against the barrel's back does not hide it.
    g.setOccluders([[[-5, 20], [5, 20]]]);
    expect(g.sprites().some((s) => s.id === 'barrel')).toBe(false);
    g.setOccluders([[[-5, 40.2], [5, 40.2]]]);
    expect(g.sprites().some((s) => s.id === 'barrel')).toBe(true);
  });

  it('from inside a lift it shows once the doors open, not through them while shut', () => {
    const q = sceneOfWorld(station(0, 6), [1.5, 0, 18])!;
    const lv = {
      schema: 1, id: 'w', name: 'W', world: { kit: 'base', props: [{ type: 'elevator', at: [0, 0.9], heading: 0, scale: 1, arrive: true }] },
      scenes: [
        { id: 'lift', station: { at: [0, 0] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'hold', until: 'time', time: 6 }] },
        { id: 'room', station: { at: [0, 6] }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0.5, type: 'spawn', actor: 'barrel', at: [q.x, q.y], depth: q.depth, placed: true }, { t: 0, type: 'hold', until: 'time', time: 30 }] },
      ],
    };
    const { pack } = loadDemo({ 'levels/w.json': lv });
    const g = new Game(pack!, 'w');
    const seen = () => g.sprites().some((s) => s.id === 'barrel');
    run(g, 1);
    expect(seen()).toBe(false);
    run(g, 2);
    expect(g.sceneIndex).toBe(0);
    expect(seen()).toBe(true);
  });

  it('the pack check: anything but a projectile, path or not, and only in world levels', () => {
    const ok = loadDemo({ 'levels/w.json': level({ actor: 'grunt', path: [{ t: 0, x: 0.5, y: 0.5 }] }) });
    expect(ok.messages.filter((m) => m.code.startsWith('spawn/placed'))).toEqual([]);
    const bad = loadDemo({ 'levels/w.json': level({ actor: 'bolt' }) });
    expect(bad.messages.filter((m) => m.code.startsWith('spawn/placed')).map((m) => m.code)).toEqual(['spawn/placed-kind']);
    const flat = { schema: 1, id: 'w', name: 'W', scenes: [{ id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'spawn', actor: 'barrel', at: [0.5, 0.7], placed: true }] }] };
    expect(loadDemo({ 'levels/w.json': flat }).messages.map((m) => m.code)).toContain('spawn/placed-flat');
  });
});
