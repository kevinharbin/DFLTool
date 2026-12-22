// A world level's own walls: the set's walls as lines the editor copies, and the set built along them instead.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { schemas, type Level } from '@dfl/schema';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, ELEVATOR_WAIT, lightLevel, simplify, type WorldPlan } from '../src/world/build.ts';

// The set paints its textures on canvases: a canvas that draws nothing is enough here.
beforeAll(() => {
  const ctx: unknown = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
});

const levelOf = (pack: string, id: string): Level => schemas.level.parse(JSON.parse(readFileSync(fileURLToPath(new URL(`../../../packs/${pack}/levels/${id}.json`, import.meta.url)), 'utf8')));
const demo = (id: string) => levelOf('hangar-demo', id);
const planOf = (l: Level) => buildWorld(l).userData.plan as WorldPlan;
/** Whether p is on the right of the line a to b. */
const right = (a: [number, number], b: [number, number], p: [number, number]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0;

describe('world walls', () => {
  it('simplifies a line to the points that matter', () => {
    const pts: [number, number][] = [];
    for (let z = 0; z <= 40; z += 4) pts.push([z <= 20 ? 0.2 * Math.sin(z) : z - 20, z]);
    const s = simplify(pts, 1);
    expect(s[0]).toEqual(pts[0]);
    expect(s[s.length - 1]).toEqual(pts[pts.length - 1]);
    expect(s.length).toBeLessThan(5);
  });

  for (const id of ['canyon-run', 'hangar-turns', 'city-blocks']) {
    it(`${id}: the set's walls as lines with the solid side on the right, and rebuilt from them`, () => {
      const level = demo(id);
      const plan = planOf(level);
      expect(plan.lines.length).toBeGreaterThan(0);
      // The first station stands on the open side of the nearest wall line.
      const st = level.scenes[0]!.station!.at;
      let best = { d: Infinity, open: false };
      for (const l of plan.lines) {
        const pts = l.closed ? [...l.pts, l.pts[0]!] : l.pts;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1]!, b = pts[i]!, L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
          const t = Math.max(0, Math.min(1, ((st[0] - a[0]) * (b[0] - a[0]) + (st[1] - a[1]) * (b[1] - a[1])) / L2));
          const d = Math.hypot(st[0] - a[0] - t * (b[0] - a[0]), st[1] - a[1] - t * (b[1] - a[1]));
          if (d < best.d) best = { d, open: !right(a, b, st) };
        }
      }
      expect(best.open).toBe(true);
      // Built from those lines as the level's own walls: about as much wall as before.
      const own = planOf({ ...level, world: { ...level.world!, walls: plan.lines.map((l) => ({ pts: l.pts, closed: !!l.closed })) } });
      expect(own.lines.map((l) => l.pts)).toEqual(plan.lines.map((l) => l.pts));
      const size = (p: WorldPlan) => p.walls.length + p.blocks.length;
      expect(size(own)).toBeGreaterThan(size(plan) * 0.5);
    });
  }

  it('a level with walls listed but none has no walls', () => {
    const level = demo('canyon-run');
    const plan = planOf({ ...level, world: { ...level.world!, walls: [] } });
    expect(plan.walls).toEqual([]);
    expect(plan.edges).toEqual([]);
  });

  it('a wall moved moves the rock', () => {
    const level = demo('canyon-run');
    const walls = [{ pts: [[-20, 0], [-20, 100]] as [number, number][], closed: false }];
    const plan = planOf({ ...level, world: { ...level.world!, walls } });
    // Going north, the rock is to the east (right): from the foot at x = -20 out to about -11.
    const xs = plan.walls.flat().map((p) => p[0]);
    expect(Math.min(...xs)).toBeGreaterThan(-20.5);
    expect(Math.max(...xs)).toBeLessThan(-8);
    expect(Math.max(...xs)).toBeGreaterThan(-13);
  });

  it("clutter off leaves out the set's own crates and containers", () => {
    const level = demo('hangar-turns');
    expect(planOf(level).blocks.length).toBeGreaterThan(0);
    expect(planOf({ ...level, world: { ...level.world!, clutter: false } }).blocks).toEqual([]);
  });

  it('hangar walls face into the hall, so they show from inside', () => {
    const level = demo('hangar-turns');
    const g = buildWorld(level);
    g.updateMatrixWorld(true);
    const [sx, sz] = level.scenes[0]!.station!.at;
    let n = 0;
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m.geometry as THREE.BufferGeometry).type !== 'PlaneGeometry') return;
      const p = m.getWorldPosition(new THREE.Vector3());
      const f = new THREE.Vector3(0, 0, 1).applyQuaternion(m.getWorldQuaternion(new THREE.Quaternion()));
      if (Math.abs(f.y) > 0.5) return; // the floor and the roof
      // Three's z is south: the station is at (sx, -sz).
      expect(f.x * (sx - p.x) + f.z * (-sz - p.z)).toBeGreaterThan(0);
      n++;
    });
    expect(n).toBe(4);
  });

  describe('base kit', () => {
    const relay = () => levelOf('relay-station', 'relay-station');
    const meshes = (g: THREE.Object3D) => {
      g.updateMatrixWorld(true);
      const out: THREE.Mesh[] = [];
      g.traverse((o) => (o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh));
      return out;
    };
    /** Signed distance from p to the nearest wall line: negative on the open side. */
    const side = (lines: WorldPlan['lines'], p: [number, number]) => {
      let best = { d: Infinity, s: 1 };
      for (const l of lines) {
        const pts = l.closed ? [...l.pts, l.pts[0]!] : l.pts;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1]!, b = pts[i]!, L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L2));
          const d = Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1]));
          if (d < best.d) best = { d, s: right(a, b, p) ? 1 : -1 };
        }
      }
      return best.d * best.s;
    };

    it('walls face into the rooms', () => {
      const level = relay();
      expect(level.world!.kit).toBe('base');
      const g = buildWorld(level);
      const plan = g.userData.plan as WorldPlan;
      let n = 0;
      for (const m of meshes(g)) {
        const geo = m.geometry as THREE.PlaneGeometry;
        if (geo.type !== 'PlaneGeometry' || geo.parameters.height !== 4) continue;
        const p = m.getWorldPosition(new THREE.Vector3());
        const f = new THREE.Vector3(0, 0, 1).applyQuaternion(m.getWorldQuaternion(new THREE.Quaternion()));
        // Half a metre in front of the wall, in world x and z (three's z is south).
        const at = (k: number) => side(plan.lines, [p.x + f.x * k, -(p.z + f.z * k)]);
        // A block set against an outer wall has a face hidden in that wall, facing out: open on both sides.
        if (at(-0.5) < 0) continue;
        expect(at(0.5)).toBeLessThan(0);
        n++;
      }
      expect(n).toBeGreaterThan(20);
    });

    it('sludge sinks into a pit and a catwalk gets rails where no way crosses', () => {
      const level = relay();
      // The catwalk's rails: long amber bars.
      const rails = (l: Level) => meshes(buildWorld(l)).filter((m) => (m.geometry as THREE.BoxGeometry).parameters?.height === 0.05 && (m.geometry as THREE.BoxGeometry).parameters.width > 1 && (m.material as THREE.MeshLambertMaterial).color.getHex() === 0xc9a940);
      const low = meshes(buildWorld(level)).filter((m) => m.getWorldPosition(new THREE.Vector3()).y < -0.1);
      expect(low.length).toBeGreaterThan(0);
      // The relay catwalk runs north, and the way crosses its two short ends: rails on the long sides only.
      expect(rails(level).length).toBe(4);
      const none = { ...level, world: { ...level.world!, floors: level.world!.floors!.filter((f) => f.type !== 'catwalk' && f.type !== 'sludge') } };
      expect(rails(none).length).toBe(0);
      expect(meshes(buildWorld(none)).filter((m) => m.getWorldPosition(new THREE.Vector3()).y < -0.1).length).toBe(0);
    });
  
    it("the elevator's doors close once the camera has been inside a moment, and open again when it leaves", () => {
      const g = buildWorld(relay());
      g.updateMatrixWorld(true);
      // The exit elevator: the second, after the car the level starts in.
      const [, doors] = g.userData.animate as ((time: number, cam: THREE.Vector3) => string)[];
      const inCar = new THREE.Vector3(-5, 1.7, -68.9), outside = new THREE.Vector3(-5, 1.7, -60);
      expect(doors!(0, outside)).toBe('0.000');
      expect(doors!(10, inCar)).toBe('0.000');
      expect(doors!(10 + ELEVATOR_WAIT + 0.75, inCar)).toBe('0.500');
      expect(doors!(10 + ELEVATOR_WAIT + 2, inCar)).toBe('1.000^');
      expect(doors!(20, outside)).toBe('0.000');
    });

    it('an arriving elevator starts shut with its arrow lit, opens a moment after the camera is inside, and stays open', () => {
      const level = relay();
      const g = buildWorld(level);
      g.updateMatrixWorld(true);
      // The relay starts in an arriving car; the exit elevator is the other.
      const [arriving, exit] = g.userData.animate as ((time: number, cam: THREE.Vector3) => string)[];
      const inCar = new THREE.Vector3(0, 1.7, 6.3), out = new THREE.Vector3(0, 1.7, 0);
      // Shut ('1.000') with the arrow lit ('^'), then opening, open, and still open once the camera has left.
      expect(arriving!(0, inCar)).toBe('1.000^');
      expect(arriving!(ELEVATOR_WAIT, inCar)).toBe('1.000^');
      expect(arriving!(ELEVATOR_WAIT + 0.75, inCar)).toBe('0.500');
      expect(arriving!(ELEVATOR_WAIT + 2, inCar)).toBe('0.000');
      expect(arriving!(30, out)).toBe('0.000');
      expect(exit!(0, out)).toBe('0.000');
    });

    it("an elevator going down has its floor arrow pointing down; up when not given", () => {
      /** World height of the arrow's tip less its middle's: above for up, below for down. */
      const tip = (going?: 'down') => {
        const level = relay();
        if (going) for (const p of level.world!.props) if (p.type === 'elevator') p.going = going;
        const g = buildWorld(level);
        g.updateMatrixWorld(true);
        const cone = meshes(g).find((m) => m.geometry.type === 'ConeGeometry')!;
        const h = (cone.geometry as THREE.ConeGeometry).parameters.height;
        return cone.localToWorld(new THREE.Vector3(0, h / 2, 0)).y - cone.getWorldPosition(new THREE.Vector3()).y;
      };
      expect(tip()).toBeGreaterThan(0.05);
      expect(tip('down')).toBeLessThan(-0.05);
    });
  });

  it('rocks are closed shells: every edge is shared by two faces', () => {
    const level = demo('canyon-run');
    level.world!.props.push({ type: 'rock', at: [0, 0], heading: 0, scale: 1 } as never);
    const rocks: THREE.BufferGeometry[] = [];
    buildWorld(level).traverse((o) => {
      if (o instanceof THREE.Mesh && o.geometry.type === 'IcosahedronGeometry') rocks.push(o.geometry);
    });
    expect(rocks.length).toBeGreaterThan(1);
    for (const g of rocks) {
      const pos = g.attributes.position!;
      const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
      const edges = new Map<string, number>();
      for (let f = 0; f < pos.count; f += 3)
        for (const [a, b] of [[f, f + 1], [f + 1, f + 2], [f + 2, f]] as const) {
          const e = [key(a), key(b)].sort().join('|');
          edges.set(e, (edges.get(e) ?? 0) + 1);
        }
      expect([...edges.values()].every((n) => n === 2)).toBe(true);
    }
  });
});

describe('moving lights', () => {
  it('never go above steady brightness and change at most about twice a second', () => {
    for (const effect of ['flicker', 'glow'] as const)
      for (const seed of [1, 7, 49]) {
        let changes = 0, prev = lightLevel(effect, 0, seed), min = 1;
        for (let t = 0; t < 120; t += 1 / 60) {
          const k = lightLevel(effect, t, seed);
          expect(k).toBeLessThanOrEqual(1);
          expect(k).toBeGreaterThanOrEqual(0.2);
          min = Math.min(min, k);
          if (effect === 'flicker' && k !== prev) changes++;
          prev = k;
        }
        if (effect === 'flicker') {
          expect(changes).toBeGreaterThan(20); // it does flicker
          expect(changes / 120).toBeLessThanOrEqual(2); // dips on and off, at most twice a second on average
        } else expect(min).toBeLessThan(0.6);
      }
  });
});
