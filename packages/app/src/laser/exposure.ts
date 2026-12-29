/**
 * The camera side of darkening (detector darken): sets the exposure on a phone camera track, and keeps
 * the result so the next session starts with it. Manual exposure where the camera has it (a fixed
 * exposure, so a dark game scene cannot brighten the camera again), else exposure compensation.
 * Shared by the play page's laser setup and the laser test page.
 *
 * With manual exposure it lowers the ISO first and shortens the exposure only down to EXPOSURE_FLOOR: a
 * projector (DLP) paints red, green and blue one after another, and much shorter exposures catch it
 * part way, as coloured bands that change every frame (2026-12-29: bands at 4, 2 and 1 ms and at the
 * 0.1 ms darkening reached; hits lost and phantom strikes; even at 8 ms only a faint band).
 */
import { darken, type DarkenResult } from '@dfl/detector';

/** A kept exposure: manual time (the browser's 100 microsecond units) and ISO, or compensation (EV). */
export type SavedExposure = { mode: 'manual'; time: number; iso?: number } | { mode: 'compensation'; ev: number };

type Range = { min: number; max: number; step?: number };
interface Caps { exposureMode?: string[]; exposureTime?: Range; exposureCompensation?: Range; iso?: Range }
interface Settings { exposureTime?: number; exposureCompensation?: number; iso?: number }

/** The shortest exposure darkening sets, in the browser's 100 microsecond units: 8.3 ms, one cycle at 120 Hz. */
export const EXPOSURE_FLOOR = 83;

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

/** Whether the camera reports the kept manual exposure (within 10%), where it reports it at all. */
function took(t: MediaStreamTrack, e: { time: number; iso?: number }): boolean {
  const s = (t.getSettings?.() ?? {}) as Settings;
  const near = (a: number | undefined, b: number) => a === undefined || Math.abs(a - b) <= b * 0.1;
  return near(s.exposureTime, e.time) && (!e.iso || near(s.iso, e.iso));
}

/**
 * Puts a kept exposure back on the camera (a new session, or the camera restarted). A camera that has
 * just opened can still be settling its own exposure and keep part of a setting (2026-12-29: a restart
 * kept ISO 16 but stayed at its automatic 25 ms, not the kept 8.3 ms), so a manual exposure is read
 * back and set again, the exposure time on its own as well, up to `tries` times.
 */
export async function applyExposure(t: MediaStreamTrack, e: SavedExposure | null | undefined, tries = 3, wait = 400): Promise<void> {
  if (!e) return;
  try {
    if (e.mode !== 'manual') return void (await apply(t, { exposureCompensation: e.ev }));
    const all = { exposureMode: 'manual', exposureTime: e.time, ...(e.iso ? { iso: e.iso } : {}) };
    await apply(t, all);
    for (let i = 1; i < tries && !took(t, e); i++) {
      await sleep(wait);
      await apply(t, all);
      await apply(t, { exposureMode: 'manual', exposureTime: e.time });
    }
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
    const r = c.exposureTime!, isoR = c.iso && c.iso.max > c.iso.min ? c.iso : null;
    const floor = Math.min(r.max, Math.max(r.min, EXPOSURE_FLOOR));
    const now = t.getSettings() as Settings;
    // Not below the floor to start with either: automatic may have gone shorter on a bright screen.
    let time = Math.max(floor, now.exposureTime ?? Math.min(r.max, Math.max(r.min, START_TIME)));
    let iso = isoR ? Math.min(isoR.max, Math.max(isoR.min, now.iso ?? 100)) : undefined;
    const round = (x: number) => +x.toFixed(2);
    let exposure: SavedExposure = { mode: 'manual', time: round(time), ...(iso ? { iso: Math.round(iso) } : {}) };
    const result = await darken(level, async (f) => {
      if (Date.now() > deadline) return false;
      // ISO first, then the exposure down to the floor; then no further.
      let nextIso = iso, nextTime = time;
      if (iso !== undefined && isoR && iso > isoR.min) nextIso = Math.max(isoR.min, iso * f);
      else if (time > floor) nextTime = Math.max(floor, time * f);
      else return false;
      try {
        await apply(t, { exposureMode: 'manual', exposureTime: round(nextTime), ...(nextIso !== undefined ? { iso: Math.round(nextIso) } : {}) }, tm.apply);
      } catch {
        return false;
      }
      iso = nextIso;
      time = nextTime;
      exposure = { mode: 'manual', time: round(time), ...(iso !== undefined ? { iso: Math.round(iso) } : {}) };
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
