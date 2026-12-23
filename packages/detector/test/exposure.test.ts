import { describe, expect, it } from 'vitest';
import { brightLevel, BRIGHT_MAX, BRIGHT_TARGET, darken, exposureFactor } from '../src/exposure.ts';
import type { Quad } from '../src/mapping.ts';

const quad: Quad = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]];

/** A camera that clips at 255: what it shows is the scene's brightness times the exposure. */
function camera(scene: number, exposure: number, min = 1) {
  const cam = { exposure, sets: 0 };
  const level = async () => Math.min(255, scene * cam.exposure);
  const down = async (f: number) => {
    if (cam.exposure <= min) return false;
    cam.exposure = Math.max(min, cam.exposure * f);
    cam.sets++;
    return true;
  };
  return { cam, level, down };
}

describe('camera darkening', () => {
  it('measures the bright level inside the corners only', () => {
    const w = 40, h = 40, luma = new Float32Array(w * h).fill(250);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) luma[y * w + x] = 120;
    expect(brightLevel(luma, w, h, quad)).toBe(120);
  });

  it('leaves a picture that is dark enough alone', async () => {
    const c = camera(0.9, 100);
    const r = await darken(c.level, c.down);
    expect(r).toMatchObject({ ok: true, steps: 0, level: 90 });
    expect(c.cam.sets).toBe(0);
  });

  it('halves while clipped, then steps down to about BRIGHT_TARGET', async () => {
    // White on the TV would read 800 at this exposure: clipped.
    const c = camera(8, 100);
    const r = await darken(c.level, c.down);
    expect(r.ok).toBe(true);
    expect(r.before).toBe(255);
    expect(r.level).toBeLessThanOrEqual(BRIGHT_MAX);
    expect(r.level).toBeGreaterThan(55);
  });

  it('says so when the camera can go no darker', async () => {
    const c = camera(1000, 4, 1);
    const r = await darken(c.level, c.down);
    expect(r.ok).toBe(false);
    expect(c.cam.exposure).toBe(1);
  });

  it('halves while clipped and scales by at most a third otherwise', () => {
    expect(exposureFactor(255)).toBe(0.5);
    expect(exposureFactor(200)).toBeCloseTo(BRIGHT_TARGET / 200);
    expect(exposureFactor(240)).toBeCloseTo(0.33);
    expect(exposureFactor(BRIGHT_MAX)).toBe(1);
  });
});
