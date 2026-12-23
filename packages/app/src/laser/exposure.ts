/**
 * The camera side of darkening (detector darken): sets the exposure on a phone camera track, and keeps
 * the result so the next session starts with it. Manual exposure where the camera has it (a fixed
 * exposure, so a dark game scene cannot brighten the camera again), else exposure compensation.
 * Shared by the play page's laser setup and the laser test page.
 */
import { darken, type DarkenResult } from '@dfl/detector';

/** A kept exposure: manual time (the browser's 100 microsecond units) or compensation (EV). */
export type SavedExposure = { mode: 'manual'; time: number } | { mode: 'compensation'; ev: number };

type Range = { min: number; max: number; step?: number };
interface Caps { exposureMode?: string[]; exposureTime?: Range; exposureCompensation?: Range }
interface Settings { exposureTime?: number; exposureCompensation?: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Time for the camera to show a new exposure. */
const SETTLE = 500;

const caps = (t: MediaStreamTrack): Caps => (t.getCapabilities?.() ?? {}) as Caps;
const apply = (t: MediaStreamTrack, c: Record<string, unknown>) => t.applyConstraints({ advanced: [c as MediaTrackConstraintSet] });

/** Whether this camera's exposure can be set at all. */
export function canSetExposure(t: MediaStreamTrack): boolean {
  const c = caps(t);
  return !!((c.exposureTime && c.exposureMode?.includes('manual')) || c.exposureCompensation);
}

/** Puts a kept exposure back on the camera (a new session, or the camera restarted). */
export async function applyExposure(t: MediaStreamTrack, e: SavedExposure | null | undefined): Promise<void> {
  if (!e) return;
  try {
    if (e.mode === 'manual') await apply(t, { exposureMode: 'manual', exposureTime: e.time });
    else await apply(t, { exposureCompensation: e.ev });
  } catch {
    /* the camera changed: keep its own exposure */
  }
}

/**
 * Darkens the camera until white on the screen is just under clipping. The caller shows white the whole
 * time; level() measures the picture's bright level. Starts from automatic exposure, so an old setting
 * does not carry over.
 */
export async function darkenCamera(t: MediaStreamTrack, level: () => Promise<number>): Promise<DarkenResult & { exposure: SavedExposure | null }> {
  const c = caps(t);
  const manual = !!(c.exposureTime && c.exposureMode?.includes('manual'));
  const comp = c.exposureCompensation;
  if (!manual && !comp) {
    const l = await level();
    return { ok: false, level: l, before: l, steps: 0, exposure: null };
  }
  // Automatic first, which has already turned down for the white: start from where it settled.
  try {
    await apply(t, manual ? { exposureMode: 'continuous' } : { exposureCompensation: 0 });
  } catch {
    /* already automatic */
  }
  await sleep(1200);
  let exposure: SavedExposure | null = null;
  if (manual) {
    const r = c.exposureTime!;
    let time = (t.getSettings() as Settings).exposureTime ?? r.max / 10;
    exposure = { mode: 'manual', time };
    const result = await darken(level, async (f) => {
      if (time <= r.min) return false;
      time = Math.max(r.min, time * f);
      exposure = { mode: 'manual', time: +time.toFixed(2) };
      await apply(t, { exposureMode: 'manual', exposureTime: exposure.time });
      await sleep(SETTLE);
      return true;
    });
    // Nothing to darken: leave the camera automatic.
    return { ...result, exposure: result.steps ? exposure : null };
  }
  let ev = 0;
  const result = await darken(level, async (f) => {
    if (ev <= comp!.min) return false;
    ev = Math.max(comp!.min, ev + Math.log2(f));
    await apply(t, { exposureCompensation: ev });
    await sleep(SETTLE);
    return true;
  });
  return { ...result, exposure: result.steps ? { mode: 'compensation', ev } : null };
}
