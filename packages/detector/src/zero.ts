/**
 * Zeroing (spec M1): the shooter fires a few shots at a target in the middle of the picture; the mean
 * offset of the group from the target is the gun's zero, subtracted from every later strike. Shots far
 * from the rest (a flinch, a false detection) are left out. Coordinates are picture shares (0 to 1
 * across and down); distances are in picture heights.
 */
import type { Point } from './mapping.ts';

export interface Zero {
  /** Mean offset of the group from the target, in picture shares (x across, y down). */
  dx: number;
  dy: number;
  /** Root mean square distance of the used shots from their centre, in picture heights. */
  spread: number;
  shots: number;
  at: string;
}

export interface ZeroResult {
  ok: boolean;
  zero?: Zero;
  /** Indices of the shots that were used. */
  used: number[];
  reason?: string;
}

/** Shots needed for a zero. */
export const ZERO_SHOTS = 5;
/** Fewest shots left after dropping fliers. */
const MIN_USED = 3;
/** A shot this far (picture heights) from the group's median, or 3 median distances if larger, is a flier. */
const FLIER = 0.04;
/** A group wider than this (RMS, picture heights) is too loose to zero from. */
export const MAX_SPREAD = 0.06;
/** An offset larger than this (picture heights) more likely means wrong corners than a gun this far off. */
export const MAX_ZERO_OFFSET = 0.25;
/**
 * Laser strikes while zeroing count only this close to the target (picture heights): a little more than
 * MAX_ZERO_OFFSET, so every group that could give a zero gets in, and stray strikes from reflections or the
 * picture's edges do not (TV session, 2026-12-23: phantom strikes filled the 5 shots).
 */
export const ZERO_RADIUS = 0.3;
/** Laser strikes while zeroing count at most this often (ms): shots are fired slowly, phantom bursts come about 100 ms apart. */
export const ZERO_GAP_MS = 300;

/** Whether a laser strike at (x, y) while zeroing can be a shot at the target, ms after the last shot that counted. */
export function zeroStrikeCounts(x: number, y: number, sinceLastMs: number, target: Point = [0.5, 0.5], aspect = 16 / 9): boolean {
  return sinceLastMs >= ZERO_GAP_MS && Math.hypot((x - target[0]) * aspect, y - target[1]) <= ZERO_RADIUS;
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[s.length >> 1]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

export function computeZero(shots: readonly Point[], target: Point = [0.5, 0.5], aspect = 16 / 9): ZeroResult {
  if (shots.length < MIN_USED) return { ok: false, used: [], reason: `Fire at least ${MIN_USED} shots.` };
  const dist = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * aspect, a[1] - b[1]);
  const mid: Point = [median(shots.map((s) => s[0])), median(shots.map((s) => s[1]))];
  const d = shots.map((s) => dist(s, mid));
  const lim = Math.max(FLIER, 3 * median(d));
  const used = shots.map((_, i) => i).filter((i) => d[i]! <= lim);
  if (used.length < MIN_USED) return { ok: false, used, reason: 'The shots are too scattered to find a zero. Rest the gun and try again.' };
  const cx = used.reduce((a, i) => a + shots[i]![0], 0) / used.length;
  const cy = used.reduce((a, i) => a + shots[i]![1], 0) / used.length;
  const spread = Math.sqrt(used.reduce((a, i) => a + dist(shots[i]!, [cx, cy]) ** 2, 0) / used.length);
  const zero: Zero = { dx: cx - target[0], dy: cy - target[1], spread, shots: used.length, at: new Date().toISOString() };
  if (spread > MAX_SPREAD) return { ok: false, used, zero, reason: 'The shots are too scattered to find a zero. Rest the gun and try again.' };
  if (Math.hypot(zero.dx * aspect, zero.dy) > MAX_ZERO_OFFSET) {
    return { ok: false, used, zero, reason: 'The group is far from the target. Check that the screen corners are right (Find corners), then zero again.' };
  }
  return { ok: true, zero, used };
}

/** A strike corrected by the gun's zero. */
export function applyZero(z: Pick<Zero, 'dx' | 'dy'> | null | undefined, x: number, y: number): [number, number] {
  return z ? [x - z.dx, y - z.dy] : [x, y];
}

/** Zero check: a group centred within this (picture heights) of the target is on zero. The target's centre dot is 0.02 across. */
export const CHECK_TOLERANCE = 0.02;
/** Fewest shots before a zero check gives a verdict. */
export const CHECK_MIN_SHOTS = 3;

export interface ZeroCheck {
  shots: number;
  /** The group's centre less the target, in picture shares (x across, y down); null under CHECK_MIN_SHOTS. */
  dx: number | null;
  dy: number | null;
  /** How far the group's centre is from the target, in picture heights. */
  offset: number | null;
  /** RMS distance of the shots from their centre, in picture heights. */
  spread: number | null;
  /**
   * few: not enough shots yet; ok: centred within CHECK_TOLERANCE; off: the group is off the target,
   * so re-zero; loose: too scattered (over MAX_SPREAD) to tell.
   */
  status: 'few' | 'ok' | 'off' | 'loose';
}

/**
 * Zero check mode (spec 10.2, wireframe 8): shots already corrected by the gun's zero, at a target in
 * the middle of the picture. Every shot counts (no fliers dropped): it shows the group as it is.
 */
export function checkZero(shots: readonly Point[], target: Point = [0.5, 0.5], aspect = 16 / 9): ZeroCheck {
  const n = shots.length;
  if (n < CHECK_MIN_SHOTS) return { shots: n, dx: null, dy: null, offset: null, spread: null, status: 'few' };
  const cx = shots.reduce((a, s) => a + s[0], 0) / n, cy = shots.reduce((a, s) => a + s[1], 0) / n;
  const spread = Math.sqrt(shots.reduce((a, s) => a + ((s[0] - cx) * aspect) ** 2 + (s[1] - cy) ** 2, 0) / n);
  const dx = cx - target[0], dy = cy - target[1];
  const offset = Math.hypot(dx * aspect, dy);
  const status = spread > MAX_SPREAD ? 'loose' : offset <= CHECK_TOLERANCE ? 'ok' : 'off';
  return { shots: n, dx, dy, offset, spread, status };
}
