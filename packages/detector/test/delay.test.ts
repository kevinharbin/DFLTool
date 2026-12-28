import { describe, expect, it } from 'vitest';
import { measureDelay, type DelayIO } from '../src/delay.ts';

/** A screen and camera: what is drawn shows up in the camera's frames `lag` ms after its animation frame. */
function rig(lag: number, contrast = 70): DelayIO & { stopped: boolean } {
  // Black from the start, however early the clock is (a fresh test worker's can be under the lag).
  const changes: { at: number; white: boolean }[] = [{ at: -Infinity, white: false }];
  // Like the page: show() changes what the next animation frame draws, 8 ms on.
  let drawn: Promise<number> = Promise.resolve(0);
  const r = {
    stopped: false,
    show: (p: 'dark' | 'white') => {
      drawn = new Promise<number>((res) => setTimeout(() => {
        const at = performance.now();
        changes.push({ at, white: p === 'white' });
        res(at);
      }, 8));
    },
    painted: () => drawn,
    frames: (on: (mean: number, at: number) => void) => {
      const id = setInterval(() => {
        const now = performance.now();
        const seen = [...changes].reverse().find((c) => c.at + lag <= now)!;
        on(seen.white ? 10 + contrast : 10, now);
      }, 5);
      return () => {
        clearInterval(id);
        r.stopped = true;
      };
    },
    wait: (ms: number) => new Promise<void>((res) => setTimeout(res, ms)),
  };
  return r;
}

describe('screen-to-game delay', () => {
  it('times each switch from its animation frame to the first camera frame that shows it', async () => {
    const io = rig(120);
    const r = await measureDelay(io, { switches: 4, settleMs: 200 });
    expect(r.ok).toBe(true);
    expect(r.seen).toBe(4);
    // The fake camera reports every 5 ms, and timers run late: within a few frames of the lag.
    expect(r.ms!).toBeGreaterThanOrEqual(120);
    expect(r.ms!).toBeLessThan(160);
    expect(io.stopped).toBe(true);
  });

  it('gives up when the camera cannot tell black from white', async () => {
    const r = await measureDelay(rig(50, 3), { switches: 2, settleMs: 100 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/barely sees/);
  });
});
