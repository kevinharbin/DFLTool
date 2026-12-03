import { describe, expect, it } from 'vitest';
import { captureCorners, exposureRatio, findScreenQuad, insideQuad, type Quad } from '../src/index.ts';

const W = 640, H = 360;

function noise(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5) * 2;
}

/** Camera images of the screen dark and light: anti-aliased picture, blur, noise, room exposure shift. */
function scene(q: Quad, opts: { hole?: [number, number, number, number]; glare?: [number, number, number]; barrel?: number; ragged?: number } = {}) {
  const cover = new Float32Array(W * H);
  // Ragged edges: each row and column shifted by up to opts.ragged pixels either way.
  const jr = noise(11), jx = Float32Array.from({ length: H }, () => (opts.ragged ?? 0) * jr()), jy = Float32Array.from({ length: W }, () => (opts.ragged ?? 0) * jr());
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let c = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (insideQuad(q, ...lens((x + jx[y]! + (i + 0.5) / 4) / W, (y + jy[x]! + (j + 0.5) / 4) / H, opts.barrel ?? 0))) c++;
      cover[y * W + x] = c / 16;
    }
  const r = noise(7), dark = new Float32Array(W * H), light = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0;
    const room = 30 + 20 * (x / W);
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

/**
 * Barrel distortion of a wide-angle lens: the camera pixel at u, v shows the screen point returned,
 * so straight edges bow outwards. k is the bow: 0.1 moves the image corners in by about a tenth.
 */
function lens(u: number, v: number, k: number): [number, number] {
  const dx = (u - 0.5) * W, dy = (v - 0.5) * H, r2 = (dx * dx + dy * dy) / (W * W / 4);
  const f = 1 + k * r2;
  return [0.5 + (dx * f) / W, 0.5 + (dy * f) / H];
}

/** Where a screen point appears in the camera image under lens(), by fixed-point iteration. */
function seen(p: [number, number], k: number): [number, number] {
  let u = p[0], v = p[1];
  for (let i = 0; i < 50; i++) {
    const [a, b] = lens(u, v, k);
    u += p[0] - a;
    v += p[1] - b;
  }
  return [u, v];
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

  it('accepts edges bowed by a wide-angle lens, with corners close to the real ones', () => {
    const k = 0.15;
    const { dark, light } = scene(tilted, { barrel: k });
    const r = findScreenQuad(dark, light, W, H);
    expect(r.ok).toBe(true);
    const truth = tilted.map((p) => seen(p as [number, number], k)) as unknown as Quad;
    expect(pxErr(r.quad!, truth)).toBeLessThan(0.02 * W);
  });

  it('accepts ragged edges with a warning, and does not warn about straight ones', () => {
    const { dark, light } = scene(tilted, { ragged: 8 });
    const r = findScreenQuad(dark, light, W, H);
    expect(r.ok).toBe(true);
    expect(r.residualPx!).toBeGreaterThan(2.5);
    expect(r.warning).toMatch(/curved or ragged/);
    expect(pxErr(r.quad!, tilted)).toBeLessThan(4);
    const straight = scene(tilted);
    expect(findScreenQuad(straight.dark, straight.light, W, H).warning).toBeUndefined();
  });

  it('gives no corners when the outline is far from straight, and says how far', () => {
    const { dark, light } = scene(tilted, { ragged: 40 });
    const r = findScreenQuad(dark, light, W, H);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/too ragged .* px off a straight line/);
  });

  it('captureCorners copes with a camera that sets its own exposure, and glare on the screen', async () => {
    // A webcam whose exposure follows the scene's mean brightness over about a second, facing a screen
    // with a ceiling light's reflection on its top-left. Shown dark for seconds, it brightens until the
    // glare saturates; flashing dark and light keeps the exposure steady.
    const cover = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) cover[y * W + x] = insideQuad(tilted, (x + 0.5) / W, (y + 0.5) / H) ? 1 : 0;
    const r = noise(3);
    let phase: 'dark' | 'light' = 'dark', gain = 1;
    const radiance = (i: number) => {
      const x = i % W, y = (i / W) | 0, glare = Math.max(0, 90 - Math.hypot(x - 150, y - 40)) * 1.2;
      const room = 70 + 50 * (y < 30 ? 1 : 0);
      return cover[i]! ? (phase === 'dark' ? 4 : 150) + glare : room;
    };
    const io = {
      show: (p: 'dark' | 'light') => (phase = p),
      wait: async (ms: number) => {
        let mean = 0;
        for (let i = 0; i < W * H; i += 7) mean += radiance(i);
        mean /= Math.ceil((W * H) / 7);
        const target = 110 / mean;
        gain += (target - gain) * (1 - Math.exp(-ms / 900));
      },
      grab: async () => {
        const luma = new Float32Array(W * H);
        for (let i = 0; i < W * H; i++) luma[i] = Math.min(255, gain * radiance(i) + 2 * r());
        return { w: W, h: H, luma };
      },
    };
    const res = await captureCorners(io);
    expect(res.ok).toBe(true);
    expect(pxErr(res.quad!, tilted)).toBeLessThan(1.5);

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
  it('finds corner 1 under glare from a webcam whose exposure moved between dark and light', async () => {
    // Real frames, from the end of the dark and light phases while flashing: the exposure rose in the
    // dark and fell in the light, and a ceiling light's reflection lies over the picture's top left.
    const { readFileSync } = await import('node:fs');
    const { gunzipSync } = await import('node:zlib');
    const raw = gunzipSync(readFileSync(new URL('./fixtures/webcam-glare-autoexposure.gray.gz', import.meta.url)));
    const w = 320, h = 180; // stored small; the clip is 1280x720
    const dark = Float32Array.from(raw.subarray(0, w * h)), light = Float32Array.from(raw.subarray(w * h, 2 * w * h));
    expect(exposureRatio(dark, light)).toBeLessThan(0.7);
    const r = findScreenQuad(dark, light, w, h);
    expect(r.ok).toBe(true);
    // Corners found from frames taken before the exposure moved.
    const truth: Quad = [[0.175, 0.186], [0.884, 0.048], [0.873, 0.977], [0.088, 0.861]];
    const err = Math.max(...r.quad!.map((p, i) => Math.hypot((p[0] - truth[i]![0]) * w, (p[1] - truth[i]![1]) * h)));
    expect(err).toBeLessThan(2);
  });
});
