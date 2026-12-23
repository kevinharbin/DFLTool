// Darkening a phone camera (laser/exposure.ts) against a simulated track: a camera whose picture of a
// white screen clips at 255 until its exposure comes down.
import { describe, expect, it } from 'vitest';
import { BRIGHT_MAX } from '@dfl/detector';
import { applyExposure, darkenCamera } from '../src/laser/exposure.ts';

function track(opts: { manual: boolean; comp?: boolean; auto: number }) {
  const s = { exposureMode: 'continuous', exposureTime: opts.auto, exposureCompensation: 0 };
  const sets: Record<string, unknown>[] = [];
  const t = {
    getCapabilities: () => ({
      ...(opts.manual ? { exposureMode: ['continuous', 'manual'], exposureTime: { min: 1, max: 10000 } } : {}),
      ...(opts.comp ? { exposureCompensation: { min: -4, max: 4, step: 1 / 6 } } : {}),
    }),
    getSettings: () => ({ ...s }),
    applyConstraints: async (c: { advanced: Record<string, unknown>[] }) => {
      const a = c.advanced[0]!;
      sets.push(a);
      Object.assign(s, a);
      if (a.exposureMode === 'continuous') s.exposureTime = opts.auto;
    },
  };
  // White on the screen reads 3 per unit of exposure; compensation scales the automatic exposure by 2^ev.
  const level = async () => {
    const e = s.exposureMode === 'manual' ? s.exposureTime : opts.auto * 2 ** s.exposureCompensation;
    return Math.min(255, 3 * e);
  };
  return { t: t as unknown as MediaStreamTrack, s, sets, level };
}

describe('darkening the camera', () => {
  it('manual exposure: comes down from the automatic one until white is under clipping, and is kept', async () => {
    const c = track({ manual: true, auto: 333 });
    const r = await darkenCamera(c.t, c.level);
    expect(r.ok).toBe(true);
    expect(r.before).toBe(255);
    expect(r.level).toBeLessThanOrEqual(BRIGHT_MAX);
    expect(r.exposure).toMatchObject({ mode: 'manual' });
    expect(c.s.exposureMode).toBe('manual');
    // The kept exposure goes back on a restarted camera.
    const d = track({ manual: true, auto: 333 });
    await applyExposure(d.t, r.exposure);
    expect(d.s).toMatchObject({ exposureMode: 'manual', exposureTime: (r.exposure as { time: number }).time });
  }, 15000);

  it('a camera already dark enough is left automatic', async () => {
    const c = track({ manual: true, auto: 30 });
    const r = await darkenCamera(c.t, c.level);
    expect(r).toMatchObject({ ok: true, steps: 0, exposure: null });
    expect(c.s.exposureMode).toBe('continuous');
  }, 15000);

  it('without manual exposure, uses exposure compensation', async () => {
    const c = track({ manual: false, comp: true, auto: 200 });
    const r = await darkenCamera(c.t, c.level);
    expect(r.ok).toBe(true);
    expect(r.exposure).toMatchObject({ mode: 'compensation' });
    expect(c.s.exposureCompensation).toBeLessThan(0);
  }, 15000);
});
