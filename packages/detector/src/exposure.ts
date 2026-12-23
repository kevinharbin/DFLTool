/**
 * Camera darkening: a TV's white can clip the camera (every channel at 255). A laser dot cannot lift a
 * clipped pixel, so on light screens hits vanish (first TV session, 2026-12-23: mid gray read as white
 * and only hits on dark areas counted). After the corners are found, the screen shows white and the
 * camera's exposure comes down until that white is just below clipping; then it stays fixed.
 */
import { insideQuad, type Quad } from './mapping.ts';

/** The picture's bright level must end at or below this (0 to 255): just under clipping, with a little room. */
export const BRIGHT_MAX = 230;
/** What a step aims for when the level is known (not clipped). */
export const BRIGHT_TARGET = 205;
/** At or above this, the level is clipped and says nothing about how far to go: halve. */
export const CLIPPED = 250;
/** Most exposure steps before giving up. */
export const DARKEN_STEPS = 8;

/** The bright level of the picture: the 95th percentile of luminance inside the corners. */
export function brightLevel(luma: Float32Array, w: number, h: number, quad: Quad): number {
  const v: number[] = [];
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) if (insideQuad(quad, (x + 0.5) / w, (y + 0.5) / h)) v.push(luma[y * w + x]!);
  }
  if (!v.length) return 0;
  v.sort((a, b) => a - b);
  return v[Math.floor(v.length * 0.95)]!;
}

/** How much to scale the exposure for a bright level: 1 when it is fine, 0.5 when clipped. */
export function exposureFactor(level: number): number {
  if (level <= BRIGHT_MAX) return 1;
  if (level >= CLIPPED) return 0.5;
  return Math.max(0.5, BRIGHT_TARGET / level);
}

export interface DarkenResult {
  ok: boolean;
  /** The bright level at the end. */
  level: number;
  /** Bright level before any change. */
  before: number;
  steps: number;
}

/**
 * Brings the exposure down until the bright level is at most BRIGHT_MAX. level() measures the picture
 * (showing white); down(f) scales the exposure by f and resolves false when the camera can go no darker.
 */
export async function darken(level: () => Promise<number>, down: (f: number) => Promise<boolean>): Promise<DarkenResult> {
  const before = await level();
  let l = before;
  for (let i = 0; i < DARKEN_STEPS; i++) {
    const f = exposureFactor(l);
    if (f === 1) return { ok: true, level: l, before, steps: i };
    if (!(await down(f))) return { ok: false, level: l, before, steps: i };
    l = await level();
  }
  return { ok: l <= BRIGHT_MAX, level: l, before, steps: DARKEN_STEPS };
}
