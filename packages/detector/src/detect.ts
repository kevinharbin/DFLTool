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
 */
export type Signal = 'luma' | 'red' | 'green';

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

export class SpotDetector {
  readonly width: number;
  readonly height: number;
  params: DetectorParams;
  /** Background of the signal channel; for 'red' and 'green', bg2 holds the opposing channel. */
  private bg: Float32Array | null = null;
  private bg2: Float32Array | null = null;
  private bgSignal: Signal | null = null;
  private readonly diff: Float32Array;
  private readonly mask: Uint8Array;
  private readonly seen: Uint8Array;
  private readonly litFor: Uint16Array;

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
  }

  setParams(p: Partial<DetectorParams>): void {
    this.params = { ...this.params, ...p };
    if (this.params.signal !== this.bgSignal) this.reset();
  }

  /** Forget the background; the next frame becomes the new background. */
  reset(): void {
    this.bg = null;
    this.bg2 = null;
    this.bgSignal = null;
    this.litFor.fill(0);
  }

  /** Process one RGBA frame of exactly width x height pixels. */
  process(rgba: Uint8ClampedArray | Uint8Array, opts: { debug?: boolean } = {}): FrameResult {
    const { width: W, height: H } = this;
    const n = W * H;
    if (rgba.length < n * 4) throw new Error(`Frame is ${rgba.length} bytes, expected ${n * 4}`);
    const { threshold: T, minArea, maxArea, color, quad, signal } = this.params;
    if (!this.bg || !this.bg2 || this.bgSignal !== signal) {
      const bg = new Float32Array(n), bg2 = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        if (signal === 'luma') bg[i] = luma(rgba[p]!, rgba[p + 1]!, rgba[p + 2]!);
        else {
          bg[i] = signal === 'red' ? rgba[p]! : rgba[p + 1]!;
          bg2[i] = signal === 'red' ? rgba[p + 1]! : rgba[p]!;
        }
      }
      this.bg = bg;
      this.bg2 = bg2;
      this.bgSignal = signal;
      return { spot: null, flash: false, litPixels: 0 };
    }
    const { bg, bg2, diff, mask, seen, litFor } = this;
    const cand: number[] = [];
    if (signal === 'luma') {
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        const d = luma(rgba[p]!, rgba[p + 1]!, rgba[p + 2]!) - bg[i]!;
        if (d > T) {
          if (++litFor[i]! > MAX_LIT_FRAMES) {
            bg[i]! += d;
            litFor[i] = 0;
            continue;
          }
          cand.push(i);
          diff[i] = d;
          bg[i]! += BG_RATE_LIT * d;
        } else {
          litFor[i] = 0;
          bg[i]! += BG_RATE * d;
        }
      }
    } else {
      const a = signal === 'red' ? 0 : 1, b = 1 - a;
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        const da = rgba[p + a]! - bg[i]!, db = rgba[p + b]! - bg2[i]!;
        const d = da - (db > 0 ? db : 0);
        if (d > T) {
          if (++litFor[i]! > MAX_LIT_FRAMES) {
            bg[i]! += da;
            bg2[i]! += db;
            litFor[i] = 0;
            continue;
          }
          cand.push(i);
          diff[i] = d;
          bg[i]! += BG_RATE_LIT * da;
          bg2[i]! += BG_RATE_LIT * db;
        } else {
          litFor[i] = 0;
          bg[i]! += BG_RATE * da;
          bg2[i]! += BG_RATE * db;
        }
      }
    }

    let litSample: Float32Array | undefined;
    if (opts.debug && cand.length) {
      const k = Math.max(1, Math.ceil(cand.length / DEBUG_SAMPLE));
      litSample = new Float32Array(Math.ceil(cand.length / k) * 2);
      let j = 0;
      for (let q = 0; q < cand.length; q += k) {
        const i = cand[q]!;
        litSample[j++] = ((i % W) + 0.5) / W;
        litSample[j++] = (((i / W) | 0) + 0.5) / H;
      }
    }
    const withSample = (r: FrameResult): FrameResult => (litSample ? { ...r, litSample } : r);
    if (cand.length > n * FLASH_FRACTION) {
      // The scene changed (a new screen, a page change): take this frame as the new background.
      this.bg = null;
      this.process(rgba);
      return withSample({ spot: null, flash: true, litPixels: cand.length });
    }

    for (const i of cand) mask[i] = 1;
    let best: Spot | null = null;
    for (const s of cand) {
      if (seen[s]) continue;
      const stack = [s];
      seen[s] = 1;
      let area = 0, sw = 0, sx = 0, sy = 0, pk = 0, rc = 0, gc = 0;
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % W, y = (i / W) | 0, p = i * 4, d = diff[i]!;
        const r = rgba[p]!, g = rgba[p + 1]!, b = rgba[p + 2]!;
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
      if (signal === 'luma' ? (color === 'red' && !rc) || (color === 'green' && !gc) : color !== 'any' && color !== signal) continue;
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
          color: signal !== 'luma' ? signal : rc > gc ? 'red' : gc > rc ? 'green' : 'none',
          confidence: Math.min(1, 0.5 * round + 0.5 * Math.min(1, pk / (2 * T))),
          weight: sw,
        };
      }
    }
    for (const i of cand) {
      mask[i] = 0;
      seen[i] = 0;
    }
    return withSample({ spot: best, flash: false, litPixels: cand.length });
  }
}
