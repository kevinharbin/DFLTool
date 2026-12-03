/** Synthetic RGBA frames for detector tests. */
export interface Dot {
  x: number; // normalized centre
  y: number;
  r: number; // radius in pixels
  rgb: [number, number, number];
}

export function frame(w: number, h: number, bg = 40, dots: Dot[] = [], rect?: { x0: number; y0: number; x1: number; y1: number; v: number }): Uint8ClampedArray {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    a[i * 4] = a[i * 4 + 1] = a[i * 4 + 2] = bg;
    a[i * 4 + 3] = 255;
  }
  for (const d of dots) {
    const cx = d.x * w, cy = d.y * h;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= d.r ** 2) a.set(d.rgb, (y * w + x) * 4);
  }
  if (rect) for (let y = rect.y0; y < rect.y1; y++) for (let x = rect.x0; x < rect.x1; x++) a.fill(rect.v, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return a;
}

export const RED: [number, number, number] = [255, 120, 120];
export const GREEN: [number, number, number] = [110, 255, 110];
