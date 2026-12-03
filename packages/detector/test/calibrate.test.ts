import { describe, expect, it } from 'vitest';
import { findScreenQuad, insideQuad, type Quad } from '../src/index.ts';

const W = 640, H = 360;

function noise(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5) * 2;
}

/** Camera images of the screen dark and light: anti-aliased picture, blur, noise, room exposure shift. */
function scene(q: Quad, opts: { hole?: [number, number, number, number]; glare?: [number, number, number] } = {}) {
  const cover = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let c = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (insideQuad(q, (x + (i + 0.5) / 4) / W, (y + (j + 0.5) / 4) / H)) c++;
      cover[y * W + x] = c / 16;
    }
  const r = noise(7), dark = new Float32Array(W * H), light = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0, room = 30 + 20 * (x / W);
    dark[i] = room * (1 - cover[i]!) + 18 * cover[i]! + 3 * r();
    let scr = 185 - 30 * ((x - W / 2) ** 2 + (y - H / 2) ** 2) / (W * W / 4); // vignetting
    if (opts.hole) {
      const [x0, y0, x1, y1] = opts.hole;
      if (x >= x0 && x < x1 && y >= y0 && y < y1) scr = 18; // a dark toast covering part of the picture
    }
    light[i] = (room - 8) * (1 - cover[i]!) + scr * cover[i]! + 3 * r(); // room darker: exposure adapted
    if (opts.glare) {
      const [gx, gy, gr] = opts.glare;
      if ((x - gx) ** 2 + (y - gy) ** 2 < gr * gr) light[i]! += 70;
    }
  }
  const blur = (a: Float32Array) => {
    const o = new Float32Array(a.length);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let s = 0, k = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx, Y = y + dy;
            if (X >= 0 && X < W && Y >= 0 && Y < H) { s += a[Y * W + X]!; k++; }
          }
        o[y * W + x] = s / k;
      }
    return o;
  };
  return { dark: blur(dark), light: blur(light) };
}

const pxErr = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot((p[0] - b[i]![0]) * W, (p[1] - b[i]![1]) * H)));

describe('findScreenQuad', () => {
  const tilted: Quad = [[0.077, 0.03], [0.85, 0.081], [0.83, 0.794], [0.092, 0.883]];

  it('finds the corners of a tilted picture to within half a pixel', () => {
    const { dark, light } = scene(tilted);
    const r = findScreenQuad(dark, light, W, H);
    expect(r.ok).toBe(true);
    expect(pxErr(r.quad!, tilted)).toBeLessThan(0.5);
    expect(r.coverage!).toBeGreaterThan(0.5);
  });

  it('copes with a toast covering part of the picture and glare beside it', () => {
    const { dark, light } = scene(tilted, { hole: [200, 200, 420, 250], glare: [570, 330, 18] });
    const r = findScreenQuad(dark, light, W, H);
    expect(r.ok).toBe(true);
    expect(pxErr(r.quad!, tilted)).toBeLessThan(0.6);
  });

  it('copes with a toast touching the bottom edge, as long as most of the edge shows', () => {
    const { dark, light } = scene(tilted, { hole: [250, 240, 330, 330] });
    const r = findScreenQuad(dark, light, W, H);
    expect(r.ok).toBe(true);
    expect(pxErr(r.quad!, tilted)).toBeLessThan(1);
  });

  it('says so when the screen did not change', () => {
    const { dark } = scene(tilted);
    const r = findScreenQuad(dark, dark, W, H);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/barely changed/);
  });

  it('says so when the picture runs off the camera view', () => {
    const big: Quad = [[-0.1, -0.1], [0.9, 0.05], [0.9, 0.95], [-0.1, 1.1]];
    const { dark, light } = scene(big);
    const r = findScreenQuad(dark, light, W, H);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/edge of the camera view/);
  });
});

describe('findScreenQuad on real Pixel frames', () => {
  it('refuses a picture that was not plain dark and plain light, rather than returning wrong corners', async () => {
    // The dark M0 page (light text and panels) and the mid-gray screen, from the first Pixel clip.
    const { readFileSync } = await import('node:fs');
    const { gunzipSync } = await import('node:zlib');
    const raw = gunzipSync(readFileSync(new URL('./fixtures/pixel-page-and-gray.gray.gz', import.meta.url)));
    const w = 320, h = 180; // stored small; the clip is 1280x720
    const dark = Float32Array.from(raw.subarray(0, w * h)), light = Float32Array.from(raw.subarray(w * h, 2 * w * h));
    const r = findScreenQuad(dark, light, w, h);
    expect(r.ok).toBe(false);
  });
});
