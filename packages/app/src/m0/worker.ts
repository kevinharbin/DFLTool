/**
 * Detector worker for the M0 page. Reads each camera frame's screen area (the detector's roi) and runs
 * SpotDetector on it. Frames arrive as a VideoFrame stream (MediaStreamTrackProcessor) or as
 * ImageBitmaps from the page. When the detector runs at the camera's own resolution, VideoFrame.copyTo
 * converts straight to RGBA with no canvas; otherwise a canvas scales the frame.
 */
import { SpotDetector, type DetectorParams } from '@dfl/detector';
import { copyRect } from './frame-rect.ts';

type Msg =
  | { type: 'params'; p: Partial<DetectorParams>; debug: boolean }
  | { type: 'size'; w: number; h: number }
  | { type: 'reset' }
  | { type: 'probe'; on: boolean }
  | { type: 'grab'; n: number; w: number; h: number }
  | { type: 'bitmap'; bmp: ImageBitmap; ts: number }
  | { type: 'stream'; readable: ReadableStream<VideoFrame> };

// Typed loosely so this file checks against the DOM library shared with the page.
const ctx = self as unknown as {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<Msg>) => void) | null;
};

let det: SpotDetector | null = null;
let canvas: OffscreenCanvas | null = null;
let cx: OffscreenCanvasRenderingContext2D | null = null;
let params: Partial<DetectorParams> = {};
let debug = false;
let buf: Uint8Array = new Uint8Array(0);
/** null until tried; then whether VideoFrame.copyTo can convert to RGBA here. */
let copyToWorks: boolean | null = null;
let readPath = '';
/** Frames to average for corner finding: luminance at grab.w x grab.h. */
let grab: { n: number; w: number; h: number; sum: Float32Array; got: number } | null = null;

function context(w: number, h: number): OffscreenCanvasRenderingContext2D {
  if (!canvas || !cx) {
    canvas = new OffscreenCanvas(w, h);
    cx = canvas.getContext('2d', { willReadFrequently: true })!;
  }
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return cx;
}

const isFrame = (src: VideoFrame | ImageBitmap): src is VideoFrame => 'copyTo' in src;
const srcSize = (src: VideoFrame | ImageBitmap) => (isFrame(src) ? [src.displayWidth, src.displayHeight] : [src.width, src.height]);

/** The detector's roi of the frame as RGBA, at detector resolution. */
async function readRoi(src: VideoFrame | ImageBitmap, d: SpotDetector): Promise<Uint8Array | Uint8ClampedArray> {
  const r = d.roi, [sw, sh] = srcSize(src);
  if (isFrame(src) && sw === d.width && sh === d.height && copyToWorks !== false) {
    const size = r.w * r.h * 4;
    if (buf.length !== size) buf = new Uint8Array(size);
    try {
      await src.copyTo(buf, { rect: copyRect(src.visibleRect, r), format: 'RGBA' } as VideoFrameCopyToOptions);
      copyToWorks = true;
      readPath = 'copyTo RGBA';
      return buf;
    } catch {
      copyToWorks = false; // older browser: fall back to the canvas for good
    }
  }
  const kx = sw! / d.width, ky = sh! / d.height;
  const c = context(r.w, r.h);
  c.drawImage(src, r.x * kx, r.y * ky, r.w * kx, r.h * ky, 0, 0, r.w, r.h);
  readPath = 'canvas';
  return c.getImageData(0, 0, r.w, r.h).data;
}

function grabFrame(src: VideoFrame | ImageBitmap): void {
  if (!grab) return;
  const { w, h } = grab, c = context(w, h);
  c.drawImage(src, 0, 0, w, h);
  const px = c.getImageData(0, 0, w, h).data;
  for (let i = 0; i < w * h; i++) grab.sum[i]! += 0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!;
  if (++grab.got === grab.n) {
    const out = grab.sum;
    for (let i = 0; i < out.length; i++) out[i]! /= grab.n;
    ctx.postMessage({ type: 'grab', w, h, luma: out }, [out.buffer]);
    grab = null;
  }
}

/** While the delay is measured: each frame's mean brightness over the screen goes out with it. */
let probe = false;

/** Mean brightness (0 to 255) of RGBA pixels, from a sample of them. */
function meanOf(px: Uint8Array | Uint8ClampedArray): number {
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4 * 7) {
    sum += 0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!;
    n++;
  }
  return n ? sum / n : 0;
}

async function run(src: VideoFrame | ImageBitmap, ts: number): Promise<void> {
  if (grab) grabFrame(src);
  if (!det) return;
  const t0 = performance.now();
  if (!det.roi.w) return; // no screen area
  const px = await readRoi(src, det);
  const t1 = performance.now();
  const r = det.process(px, { debug });
  const t2 = performance.now();
  const msg = { type: 'frame', ts, proc: t2 - t0, read: t1 - t0, det: t2 - t1, readPath, spot: r.spot, flash: r.flash, lit: r.litPixels, litSample: r.litSample ?? null, mean: probe ? meanOf(px) : undefined };
  ctx.postMessage(msg, r.litSample ? [r.litSample.buffer as ArrayBuffer] : []);
}

ctx.onmessage = async (e) => {
  const m = e.data;
  switch (m.type) {
    case 'params':
      params = m.p;
      debug = m.debug;
      det?.setParams(params);
      break;
    case 'size':
      det = new SpotDetector(m.w, m.h, params);
      break;
    case 'reset':
      det?.reset();
      break;
    case 'probe':
      probe = m.on;
      break;
    case 'grab':
      grab = { n: m.n, w: m.w, h: m.h, sum: new Float32Array(m.w * m.h), got: 0 };
      break;
    case 'bitmap':
      try {
        await run(m.bmp, m.ts);
      } finally {
        m.bmp.close();
      }
      break;
    case 'stream': {
      const reader = m.readable.getReader();
      try {
        for (;;) {
          const { value: f, done } = await reader.read();
          if (done) break;
          try {
            await run(f, f.timestamp / 1000);
          } finally {
            f.close();
          }
        }
      } catch (err) {
        ctx.postMessage({ type: 'error', msg: String(err) });
      }
      break;
    }
  }
};
