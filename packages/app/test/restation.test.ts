// Moving a scene's station in the editor leaves what the scene places where it is in the world.
import { describe, expect, it } from 'vitest';
import { scenePoint, stationCam, type Cam3 } from '@dfl/engine';
import { carryScene } from '../src/editor/restation.ts';

const W = { speed: 6, turn_rate: 90, eye: 1.7, fov: 55 };
const cam = (x: number, z: number, heading = 0, pitch = 0, eye?: number): Cam3 => stationCam({ at: [x, z], heading, pitch, eye, via: [] }, W);
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 1));

describe('moving a station', () => {
  const scene = () => ({
    id: 's',
    events: [
      { t: 0, type: 'spawn', actor: 'barrel', at: [0.4, 0.7], depth: 0.5, placed: true },
      { t: 1, type: 'spawn', actor: 'grunt', tag: 'g', at: [0.6, 0.68], depth: 0.6, path: [{ t: 0, x: 0.6, y: 0.68 }, { t: 2, x: 0.5, y: 0.66, depth: 0.7 }] },
      { t: 2, type: 'move', target: 'g', path: [{ t: 0, x: 0.55, y: 0.67 }] },
      { t: 1, type: 'pickup', pickup: 'medkit', at: [0.5, 0.75], depth: 0.4 },
      { t: 0, type: 'message', text: 'hi', at: [0.5, 0.2] },
    ],
    barriers: [{ at: [0.3, 0.8], depth: 0.45 }],
  });
  const worldOf = (f: Cam3, at: number[], d: number) => scenePoint(f, at[0]!, at[1]!, d);

  for (const [what, to] of [['moved', cam(2, -1.5)], ['turned', cam(0, 0, 12)], ['tilted', cam(0, 0, 0, -6)], ['raised', cam(0, 0, 0, 0, 2.6)]] as const) {
    it(`${what}: everything stays at its world point`, () => {
      const from = cam(0, 0), src = scene(), dst = structuredClone(src);
      expect(carryScene(dst, src, from, to)).toBe(0);
      const e = (i: number) => dst.events[i] as Record<string, unknown>, s = (i: number) => src.events[i] as Record<string, unknown>;
      for (const i of [0, 1, 3]) near(worldOf(to, e(i).at as number[], e(i).depth as number), worldOf(from, s(i).at as number[], s(i).depth as number));
      // A path's points, each at its own depth (written out).
      const p = (e(1).path as { x: number; y: number; depth: number }[])[0]!;
      near(worldOf(to, [p.x, p.y], p.depth), worldOf(from, [0.6, 0.68], 0.6));
      // A move's path starts from its actor's depth; the move gets no depth of its own.
      const m = (e(2).path as { x: number; y: number; depth: number }[])[0]!;
      near(worldOf(to, [m.x, m.y], m.depth), worldOf(from, [0.55, 0.67], 0.6));
      expect(e(2).depth).toBeUndefined();
      near(worldOf(to, dst.barriers[0]!.at, dst.barriers[0]!.depth), worldOf(from, [0.3, 0.8], 0.45));
      // Screen text is not in the world.
      expect(e(4).at).toEqual([0.5, 0.2]);
    });
  }

  it('what the new station cannot see stays as it was, and is counted', () => {
    const from = cam(0, 0), src = scene(), dst = structuredClone(src);
    // Moved 12 m ahead: the pickup (about 8 m out) is now behind it.
    expect(carryScene(dst, src, from, cam(0, 12))).toBeGreaterThan(0);
    expect(dst.events[3]).toEqual(src.events[3]);
  });
});
