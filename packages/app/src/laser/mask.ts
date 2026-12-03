/**
 * Game-aware masking (spec section 8, step 6). The detector fires where red rises over green against
 * the recent past, and the game can do that itself: an orange stripe scrolling onto a dark wall, an
 * enemy's face moving over gray. Each frame a small copy of the game canvas records red minus green;
 * where that changed within the last 0.8 seconds, a strike has to rise much further to count.
 */
const W = 160, H = 90;
/** Change of red minus green (0 to 255) in the game's own picture that marks a place as busy. */
export const CHANGE = 24;
/** How long drawn content can take to reach the detector (display, camera and detection latency). */
const KEEP_MS = 800;

export class ContentMask {
  private small: CanvasRenderingContext2D;
  private frames: { at: number; rg: Int16Array }[] = [];

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.small = c.getContext('2d', { willReadFrequently: true })!;
  }

  /** Record what the canvas, covering the whole display, shows now. */
  record(canvas: HTMLCanvasElement, now = performance.now()) {
    this.small.drawImage(canvas, 0, 0, W, H);
    const d = this.small.getImageData(0, 0, W, H).data;
    const old = this.frames.length && now - this.frames[0]!.at > KEEP_MS ? this.frames.shift()!.rg : null;
    const rg = old ?? new Int16Array(W * H);
    for (let i = 0, j = 0; i < rg.length; i++, j += 4) rg[i] = d[j]! - d[j + 1]!;
    this.frames.push({ at: now, rg });
    while (this.frames.length && now - this.frames[0]!.at > KEEP_MS) this.frames.shift();
  }

  clear() {
    this.frames = [];
  }

  /** Whether red minus green changed at or next to a point (display shares) in the last 0.8 seconds. */
  busyAt(u: number, v: number): boolean {
    const cx = Math.floor(u * W), cy = Math.floor(v * H);
    for (let y = Math.max(0, cy - 2); y <= Math.min(H - 1, cy + 2); y++)
      for (let x = Math.max(0, cx - 2); x <= Math.min(W - 1, cx + 2); x++) {
        let lo = 255, hi = -255;
        for (const f of this.frames) {
          const v = f.rg[y * W + x]!;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        if (hi - lo >= CHANGE) return true;
      }
    return false;
  }
}
