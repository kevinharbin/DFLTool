/**
 * Game-aware masking (spec section 8, step 6). The detector fires where red rises over green against
 * the recent past, and the game can do that itself: an orange stripe scrolling onto a dark wall, an
 * enemy's face moving over gray. About 30 times a second a small copy of the game canvas records red minus green;
 * where that changed within the last KEEP_MS, a strike has to rise much further to count.
 */
const W = 160, H = 90;
/** Change of red minus green (0 to 255) in the game's own picture that marks a place as busy. */
export const CHANGE = 24;
/**
 * How long drawn content can take to reach the detector (display, camera and detection latency). Was 800, which
 * kept a target that popped on masked too long (play-test, 2026-12-30); the game's own hit effects reached the
 * detector 140 to 340 ms after they were drawn in that day's play logs.
 */
export const KEEP_MS = 450;

/** Recorded at most this often: the mask only needs to know what changed within KEEP_MS. */
const EVERY_MS = 33;

/** Whether recorded frames reach back nearly the whole KEEP_MS (one frame's gap short is enough). */
export function seenEnough(frames: { at: number }[], now: number): boolean {
  return frames.length > 0 && now - frames[0]!.at >= KEEP_MS - 2 * EVERY_MS;
}

export class ContentMask {
  private small: CanvasRenderingContext2D;
  private frames: { at: number; rg: Int16Array }[] = [];

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    // Left on the GPU: the big canvas is shrunk there, and only these few pixels are read back.
    this.small = c.getContext('2d', { willReadFrequently: false })!;
  }

  /**
   * Record what the canvas, covering the whole display, shows now; under: a picture shown beneath it (the
   * 3D set), at x, y, w, h in shares of the display.
   */
  record(canvas: HTMLCanvasElement, under: { img: CanvasImageSource; x: number; y: number; w: number; h: number } | null = null, now = performance.now()) {
    const last = this.frames[this.frames.length - 1];
    if (last && now - last.at < EVERY_MS) return;
    const s = this.small;
    s.fillStyle = '#000';
    s.fillRect(0, 0, W, H);
    if (under) s.drawImage(under.img, under.x * W, under.y * H, under.w * W, under.h * H);
    s.drawImage(canvas, 0, 0, W, H);
    const d = s.getImageData(0, 0, W, H).data;
    const old = this.frames.length && now - this.frames[0]!.at > KEEP_MS ? this.frames.shift()!.rg : null;
    const rg = old ?? new Int16Array(W * H);
    for (let i = 0, j = 0; i < rg.length; i++, j += 4) rg[i] = d[j]! - d[j + 1]!;
    this.frames.push({ at: now, rg });
    while (this.frames.length && now - this.frames[0]!.at > KEEP_MS) this.frames.shift();
  }

  clear() {
    this.frames = [];
  }

  /**
   * Whether red minus green changed at or next to a point (display shares) in the last KEEP_MS. Everywhere
   * is busy until the mask has seen that long: a level has just appeared, all of it new to the camera (2026-12-30:
   * Canyon Run's barrel showing up read as a strike on it, and blew it up as the level began).
   */
  busyAt(u: number, v: number, now = performance.now()): boolean {
    if (!seenEnough(this.frames, now)) return true;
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
