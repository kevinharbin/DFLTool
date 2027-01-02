/**
 * Laser input for the game: the camera, the detector worker (the same one the M0 page uses), the strike
 * tracker, and the screen mapping from the corners. Each strike comes out once, on its first lit
 * frame, in picture shares of the whole display (0 to 1 across and down), before the zero.
 */
import { applyHomography, brightLevel, cameraToScreen, captureCorners, measureDelay, NOISE_FLOOR, type DelayResult, type DarkenResult, StrikeTracker, thresholdFromNoise, type CornerResult, type NoiseResult, type Homography, type Quad, type Signal, type Strike } from '@dfl/detector';
import { applyExposure, canSetExposure, darkenCamera, type SavedExposure } from './exposure.ts';
import { captureZoomed, setZoom, type ZoomResult } from './zoom.ts';

export interface LaserSettings {
  deviceId: string;
  /** width x height x fps */
  mode: string;
  signal: Signal;
  threshold: number;
  minArea: number;
  maxArea: number;
  debounceMs: number;
}

/**
 * What Find corners leaves on the camera, shared with the laser test page like the corners (m0quad): the
 * corners were found at this zoom, so the two must go together, whichever page found them.
 * Exposure: darkened so the screen's white does not clip (none: automatic). Zoom: so the picture fills the view.
 */
const shared = {
  get exposure(): SavedExposure | null {
    return read('m0exposure');
  },
  set exposure(v: SavedExposure | null) {
    keep('m0exposure', v);
  },
  get zoom(): number | null {
    return read('m0zoom');
  },
  set zoom(v: number | null) {
    keep('m0zoom', v);
  },
};

export const DEFAULT_LASER: LaserSettings = { deviceId: '', mode: '1280x720x30', signal: 'red', threshold: 18, minArea: 2, maxArea: 200, debounceMs: 80 };
/**
 * The largest spot before 2026-12-29. Too small: on a projector at thresholds under about 90 the laser's
 * glow made a spot over 60 px and hits were dropped (suite A 21 of 30 at threshold 40, 30 of 30 with 200).
 * There is no setting for it, so a kept 60 is the old default and moves to the new one.
 */
const OLD_MAX_AREA = 60;
/** Kept laser settings, with an old default moved to the current one. */
/**
 * A strike must rise this many times the detector threshold to count, in play or on a menu. Shots are strong
 * (peaks of 35 to 230 in play logs), while the false strikes left are faint: 19 to 22 at threshold 18, and 25 to
 * 39 at threshold 25 on Canyon Run (2026-12-30), where those not on changing content landed as misses.
 */
export const FLOOR_FACTOR = 1.6;
/** Whether a strike is strong enough to count. */
export const aboveFloor = (peak: number, threshold: number) => peak >= FLOOR_FACTOR * threshold;
export const keptSettings = (s: LaserSettings): LaserSettings => (s.maxArea === OLD_MAX_AREA ? { ...s, maxArea: DEFAULT_LASER.maxArea } : s);

const DEFAULT_QUAD: Quad = [
  [0.1, 0.1],
  [0.9, 0.1],
  [0.9, 0.9],
  [0.1, 0.9],
];

/** The detector runs at the camera's width up to this, so frames copy without scaling. */
const DETECTOR_MAX_WIDTH = 1920;

const load = <T>(k: string, f: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? { ...f, ...JSON.parse(v) } : f;
  } catch {
    return f;
  }
};
const read = <T>(k: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
const keep = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage unavailable: settings last for this visit */
  }
};

const DELAY_KEY = 'dfl-delay';
const LAG_KEY = 'dfl-lag';

/**
 * Lag compensation: a laser strike is judged against the picture the player saw, this long before the game
 * learned of it. off: judged as now; measured: the measured screen-to-game delay; manual: ms set by hand.
 */
export interface LagSetting {
  mode: 'off' | 'measured' | 'manual';
  ms: number;
}
/** The most a strike is judged back, ms (the game keeps a little more than this of what it drew). */
export const LAG_MAX_MS = 500;
/** Seconds a strike is judged back for a setting and the measured delay: 0 when off, or measured and not measured yet. */
export function lagSeconds(lag: LagSetting, delay: SavedDelay | null): number {
  const ms = lag.mode === 'manual' ? lag.ms : lag.mode === 'measured' ? (delay?.ms ?? 0) : 0;
  return Math.max(0, Math.min(LAG_MAX_MS, ms)) / 1000;
}

/** A measured screen-to-game delay: median, fastest and slowest, ms, and when it was measured. */
export interface SavedDelay {
  ms: number;
  min: number;
  max: number;
  at: string;
}

export interface LaserStatus {
  running: boolean;
  text: string;
  fps: number;
  /** Mean detector time per frame, ms. */
  detectMs: number;
}

interface FrameMsg {
  type: 'frame';
  ts: number;
  proc: number;
  /** The screen's mean brightness, while the delay is measured. */
  mean?: number;
  spot: Parameters<StrikeTracker['push']>[1];
  flash: boolean;
}

export class LaserInput {
  settings: LaserSettings = keptSettings(load('dfl-laser', DEFAULT_LASER));
  /** Shared with the M0 test page, which saves its corners under the same key. */
  quad: Quad = loadQuad();
  readonly video: HTMLVideoElement;
  onStrike: ((x: number, y: number, s: Strike) => void) | null = null;
  /** The last screen-to-game delay measured (measureDelay), kept on the device. */
  delay: SavedDelay | null = read<SavedDelay>(DELAY_KEY);
  /** Lag compensation, kept on the device: off until chosen. */
  lag: LagSetting = load<LagSetting>(LAG_KEY, { mode: 'off', ms: 150 });
  saveLag() {
    keep(LAG_KEY, this.lag);
  }
  /** Seconds a strike in play is judged back (0: as now). */
  lagSeconds(): number {
    return lagSeconds(this.lag, this.delay);
  }
  private probe: ((mean: number, at: number) => void) | null = null;
  /** Each camera frame's spot, for the setup preview. */
  onFrame: ((spot: { x: number; y: number } | null) => void) | null = null;

  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private tracker = new StrikeTracker();
  private H: Homography = cameraToScreen(this.quad);
  private grabWait: ((m: { w: number; h: number; luma: Float32Array }) => void) | null = null;
  private inflight = 0;
  private times: number[] = [];
  private procs: number[] = [];
  private error = '';
  /** While the noise is measured: each frame's spot peak (no strikes come out meanwhile). */
  private learning: { peaks: number[]; frames: number } | null = null;

  constructor(video: HTMLVideoElement) {
    this.video = video;
  }

  get running() {
    return !!this.worker;
  }

  status(): LaserStatus {
    const n = this.times.length;
    const fps = n > 1 ? (1000 * (n - 1)) / (this.times[n - 1]! - this.times[0]!) : 0;
    const detectMs = this.procs.length ? this.procs.reduce((a, b) => a + b, 0) / this.procs.length : 0;
    const v = this.video;
    const text = this.error || (this.worker ? `${v.videoWidth}x${v.videoHeight}, ${fps ? fps.toFixed(0) : '?'} fps, detector ${detectMs.toFixed(1)} ms` : 'Camera off');
    return { running: this.running, text, fps, detectMs };
  }

  save() {
    keep('dfl-laser', this.settings);
    this.sendParams();
  }

  setQuad(q: Quad) {
    this.quad = q;
    try {
      this.H = cameraToScreen(q);
    } catch {
      /* keep the last good mapping while a corner is dragged across another */
    }
    keep('m0quad', q);
    this.sendParams();
  }

  async cameras(): Promise<MediaDeviceInfo[]> {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  }

  async start(): Promise<void> {
    this.stop();
    this.error = '';
    const [w, h, f] = this.settings.mode.split('x').map(Number);
    const video: MediaTrackConstraints = { width: { ideal: w! }, height: { ideal: h! }, frameRate: { ideal: f! } };
    // On a phone, the rear camera unless one was picked: it faces the screen while the phone sits on the TV.
    if (this.settings.deviceId) video.deviceId = { exact: this.settings.deviceId };
    else video.facingMode = { ideal: 'environment' };
    try {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      } catch (e) {
        // The browser can give a camera a new id (a new session, or permission given again): then the rear camera.
        if (!video.deviceId || !['OverconstrainedError', 'NotFoundError'].includes((e as DOMException).name)) throw e;
        delete video.deviceId;
        video.facingMode = { ideal: 'environment' };
        this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      }
    } catch (e) {
      const err = e as DOMException;
      this.error = `Camera error (${err.name}): ${err.message}${hint(err)}`;
      throw new Error(this.error, { cause: e });
    }
    const track = this.stream.getVideoTracks()[0]!;
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
    const s = track.getSettings();
    if (s.deviceId) this.settings.deviceId = s.deviceId;
    await applyExposure(track, shared.exposure);
    await setZoom(track, shared.zoom);
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    const dw = Math.min(DETECTOR_MAX_WIDTH, vw), dh = Math.round((dw * vh) / vw);
    this.worker = new Worker(new URL('../m0/worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => this.onMsg(e.data);
    this.worker.onerror = (e) => (this.error = `Detector error: ${e.message}`);
    this.worker.postMessage({ type: 'size', w: dw, h: dh });
    this.sendParams();
    this.tracker = new StrikeTracker({ debounceMs: this.settings.debounceMs });
    this.times = [];
    this.procs = [];
    let streamed = false;
    if ('MediaStreamTrackProcessor' in window) {
      try {
        const P = (window as unknown as { MediaStreamTrackProcessor: new (o: { track: MediaStreamTrack }) => { readable: ReadableStream } }).MediaStreamTrackProcessor;
        const pr = new P({ track });
        this.worker.postMessage({ type: 'stream', readable: pr.readable }, [pr.readable]);
        streamed = true;
      } catch {
        /* fall back to copying video frames below */
      }
    }
    if (!streamed) this.pump();
  }

  /** The camera while it runs, for the play log's recording. */
  get camera(): MediaStream | null {
    return this.stream;
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  /**
   * Times the screen-to-game delay (measureDelay): show() puts black or white on the screen, drawn by the
   * page's next animation frame. Kept on the device when it works.
   */
  async measureDelay(show: (phase: 'dark' | 'white') => void): Promise<DelayResult> {
    if (!this.worker) throw new Error('Start the camera first.');
    const r = await measureDelay({
      show,
      painted: () => new Promise((res) => requestAnimationFrame(res)),
      frames: (on) => {
        this.probe = on;
        this.worker?.postMessage({ type: 'probe', on: true });
        return () => {
          this.probe = null;
          this.worker?.postMessage({ type: 'probe', on: false });
        };
      },
      wait: sleep,
    });
    this.resetBackground();
    if (r.ok) {
      this.delay = { ms: r.ms!, min: r.min!, max: r.max!, at: new Date().toISOString() };
      keep(DELAY_KEY, this.delay);
    }
    return r;
  }

  /** Clear the detector's background, after the screen changed a lot. */
  resetBackground() {
    this.worker?.postMessage({ type: 'reset' });
  }

  /**
   * Find the picture's corners: the caller shows the whole display black or light gray when called
   * with show('dark') or show('light'), flashing between the two (captureCorners).
   */
  async findCorners(show: (phase: 'dark' | 'light' | 'white' | 'quiet') => void): Promise<CornerResult & { noise?: NoiseResult; exposure?: DarkenResult; zoom?: ZoomResult }> {
    if (!this.worker) throw new Error('Start the camera first.');
    const track = this.stream!.getVideoTracks()[0]!;
    // Zoomed so the picture fills the camera's view: laser dots come out bigger.
    const { corners: r, zoom } = await captureZoomed(track, () => captureCorners({ show, wait: sleep, grab: (n) => this.grab(n) }));
    this.resetBackground();
    if (!r.ok) return r;
    if (zoom) shared.zoom = zoom.zoom;
    this.setQuad(r.quad!.map(([x, y]) => [+clamp01(x).toFixed(4), +clamp01(y).toFixed(4)]) as unknown as Quad);
    // White on the screen: darken the camera until white reads about 80, so laser dots show on light screens too.
    show('white');
    const exposure = await this.darken();
    // With the corners known, the still screen shows what the camera sees without a laser: set the threshold above it.
    show('quiet');
    return { ...r, exposure, zoom: zoom ?? undefined, noise: await this.measureNoise() };
  }

  /** Darkens the camera for the white the caller shows (darkenCamera), and keeps the exposure for next time. */
  async darken(): Promise<DarkenResult | undefined> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track || !canSetExposure(track)) return undefined;
    try {
      const r = await darkenCamera(track, async () => {
        const g = await this.grab(3);
        return brightLevel(g.luma, g.w, g.h, this.quad);
      });
      shared.exposure = r.exposure;
      return r;
    } catch {
      // No frames while darkening: the corners stand; the camera keeps the exposure it has.
      return undefined;
    }
  }

  /**
   * The automatic threshold: watches the still screen at the lowest threshold for a moment, and sets the
   * threshold above the flicker it sees (thresholdFromNoise). The caller keeps the screen still and
   * the player holds fire.
   */
  async measureNoise(ms = 2000): Promise<NoiseResult> {
    if (!this.worker) throw new Error('Start the camera first.');
    const keep = this.settings.threshold;
    this.settings.threshold = NOISE_FLOOR;
    this.sendParams();
    this.resetBackground();
    // The background settles on the new screen first.
    await sleep(700);
    this.learning = { peaks: [], frames: 0 };
    await sleep(ms);
    const l = this.learning;
    this.learning = null;
    const r = l.frames ? thresholdFromNoise(l.peaks, l.frames) : null;
    this.settings.threshold = r ? r.threshold : keep;
    this.sendParams();
    this.save();
    this.resetBackground();
    return r ?? { threshold: keep, noise: 0, spots: 0, frames: 0 };
  }

  private grab(n: number): Promise<{ w: number; h: number; luma: Float32Array }> {
    const w = 640, h = Math.round((640 * this.video.videoHeight) / this.video.videoWidth);
    return new Promise((res, rej) => {
      this.grabWait = res;
      this.worker!.postMessage({ type: 'grab', n, w, h });
      setTimeout(() => {
        if (this.grabWait === res) {
          this.grabWait = null;
          rej(new Error('No camera frames arrived.'));
        }
      }, 5000);
    });
  }

  private sendParams() {
    const s = this.settings;
    this.tracker.debounceMs = s.debounceMs;
    this.worker?.postMessage({ type: 'params', p: { signal: s.signal, threshold: s.threshold, minArea: s.minArea, maxArea: s.maxArea, color: 'any', quad: this.quad }, debug: false });
  }

  private onMsg(m: { type: string } & Record<string, unknown>) {
    if (m.type === 'grab') {
      const f = this.grabWait;
      this.grabWait = null;
      f?.(m as unknown as { w: number; h: number; luma: Float32Array });
      return;
    }
    if (m.type === 'error') {
      this.error = `Camera stream stopped: ${String(m.msg)}`;
      return;
    }
    if (m.type !== 'frame') return;
    const r = m as unknown as FrameMsg;
    this.inflight = Math.max(0, this.inflight - 1);
    this.times.push(r.ts);
    this.procs.push(r.proc);
    if (this.times.length > 60) this.times.shift();
    if (this.procs.length > 60) this.procs.shift();
    this.onFrame?.(r.spot ? { x: r.spot.x, y: r.spot.y } : null);
    if (r.mean !== undefined) this.probe?.(r.mean, performance.now());
    if (this.learning) {
      this.learning.frames++;
      if (r.spot) this.learning.peaks.push(r.spot.peak);
      return;
    }
    const u = this.tracker.push(r.ts, r.spot);
    if (u.started) {
      const [x, y] = applyHomography(this.H, u.started.x, u.started.y);
      this.onStrike?.(x, y, u.started);
    }
  }

  /** Without MediaStreamTrackProcessor: copy each video frame to the worker as an ImageBitmap. */
  private pump() {
    const v = this.video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { captureTime?: number }) => void) => void };
    const cb = (now: number, meta: { captureTime?: number } | null) => {
      if (!this.worker) return;
      if (this.inflight < 2) {
        this.inflight++;
        createImageBitmap(v)
          .then((b) => {
            if (this.worker) this.worker.postMessage({ type: 'bitmap', bmp: b, ts: meta?.captureTime ?? now }, [b]);
            else b.close();
          })
          .catch(() => this.inflight--);
      }
      this.pump();
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(cb);
    else requestAnimationFrame((t) => cb(t, null));
  }
}

function loadQuad(): Quad {
  try {
    const q = JSON.parse(localStorage.getItem('m0quad') ?? 'null');
    if (Array.isArray(q) && q.length === 4) return q as unknown as Quad;
  } catch {
    /* none saved */
  }
  return DEFAULT_QUAD;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function hint(e: DOMException): string {
  switch (e.name) {
    case 'NotAllowedError':
      return ' Allow the camera for this page (lock icon, Site settings).';
    case 'NotFoundError':
      return ' No camera found.';
    case 'NotReadableError':
      return ' Another app is using the camera. Close it and try again.';
    case 'OverconstrainedError':
      return ' This camera does not support that mode. Pick another.';
    default:
      return '';
  }
}
