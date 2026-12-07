/**
 * Where things appear on screen. Screen coordinates run 0 to 1 across and down a 16:9 picture.
 * Scene positions are the same at camera (0.5, 0.5) and zoom 1; the camera moves near things more
 * than far things (parallax), and zoom scales about the screen centre.
 */
import type { Actor, Sheet } from '@dfl/schema';

export const ASPECT = 16 / 9;

export interface View {
  x: number;
  y: number;
  zoom: number;
}

/** How strongly the camera moves something at this depth: 1 near, 0.2 at the far wall. */
export const parallax = (depth: number) => 1 - 0.8 * depth;

/** Scale and offset for a layer or sprite whose parallax factor is p. */
export function layerTransform(view: View, p: number) {
  const s = 1 + (view.zoom - 1) * p;
  return { s, dx: -p * (view.x - 0.5) * s, dy: -p * (view.y - 0.5) * s };
}

export function project(view: View, x: number, y: number, depth: number) {
  const { s, dx, dy } = layerTransform(view, parallax(depth));
  return { x: 0.5 + (x - 0.5) * s + dx, y: 0.5 + (y - 0.5) * s + dy, s };
}

/** Size factor for depth: sprite height is given at depth 0.5; nearer is larger. */
export function depthSize(depth: number, depthScale = 1) {
  return Math.max(0.2, 1 + depthScale * (0.5 - depth) * 1.2);
}

export interface Box {
  left: number;
  top: number;
  w: number;
  h: number;
}

/** A sheet's frame width over height. */
export function frameAspect(sheet: Sheet): number {
  if (sheet.grid) return sheet.grid.frame_w / sheet.grid.frame_h;
  const f = sheet.frames![0]!;
  return f.w / f.h;
}

/** Screen box of a sprite of the given height (share of scene height at depth 0.5), anchored at a scene point. */
export function spriteBox(view: View, sheet: Sheet, x: number, y: number, depth: number, height: number, anchor: readonly [number, number] = [0.5, 1], depthScale = 1): Box {
  const p = project(view, x, y, depth);
  const h = height * depthSize(depth, depthScale) * p.s;
  const w = (h * frameAspect(sheet)) / ASPECT;
  return { left: p.x - anchor[0] * w, top: p.y - anchor[1] * h, w, h };
}

/**
 * The hit zones an actor's sprite has now: crouch_zones while crouched, the pose_zones of the role whose
 * animation it is playing, or its zones.
 */
export function zonesFor(def: Actor, s: { crouched?: boolean; animation: string }): Actor['zones'] {
  if (s.crouched) return def.crouch_zones ?? def.zones;
  if (def.pose_zones)
    for (const [role, zones] of Object.entries(def.pose_zones)) {
      const a = (def.animations as Record<string, string | string[] | undefined>)[role];
      if (zones && (a === s.animation || (Array.isArray(a) && a.includes(s.animation)))) return zones;
    }
  return def.zones;
}

/** Which of these hit zones (see zonesFor) a screen point falls in, in zone order; -1 for none. */
export function zoneAt(zones: Actor['zones'], box: Box, sx: number, sy: number): number {
  const u = (sx - box.left) / box.w, v = (sy - box.top) / box.h;
  if (u < -0.5 || u > 1.5 || v < -0.5 || v > 1.5) return -1;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i]!;
    if (z.shape === 'polygon') {
      if (insidePolygon(z.points!, u, v)) return i;
      continue;
    }
    const [cx, cy, w, h] = z.box!;
    // Zone sizes are shares of the sprite; an ellipse uses the sprite's real proportions.
    if (z.shape === 'rect' ? Math.abs(u - cx) <= w / 2 && Math.abs(v - cy) <= h / 2 : ((u - cx) / (w / 2)) ** 2 + ((v - cy) / (h / 2)) ** 2 <= 1) return i;
  }
  return -1;
}

function insidePolygon(pts: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export const inBox = (b: Box, x: number, y: number) => x >= b.left && x <= b.left + b.w && y >= b.top && y <= b.top + b.h;

export function ease(kind: string | undefined, f: number): number {
  f = Math.max(0, Math.min(1, f));
  switch (kind) {
    case 'ease-in':
      return f * f;
    case 'ease-out':
      return 1 - (1 - f) * (1 - f);
    case 'ease-in-out':
      return f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) * (1 - f);
    default:
      return f;
  }
}

/** Value along timed keys at time t; each key's easing shapes the stretch that ends at it. */
export function along<K extends { t: number; easing?: string }>(keys: K[], t: number, get: (k: K) => number | undefined, fallback: number): number {
  let prevT = 0, prevV = fallback;
  for (const k of keys) {
    const v = get(k) ?? prevV;
    if (t <= k.t) return k.t <= prevT ? v : prevV + (v - prevV) * ease(k.easing, (t - prevT) / (k.t - prevT));
    prevT = k.t;
    prevV = v;
  }
  return prevV;
}

export type MoveDir = 'left' | 'right' | 'toward' | 'away';

/**
 * Which way something goes, from its change in scene x, y and depth over dt seconds; null when it is
 * (nearly) still. Down the screen or nearer counts as toward the camera.
 */
export function moveDirection(dx: number, dy: number, dDepth: number, dt: number): MoveDir | null {
  const h = dx, v = dy * 0.5 - dDepth;
  if (Math.hypot(h, v) / dt < 0.03) return null;
  return Math.abs(h) >= Math.abs(v) ? (h < 0 ? 'left' : 'right') : v > 0 ? 'toward' : 'away';
}

/** The animation for moving that way: the direction's own, else move; undefined when it has neither. */
export function moveAnimation(anims: Partial<Record<string, string>>, dir: MoveDir | null): string | undefined {
  return dir ? (anims[`move_${dir}`] ?? anims.move) : undefined;
}
