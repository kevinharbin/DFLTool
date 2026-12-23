import { describe, expect, it } from 'vitest';
import { NOISE_CAP, NOISE_FLOOR, thresholdFromNoise } from '../src/noise.ts';

describe('automatic threshold', () => {
  it('a quiet screen keeps the floor, so faint hits still count', () => {
    expect(thresholdFromNoise([], 60).threshold).toBe(NOISE_FLOOR);
    expect(thresholdFromNoise([19, 20], 60).threshold).toBe(26);
  });

  it('goes above the noise, leaving out the single loudest spot', () => {
    // The first TV session: flicker mostly 20 to 50, now and then up to 80; one glint at 150.
    const r = thresholdFromNoise([22, 31, 45, 80, 33, 150, 27], 60);
    expect(r.noise).toBe(80);
    expect(r.threshold).toBe(104);
    expect(r.spots).toBe(7);
  });

  it('never goes so high that laser hits (140 and up) are lost', () => {
    expect(thresholdFromNoise([200, 210, 190, 205], 60).threshold).toBe(NOISE_CAP);
    expect(NOISE_CAP).toBeLessThan(140);
  });
});
