// A frame rate counter for the play page: frames per second, the average and worst frame time, and how
// long each part of a frame took (the game update, the 3D set, the picture on top), over the last second.

/** The parts of a frame that are timed. */
export type Part = 'update' | 'world' | 'picture';
const PARTS: Part[] = ['update', 'world', 'picture'];

/** What the counter shows: totals over its last whole second. */
export interface FrameReport {
  fps: number;
  /** Mean and worst time between frames, ms. */
  frameMs: number;
  worstMs: number;
  /** Mean ms per frame spent in each part. */
  parts: Record<Part, number>;
  /** The 3D set: how many frames it was drawn again, and its draw calls and triangles the last time. */
  worldDraws: number;
  calls: number;
  triangles: number;
  /** Sprites drawn, and how many of them were cut by props in front, in the last frame. */
  sprites: number;
  covered: number;
}

export class FrameStats {
  private frames = 0;
  private sum = 0;
  private worst = 0;
  private parts: Record<Part, number> = { update: 0, world: 0, picture: 0 };
  private draws = 0;
  private since = -1;
  private last = -1;
  /** Set by the 3D view and the sprite drawing as they go. */
  world = { calls: 0, triangles: 0 };
  sprites = 0;
  covered = 0;
  /** The last whole second, or null until one has passed. */
  report: FrameReport | null = null;

  /** Call once at the top of each frame with its timestamp (ms). */
  frame(now: number) {
    if (this.last >= 0) {
      const dt = now - this.last;
      this.sum += dt;
      this.worst = Math.max(this.worst, dt);
      this.frames++;
    }
    this.last = now;
    if (this.since < 0) this.since = now;
    if (now - this.since >= 1000 && this.frames) {
      const n = this.frames;
      this.report = {
        fps: (n * 1000) / (now - this.since),
        frameMs: this.sum / n,
        worstMs: this.worst,
        parts: Object.fromEntries(PARTS.map((p) => [p, this.parts[p] / n])) as Record<Part, number>,
        worldDraws: this.draws,
        calls: this.world.calls,
        triangles: this.world.triangles,
        sprites: this.sprites,
        covered: this.covered,
      };
      this.frames = this.sum = this.worst = this.draws = 0;
      for (const p of PARTS) this.parts[p] = 0;
      this.since = now;
    }
    this.sprites = this.covered = 0;
  }

  /** Adds ms spent on a part of this frame. */
  add(part: Part, ms: number) {
    this.parts[part] += ms;
  }

  /** The 3D set was drawn again this frame, with these draw calls and triangles. */
  worldDrawn(calls: number, triangles: number) {
    this.draws++;
    this.world = { calls, triangles };
  }

  /** The counter's lines, for drawing on screen. */
  lines(): string[] {
    const r = this.report;
    if (!r) return ['fps …'];
    const ms = (v: number) => v.toFixed(1);
    return [
      `${Math.round(r.fps)} fps   ${ms(r.frameMs)} ms   worst ${ms(r.worstMs)}`,
      `update ${ms(r.parts.update)}   world ${ms(r.parts.world)}   picture ${ms(r.parts.picture)}`,
      `3D drawn ${r.worldDraws}/s   ${r.calls} calls   ${Math.round(r.triangles / 1000)}k tris`,
      `sprites ${r.sprites} (${r.covered} cut by props)`,
    ];
  }
}

/** Draws the counter in the top left corner of the window (CSS pixels), in white and amber on dark. */
export function drawStats(ctx: CanvasRenderingContext2D, stats: FrameStats, more: string[] = []) {
  const lines = [...stats.lines(), ...more];
  const fs = 12, lh = 15, pad = 6;
  ctx.save();
  ctx.font = `600 ${fs}px ui-monospace, monospace`;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + pad * 2;
  ctx.fillStyle = '#000000b8';
  ctx.fillRect(4, 4, w, lines.length * lh + pad * 2 - 3);
  ctx.textBaseline = 'top';
  lines.forEach((l, i) => {
    // The first line in amber when it drops under 50 fps.
    ctx.fillStyle = i === 0 && (stats.report?.fps ?? 60) < 50 ? '#ffc040' : '#f2f2f2';
    ctx.fillText(l, 4 + pad, 4 + pad + i * lh);
  });
  ctx.restore();
}
