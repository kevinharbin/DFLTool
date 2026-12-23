import { describe, expect, it } from 'vitest';
import { applyZero, checkZero, computeZero, zeroStrikeCounts, ZERO_GAP_MS } from '../src/index.ts';

describe('computeZero', () => {
  it('finds the mean offset of the group and its spread', () => {
    const r = computeZero([[0.53, 0.48], [0.535, 0.485], [0.525, 0.475], [0.53, 0.49], [0.53, 0.47]]);
    expect(r.ok).toBe(true);
    expect(r.zero!.dx).toBeCloseTo(0.03, 5);
    expect(r.zero!.dy).toBeCloseTo(-0.02, 5);
    expect(r.zero!.spread).toBeLessThan(0.02);
    expect(r.used).toHaveLength(5);
    expect(applyZero(r.zero, 0.53, 0.48)).toEqual([expect.closeTo(0.5, 5), expect.closeTo(0.5, 5)]);
  });

  it('leaves out a flier', () => {
    const r = computeZero([[0.52, 0.5], [0.521, 0.502], [0.519, 0.499], [0.52, 0.501], [0.7, 0.8]]);
    expect(r.ok).toBe(true);
    expect(r.used).toEqual([0, 1, 2, 3]);
    expect(r.zero!.dx).toBeCloseTo(0.02, 3);
  });

  it('refuses scattered shots, too few shots, and an offset that suggests wrong corners', () => {
    expect(computeZero([[0.5, 0.5], [0.5, 0.5]]).reason).toMatch(/at least 3/);
    expect(computeZero([[0.1, 0.1], [0.9, 0.1], [0.5, 0.9], [0.1, 0.9], [0.9, 0.9]]).ok).toBe(false);
    const far = computeZero([[0.85, 0.5], [0.851, 0.5], [0.849, 0.5]]);
    expect(far.ok).toBe(false);
    expect(far.reason).toMatch(/corners/);
  });
});

describe('checkZero', () => {
  const around = (x: number, y: number, r = 0.004): [number, number][] => [[x + r, y], [x - r, y], [x, y + r], [x, y - r]];

  it('gives no verdict under three shots', () => {
    expect(checkZero([[0.5, 0.5], [0.5, 0.5]])).toMatchObject({ shots: 2, status: 'few', offset: null });
  });

  it('a tight group on the centre dot is on zero', () => {
    const c = checkZero(around(0.505, 0.51));
    expect(c.status).toBe('ok');
    expect(c.dx).toBeCloseTo(0.005);
    expect(c.dy).toBeCloseTo(0.01);
    expect(c.offset).toBeCloseTo(Math.hypot(0.005 * 16 / 9, 0.01));
  });

  it('a tight group off the dot says re-zero; offset across counts in picture heights', () => {
    expect(checkZero(around(0.515, 0.5)).status).toBe('off'); // 0.015 across is 0.027 picture heights
    expect(checkZero(around(0.5, 0.53)).status).toBe('off');
  });

  it('a scattered group is too loose to tell, even centred', () => {
    const c = checkZero(around(0.5, 0.5, 0.08));
    expect(c.status).toBe('loose');
    expect(c.spread).toBeGreaterThan(0.06);
  });
});

describe('zeroStrikeCounts', () => {
  it('takes strikes near the target, fired slowly', () => {
    expect(zeroStrikeCounts(0.52, 0.47, 1000)).toBe(true);
    expect(zeroStrikeCounts(0.5 + 0.2 / (16 / 9), 0.5, 1000)).toBe(true);
  });
  it('drops strikes far from the target or in quick bursts', () => {
    expect(zeroStrikeCounts(0.95, 0.1, 1000)).toBe(false);
    expect(zeroStrikeCounts(0.5, 0.85, 1000)).toBe(false);
    expect(zeroStrikeCounts(0.5, 0.5, ZERO_GAP_MS - 1)).toBe(false);
  });
});
