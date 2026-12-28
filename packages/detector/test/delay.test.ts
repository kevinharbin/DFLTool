import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DELAY_SWITCHES, measureDelay, type DelayIO } from '../src/delay.ts';

// On a simulated clock: timers and performance.now() move only when the test moves them, so a busy machine
// cannot make a timer run late and the results are exact.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Runs a measurement to the end on the simulated clock. */
async function run<T>(p: Promise<T>): Promise<T> {
  let done = false;
  void p.finally(() => (done = true));
  for (let i = 0; i < 1000 && !done; i++) await vi.advanceTimersByTimeAsync(50);
  return p;
}

/**
 * A screen and camera. show() changes what the next animation frame draws, 8 ms on, as on the page; the
 * camera reports a frame every 5 ms, showing what was drawn lag(n) ms before (n counts the changes drawn).
 */
function rig(lag: (n: number) => number, contrast = 70): DelayIO & { stopped: boolean } {
  const changes: { at: number; white: boolean; lag: number }[] = [{ at: -Infinity, white: false, lag: 0 }];
  let drawn: Promise<number> = Promise.resolve(0);
  const r = {
    stopped: false,
    show: (p: 'dark' | 'white') => {
      drawn = new Promise<number>((res) =>
        setTimeout(() => {
          const at = performance.now();
          changes.push({ at, white: p === 'white', lag: lag(changes.length) });
          res(at);
        }, 8),
      );
    },
    painted: () => drawn,
    frames: (on: (mean: number, at: number) => void) => {
      const id = setInterval(() => {
        const now = performance.now();
        const seen = [...changes].reverse().find((c) => c.at + c.lag <= now)!;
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
    const io = rig(() => 120);
    const r = await run(measureDelay(io));
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ seen: DELAY_SWITCHES, tried: DELAY_SWITCHES, dark: 10, white: 80 });
    // The first camera frame at or after the lag: within one frame (5 ms) of it.
    expect(r.min!).toBeGreaterThanOrEqual(120);
    expect(r.max!).toBeLessThan(125);
    expect(io.stopped).toBe(true);
  });

  it('reports the middle, fastest and slowest when the delay varies', async () => {
    // The two level checks draw first (changes 1 and 2); the switches after them alternate 80 and 200 ms.
    const r = await run(measureDelay(rig((n) => (n <= 2 ? 100 : n % 2 ? 80 : 200))));
    expect(r.ok).toBe(true);
    expect(r.min!).toBeGreaterThanOrEqual(80);
    expect(r.min!).toBeLessThan(85);
    expect(r.max!).toBeGreaterThanOrEqual(200);
    expect(r.max!).toBeLessThan(205);
    // Half of each: the median falls between them.
    expect(r.ms!).toBeGreaterThan(r.min!);
    expect(r.ms!).toBeLessThan(r.max!);
  });

  it('gives up when the camera cannot tell black from white', async () => {
    const io = rig(() => 50, 3);
    const r = await run(measureDelay(io));
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/barely sees/);
    expect(io.stopped).toBe(true);
  });
});
