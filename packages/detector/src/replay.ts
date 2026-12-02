/** Offline replay: run recorded frames through the same detector and strike logic as the test page. */
import { SpotDetector, type DetectorParams } from './detect.ts';
import { applyHomography, cameraToScreen } from './mapping.ts';
import { StrikeTracker, type Strike } from './strikes.ts';

export interface ReplayFrame {
  /** Frame timestamp in ms. */
  ts: number;
  rgba: Uint8Array | Uint8ClampedArray;
}

export interface ReplayOptions {
  width: number;
  height: number;
  params?: Partial<DetectorParams>;
  debounceMs?: number;
}

export interface ReplayStrike extends Strike {
  n: number;
  /** Normalized picture coordinates after screen mapping. */
  screen: [number, number];
}

export interface ReplayResult {
  frames: number;
  flashFrames: number;
  durationMs: number;
  fps: number;
  maxGapMs: number;
  strikes: ReplayStrike[];
}

export interface ReplaySummary {
  strikes: number;
  frames: number;
  flashFrames: number;
  seconds: number;
  fps: number;
  meanPulseFrames: number | null;
  meanPulseMs: number | null;
  meanArea: number | null;
  meanPeak: number | null;
}

export async function replay(
  frames: Iterable<ReplayFrame> | AsyncIterable<ReplayFrame>,
  opts: ReplayOptions,
): Promise<ReplayResult> {
  const det = new SpotDetector(opts.width, opts.height, opts.params ?? {});
  const tracker = new StrikeTracker({ debounceMs: opts.debounceMs ?? 80 });
  const toScreen = cameraToScreen(det.params.quad);
  const strikes: ReplayStrike[] = [];
  let count = 0, flashFrames = 0, first: number | null = null, last = 0, prev: number | null = null, maxGapMs = 0;
  for await (const f of frames) {
    count++;
    if (first === null) first = f.ts;
    if (prev !== null) maxGapMs = Math.max(maxGapMs, f.ts - prev);
    prev = last = f.ts;
    const r = det.process(f.rgba);
    if (r.flash) flashFrames++;
    const u = tracker.push(f.ts, r.spot);
    if (u.started) {
      const [sx, sy] = applyHomography(toScreen, u.started.x, u.started.y);
      // Keep the tracker's object so its pulse length lands here when the pulse ends.
      strikes.push(Object.assign(u.started, { n: strikes.length + 1, screen: [sx, sy] as [number, number] }));
    }
  }
  const durationMs = first === null ? 0 : last - first;
  return {
    frames: count,
    flashFrames,
    durationMs,
    fps: count > 1 && durationMs > 0 ? ((count - 1) * 1000) / durationMs : 0,
    maxGapMs,
    strikes,
  };
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

export function summarize(r: ReplayResult): ReplaySummary {
  const done = r.strikes.filter((s) => s.pulseFrames !== null);
  return {
    strikes: r.strikes.length,
    frames: r.frames,
    flashFrames: r.flashFrames,
    seconds: r.durationMs / 1000,
    fps: r.fps,
    meanPulseFrames: avg(done.map((s) => s.pulseFrames!)),
    meanPulseMs: avg(done.map((s) => s.pulseMs!)),
    meanArea: avg(r.strikes.map((s) => s.area)),
    meanPeak: avg(r.strikes.map((s) => s.peak)),
  };
}
