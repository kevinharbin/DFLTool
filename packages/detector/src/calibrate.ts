/**
 * Finds the picture's four corners in the camera image. The page shows the screen dark, then light;
 * the difference between the two camera images is large on the picture and small elsewhere (the
 * bezel, the room). Threshold the difference (Otsu), keep the largest region, fit a straight line to
 * each side of its outline (dropping outliers such as reflections or rounded corners), and intersect
 * the lines. Works on luminance images of any size; returns corners in 0..1 camera coordinates.
 */
import type { Point, Quad } from './mapping.ts';

export interface CornerResult {
  ok: boolean;
  /** Top left, top right, bottom right, bottom left, normalized to the image. */
  quad?: Quad;
  /** Why no quad was found, in words for the person setting up. */
  reason?: string;
  /** Share of the image the picture covers. */
  coverage?: number;
  /**
   * Typical distance of outline points from the fitted sides, in image pixels: per side, the median
   * distance of its points, scaled to match a standard deviation, so a stretch of edge hidden by
   * glare or a message does not count against it; averaged over the sides.
   */
  residualPx?: number;
  /** Set when the corners were found but the edges look curved or ragged; check the outline. */
  warning?: string;
}

/** The light image must be at least this much brighter on the picture than around it (0 to 255). */
export const MIN_CONTRAST = 20;
const MIN_COVERAGE = 0.03;
const TRIM = 0.12;
const MIN_EDGE_POINTS = 8;
/** Scatter of the outline about the fitted sides, in image pixels, above which a warning is given. */
export const MAX_RESIDUAL_PX = 2.5;
/**
 * Scatter, as a share of the picture's mean side length, above which no corners are given. Lens
 * distortion, focus, glow onto the bezel and glare all bend or roughen real edges, so this is loose:
 * it stops only outlines that are clearly not the picture's edges.
 */
export const MAX_SCATTER = 0.03;
/** The changed region must fill at least this share of the fitted outline. */
const MIN_FILL = 0.85;

/** Otsu's threshold over values clamped to 0..255; also returns the two class means. */
export function otsu(v: Float32Array): { t: number; low: number; high: number } {
  const hist = new Float64Array(256);
  for (let i = 0; i < v.length; i++) hist[Math.max(0, Math.min(255, Math.round(v[i]!)))]!++;
  let total = 0, sum = 0;
  for (let k = 0; k < 256; k++) {
    total += hist[k]!;
    sum += k * hist[k]!;
  }
  let w0 = 0, s0 = 0, best = -1, t = 0;
  for (let k = 0; k < 255; k++) {
    w0 += hist[k]!;
    s0 += k * hist[k]!;
    const w1 = total - w0;
    if (!w0 || !w1) continue;
    const m0 = s0 / w0, m1 = (sum - s0) / w1, between = w0 * w1 * (m0 - m1) ** 2;
    if (between > best) {
      best = between;
      t = k;
    }
  }
  let a = 0, an = 0, b = 0, bn = 0;
  for (let k = 0; k < 256; k++) {
    if (k <= t) { a += k * hist[k]!; an += hist[k]!; } else { b += k * hist[k]!; bn += hist[k]!; }
  }
  return { t: t + 0.5, low: an ? a / an : 0, high: bn ? b / bn : 0 };
}

/** Distance from a candidate line, in pixels, within which an outline point agrees with it. */
const CONSENSUS_PX = 3;
/** Points tried as line ends when looking for the line most of a side agrees with. */
const CONSENSUS_SAMPLES = 40;

/**
 * v = a u + b through the most points: lines through pairs of sampled points are tried, and the one
 * most points lie close to wins. Glare or a message can hide a third of a side or more, and those
 * points would pull a plain least squares fit off the edge.
 */
function consensus(us: number[], vs: number[]): number[] {
  const n = us.length, m = Math.min(n, CONSENSUS_SAMPLES), pick = Array.from({ length: m }, (_, k) => Math.floor((k * (n - 1)) / Math.max(1, m - 1)));
  let best: number[] = [];
  for (let i = 0; i < m; i++)
    for (let j = i + 1; j < m; j++) {
      const p = pick[i]!, q = pick[j]!, du = us[q]! - us[p]!;
      if (Math.abs(du) < 1e-9) continue;
      const a = (vs[q]! - vs[p]!) / du, b = vs[p]! - a * us[p]!;
      const tol = CONSENSUS_PX * Math.sqrt(1 + a * a);
      const keep: number[] = [];
      for (let k = 0; k < n; k++) if (Math.abs(vs[k]! - (a * us[k]! + b)) <= tol) keep.push(k);
      if (keep.length > best.length) best = keep;
    }
  return best;
}

/** Least squares v = a u + b over the points the consensus line keeps, dropping points far off and fitting again. */
function fitLine(us: number[], vs: number[]): { a: number; b: number; spread: number; n: number } | null {
  if (us.length < MIN_EDGE_POINTS) return null;
  let keep = consensus(us, vs);
  let a = 0, b = 0;
  for (let pass = 0; pass < 3; pass++) {
    if (keep.length < MIN_EDGE_POINTS) return null;
    let su = 0, sv = 0, suu = 0, suv = 0;
    for (const i of keep) {
      su += us[i]!;
      sv += vs[i]!;
      suu += us[i]! ** 2;
      suv += us[i]! * vs[i]!;
    }
    const n = keep.length, den = n * suu - su * su;
    if (!den) return null;
    a = (n * suv - su * sv) / den;
    b = (sv - a * su) / n;
    const res = keep.map((i) => Math.abs(vs[i]! - (a * us[i]! + b)));
    const med = [...res].sort((x, y) => x - y)[res.length >> 1]!;
    const lim = 3 * med + 1;
    const next = keep.filter((_, j) => res[j]! <= lim);
    if (next.length === keep.length) break;
    keep = next;
  }
  // Spread of all the side's points: 1.4826 times the median distance, a standard deviation for noise.
  // The median ignores a hidden stretch shorter than half the side.
  const d = us.map((u, i) => Math.abs(vs[i]! - (a * u + b))).sort((x, y) => x - y);
  return { a, b, spread: 1.4826 * d[d.length >> 1]!, n: keep.length };
}

/** Pixels this far from black or white are used to compare the two images' exposure. */
const EXPOSURE_MIN = 12, EXPOSURE_MAX = 235;
/** Share of the usable pixels, from the lowest light / dark ratio, taken to be the room. */
const ROOM_SHARE = 0.15;
/** Where the picture's region starts, from the room's mean change (0) to the picture's (1). */
const REGION_LEVEL = 0.35;

/**
 * How much brighter the camera made the light image than the dark one, from what the screen does not
 * light: an automatic exposure scales the room, the bezel and any glare on the screen alike, while
 * the picture itself gets much brighter. Taken as a low percentile of light / dark over pixels that
 * are neither black nor clipped (the room's ratio is the lowest), and never above 1.
 */
export function exposureRatio(dark: Float32Array, light: Float32Array): number {
  const ratios: number[] = [];
  for (let i = 0; i < dark.length; i += 3) {
    const d = dark[i]!, l = light[i]!;
    if (d >= EXPOSURE_MIN && d <= EXPOSURE_MAX && l >= EXPOSURE_MIN / 2 && l <= EXPOSURE_MAX) ratios.push(l / d);
  }
  if (ratios.length < 100) return 1;
  ratios.sort((a, b) => a - b);
  return Math.min(1, ratios[Math.floor(ratios.length * ROOM_SHARE)]!);
}

export function findScreenQuad(dark: Float32Array, light: Float32Array, w: number, h: number): CornerResult {
  const n = w * h;
  if (dark.length !== n || light.length !== n) throw new Error('Images must both be w x h');
  const k = exposureRatio(dark, light);
  const diff = new Float32Array(n);
  for (let i = 0; i < n; i++) diff[i] = light[i]! - k * dark[i]!;
  const { low, high } = otsu(diff);
  // Below Otsu's split, nearer the room: glare dims the picture's change near some edges, and the
  // room's change is close to nothing once the exposure is matched.
  const t = low + REGION_LEVEL * (high - low);
  if (high - low < MIN_CONTRAST) return { ok: false, reason: 'The screen barely changed between dark and light. Point the camera at the screen and try again.' };

  // Largest 4-connected region above the threshold.
  const lab = new Int32Array(n);
  const stack = new Int32Array(n);
  let bestLab = 0, bestArea = 0, next = 0;
  for (let s = 0; s < n; s++) {
    if (lab[s] || diff[s]! <= t) continue;
    const id = ++next;
    let sp = 0, area = 0;
    stack[sp++] = s;
    lab[s] = id;
    while (sp) {
      const i = stack[--sp]!, x = i % w;
      area++;
      if (x > 0 && !lab[i - 1] && diff[i - 1]! > t) { lab[i - 1] = id; stack[sp++] = i - 1; }
      if (x < w - 1 && !lab[i + 1] && diff[i + 1]! > t) { lab[i + 1] = id; stack[sp++] = i + 1; }
      if (i >= w && !lab[i - w] && diff[i - w]! > t) { lab[i - w] = id; stack[sp++] = i - w; }
      if (i < n - w && !lab[i + w] && diff[i + w]! > t) { lab[i + w] = id; stack[sp++] = i + w; }
    }
    if (area > bestArea) {
      bestArea = area;
      bestLab = id;
    }
  }
  const coverage = bestArea / n;
  if (coverage < MIN_COVERAGE) return { ok: false, reason: 'The screen is too small in the camera view, or not in it. Move the camera closer or point it at the screen.', coverage };

  // Outline: per row the leftmost and rightmost pixel of the region, per column the top and bottom.
  const left = new Int32Array(h).fill(-1), right = new Int32Array(h).fill(-1);
  const top = new Int32Array(w).fill(-1), bottom = new Int32Array(w).fill(-1);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (lab[y * w + x] !== bestLab) continue;
      if (left[y] === -1) left[y] = x;
      right[y] = x;
      if (top[x] === -1) top[x] = y;
      bottom[x] = y;
    }
  // Starting corners from the extremes of x + y and x - y.
  let tl: Point = [0, 0], br: Point = [0, 0], tr: Point = [0, 0], bl: Point = [0, 0];
  let mnS = Infinity, mxS = -Infinity, mnD = Infinity, mxD = -Infinity;
  for (let y = 0; y < h; y++) {
    if (left[y]! < 0) continue;
    for (const x of [left[y]!, right[y]!]) {
      if (x + y < mnS) { mnS = x + y; tl = [x, y]; }
      if (x + y > mxS) { mxS = x + y; br = [x, y]; }
      if (x - y > mxD) { mxD = x - y; tr = [x, y]; }
      if (x - y < mnD) { mnD = x - y; bl = [x, y]; }
    }
  }
  const touches = (left.some((x) => x === 0) ? 1 : 0) + (right.some((x) => x === w - 1) ? 1 : 0) + (top.some((y) => y === 0) ? 1 : 0) + (bottom.some((y) => y === h - 1) ? 1 : 0);
  if (touches >= 2) return { ok: false, reason: 'The picture runs off the edge of the camera view. Move the camera back or zoom out so the whole screen and some of the bezel show.', coverage };

  // Sub-pixel edge: where the difference crosses halfway between its level a few pixels inside the
  // region and a few pixels outside, so vignetting or exposure changes do not shift it.
  const edge = (get: (k: number) => number, len: number, p: number, dir: -1 | 1) => {
    const clamp = (k: number) => Math.max(0, Math.min(len - 1, k));
    const kin = clamp(p - 2 * dir), kout = clamp(p + 3 * dir);
    const mid = (get(kin) + get(kout)) / 2;
    for (let k = kin; k !== kout; k += dir) {
      const a = get(k), b = get(k + dir);
      if ((a - mid) * (b - mid) <= 0 && a !== b) return k + 0.5 + (dir * (a - mid)) / (a - b);
    }
    return p + 0.5 + dir * 0.5;
  };
  const crossX = (y: number, x: number, dir: -1 | 1) => edge((k) => diff[y * w + k]!, w, x, dir);
  const crossY = (x: number, y: number, dir: -1 | 1) => edge((k) => diff[k * w + x]!, h, y, dir);
  const range = (a: number, b: number) => {
    const lo = Math.min(a, b), hi = Math.max(a, b), m = (hi - lo) * TRIM;
    return [Math.ceil(lo + m), Math.floor(hi - m)] as const;
  };
  const side = (from: number, to: number, pick: (i: number) => number | null) => {
    const us: number[] = [], vs: number[] = [];
    const [a, b] = range(from, to);
    for (let i = a; i <= b; i++) {
      const v = pick(i);
      if (v !== null) {
        us.push(i + 0.5);
        vs.push(v);
      }
    }
    return fitLine(us, vs);
  };
  // Left and right sides as x = a y + b; top and bottom as y = a x + b.
  const L = side(tl[1], bl[1], (y) => (left[y]! >= 0 ? crossX(y, left[y]!, -1) : null));
  const R = side(tr[1], br[1], (y) => (right[y]! >= 0 ? crossX(y, right[y]!, 1) : null));
  const T = side(tl[0], tr[0], (x) => (top[x]! >= 0 ? crossY(x, top[x]!, -1) : null));
  const B = side(bl[0], br[0], (x) => (bottom[x]! >= 0 ? crossY(x, bottom[x]!, 1) : null));
  if (!L || !R || !T || !B) return { ok: false, reason: 'Could not trace all four sides of the picture. Make sure the whole screen is in view and nothing covers its edges.', coverage };

  // x = a1 y + b1 meets y = a2 x + b2.
  const meet = (v: { a: number; b: number }, hz: { a: number; b: number }): Point => {
    const x = (v.a * hz.b + v.b) / (1 - v.a * hz.a);
    return [x, hz.a * x + hz.b];
  };
  const px: Point[] = [meet(L, T), meet(R, T), meet(R, B), meet(L, B)];
  const quad = px.map(([x, y]) => [x / w, y / h]) as unknown as Quad;
  if (quad.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || x < -0.02 || x > 1.02 || y < -0.02 || y > 1.02)) {
    return { ok: false, reason: 'A corner falls outside the camera view. Move the camera so the whole screen shows.', coverage };
  }
  // Convex, clockwise in image coordinates (y down).
  for (let i = 0; i < 4; i++) {
    const a = px[i]!, b = px[(i + 1) % 4]!, c = px[(i + 2) % 4]!;
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) {
      return { ok: false, reason: 'The outline found is not a clean four-sided shape. Check for glare or objects in front of the screen.', coverage };
    }
  }
  const residualPx = (L.spread * L.n + R.spread * R.n + T.spread * T.n + B.spread * B.n) / (L.n + R.n + T.n + B.n);
  let meanSide = 0;
  for (let i = 0; i < 4; i++) meanSide += Math.hypot(px[i]![0] - px[(i + 1) % 4]![0], px[i]![1] - px[(i + 1) % 4]![1]) / 4;
  if (residualPx > Math.max(MAX_RESIDUAL_PX, MAX_SCATTER * meanSide)) {
    return {
      ok: false,
      reason: `The edges of the picture are too ragged in the camera image (${residualPx.toFixed(1)} px off a straight line, ${((100 * residualPx) / meanSide).toFixed(1)}% of the picture). Check that the whole picture changed (no message or window over it) and nothing sits in front of the screen, or drag the corners by hand.`,
      coverage,
      residualPx,
    };
  }
  const warning =
    residualPx > MAX_RESIDUAL_PX
      ? `The edges look a little curved or ragged in the camera image (${residualPx.toFixed(1)} px off a straight line), from the lens, focus or glare. The corners may be off by a few pixels: check the outline and drag a corner if needed.`
      : undefined;
  let area2 = 0;
  for (let i = 0; i < 4; i++) area2 += px[i]![0] * px[(i + 1) % 4]![1] - px[(i + 1) % 4]![0] * px[i]![1];
  if (bestArea < MIN_FILL * Math.abs(area2 / 2)) {
    return { ok: false, reason: 'Part of the picture did not change between dark and light, probably a message or window over it. Wait for it to go and try again.', coverage, residualPx };
  }
  return warning ? { ok: true, quad, coverage, residualPx, warning } : { ok: true, quad, coverage, residualPx };
}

/** What captureCorners needs from the page: show a phase on the whole display, wait, average camera frames. */
export interface CornerIO {
  show(phase: 'dark' | 'light'): void;
  wait(ms: number): Promise<void>;
  /** Average of n camera frames as luminance. */
  grab(n: number): Promise<{ w: number; h: number; luma: Float32Array }>;
}

/** Each dark and light phase while finding corners, ms: longer than camera latency, shorter than auto-exposure. */
export const FLASH_MS = 400;
/** Dark and light pairs averaged. */
export const FLASH_PAIRS = 4;
/** Flashing before the first grab, ms: lets the browser's full-screen message clear and the exposure settle. */
export const FLASH_SETTLE_MS = 3200;

/**
 * Show the screen dark and light in quick turns and compare camera frames of the two. A long dark
 * phase does not work with cameras that set their exposure automatically: in a second or two the
 * camera brightens the black screen to gray and any glare on it to white, and the picture's edges
 * fade out of the difference. Flashing faster than the exposure can follow keeps it steady.
 */
export async function captureCorners(io: CornerIO): Promise<CornerResult> {
  for (let t = 0; t < FLASH_SETTLE_MS; t += 2 * FLASH_MS) {
    io.show('dark');
    await io.wait(FLASH_MS);
    io.show('light');
    await io.wait(FLASH_MS);
  }
  let dark: Float32Array | null = null, light: Float32Array | null = null, w = 0, h = 0;
  const add = (to: Float32Array | null, f: { luma: Float32Array }) => {
    if (!to) return Float32Array.from(f.luma);
    for (let i = 0; i < to.length; i++) to[i]! += f.luma[i]!;
    return to;
  };
  for (let k = 0; k < FLASH_PAIRS; k++) {
    io.show('dark');
    await io.wait(FLASH_MS);
    const d = await io.grab(2);
    io.show('light');
    await io.wait(FLASH_MS);
    const l = await io.grab(2);
    dark = add(dark, d);
    light = add(light, l);
    w = d.w;
    h = d.h;
  }
  for (let i = 0; i < dark!.length; i++) {
    dark![i]! /= FLASH_PAIRS;
    light![i]! /= FLASH_PAIRS;
  }
  return findScreenQuad(dark!, light!, w, h);
}
