/**
 * Recorded test suites: the page shows a fixed series of screens, each with a few targets the shooter
 * hits once each, while it records the camera. The suite record says when each screen was up (ms from
 * the start of the recording) and where its targets were, so strikes from a replay of the clip, or from
 * the live detector, can be scored per screen without anyone typing in shot counts.
 */

/** zero: the game's zero target (rings round a centre dot); r is the centre dot's radius. */
export type TargetKind = 'bullseye' | 'dot' | 'ring' | 'square' | 'silhouette' | 'zero';

export interface SuiteTarget {
  kind: TargetKind;
  /** Centre in picture coordinates, 0 to 1 across and down. */
  x: number;
  y: number;
  /** Radius as a share of the picture height. */
  r: number;
}

export interface SuiteScreenRecord {
  n: number;
  name: string;
  /** When the targets were up, in ms from the start of the recording. */
  startMs: number;
  endMs: number;
  targets: SuiteTarget[];
  /** Requested exposure for this screen in ms, or 'auto'; absent when the suite does not change it. */
  exposureMs?: number | 'auto';
  /** Camera settings the browser reported when the screen started. */
  camera?: Record<string, unknown>;
}

export interface SuiteRecord {
  suite: string;
  /** File name of the recorded clip. */
  clip: string;
  startedAt: string;
  screens: SuiteScreenRecord[];
  /** Picture size in mm (width, height), for aim offsets in mm. */
  pictureMm?: [number, number];
  /** The shooter left the suite early; later screens are missing. */
  aborted?: boolean;
}

export interface SuiteStrike {
  /** ms from the start of the recording. */
  t: number;
  /** Picture coordinates. */
  screen: [number, number];
}

export interface ScreenScore {
  n: number;
  name: string;
  exposureMs?: number | 'auto';
  targets: number;
  /** Targets with at least one strike near them. */
  found: number;
  /** Strikes near no target, or second strikes on a target. */
  extra: number;
  /** Mean distance from strike to target centre in mm (shooter aim plus mapping error). */
  aimMm: number | null;
}

export interface SuiteScore {
  screens: ScreenScore[];
  targets: number;
  found: number;
  extra: number;
  /** Strikes before the first screen or after the last one (countdown, page changes). */
  outside: number;
}

/** A strike counts for a target within this distance (picture heights), or 3 target radii if larger. */
export const HIT_DISTANCE = 0.1;
/** Strikes this early (ms) still count for the next screen; a shot fired just as it appears lands late. */
export const EARLY_MS = 100;
/** Strikes this long (ms) after the last screen still count for it. */
export const LATE_MS = 500;

export function scoreSuite(strikes: SuiteStrike[], rec: SuiteRecord, aspect = 16 / 9): SuiteScore {
  const mmW = rec.pictureMm?.[0] || null;
  const mmH = rec.pictureMm?.[1] || (mmW ? mmW / aspect : null);
  const screens = rec.screens.map((s) => ({ s, hits: s.targets.map(() => 0), extra: 0, aim: [] as number[] }));
  let outside = 0;
  for (const k of strikes) {
    let cur: (typeof screens)[number] | undefined;
    for (const sc of screens) if (sc.s.startMs <= k.t + EARLY_MS) cur = sc;
    const last = screens[screens.length - 1];
    if (!cur || !last || k.t > last.s.endMs + LATE_MS) {
      outside++;
      continue;
    }
    let best = -1, bd = Infinity;
    cur.s.targets.forEach((g, i) => {
      const d = Math.hypot((k.screen[0] - g.x) * aspect, k.screen[1] - g.y);
      if (d <= Math.max(HIT_DISTANCE, 3 * g.r) && d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best < 0 || cur.hits[best]! > 0) cur.extra++;
    if (best >= 0) {
      cur.hits[best]!++;
      const g = cur.s.targets[best]!;
      if (mmW && mmH) cur.aim.push(Math.hypot((k.screen[0] - g.x) * mmW, (k.screen[1] - g.y) * mmH));
    }
  }
  const out: ScreenScore[] = screens.map(({ s, hits, extra, aim }) => ({
    n: s.n,
    name: s.name,
    ...(s.exposureMs !== undefined ? { exposureMs: s.exposureMs } : {}),
    targets: s.targets.length,
    found: hits.filter((h) => h > 0).length,
    extra,
    aimMm: aim.length ? aim.reduce((a, b) => a + b, 0) / aim.length : null,
  }));
  return {
    screens: out,
    targets: out.reduce((a, s) => a + s.targets, 0),
    found: out.reduce((a, s) => a + s.found, 0),
    extra: out.reduce((a, s) => a + s.extra, 0),
    outside,
  };
}
