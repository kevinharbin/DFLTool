import { describe, expect, it } from 'vitest';
import { scoreSuite, type SuiteRecord } from '../src/index.ts';

const T = (x: number, y: number) => ({ kind: 'bullseye' as const, x, y, r: 0.05 });
const rec: SuiteRecord = {
  suite: 'A',
  clip: 'c.webm',
  startedAt: '',
  pictureMm: [1600, 900],
  screens: [
    { n: 1, name: 'one', startMs: 8000, endMs: 10000, targets: [T(0.25, 0.35), T(0.75, 0.35), T(0.5, 0.7)] },
    { n: 2, name: 'two', startMs: 10000, endMs: 12000, targets: [T(0.2, 0.2), T(0.8, 0.2), T(0.5, 0.8)] },
  ],
};

describe('scoreSuite', () => {
  it('counts targets found per screen, extra strikes and strikes outside the screens', () => {
    const s = scoreSuite(
      [
        { t: 3000, screen: [0.5, 0.5] }, // countdown
        { t: 8500, screen: [0.26, 0.36] },
        { t: 9000, screen: [0.75, 0.34] },
        { t: 9200, screen: [0.75, 0.36] }, // second strike on the same target
        { t: 9950, screen: [0.2, 0.2] }, // just before screen 2 appears: counts for screen 2
        { t: 11000, screen: [0.5, 0.5] }, // near no target
        { t: 12300, screen: [0.5, 0.8] }, // late, still screen 2
        { t: 13000, screen: [0.8, 0.2] }, // after the suite
      ],
      rec,
    );
    expect(s.screens.map((x) => [x.found, x.extra])).toEqual([
      [2, 1],
      [2, 1],
    ]);
    expect([s.found, s.targets, s.extra, s.outside]).toEqual([4, 6, 2, 2]);
    expect(s.screens[0]!.aimMm).toBeGreaterThan(0);
    expect(s.screens[0]!.aimMm).toBeLessThan(20);
  });
});
