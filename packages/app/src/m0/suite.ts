/**
 * Test suite screens for the M0 page. Each screen shows three targets for a few seconds; the shooter
 * hits each target once. Suite A varies what is on the screen; suite B varies the camera exposure;
 * suite C is the game's zeroing screen, one careful shot at the center dot per screen.
 * Layouts are fixed so recordings made on different days compare screen for screen.
 */
import { ZERO_SHOTS, type SuiteTarget, type TargetKind } from '@dfl/detector';
import { drawZeroRings, ZERO_DOT, ZERO_FIELD } from '../laser/zero-target.ts';

export interface Background {
  kind: 'solid' | 'split' | 'checker' | 'game';
  /** Solid color, or the two colors of a split or checkerboard. */
  colors: string[];
}

export interface SuiteScreen {
  name: string;
  bg: Background;
  /** Color the targets are drawn in; inks, when given, colors each target on its own. */
  ink: string;
  inks?: string[];
  targets: SuiteTarget[];
  /** Suite B: exposure in ms ('auto' for automatic) applied before the targets appear. */
  exposureMs?: number | 'auto';
}

export interface Suite {
  id: string;
  title: string;
  description: string;
  screens: SuiteScreen[];
  /** Needs manual exposure on the camera. */
  needsExposure?: boolean;
  /** Seconds per screen, in place of the page's setting. */
  seconds?: number;
  /** The countdown's instruction, in place of hitting each target once. */
  hint?: string;
  /** Shows a cyan mark where each strike lands, as the game's zeroing screen does. */
  marks?: boolean;
}

const t = (kind: TargetKind, x: number, y: number, r: number): SuiteTarget => ({ kind, x, y, r });
const GRAY: Background = { kind: 'solid', colors: ['#808080'] };
const GAME: Background = { kind: 'game', colors: [] };

export const SUITE_A: Suite = {
  id: 'A',
  title: 'Suite A: screen content',
  description: '10 screens: gray, black, white, small dots, dark red, corners, busy pattern, moving game scene, half white and half black, night scene.',
  screens: [
    { name: 'Mid gray, bullseyes', bg: GRAY, ink: '#1c1c1c', targets: [t('bullseye', 0.25, 0.35, 0.07), t('bullseye', 0.75, 0.35, 0.07), t('bullseye', 0.5, 0.72, 0.07)] },
    { name: 'Black, small dots', bg: { kind: 'solid', colors: ['#000000'] }, ink: '#9a9a9a', targets: [t('dot', 0.2, 0.25, 0.018), t('dot', 0.8, 0.3, 0.018), t('dot', 0.45, 0.75, 0.018)] },
    { name: 'White, bullseyes', bg: { kind: 'solid', colors: ['#ffffff'] }, ink: '#000000', targets: [t('bullseye', 0.5, 0.3, 0.07), t('bullseye', 0.3, 0.68, 0.07), t('bullseye', 0.72, 0.68, 0.07)] },
    { name: 'Light gray, small dots', bg: { kind: 'solid', colors: ['#c8c8c8'] }, ink: '#303030', targets: [t('dot', 0.15, 0.5, 0.015), t('dot', 0.55, 0.2, 0.015), t('dot', 0.85, 0.8, 0.015)] },
    { name: 'Dark red, rings', bg: { kind: 'solid', colors: ['#5c1414'] }, ink: '#e8d8d8', targets: [t('ring', 0.25, 0.7, 0.06), t('ring', 0.5, 0.3, 0.06), t('ring', 0.8, 0.62, 0.06)] },
    { name: 'Dark gray, near the edges', bg: { kind: 'solid', colors: ['#4a4a4a'] }, ink: '#d0d0d0', targets: [t('square', 0.07, 0.1, 0.045), t('square', 0.93, 0.5, 0.045), t('square', 0.08, 0.9, 0.045)] },
    { name: 'Busy checkerboard, silhouettes', bg: { kind: 'checker', colors: ['#2e2e2e', '#9a9a9a'] }, ink: '#141414', targets: [t('silhouette', 0.2, 0.5, 0.11), t('silhouette', 0.5, 0.45, 0.11), t('silhouette', 0.8, 0.55, 0.11)] },
    { name: 'Moving game scene, bullseyes', bg: GAME, ink: '#f2f2f2', targets: [t('bullseye', 0.3, 0.3, 0.07), t('bullseye', 0.7, 0.45, 0.07), t('bullseye', 0.45, 0.76, 0.07)] },
    { name: 'Half white, half black', bg: { kind: 'split', colors: ['#ffffff', '#000000'] }, ink: '#7a7a7a', inks: ['#000000', '#ffffff', '#7a7a7a'], targets: [t('bullseye', 0.25, 0.5, 0.07), t('bullseye', 0.75, 0.5, 0.07), t('dot', 0.5, 0.82, 0.02)] },
    { name: 'Night scene, silhouettes', bg: { kind: 'solid', colors: ['#0e1a33'] }, ink: '#56688c', targets: [t('silhouette', 0.2, 0.6, 0.11), t('silhouette', 0.5, 0.42, 0.11), t('silhouette', 0.8, 0.65, 0.11)] },
  ],
};

const B_GRAY = [t('bullseye', 0.25, 0.4, 0.07), t('bullseye', 0.75, 0.4, 0.07), t('bullseye', 0.5, 0.75, 0.07)];
const B_GAME = [t('bullseye', 0.3, 0.3, 0.07), t('bullseye', 0.7, 0.5, 0.07), t('bullseye', 0.4, 0.75, 0.07)];
const EXPOSURES: (number | 'auto')[] = ['auto', 8, 4, 2, 1];

export const SUITE_B: Suite = {
  id: 'B',
  title: 'Suite B: camera exposure',
  description: '10 screens: mid gray and the moving game scene at automatic exposure, then 8, 4, 2 and 1 ms. Exposure goes back to automatic at the end.',
  needsExposure: true,
  screens: EXPOSURES.flatMap((e) => {
    const label = e === 'auto' ? 'auto exposure' : `exposure ${e} ms`;
    return [
      { name: `Mid gray, ${label}`, bg: GRAY, ink: '#1c1c1c', targets: B_GRAY, exposureMs: e },
      { name: `Moving game scene, ${label}`, bg: GAME, ink: '#f2f2f2', targets: B_GAME },
    ];
  }),
};

export const SUITE_C: Suite = {
  id: 'C',
  title: 'Suite C: zero target',
  description: `${ZERO_SHOTS} screens of the game's zero target, 6 s each: one careful shot at the center dot per screen. A cyan mark shows where each shot landed, as in the game.`,
  seconds: 6,
  hint: 'Aim at the black center dot and fire one careful shot per screen.',
  marks: true,
  screens: Array.from({ length: ZERO_SHOTS }, (_, i) => ({
    name: `Zero target, shot ${i + 1}`,
    bg: { kind: 'solid' as const, colors: [ZERO_FIELD] },
    ink: '#8c96a3',
    targets: [t('zero', 0.5, 0.5, ZERO_DOT / 100)],
  })),
};

export const SUITES = [SUITE_A, SUITE_B, SUITE_C];

/** Small seeded random generator, so the moving scene plays the same way in every recording. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The game-like scene: scrolling scenery, red and orange figures, muzzle flashes, explosions, a big
 * flash every few seconds and a red HUD bar. It is bait for false positives. Returns a draw function
 * that takes the time in seconds.
 */
export function makeGame(random: () => number = Math.random): (x: CanvasRenderingContext2D, w: number, h: number, t: number) => void {
  const R = random;
  let last = 0, nextBoom = 0.5, nextBig = 4;
  const booms: { x: number; y: number; a: number }[] = [], muz: { x: number; y: number; l: number }[] = [];
  const foes = Array.from({ length: 10 }, () => ({ x: R(), y: 0.25 + 0.5 * R(), v: (R() - 0.5) * 0.15, s: 0.05 + 0.08 * R(), c: R() < 0.6 ? '#c8262b' : '#e8641c' }));
  return (x, w, h, t) => {
    const dt = last ? Math.min(0.05, Math.max(0, t - last)) : 0;
    last = t;
    const m = Math.min(w, h);
    x.fillStyle = '#1a1410';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#2b2018';
    for (let k = 0; k < 12; k++) {
      const X = ((((k * w) / 6 - t * 120) % (w * 2)) + w * 2) % (w * 2) - w / 6;
      x.fillRect(X, h * 0.68, w / 10, h * 0.32);
    }
    for (const o of foes) {
      o.x += o.v * dt;
      if (o.x < -0.1 || o.x > 1.1) o.v = -o.v;
      const r = o.s * m;
      x.fillStyle = o.c;
      x.beginPath();
      x.arc(o.x * w, o.y * h, r * 0.45, 0, 7);
      x.fill();
      x.fillRect(o.x * w - r * 0.4, o.y * h + r * 0.4, r * 0.8, r * 1.1);
    }
    if (R() < dt * 3) {
      const o = foes[(R() * foes.length) | 0]!;
      muz.push({ x: o.x * w + o.s * m * 0.6, y: o.y * h + o.s * m * 0.7, l: 0.07 });
    }
    x.fillStyle = '#fff7d8';
    for (let i = muz.length - 1; i >= 0; i--) {
      const q = muz[i]!;
      x.beginPath();
      x.arc(q.x, q.y, m * 0.012, 0, 7);
      x.fill();
      q.l -= dt;
      if (q.l <= 0) muz.splice(i, 1);
    }
    if (t > nextBoom) {
      booms.push({ x: R() * w, y: (0.2 + 0.6 * R()) * h, a: 0 });
      nextBoom = t + 0.8 + R() * 1.4;
    }
    for (let i = booms.length - 1; i >= 0; i--) {
      const b = booms[i]!;
      b.a += dt;
      const k = b.a / 0.5, r = m * (0.05 + 0.2 * k);
      if (k >= 1) {
        booms.splice(i, 1);
        continue;
      }
      const g = x.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
      g.addColorStop(0, `rgba(255,255,240,${1 - k})`);
      g.addColorStop(0.4, `rgba(255,200,60,${(1 - k) * 0.9})`);
      g.addColorStop(1, 'rgba(220,60,20,0)');
      x.fillStyle = g;
      x.fillRect(b.x - r, b.y - r, 2 * r, 2 * r);
    }
    if (t > nextBig) {
      x.fillStyle = 'rgba(255,246,208,.85)';
      x.fillRect(w * 0.2, h * 0.2, w * 0.5, h * 0.6);
      if (t > nextBig + 0.1) nextBig = t + 6 + R() * 4;
    }
    x.fillStyle = '#b01e23';
    x.fillRect(0, h * 0.93, w * 0.35, h * 0.07);
    x.fillStyle = '#f0f0f0';
    for (let i = 0; i < 10; i++) x.fillRect(w * 0.62 + i * w * 0.03, h * 0.95, w * 0.015, h * 0.03);
    x.fillStyle = '#e23b3b';
    x.font = `bold ${Math.round(m * 0.05)}px system-ui`;
    x.fillText('12450', w * 0.04, h * 0.08);
  };
}

export function drawBackground(x: CanvasRenderingContext2D, w: number, h: number, bg: Background): void {
  if (bg.kind === 'solid') {
    x.fillStyle = bg.colors[0]!;
    x.fillRect(0, 0, w, h);
  } else if (bg.kind === 'split') {
    x.fillStyle = bg.colors[0]!;
    x.fillRect(0, 0, w / 2, h);
    x.fillStyle = bg.colors[1]!;
    x.fillRect(w / 2, 0, w - w / 2, h);
  } else if (bg.kind === 'checker') {
    const n = 8, cw = w / n, ch = h / Math.round(n * (h / w));
    for (let j = 0; j * ch < h; j++)
      for (let i = 0; i < n; i++) {
        x.fillStyle = bg.colors[(i + j) % 2]!;
        x.fillRect(i * cw, j * ch, Math.ceil(cw), Math.ceil(ch));
      }
  }
}

/** Target shapes, sized from the picture height. */
export function drawTarget(x: CanvasRenderingContext2D, w: number, h: number, g: SuiteTarget, ink: string, under: string): void {
  const cx = g.x * w, cy = g.y * h, r = g.r * h;
  x.fillStyle = ink;
  x.strokeStyle = ink;
  if (g.kind === 'zero') {
    drawZeroRings(x, cx, cy, h / 100);
  } else if (g.kind === 'dot') {
    x.beginPath();
    x.arc(cx, cy, r, 0, 7);
    x.fill();
  } else if (g.kind === 'bullseye') {
    for (let i = 4; i >= 1; i--) {
      x.fillStyle = i % 2 ? ink : under;
      x.beginPath();
      x.arc(cx, cy, (r * i) / 4, 0, 7);
      x.fill();
    }
  } else if (g.kind === 'ring') {
    x.lineWidth = Math.max(2, r * 0.18);
    x.beginPath();
    x.arc(cx, cy, r, 0, 7);
    x.stroke();
    x.beginPath();
    x.arc(cx, cy, r * 0.12, 0, 7);
    x.fill();
  } else if (g.kind === 'square') {
    x.lineWidth = Math.max(2, r * 0.18);
    x.strokeRect(cx - r, cy - r, 2 * r, 2 * r);
    x.fillRect(cx - r * 0.12, cy - r * 0.12, r * 0.24, r * 0.24);
  } else {
    // Head-and-shoulders silhouette, centered on the chest.
    x.beginPath();
    x.arc(cx, cy - r * 0.62, r * 0.3, 0, 7);
    x.fill();
    x.beginPath();
    x.moveTo(cx - r * 0.55, cy + r);
    x.lineTo(cx - r * 0.5, cy - r * 0.15);
    x.quadraticCurveTo(cx, cy - r * 0.38, cx + r * 0.5, cy - r * 0.15);
    x.lineTo(cx + r * 0.55, cy + r);
    x.closePath();
    x.fill();
  }
}

/** A color for the gaps in bullseyes: the background behind the target, or mid gray over a pattern. */
export function underColor(bg: Background, x = 0.5): string {
  if (bg.kind === 'solid') return bg.colors[0]!;
  if (bg.kind === 'split') return x < 0.5 ? bg.colors[0]! : bg.colors[1]!;
  return bg.kind === 'game' ? '#1a1410' : '#808080';
}

export function drawScreen(x: CanvasRenderingContext2D, w: number, h: number, sc: SuiteScreen): void {
  sc.targets.forEach((g, i) => drawTarget(x, w, h, g, sc.inks?.[i] ?? sc.ink, underColor(sc.bg, g.x)));
}
