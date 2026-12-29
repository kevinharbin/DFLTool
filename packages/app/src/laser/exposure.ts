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

/** Timings, for tests. */
export interface DarkenTimes {
  /** Time for the camera to show a new exposure. */
  settle: number;
  /** For automatic exposure to settle on the white first. */
  auto: number;
  /** A camera that has not taken an exposure setting by then never will: some phones never answer. */
  apply: number;
  /** No more steps after this long: the white screen must not stay up. */
  limit: number;
}
const TIMES: DarkenTimes = { settle: 500, auto: 1200, apply: 2000, limit: 12000 };
/** Where to start when the camera does not say its exposure: one frame at 30 fps (the browser's 100 microsecond units). */
const START_TIME = 330;

const caps = (t: MediaStreamTrack): Caps => (t.getCapabilities?.() ?? {}) as Caps;
/** Sets an exposure; rejects when the camera refuses it or has not answered within ms. */
function apply(t: MediaStreamTrack, c: Record<string, unknown>, ms = TIMES.apply): Promise<void> {
  return new Promise((res, rej) => {
    const timer = setTimeout(() => rej(new Error('The camera did not answer an exposure change.')), ms);
    t.applyConstraints({ advanced: [c as MediaTrackConstraintSet] }).then(
      () => {
        clearTimeout(timer);
        res();
      },
      (e: unknown) => {
        clearTimeout(timer);
        rej(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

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
 * does not carry over. It always ends, and soon: a camera that does not answer an exposure change, or
 * steps past times.limit, end it where it is (ok false when white still reads too bright).
 */
export async function darkenCamera(t: MediaStreamTrack, level: () => Promise<number>, times: Partial<DarkenTimes> = {}): Promise<DarkenResult & { exposure: SavedExposure | null }> {
  const tm = { ...TIMES, ...times };
  const deadline = Date.now() + tm.limit;
  const c = caps(t);
  const manual = !!(c.exposureTime && c.exposureMode?.includes('manual'));
  const comp = c.exposureCompensation;
  if (!manual && !comp) {
    const l = await level();
    return { ok: false, level: l, before: l, steps: 0, exposure: null };
  }
  // Automatic first, which has already turned down for the white: start from where it settled.
  try {
    await apply(t, manual ? { exposureMode: 'continuous' } : { exposureCompensation: 0 }, tm.apply);
  } catch {
    /* already automatic, or the camera does not answer: the steps find out */
  }
  await sleep(tm.auto);
  if (manual) {
    const r = c.exposureTime!;
    let time = (t.getSettings() as Settings).exposureTime ?? Math.min(r.max, Math.max(r.min, START_TIME));
    let exposure: SavedExposure = { mode: 'manual', time };
    const result = await darken(level, async (f) => {
      if (time <= r.min || Date.now() > deadline) return false;
      const next = Math.max(r.min, time * f);
      try {
        await apply(t, { exposureMode: 'manual', exposureTime: +next.toFixed(2) }, tm.apply);
      } catch {
        return false;
      }
      time = next;
      exposure = { mode: 'manual', time: +time.toFixed(2) };
      await sleep(tm.settle);
      return true;
    });
    // Nothing to darken: leave the camera automatic.
    return { ...result, exposure: result.steps ? exposure : null };
  }
  let ev = 0;
  const result = await darken(level, async (f) => {
    if (ev <= comp!.min || Date.now() > deadline) return false;
    const next = Math.max(comp!.min, ev + Math.log2(f));
    try {
      await apply(t, { exposureCompensation: next }, tm.apply);
    } catch {
      return false;
    }
    ev = next;
    await sleep(tm.settle);
    return true;
  });
  return { ...result, exposure: result.steps ? { mode: 'compensation', ev } : null };
}
