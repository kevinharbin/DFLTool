/** Detector on real Pixel footage of Blackbeard hits on a mid-gray screen (see fixtures/pixel-blackbeard.ts). */
import { describe, expect, it } from 'vitest';
import { replay, type DetectorParams } from '../src/index.ts';
import { CROP, loadWindows } from './fixtures/pixel-blackbeard.ts';

const windows = loadWindows();
const WHOLE: DetectorParams['quad'] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const RED: Partial<DetectorParams> = { signal: 'red', threshold: 18, minArea: 2, maxArea: 60, quad: WHOLE };

const run = (frames: (typeof windows)[number]['frames'], params: Partial<DetectorParams>) =>
  replay(frames, { width: CROP, height: CROP, params, debounceMs: 80 });

describe('real Pixel footage, red laser on a gray screen', () => {
  for (const { window: w, frames } of windows.filter((x) => x.window.hit)) {
    it(`red signal finds ${w.name} once, within 5 px`, async () => {
      const r = await run(frames, RED);
      expect(r.strikes).toHaveLength(1);
      const k = r.strikes[0]!;
      expect(Math.abs(k.x * CROP + w.x0 - w.hit!.x)).toBeLessThanOrEqual(5);
      expect(Math.abs(k.y * CROP + w.y0 - w.hit!.y)).toBeLessThanOrEqual(5);
      expect(k.color).toBe('red');
    });
  }

  for (const { window: w, frames } of windows.filter((x) => !x.window.hit)) {
    it(`red signal stays quiet on the ${w.name}`, async () => {
      expect((await run(frames, RED)).strikes).toHaveLength(0);
    });
  }

  it('luminance at the old default threshold misses every hit (why the red signal exists)', async () => {
    for (const { frames } of windows.filter((x) => x.window.hit)) {
      expect((await run(frames, { signal: 'luma', threshold: 50, quad: WHOLE })).strikes).toHaveLength(0);
    }
  });
});
