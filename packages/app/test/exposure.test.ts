// Darkening a phone camera (laser/exposure.ts) against a simulated track: a camera whose picture of a
// white screen clips at 255 until its exposure comes down, and cameras that never answer or barely darken.
import { describe, expect, it } from 'vitest';
import { BRIGHT_MAX } from '@dfl/detector';
import { applyExposure, darkenCamera, EXPOSURE_FLOOR } from '../src/laser/exposure.ts';

function track(opts: { manual: boolean; comp?: boolean; auto: number; silent?: 'manual' | 'all'; noTime?: boolean; noIso?: boolean; bright?: number; dropTime?: number }) {
  const s = { exposureMode: 'continuous', exposureTime: opts.auto, exposureCompensation: 0, iso: 100 };
  const sets: Record<string, unknown>[] = [];
  const t = {
    getCapabilities: () => ({
      ...(opts.manual ? { exposureMode: ['continuous', 'manual'], exposureTime: { min: 1, max: 10000 }, ...(opts.noIso ? {} : { iso: { min: 16, max: 3200, step: 1 } }) } : {}),
      ...(opts.comp ? { exposureCompensation: { min: -4, max: 4, step: 1 / 6 } } : {}),
    }),
    getSettings: () => (opts.noTime ? { exposureMode: s.exposureMode } : { ...s }),
    applyConstraints: (c: { advanced: Record<string, unknown>[] }) => {
      const a = c.advanced[0]!;
      // Some phones never answer: the promise neither resolves nor rejects.
      if (opts.silent === 'all' || (opts.silent === 'manual' && a.exposureMode === 'manual')) return new Promise<void>(() => {});
      return Promise.resolve().then(() => setNow(a));
    },
  };
  const setNow = (a: Record<string, unknown>) => {
    sets.push(a);
    // A camera still settling just after it opened: keeps its own exposure time for the first dropTime settings.
    if (opts.dropTime && opts.dropTime-- > 0) {
      const rest = { ...a };
      delete rest.exposureTime;
      Object.assign(s, rest);
      return;
    }
    Object.assign(s, a);
    if (a.exposureMode === 'continuous') s.exposureTime = opts.auto;
  };
  // White on the screen reads 3 per unit of exposure at ISO 100 (or opts.bright); ISO scales it; compensation scales the automatic exposure by 2^ev.
  const level = async () => {
    const e = s.exposureMode === 'manual' ? (s.exposureTime * s.iso) / 100 : opts.auto * 2 ** s.exposureCompensation;
    return Math.min(255, (opts.bright ?? 3) * e);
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

  it('a camera that never answers an exposure change: ends soon, with the white screen not left up', async () => {
    const times = { settle: 10, auto: 10, apply: 50, limit: 400 };
    for (const silent of ['manual', 'all'] as const) {
      const c = track({ manual: true, auto: 333, silent });
      const t0 = Date.now();
      const r = await darkenCamera(c.t, c.level, times);
      expect(Date.now() - t0).toBeLessThan(1000);
      expect(r).toMatchObject({ ok: false, steps: 0, exposure: null });
    }
  });

  it('stops stepping at the time limit, where it got to', async () => {
    // Each step brings white down only a little (a camera that barely darkens), so it would take many steps.
    const c = track({ manual: true, auto: 333 });
    let calls = 0;
    const slow = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 60));
      return 255;
    };
    const t0 = Date.now();
    const r = await darkenCamera(c.t, slow, { settle: 10, auto: 10, apply: 50, limit: 150 });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.ok).toBe(false);
    expect(calls).toBeLessThan(6);
  });

  it('a camera that does not say its exposure starts from one frame at 30 fps, not a tenth of its longest', async () => {
    const c = track({ manual: true, auto: 333, noTime: true });
    await darkenCamera(c.t, c.level, { settle: 1, auto: 1 });
    const first = c.sets.find((a) => a.exposureMode === 'manual')!;
    expect(first.exposureTime).toBeLessThanOrEqual(330);
  });

  it('lowers the ISO before the exposure, and never shortens the exposure below the floor (a projector bands under it)', async () => {
    const c = track({ manual: true, auto: 333 });
    const r = await darkenCamera(c.t, c.level, { settle: 1, auto: 1 });
    expect(r.ok).toBe(true);
    const manual = c.sets.filter((a) => a.exposureMode === 'manual');
    // The ISO reaches its lowest before the exposure first changes.
    const firstShorter = manual.findIndex((a) => (a.exposureTime as number) < 333);
    expect(manual.slice(0, firstShorter).at(-1)?.iso).toBe(16);
    for (const a of manual) expect(a.exposureTime as number).toBeGreaterThanOrEqual(EXPOSURE_FLOOR);
    expect(r.exposure).toMatchObject({ mode: 'manual', iso: 16 });
  });

  it('a screen too bright for the floor: stops there, not darker, and says so', async () => {
    // A very bright projector: white still clips at ISO 16 and the floor.
    const c = track({ manual: true, auto: 333, bright: 300 });
    const r = await darkenCamera(c.t, c.level, { settle: 1, auto: 1 });
    expect(r.ok).toBe(false);
    expect(c.s.exposureTime).toBe(EXPOSURE_FLOOR);
    expect(c.s.iso).toBe(16);
  });

  it('a camera without ISO: the exposure alone, down to the floor', async () => {
    const c = track({ manual: true, auto: 333, noIso: true });
    const r = await darkenCamera(c.t, c.level, { settle: 1, auto: 1 });
    expect(r.ok).toBe(false);
    expect(c.s.exposureTime).toBe(EXPOSURE_FLOOR);
    expect(c.sets.some((a) => 'iso' in a)).toBe(false);
  });

  it('restoring a kept exposure: sets it again when a camera that just opened kept its own exposure time', async () => {
    const c = track({ manual: true, auto: 250, dropTime: 1 });
    await applyExposure(c.t, { mode: 'manual', time: 83, iso: 16 }, 3, 1);
    expect(c.s.exposureTime).toBe(83);
    expect(c.s.iso).toBe(16);
  });

  it('restoring: one setting when the camera takes it', async () => {
    const c = track({ manual: true, auto: 250 });
    await applyExposure(c.t, { mode: 'manual', time: 83, iso: 16 }, 3, 1);
    expect(c.sets).toHaveLength(1);
  });
});
