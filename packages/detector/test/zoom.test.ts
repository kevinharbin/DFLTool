import { describe, expect, it } from 'vitest';
import { centeredZoom, ZOOM_MARGIN, ZOOM_MAX, zoomFor, zoomQuad, type Quad } from '../src/index.ts';

const range = { min: 1, max: 30, step: 0.1 };
// The quad from the third TV session: the picture in the right two thirds of the view.
const tv: Quad = [[0.2828, 0.1283], [0.9291, 0.0592], [0.924, 0.5797], [0.3381, 0.7596]];

describe('zoomFor', () => {
  it('is held back by the corner furthest from the middle', () => {
    // The top-right corner is 0.4408 from the middle across and 0.4408 down: (0.5 - margin) / 0.4408.
    const z = zoomFor(tv, 1, range);
    expect(z).toBe(1);
  });

  it('zooms a small, centered picture until it fills the view', () => {
    const q: Quad = [[0.35, 0.3], [0.65, 0.3], [0.65, 0.7], [0.35, 0.7]];
    expect(zoomFor(q, 1, range)).toBe(2.3); // (0.5 - 0.04) / 0.2 = 2.3
    const out = zoomQuad(q, 1, 2.3);
    for (const p of out) for (const c of p) expect(Math.abs(c - 0.5)).toBeLessThanOrEqual(0.5 - ZOOM_MARGIN + 1e-9);
  });

  it('allows for the zoom already set', () => {
    const q: Quad = [[0.35, 0.3], [0.65, 0.3], [0.65, 0.7], [0.35, 0.7]];
    expect(zoomFor(zoomQuad(q, 1, 2), 2, range)).toBe(2.3);
  });

  it('stays within the camera and ZOOM_MAX', () => {
    const q: Quad = [[0.45, 0.45], [0.55, 0.45], [0.55, 0.55], [0.45, 0.55]];
    expect(zoomFor(q, 1, range)).toBe(ZOOM_MAX);
    expect(zoomFor(q, 1, { min: 1, max: 2 })).toBe(2);
    expect(zoomFor(tv, 1, { min: 1.5, max: 4 })).toBe(1.5);
  });
});

describe('zoomQuad', () => {
  it('moves corners away from the middle and back', () => {
    const q = zoomQuad(tv, 1, 2);
    expect(q[0][0]).toBeCloseTo(0.5 + (0.2828 - 0.5) * 2);
    const back = zoomQuad(q, 2, 1);
    back.forEach((p, i) => p.forEach((c, j) => expect(c).toBeCloseTo(tv[i]![j]!)));
  });
});

describe('centeredZoom', () => {
  it('shows what aiming at the middle of the picture would give', () => {
    // The TV's outline is 0.65 wide and 0.70 high: centered, (0.5 - 0.04) / 0.35 = 1.31.
    expect(centeredZoom(tv, 1, range)).toBe(1.3);
  });
});
