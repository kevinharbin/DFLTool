import { describe, expect, it } from 'vitest';
import { replay, summarize, type ReplayFrame } from '../src/index.ts';
import { frame, RED } from './frames.ts';

const W = 160, H = 90;

/** 30 fps clip: a shot every 15 frames, lit for 2 frames, at known points. */
function* clip(points: [number, number][], interval = 1000 / 30): Generator<ReplayFrame> {
  const n = points.length * 15 + 5;
  for (let i = 0; i < n; i++) {
    const k = Math.floor(i / 15), lit = i % 15 === 5 || i % 15 === 6;
    const p = points[k];
    yield { ts: i * interval, rgba: frame(W, H, 40, lit && p ? [{ x: p[0], y: p[1], r: 3, rgb: RED }] : []) };
  }
}

describe('replay', () => {
  it('finds every shot with its pulse length and maps it to the screen', async () => {
    const pts: [number, number][] = [[0.25, 0.25], [0.5, 0.5], [0.75, 0.6]];
    const r = await replay(clip(pts), { width: W, height: H, params: { quad: [[0, 0], [1, 0], [1, 1], [0, 1]] } });
    expect(r.strikes).toHaveLength(3);
    r.strikes.forEach((s, i) => {
      expect(s.n).toBe(i + 1);
      expect(s.screen[0]).toBeCloseTo(pts[i]![0], 2);
      expect(s.screen[1]).toBeCloseTo(pts[i]![1], 2);
      expect(s.pulseFrames).toBe(2);
    });
    const s = summarize(r);
    expect(s.meanPulseMs).toBe(67);
    expect(s.fps).toBeCloseTo(30, 5);
  });

  it('maps through the screen quad', async () => {
    const quad = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]] as const;
    const r = await replay(clip([[0.5, 0.35]]), { width: W, height: H, params: { quad } });
    expect(r.strikes[0]!.screen[0]).toBeCloseTo(0.5, 2);
    expect(r.strikes[0]!.screen[1]).toBeCloseTo(0.25, 2);
  });
});
