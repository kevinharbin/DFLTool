/**
 * Turns per-frame spots into strikes (spec 8, step 9, and 8.3): one strike per laser pulse, counted
 * on the first lit frame, with a debounce between strikes and the pulse length measured when it ends.
 */
import type { LaserColor, Spot } from './detect.ts';

export interface Strike {
  /** Frame timestamp in ms, and time since the first frame seen. */
  ts: number;
  t: number;
  /** Normalized camera coordinates. */
  x: number;
  y: number;
  confidence: number;
  area: number;
  peak: number;
  color: LaserColor;
  /** Filled in when the pulse ends. */
  pulseFrames: number | null;
  pulseMs: number | null;
}

export interface TrackerUpdate {
  /** A new strike, on its first lit frame. */
  started: Strike | null;
  /** The strike whose pulse just ended, now with its pulse length. */
  ended: Strike | null;
}

/** Frame interval assumed before enough frames have been seen. */
const DEFAULT_INTERVAL_MS = 1000 / 30;
const INTERVAL_WINDOW = 240;

export class StrikeTracker {
  debounceMs: number;
  private t0: number | null = null;
  private prevTs: number | null = null;
  private readonly intervals: number[] = [];
  private lit = false;
  private litFrames = 0;
  private litStart = 0;
  private litLast = 0;
  private current: Strike | null = null;
  private lastStrikeTs = -Infinity;

  constructor(opts: { debounceMs?: number } = {}) {
    this.debounceMs = opts.debounceMs ?? 80;
  }

  /** Median frame interval over recent frames. */
  frameIntervalMs(): number {
    if (this.intervals.length < 3) return DEFAULT_INTERVAL_MS;
    const s = [...this.intervals].sort((a, b) => a - b);
    return s[s.length >> 1]!;
  }

  /** Feed every frame in order, with or without a spot. */
  push(ts: number, spot: Spot | null): TrackerUpdate {
    if (this.t0 === null) this.t0 = ts;
    if (this.prevTs !== null && ts > this.prevTs) {
      this.intervals.push(ts - this.prevTs);
      if (this.intervals.length > INTERVAL_WINDOW) this.intervals.shift();
    }
    this.prevTs = ts;
    const out: TrackerUpdate = { started: null, ended: null };
    if (spot) {
      if (!this.lit) {
        this.lit = true;
        this.litFrames = 1;
        this.litStart = this.litLast = ts;
        this.current = null;
        if (ts - this.lastStrikeTs >= this.debounceMs) {
          this.lastStrikeTs = ts;
          this.current = {
            ts,
            t: ts - this.t0,
            x: spot.x,
            y: spot.y,
            confidence: spot.confidence,
            area: spot.area,
            peak: spot.peak,
            color: spot.color,
            pulseFrames: null,
            pulseMs: null,
          };
          out.started = this.current;
        }
      } else {
        this.litFrames++;
        this.litLast = ts;
      }
    } else if (this.lit) {
      this.lit = false;
      if (this.current) {
        this.current.pulseFrames = this.litFrames;
        this.current.pulseMs = Math.round(this.litLast - this.litStart + this.frameIntervalMs());
        out.ended = this.current;
        this.current = null;
      }
    }
    return out;
  }
}
