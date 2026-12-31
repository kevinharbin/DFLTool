import { describe, expect, it } from 'vitest';
import { scoreSuite, ZERO_SHOTS } from '@dfl/detector';
import { SUITE_C, SUITES } from '../src/m0/suite.ts';
import { ZERO_DOT, ZERO_FIELD } from '../src/laser/zero-target.ts';

describe('suite C: the zero target', () => {
  it("is the game's zeroing: one zero target at the center per screen, as many screens as zeroing shots", () => {
    expect(SUITES.map((s) => s.id)).toEqual(['A', 'B', 'C']);
    expect(SUITE_C.screens).toHaveLength(ZERO_SHOTS);
    for (const sc of SUITE_C.screens) {
      expect(sc.bg.colors).toEqual([ZERO_FIELD]);
      expect(sc.targets).toEqual([{ kind: 'zero', x: 0.5, y: 0.5, r: ZERO_DOT / 100 }]);
    }
    expect(SUITE_C.marks).toBe(true);
  });

  it('scores a shot near the center as found, with its distance in mm', () => {
    const screens = SUITE_C.screens.map((sc, i) => ({ n: i + 1, name: sc.name, startMs: i * 6000, endMs: i * 6000 + 6000, targets: sc.targets }));
    const r = scoreSuite([{ t: 1000, screen: [0.51, 0.5] }], { suite: 'C', clip: 'c.webm', startedAt: '', screens, pictureMm: [1000, 562.5] });
    expect(r.found).toBe(1);
    expect(r.screens[0]!.aimMm).toBeCloseTo(10, 5);
  });
});
