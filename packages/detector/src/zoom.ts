/**
 * Camera zoom: on a TV the laser dot is only 1 to 3 camera pixels, and on light screens it is lost
 * (TV sessions, 2026-12-23). Zooming until the picture fills the camera's view makes the dot bigger in
 * pixels. A phone camera zooms about the middle of its view, so how far it can zoom depends on how far
 * the picture's corners are from the middle.
 */
import type { Quad } from './mapping.ts';

/** Room kept between the picture and the edge of the camera's view after zooming, as a share of it. */
export const ZOOM_MARGIN = 0.04;
/** Zooming further than this crops the phone's sensor below the stream's size, which adds no detail. */
export const ZOOM_MAX = 3;
/** Zoom only when it would make the dot at least this much bigger. */
export const ZOOM_WORTH = 1.15;

/**
 * The zoom that makes the picture fill the camera's view, keeping ZOOM_MARGIN. quad: the corners at
 * zoom `now`, in shares of the view. Rounded down to `step`, and between `min` and the smaller of `max`
 * and ZOOM_MAX.
 */
export function zoomFor(quad: Quad, now: number, range: { min: number; max: number; step?: number }): number {
  let z = Infinity;
  for (const p of quad)
    for (const c of p) {
      // How far from the middle this corner is at zoom 1.
      const d = Math.abs(c - 0.5) / now;
      if (d > 0) z = Math.min(z, (0.5 - ZOOM_MARGIN) / d);
    }
  const step = range.step || 0.1;
  z = Math.floor(z / step + 1e-9) * step;
  return +Math.max(range.min, Math.min(range.max, ZOOM_MAX, z)).toFixed(4);
}

/** Where a corner seen at zoom `from` appears at zoom `to`. */
export function zoomQuad(quad: Quad, from: number, to: number): Quad {
  return quad.map((p) => p.map((c) => 0.5 + ((c - 0.5) * to) / from)) as unknown as Quad;
}

/**
 * The zoom the picture would allow if the phone pointed at its middle: what zoomFor gives once the
 * picture's outline is centered in the view. Much more than zoomFor means the phone should be aimed at
 * the middle of the TV.
 */
export function centeredZoom(quad: Quad, now: number, range: { min: number; max: number; step?: number }): number {
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  const dx = (Math.max(...xs) + Math.min(...xs)) / 2 - 0.5, dy = (Math.max(...ys) + Math.min(...ys)) / 2 - 0.5;
  return zoomFor(quad.map(([x, y]) => [x - dx, y - dy]) as unknown as Quad, now, range);
}
