import { describe, expect, it } from 'vitest';
import { applyHomography, cameraToScreen, homography, insideQuad, type Quad } from '../src/index.ts';

const quad: Quad = [[0.12, 0.08], [0.91, 0.15], [0.86, 0.93], [0.07, 0.84]];

describe('screen mapping', () => {
  it('maps the quad corners onto the unit square', () => {
    const h = cameraToScreen(quad);
    const want = [[0, 0], [1, 0], [1, 1], [0, 1]];
    quad.forEach(([x, y], i) => {
      const [u, v] = applyHomography(h, x, y);
      expect(u).toBeCloseTo(want[i]![0]!, 9);
      expect(v).toBeCloseTo(want[i]![1]!, 9);
    });
  });

  it('round-trips through the inverse mapping', () => {
    const h = cameraToScreen(quad);
    const inv = homography([[0, 0], [1, 0], [1, 1], [0, 1]], quad);
    const [u, v] = applyHomography(h, 0.4, 0.55);
    const [x, y] = applyHomography(inv, u, v);
    expect(x).toBeCloseTo(0.4, 9);
    expect(y).toBeCloseTo(0.55, 9);
  });

  it('tells inside from outside', () => {
    expect(insideQuad(quad, 0.5, 0.5)).toBe(true);
    expect(insideQuad(quad, 0.05, 0.5)).toBe(false);
    expect(insideQuad(quad, 0.5, 0.97)).toBe(false);
  });

  it('rejects a degenerate quad', () => {
    expect(() => cameraToScreen([[0, 0], [1, 0], [2, 0], [3, 0]])).toThrow();
  });
});
