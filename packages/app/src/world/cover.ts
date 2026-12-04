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
