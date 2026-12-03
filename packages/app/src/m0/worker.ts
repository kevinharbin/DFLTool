/**
 * Detector worker for the M0 page: scales each camera frame to the detector size and runs SpotDetector.
 * Frames arrive as a VideoFrame stream (MediaStreamTrackProcessor) or as ImageBitmaps from the page.
 */
import { SpotDetector, type DetectorParams } from '@dfl/detector';

type Msg =
  | { type: 'params'; p: Partial<DetectorParams>; debug: boolean }
  | { type: 'size'; w: number; h: number }
  | { type: 'reset' }
  | { type: 'bitmap'; bmp: ImageBitmap; ts: number }
  | { type: 'stream'; readable: ReadableStream<VideoFrame> };

// Typed loosely so this file checks against the DOM library shared with the page.
const ctx = self as unknown as {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<Msg>) => void) | null;
};

let det: SpotDetector | null = null;
let cx: OffscreenCanvasRenderingContext2D | null = null;
let params: Partial<DetectorParams> = {};
let debug = false;

function run(src: VideoFrame | ImageBitmap, ts: number): void {
  if (!det || !cx) return;
  const t0 = performance.now();
  cx.drawImage(src, 0, 0, det.width, det.height);
  const r = det.process(cx.getImageData(0, 0, det.width, det.height).data, { debug });
  const msg = { type: 'frame', ts, proc: performance.now() - t0, spot: r.spot, flash: r.flash, lit: r.litPixels, litSample: r.litSample ?? null };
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
      cx = new OffscreenCanvas(m.w, m.h).getContext('2d', { willReadFrequently: true });
      break;
    case 'reset':
      det?.reset();
      break;
    case 'bitmap':
      try {
        run(m.bmp, m.ts);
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
            run(f, f.timestamp / 1000);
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
