/**
 * Laser spot detector (spec section 8, steps 2 to 7): compare each frame with a moving background,
 * cluster pixels that suddenly got brighter, and keep the strongest small, round cluster.
 */
import { insideQuad, type Quad } from './mapping.ts';

export type LaserColor = 'red' | 'green' | 'none';
export type ColorFilter = 'any' | 'red' | 'green';
/**
 * What counts as a pixel getting brighter. 'luma': rise in luminance. 'red' or 'green': rise in that
 * channel minus any rise in the other one (red vs green), so a red laser spot counts in full while
 * white or gray content appearing on the screen (toasts, text) cancels out. Luminance weighs red at
 * only 0.3, so a faint red spot that lifts the red channel by 40 lifts luminance by barely 15.
 * 'white': rise in the smallest of the three channels, which is what ShootOFF's (255 - saturation) times
 * value works out to: a dot whose middle blows out to white lifts every channel.
 */
export type Signal = 'luma' | 'red' | 'green' | 'white';

export interface DetectorParams {
  /** Rise of the signal over the background (0 to 255) for a pixel to count as lit. */
  threshold: number;
  signal: Signal;
  /** Smallest and largest cluster, in detector pixels. */
  minArea: number;
  maxArea: number;
  color: ColorFilter;
  /** Screen corners in normalized camera coordinates; spots outside are ignored. */
  quad: Quad;
  /**
   * Headroom threshold (ShootOFF), 0 for off: on a pixel whose background is b (0 to 255), the threshold is
   * scaled by (255 - b) / headroom, between HEADROOM_MIN and 1, so bright pixels with little room left
   * before clipping need a smaller rise.
   */
  headroom?: number;
  /**
   * Motion threshold (ShootOFF), 0 for off: the threshold is raised by this share at most while many pixels
   * have been lit lately (a moving scene, flicker), in step with the recent lit count over MOTION_REF.
   */
  motion?: number;
}

export const DEFAULT_PARAMS: DetectorParams = {
  threshold: 50,
  signal: 'luma',
  minArea: 3,
  maxArea: 800,
  color: 'any',
  quad: [
    [0.1, 0.1],
    [0.9, 0.1],
    [0.9, 0.9],
    [0.1, 0.9],
  ],
};

/** Share of the frame that may be lit before the frame counts as a flash and is skipped. */
export const FLASH_FRACTION = 0.05;
/** Background update rates per frame: unlit pixels follow quickly, lit pixels barely move. */
export const BG_RATE = 0.1;
export const BG_RATE_LIT = 0.01;
/**
 * Frames a pixel may stay lit before it is taken into the background. Laser pulses last a few frames;
 * anything lit longer (a bezel edge, a reflection, a toast) would otherwise hold a pulse open for seconds.
 */
export const MAX_LIT_FRAMES = 15;
/** Bounding-box short side over long side below which a cluster is rejected as not round. */
export const MIN_ROUNDNESS = 0.4;
/** How far a channel must exceed the other two (0 to 255) to count a pixel as red or green. */
export const COLOR_MARGIN = 25;
/** The headroom threshold scales the threshold down to this share at most. */
export const HEADROOM_MIN = 0.35;
/** Lit pixels per frame, as a share of the screen's pixels, at which the motion threshold is fully raised. */
export const MOTION_REF = 0.001;
/** Frames the recent lit count averages over (about a third of a second at 30 fps). */
export const MOTION_FRAMES = 10;
/** Most lit-pixel positions returned for the debug overlay. */
export const DEBUG_SAMPLE = 1500;

export interface Spot {
  /** Brightness-weighted centroid, normalized 0 to 1 across the frame. */
  x: number;
  y: number;
  area: number;
  /** Largest signal rise in the cluster. */
  peak: number;
  color: LaserColor;
  confidence: number;
  /** Sum of signal rise; the strongest cluster wins. */
  weight: number;
}

export interface FrameResult {
  spot: Spot | null;
  /** Too much of the frame changed at once (a scene flash); no spot is reported. */
  flash: boolean;
  litPixels: number;
  /** Debug only: normalized x, y pairs of a sample of lit pixels. */
  litSample?: Float32Array;
}

const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
/** The background is kept in 16-bit integers at 1/16 of a level, and updated with rates in 1/256. */
const FIX = 16, INV_FIX = 1 / FIX;
const RATE = Math.round(BG_RATE * 256), RATE_LIT = Math.max(1, Math.round(BG_RATE_LIT * 256));

/** Pixels outside the screen quad are not examined; this margin keeps spots on the edge whole. */
export const QUAD_MARGIN_PX = 2;

/** Pixel rectangle of the frame the detector reads: the bounding box of the screen quad. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export class SpotDetector {
  readonly width: number;
  readonly height: number;
  params: DetectorParams;
  /** Background of the signal channel; for 'red' and 'green', bg2 holds the opposing channel. */
  private bg: Int16Array | null = null;
  private bg2: Int16Array | null = null;
  private bgSignal: Signal | null = null;
  private readonly diff: Float32Array;
  private readonly mask: Uint8Array;
  private readonly seen: Uint8Array;
  private readonly litFor: Uint16Array;
  /** Per row, the first and one-past-last column inside the quad (plus margin). */
  private readonly spanStart: Int32Array;
  private readonly spanEnd: Int32Array;
  private inside = 0;
  /** Recent lit pixels per frame (motion threshold). */
  private litAvg = 0;
  private cand: Int32Array = new Int32Array(0);
  private aligned: Uint32Array | null = null;
  /** Bounding box of the spans; callers may pass just this part of the frame. */
  roi: Rect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(width: number, height: number, params: Partial<DetectorParams> = {}) {
    if (!(width > 0 && height > 0)) throw new Error('Detector size must be positive');
    this.width = width;
    this.height = height;
    this.params = { ...DEFAULT_PARAMS, ...params };
    const n = width * height;
    this.diff = new Float32Array(n);
    this.mask = new Uint8Array(n);
    this.seen = new Uint8Array(n);
    this.litFor = new Uint16Array(n);
    this.spanStart = new Int32Array(height);
    this.spanEnd = new Int32Array(height);
    this.computeSpans();
  }

  setParams(p: Partial<DetectorParams>): void {
    const quadBefore = this.params.quad;
    this.params = { ...this.params, ...p };
    if (this.params.signal !== this.bgSignal) this.reset();
    if (this.params.quad !== quadBefore && JSON.stringify(this.params.quad) !== JSON.stringify(quadBefore)) {
      this.computeSpans();
      this.reset();
    }
  }

  /** Forget the background; the next frame becomes the new background. */
  reset(): void {
    this.bg = null;
    this.bg2 = null;
    this.bgSignal = null;
    this.litFor.fill(0);
    this.litAvg = 0;
  }

  /** Rows of the quad as column spans; the quad is convex, so each row is one span. */
  private computeSpans(): void {
    const { width: W, height: H, spanStart, spanEnd } = this;
    const q = this.params.quad;
    let area2 = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i]!, b = q[(i + 1) % 4]!;
      area2 += a[0] * b[1] - b[0] * a[1];
    }
    const sgn = Math.sign(area2);
    let inside = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      let lo = -Infinity, hi = Infinity;
      if (!sgn) lo = Infinity; // degenerate quad: nothing is inside
      for (let i = 0; i < 4 && lo <= hi; i++) {
        const a = q[i]!, b = q[(i + 1) % 4]!;
        // Inside means sgn * ((bx-ax)(v-ay) - (by-ay)(u-ax)) >= 0, linear in u: A + B u >= 0.
        const B = -sgn * (b[1] - a[1]);
        const A = sgn * ((b[0] - a[0]) * (v - a[1]) + (b[1] - a[1]) * a[0]);
        if (B === 0) {
          if (A < 0) lo = Infinity;
        } else if (B > 0) lo = Math.max(lo, -A / B);
        else hi = Math.min(hi, -A / B);
      }
      let s = 0, e = 0;
      if (lo <= hi) {
        s = Math.max(0, Math.ceil(lo * W - 0.5) - QUAD_MARGIN_PX);
        e = Math.min(W, Math.floor(hi * W - 0.5) + 1 + QUAD_MARGIN_PX);
        if (e < s) e = s;
      }
      spanStart[y] = s;
      spanEnd[y] = e;
      if (e > s) {
        inside += e - s;
        if (s < x0) x0 = s;
        if (e > x1) x1 = e;
        if (y < y0) y0 = y;
        y1 = y + 1;
      }
    }
    // Widen the margin rows: a spot on the top or bottom edge needs rows above and below too.
    for (let m = 0; m < QUAD_MARGIN_PX; m++) {
      if (y0 > 0) { y0--; spanStart[y0] = spanStart[y0 + 1]!; spanEnd[y0] = spanEnd[y0 + 1]!; inside += spanEnd[y0]! - spanStart[y0]!; }
      if (y1 < H && y1 > 0) { spanStart[y1] = spanStart[y1 - 1]!; spanEnd[y1] = spanEnd[y1 - 1]!; inside += spanEnd[y1]! - spanStart[y1]!; y1++; }
    }
    this.inside = inside;
    // Even edges: video frames copy most simply on even pixel boundaries (4:2:0 chroma).
    x0 -= x0 % 2;
    y0 -= y0 % 2;
    x1 = Math.min(W, x1 + ((x1 - x0) % 2));
    y1 = Math.min(H, y1 + ((y1 - y0) % 2));
    this.roi = inside ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
    this.cand = new Int32Array(Math.floor(inside * FLASH_FRACTION) + 1);
  }

  /** The frame as 32-bit pixels, and where pixel (x, y) is in it: the whole frame, or just the roi. */
  private view(rgba: Uint8ClampedArray | Uint8Array): { px: Uint32Array; ox: number; oy: number; stride: number } {
    const { width: W, height: H, roi } = this;
    let ox: number, oy: number, stride: number;
    if (rgba.length >= W * H * 4) [ox, oy, stride] = [0, 0, W];
    else if (rgba.length === roi.w * roi.h * 4) [ox, oy, stride] = [roi.x, roi.y, roi.w];
    else throw new Error(`Frame is ${rgba.length} bytes, expected ${W * H * 4} (whole frame) or ${roi.w * roi.h * 4} (roi)`);
    const len = stride === W ? W * H : roi.w * roi.h;
    let px: Uint32Array;
    if (rgba.byteOffset % 4 === 0) px = new Uint32Array(rgba.buffer, rgba.byteOffset, len);
    else {
      if (!this.aligned || this.aligned.length < len) this.aligned = new Uint32Array(len);
      px = this.aligned.subarray(0, len);
      new Uint8Array(px.buffer, px.byteOffset, len * 4).set(rgba.subarray(0, len * 4));
    }
    return { px, ox, oy, stride };
  }

  /**
   * Process one RGBA frame: the whole width x height frame, or only its roi rectangle (row by row),
   * which saves reading back pixels the detector never looks at.
   */
  process(rgba: Uint8ClampedArray | Uint8Array, opts: { debug?: boolean } = {}): FrameResult {
    const { width: W, height: H, spanStart, spanEnd } = this;
    const { threshold: T, minArea, maxArea, color, quad, signal } = this.params;
    const { px, ox, oy, stride } = this.view(rgba);
    const y0 = this.roi.y, y1 = this.roi.y + this.roi.h;
    if (!this.bg || !this.bg2 || this.bgSignal !== signal) {
      const n = W * H;
      const bg = this.bg && this.bg.length === n ? this.bg : new Int16Array(n);
      const bg2 = this.bg2 && this.bg2.length === n ? this.bg2 : new Int16Array(n);
      for (let y = y0; y < y1; y++) {
        let p = (y - oy) * stride + spanStart[y]! - ox;
        for (let i = y * W + spanStart[y]!, e = y * W + spanEnd[y]!; i < e; i++, p++) {
          const v = px[p]!, r = v & 255, g = (v >>> 8) & 255;
          if (signal === 'luma') bg[i] = Math.round(luma(r, g, (v >>> 16) & 255) * FIX);
          else if (signal === 'white') bg[i] = Math.min(r, g, (v >>> 16) & 255) * FIX;
          else {
            bg[i] = (signal === 'red' ? r : g) * FIX;
            bg2[i] = (signal === 'red' ? g : r) * FIX;
          }
        }
      }
      this.bg = bg;
      this.bg2 = bg2;
      this.bgSignal = signal;
      this.litFor.fill(0);
      return { spot: null, flash: false, litPixels: 0 };
    }
    const { bg, bg2, diff, mask, seen, litFor, cand } = this;
    const capacity = cand.length, T16 = T * FIX;
    // Headroom threshold: per pixel, from its background (a table over the 16-bit background level).
    const head = this.params.headroom ?? 0;
    const tAt = head > 0 ? headroomTable(T16, head) : null;
    let nc = 0, flash = false;
    // One loop per signal keeps the per-pixel work free of branches on the setting.
    if (signal === 'luma' || signal === 'white') {
      const white = signal === 'white';
      rows: for (let y = y0; y < y1; y++) {
        let p = (y - oy) * stride + spanStart[y]! - ox;
        for (let i = y * W + spanStart[y]!, e = y * W + spanEnd[y]!; i < e; i++, p++) {
          const v = px[p]!;
          // Luminance times 16 in integers: (77 r + 150 g + 29 b) / 16; or the smallest channel times 16.
          const d16 = (white ? Math.min(v & 255, (v >>> 8) & 255, (v >>> 16) & 255) << 4 : (77 * (v & 255) + 150 * ((v >>> 8) & 255) + 29 * ((v >>> 16) & 255)) >> 4) - bg[i]!;
          if (d16 > (tAt ? tAt[Math.max(0, Math.min(4095, bg[i]!))]! : T16)) {
            if (++litFor[i]! > MAX_LIT_FRAMES) {
              bg[i]! += d16;
              litFor[i] = 0;
              continue;
            }
            if (nc === capacity) { flash = true; break rows; }
            cand[nc++] = i;
            diff[i] = d16 * INV_FIX;
            bg[i]! += (d16 * RATE_LIT) >> 8;
          } else {
            litFor[i] = 0;
            bg[i]! += (d16 * RATE) >> 8;
          }
        }
      }
    } else {
      const shiftA = signal === 'red' ? 0 : 8, shiftB = 8 - shiftA;
      rows: for (let y = y0; y < y1; y++) {
        let p = (y - oy) * stride + spanStart[y]! - ox;
        for (let i = y * W + spanStart[y]!, e = y * W + spanEnd[y]!; i < e; i++, p++) {
          const v = px[p]!;
          const da = (((v >>> shiftA) & 255) << 4) - bg[i]!, db = (((v >>> shiftB) & 255) << 4) - bg2[i]!;
          const d16 = db > 0 ? da - db : da;
          if (d16 > (tAt ? tAt[Math.max(0, Math.min(4095, bg[i]!))]! : T16)) {
            if (++litFor[i]! > MAX_LIT_FRAMES) {
              bg[i]! += da;
              bg2[i]! += db;
              litFor[i] = 0;
              continue;
            }
            if (nc === capacity) { flash = true; break rows; }
            cand[nc++] = i;
            diff[i] = d16 * INV_FIX;
            bg[i]! += (da * RATE_LIT) >> 8;
            bg2[i]! += (db * RATE_LIT) >> 8;
          } else {
            litFor[i] = 0;
            bg[i]! += (da * RATE) >> 8;
            bg2[i]! += (db * RATE) >> 8;
          }
        }
      }
    }

    let litSample: Float32Array | undefined;
    if (opts.debug && nc) {
      const k = Math.max(1, Math.ceil(nc / DEBUG_SAMPLE));
      litSample = new Float32Array(Math.ceil(nc / k) * 2);
      let j = 0;
      for (let q = 0; q < nc; q += k) {
        const i = cand[q]!;
        litSample[j++] = ((i % W) + 0.5) / W;
        litSample[j++] = (((i / W) | 0) + 0.5) / H;
      }
    }
    const withSample = (r: FrameResult): FrameResult => (litSample ? { ...r, litSample } : r);
    if (flash) {
      // The scene changed (a new screen, a page change): take this frame as the new background.
      // The scan stopped early, so the lit count is a lower bound.
      this.bgSignal = null;
      this.process(rgba);
      return withSample({ spot: null, flash: true, litPixels: nc });
    }
    const at = (i: number) => px[(((i / W) | 0) - oy) * stride + (i % W) - ox]!;
    // Motion threshold: while many pixels have been lit lately, only pixels well over the threshold cluster.
    const motion = this.params.motion ?? 0;
    let raise = 0;
    if (motion > 0) {
      raise = T * motion * Math.min(1, this.litAvg / Math.max(1, MOTION_REF * this.inside));
      this.litAvg += (nc - this.litAvg) / MOTION_FRAMES;
    }
    for (let q = 0; q < nc; q++) if (!raise || diff[cand[q]!]! > T + raise) mask[cand[q]!] = 1;
    let best: Spot | null = null;
    for (let q = 0; q < nc; q++) {
      const s = cand[q]!;
      if (seen[s] || !mask[s]) continue;
      const stack = [s];
      seen[s] = 1;
      let area = 0, sw = 0, sx = 0, sy = 0, pk = 0, rc = 0, gc = 0;
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % W, y = (i / W) | 0, d = diff[i]!, v = at(i);
        const r = v & 255, g = (v >>> 8) & 255, b = (v >>> 16) & 255;
        area++;
        sw += d;
        sx += d * (x + 0.5);
        sy += d * (y + 0.5);
        if (d > pk) pk = d;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (r - (g + b) / 2 > COLOR_MARGIN) rc++;
        if (g - (r + b) / 2 > COLOR_MARGIN) gc++;
        if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
        if (x < W - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
        if (y > 0 && mask[i - W] && !seen[i - W]) { seen[i - W] = 1; stack.push(i - W); }
        if (y < H - 1 && mask[i + W] && !seen[i + W]) { seen[i + W] = 1; stack.push(i + W); }
      }
      if (area < minArea || area > maxArea) continue;
      if (signal === 'luma' || signal === 'white' ? (color === 'red' && !rc) || (color === 'green' && !gc) : color !== 'any' && color !== signal) continue;
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      const round = Math.min(bw, bh) / Math.max(bw, bh);
      if (round < MIN_ROUNDNESS) continue;
      const nx = sx / sw / W, ny = sy / sw / H;
      if (!insideQuad(quad, nx, ny)) continue;
      if (!best || sw > best.weight) {
        best = {
          x: nx,
          y: ny,
          area,
          peak: Math.round(pk),
          // A red or green signal only fires on a rise of that channel, so the spot is that color even
          // when it is too faint to look red or green on its own.
          color: signal === 'red' || signal === 'green' ? signal : rc > gc ? 'red' : gc > rc ? 'green' : 'none',
          confidence: Math.min(1, 0.5 * round + 0.5 * Math.min(1, pk / (2 * T))),
          weight: sw,
        };
      }
    }
    for (let q = 0; q < nc; q++) {
      mask[cand[q]!] = 0;
      seen[cand[q]!] = 0;
    }
    return withSample({ spot: best, flash: false, litPixels: nc });
  }
}

/** Per 16-bit background level (0 to 4095), the headroom threshold in the same units. */
const headroomTables = new Map<string, Int32Array>();
function headroomTable(T16: number, head: number): Int32Array {
  const k = `${T16},${head}`;
  let t = headroomTables.get(k);
  if (!t) {
    t = new Int32Array(4096);
    for (let b = 0; b < 4096; b++) t[b] = Math.round(T16 * Math.max(HEADROOM_MIN, Math.min(1, (255 - b / FIX) / head)));
    headroomTables.set(k, t);
  }
  return t;
}
