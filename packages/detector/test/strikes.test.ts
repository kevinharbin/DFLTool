import { describe, expect, it } from 'vitest';
import { StrikeTracker, type Spot, type Strike } from '../src/index.ts';

const spot = (x = 0.5): Spot => ({ x, y: 0.5, area: 20, peak: 100, color: 'red', confidence: 1, weight: 100 });

/** Feed frames at a fixed interval: true = lit. */
function feed(t: StrikeTracker, pattern: boolean[], interval = 1000 / 30, start = 0) {
  const started: Strike[] = [], ended: Strike[] = [];
  pattern.forEach((lit, i) => {
    const u = t.push(start + i * interval, lit ? spot() : null);
    if (u.started) started.push(u.started);
    if (u.ended) ended.push(u.ended);
  });
  return { started, ended };
}

describe('StrikeTracker', () => {
  it('counts one strike per pulse and measures its length', () => {
    const { started, ended } = feed(new StrikeTracker(), [false, false, false, true, true, false, false]);
    expect(started).toHaveLength(1);
    expect(ended).toHaveLength(1);
    expect(ended[0]!.pulseFrames).toBe(2);
    expect(ended[0]!.pulseMs).toBe(67); // two frames at 30 fps
    expect(ended[0]!.t).toBeCloseTo(100, 5);
  });

  it('separates pulses with a dark frame between them', () => {
    const { started } = feed(new StrikeTracker({ debounceMs: 80 }), [true, true, false, false, true, true, false, false, true, false]);
    expect(started).toHaveLength(3);
  });

  it('drops a pulse that starts inside the debounce time', () => {
    // 60 fps: pulses start 50 ms apart, debounce 80 ms
    const { started, ended } = feed(new StrikeTracker({ debounceMs: 80 }), [true, true, false, true, true, false], 1000 / 60);
    expect(started).toHaveLength(1);
    expect(ended).toHaveLength(1);
  });

  it('starts a new strike when the spot jumps elsewhere, so a stuck spot cannot swallow a hit', () => {
    const t = new StrikeTracker({ debounceMs: 80 });
    const xs = [0.2, 0.2, 0.2, 0.2, 0.2, 0.8, 0.8, 0.8, 0.2];
    const started: Strike[] = [], ended: Strike[] = [];
    xs.forEach((x, i) => {
      const u = t.push(i * 33, spot(x));
      if (u.started) started.push(u.started);
      if (u.ended) ended.push(u.ended);
    });
    expect(started.map((k) => k.x)).toEqual([0.2, 0.8, 0.2]);
    expect(ended[0]!.pulseFrames).toBe(5);
  });

  it('reports the median frame interval', () => {
    const t = new StrikeTracker();
    feed(t, Array(10).fill(false), 1000 / 60);
    expect(t.frameIntervalMs()).toBeCloseTo(16.67, 1);
  });
});
