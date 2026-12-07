// Cover in a world level: the parts of props nearer than a sprite hide it. The same boxes stop shots
// (propCoverAt), so what a player sees covered is what a shot cannot reach.
import { coverPolys, type Box, type Cam3, type CoverPoly, type PropDef } from '@dfl/engine';

/** The cover polygons over a sprite's box at dist (along the view); null when none reaches it. */
export function coverOver(cam: Cam3 | null | undefined, props: readonly PropDef[] | undefined, dist: number | undefined, box: Box): CoverPoly[] | null {
  if (!cam || !props?.length || dist === undefined) return null;
  const r = box.left + box.w, b = box.top + box.h;
  const over = coverPolys(cam, props, dist).filter((p) => {
    let l = Infinity, rr = -Infinity, t = Infinity, bb = -Infinity;
    for (const [x, y] of p) {
      l = Math.min(l, x);
      rr = Math.max(rr, x);
      t = Math.min(t, y);
      bb = Math.max(bb, y);
    }
    return rr > box.left && l < r && bb > box.top && t < b;
  });
  return over.length ? over : null;
}

/** Erases the covered part from a sprite drawn at (0, 0, cw, ch) on ctx, its box being the screen box. */
export function cutCover(ctx: CanvasRenderingContext2D, polys: CoverPoly[], box: Box, cw: number, ch: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  for (const p of polys)
    p.forEach(([x, y], i) => {
      const px = ((x - box.left) / box.w) * cw, py = ((y - box.top) / box.h) * ch;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
  // Each polygon on its own: overlapping ones must not cancel out.
  ctx.fill('nonzero');
  ctx.restore();
}

/**
 * Clips ctx to leave out the covered part of a sprite, so it can be drawn straight onto the picture.
 * X and Y turn screen shares into pixels; around is a rectangle (pixels) holding the whole sprite.
 * Each polygon is clipped out on its own, as the rectangle with that polygon as a hole: overlapping
 * polygons in one path would cancel out.
 */
export function clipCover(ctx: CanvasRenderingContext2D, polys: CoverPoly[], X: (x: number) => number, Y: (y: number) => number, around: { x: number; y: number; w: number; h: number }) {
  for (const p of polys) {
    const path = new Path2D();
    path.rect(around.x, around.y, around.w, around.h);
    p.forEach(([x, y], i) => (i ? path.lineTo(X(x), Y(y)) : path.moveTo(X(x), Y(y))));
    path.closePath();
    ctx.clip(path, 'evenodd');
  }
}
