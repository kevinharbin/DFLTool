import { describe, expect, it } from 'vitest';
import { applyZero, computeZero } from '../src/index.ts';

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
