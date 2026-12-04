// The editor's top-down map draws each prop's footprint where the game's cover for it is.
import { propCoverAt, type Cam3 } from '@dfl/engine';
import { describe, expect, it } from 'vitest';
import { propFootprint } from '../src/editor/map.ts';

/** Whether a shot straight down from high above a ground point meets the prop. */
const coveredFromAbove = (p: { type: string; at: [number, number]; heading: number; scale: number }, x: number, z: number) => {
  const cam: Cam3 = { x, y: 30, z, yaw: 0, pitch: -Math.PI / 2, fov: 55, zoom: 1 };
  return Number.isFinite(propCoverAt(cam, [p], 0.5, 0.5));
};

describe('editor map footprints', () => {
  for (const [type, heading, scale] of [['crate', 30, 2], ['container', 115, 1], ['car', 250, 1.3]] as const) {
    it(`match the cover of a ${type} turned ${heading}° at scale ${scale}`, () => {
      const p = { type, at: [3, -4] as [number, number], heading, scale };
      const box = propFootprint(p)[0]!;
      const mid = [box.reduce((a, q) => a + q[0], 0) / 4, box.reduce((a, q) => a + q[1], 0) / 4];
      for (const c of box) {
        // Just inside each corner is covered, just outside is not.
        const inside = [mid[0]! + (c[0] - mid[0]!) * 0.9, mid[1]! + (c[1] - mid[1]!) * 0.9];
        const outside = [mid[0]! + (c[0] - mid[0]!) * 1.15, mid[1]! + (c[1] - mid[1]!) * 1.15];
        expect(coveredFromAbove(p, inside[0]!, inside[1]!)).toBe(true);
        if (type !== 'car') expect(coveredFromAbove(p, outside[0]!, outside[1]!)).toBe(false);
      }
    });
  }
});
