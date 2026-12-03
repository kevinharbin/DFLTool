/**
 * Real footage for detector tests: crops of a Pixel 8 recording (1280x720, about 40 fps, VP8) of a
 * Mantis Blackbeard hitting a mid-gray screen at 10 ft, room lights on. Each hit lifts the red channel
 * by about 40 over 3 to 4 pixels and luminance by only about 25. extract-pixel.ts rebuilds the data.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

/** Crop size in pixels (square). */
export const CROP = 48;

export interface Window {
  name: string;
  /** Clip time of the first frame, in seconds; crop origin in clip pixels. */
  from: number;
  x0: number;
  y0: number;
  frames: number;
  /** Clip pixel of the hit and the clip time it shows, or null for a quiet window. */
  hit: { x: number; y: number; t: number } | null;
}

export const WINDOWS: Window[] = [
  { name: 'hit 1', from: 7.4, x0: 310, y0: 368, frames: 40, hit: { x: 334, y: 392, t: 7.95 } },
  { name: 'hit 2', from: 8.45, x0: 517, y0: 297, frames: 40, hit: { x: 541, y: 321, t: 9.2 } },
  { name: 'hit 3', from: 9.7, x0: 779, y0: 265, frames: 40, hit: { x: 803, y: 289, t: 10.464 } },
  { name: 'hit 4', from: 12.65, x0: 275, y0: 379, frames: 40, hit: { x: 299, y: 403, t: 13.418 } },
  { name: 'quiet middle', from: 10.6, x0: 600, y0: 380, frames: 60, hit: null },
  { name: 'quiet top-right corner', from: 8.0, x0: 1000, y0: 100, frames: 60, hit: null },
];

export interface FixtureFrame {
  /** The frame's time in the clip, in ms. */
  ts: number;
  rgba: Uint8ClampedArray;
}

export function loadWindows(): { window: Window; frames: FixtureFrame[] }[] {
  const raw = gunzipSync(readFileSync(new URL('./pixel-blackbeard.bin.gz', import.meta.url)));
  const times = JSON.parse(readFileSync(new URL('./pixel-blackbeard.times.json', import.meta.url), 'utf8')) as number[][];
  const size = CROP * CROP * 3;
  let off = 0;
  return WINDOWS.map((window, wi) => {
    const frames: FixtureFrame[] = [];
    for (let i = 0; i < window.frames; i++, off += size) {
      const rgba = new Uint8ClampedArray(CROP * CROP * 4);
      for (let p = 0, q = off; p < CROP * CROP; p++, q += 3) {
        rgba[p * 4] = raw[q]!;
        rgba[p * 4 + 1] = raw[q + 1]!;
        rgba[p * 4 + 2] = raw[q + 2]!;
        rgba[p * 4 + 3] = 255;
      }
      frames.push({ ts: times[wi]![i]!, rgba });
    }
    return { window, frames };
  });
}
