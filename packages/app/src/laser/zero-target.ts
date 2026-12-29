/**
 * The zero target, shared by the game's zeroing screen and the laser test page's suite C: thin rings round a
 * dark centre dot, on a dark gray field like the game's. Nothing in it is filled light: on a TV, a laser dot
 * shows against dark areas but is lost against light ones (TV sessions, 2026-12-23), and zeroing shots land
 * all round the dot.
 */

/** The field behind the target. */
export const ZERO_FIELD = '#2a2f36';
/** Ring radii and the centre dot's radius, in hundredths of the picture height. */
export const ZERO_RINGS = [12, 8, 4.5];
export const ZERO_DOT = 2;

/** Draws the rings and centre dot at (cx, cy); u is a hundredth of the picture height in pixels. */
export function drawZeroRings(ctx: CanvasRenderingContext2D, cx: number, cy: number, u: number): void {
  ctx.strokeStyle = '#8c96a3';
  ctx.lineWidth = Math.max(2, 0.45 * u);
  for (const r of ZERO_RINGS) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * u, 0, 7);
    ctx.stroke();
  }
  ctx.fillStyle = '#0c0e11';
  ctx.beginPath();
  ctx.arc(cx, cy, ZERO_DOT * u, 0, 7);
  ctx.fill();
  ctx.stroke();
}

/** Shot marks in cyan: the detector looks for red, and a red or yellow mark would read as a lit laser. */
export function drawShotMarks(ctx: CanvasRenderingContext2D, pts: [number, number][], at: (p: [number, number]) => [number, number], u: number): void {
  ctx.strokeStyle = '#4fd6e8';
  ctx.lineWidth = Math.max(2, 0.5 * u);
  for (const p of pts) {
    const [x, y] = at(p);
    ctx.beginPath();
    ctx.arc(x, y, 1.4 * u, 0, 7);
    ctx.stroke();
  }
}
