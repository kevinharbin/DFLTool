/**
 * The status bar HUD (manifest hud: status_bar): a panelled bar under the picture in a blocky pixel font. A
 * pack chooses its panels (manifest status_bar.panels), colours and face sheet; without them it has grenade,
 * health, arms, face, armor and ammo. The ammo panel is the reload button and the grenade panel the grenade
 * button: a strike on them reloads or arms (Game.press), so nothing in the picture is a button. No red by
 * default: the laser detector looks for it, and the pack check warns about strong red or green colours.
 */
import type { Game } from '@dfl/engine';
import type { Manifest } from '@dfl/schema';

type Hud = ReturnType<Game['hud']>;
interface Rect { x: number; y: number; w: number; h: number }
export type BarConfig = NonNullable<Manifest['status_bar']>;
export type PanelType = NonNullable<BarConfig['panels']>[number]['type'];
/** A panel placed on the bar: from a to b across, in shares of the picture width. */
export interface Panel { type: PanelType; label: string; a: number; b: number }

/** The bar's height as a share of the picture height. */
export const BAR = 0.09;

/** Each panel type's word under it, unless the pack gives one. */
export const LABELS: Record<PanelType, string> = { ammo: 'AMMO', grenade: 'GRENADE', health: 'HEALTH', armor: 'ARMOR', arms: 'ARMS', face: '', score: 'SCORE', timer: 'TIME' };

/**
 * The panels when the pack gives none, left to right: grenades on the left and ammo on the right, where the
 * overlay HUD has its grenade button and reload spot.
 */
export const DEFAULT_PANELS: { type: PanelType; width: number }[] = [
  { type: 'grenade', width: 1.9 },
  { type: 'health', width: 1.7 },
  { type: 'arms', width: 2 },
  { type: 'face', width: 1.2 },
  { type: 'armor', width: 1.7 },
  { type: 'ammo', width: 1.5 },
];

/** The panels across the bar, scaled to fill it. */
export function barLayout(cfg?: BarConfig): Panel[] {
  const list: { type: PanelType; width?: number; label?: string }[] = cfg?.panels ?? DEFAULT_PANELS;
  const total = list.reduce((n, p) => n + (p.width ?? 1), 0) || 1;
  let at = 0;
  return list.map((p, i) => {
    const a = at;
    at = i === list.length - 1 ? 1 : at + (p.width ?? 1) / total;
    return { type: p.type, label: (p.label ?? LABELS[p.type]).toUpperCase(), a, b: at };
  });
}

/** The middle of a panel, in picture shares; null when the bar has none of that type. */
export function panelPoint(layout: Panel[], type: PanelType): [number, number] | null {
  const p = layout.find((q) => q.type === type);
  return p ? [(p.a + p.b) / 2, 1 + BAR / 2] : null;
}

/** The play area: the picture with the bar under it, fitted to the window. */
export function barPicture(W: number, H: number): Rect {
  const w = Math.min(W, (H / (1 + BAR)) * (16 / 9)), h = (w * 9) / 16;
  return { x: (W - w) / 2, y: (H - h * (1 + BAR)) / 2, w, h };
}

/** What a strike at picture shares x, y does on the bar: a button, 'bar' (a panel that is not one), or null (not on the bar). */
export function barButton(x: number, y: number, hud: Hud, layout: Panel[] = barLayout()): 'reload' | 'grenade' | 'bar' | null {
  if (x < 0 || x > 1 || y <= 1 || y > 1 + BAR) return null;
  const p = layout.find((q) => x >= q.a && x <= q.b);
  if (p?.type === 'ammo') return hud.shotsOnly ? 'bar' : 'reload';
  if (p?.type === 'grenade') return hud.grenadeMax ? 'grenade' : 'bar';
  return 'bar';
}

// A 3 by 5 font: each glyph is five rows of three bits, top row first.
const GLYPHS: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111',
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', '%': '100001010100001', '/': '001001010100100', '-': '000000111000000', '+': '000010111010000',
  '.': '000000000000010', ':': '000010000010000', ' ': '000000000000000',
};

/** The bar's colours; a pack's status_bar.colors replace the ones it names. */
export const BAR_COLORS = {
  digits: '#ffd060',
  digits_low: '#e39a1e',
  label: '#b9bcc4',
  plate: '#2a2c30',
  well: '#16171a',
  accent: '#6fe6ff',
};
const FIXED = { seam: '#191a1d', lit: '#5a5d64', shade: '#0e0f11', rivet: '#8a8e96', dim: '#5d6068', digitShadow: '#2a1a00' };

/**
 * What the face shows, in order of choice: the first animation the face sheet has. dead when down, pain just
 * after a hit, grin just after a pickup, else healthy, hurt or low by health.
 */
export function faceWants(h: Hud, o: { hurt: number; grin: boolean; down: boolean }): string[] {
  const share = h.showHealth ? h.health / h.healthMax : 1;
  const band = share > 0.6 ? ['healthy'] : share > 0.3 ? ['hurt', 'healthy'] : ['low', 'hurt', 'healthy'];
  if (o.down) return ['dead', 'low', 'hurt', 'healthy'];
  if (o.hurt > 0.3) return ['pain', ...band];
  if (o.grin) return ['grin', ...band];
  return band;
}

/** What the bar needs besides the game's HUD numbers. */
export interface BarState {
  armorMax: number;
  clock: number;
  dpr: number;
  /** The hurt flash, 0 to 1. */
  hurt: number;
  /** Just picked something up. */
  grin: boolean;
  /** The player is down. */
  down: boolean;
  layout: Panel[];
  colors?: BarConfig['colors'];
  /** Draws the pack's face sheet in r: the first of want it has. False when there is none (the helmet is drawn). */
  face?: (want: string[], r: Rect) => boolean;
}

/** Draws the bar under picture P. */
export function drawStatusBar(ctx: CanvasRenderingContext2D, h: Hud, P: Rect, st: BarState) {
  const { armorMax, clock, dpr, hurt } = st;
  const C = { ...FIXED, ...BAR_COLORS, ...st.colors };
  // One art pixel: a 32nd of the bar height. Whole device pixels when that is 3 or more, so the blocks stay
  // sharp; below that, rounding down would leave the art in half the bar (a phone's 56-pixel bar at 1 pixel
  // an art pixel), so it is the exact share and the blocks differ by a device pixel at most.
  const barH = P.h * BAR;
  const exact = (barH * dpr) / 32;
  const u = (exact >= 3 ? Math.floor(exact) : Math.max(1, exact)) / dpr;
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  const top = snap(P.y + P.h), left = snap(P.x), right = snap(P.x + P.w), bottom = snap(P.y + P.h + barH);
  const rows = Math.floor((bottom - top) / u);
  const fill = (x: number, y: number, w: number, hh: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, hh);
  };

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  fill(left, top, right - left, bottom - top, C.plate);
  // Brushed plate: faint lines every other art pixel.
  for (let r = 1; r < rows; r += 2) fill(left, top + r * u, right - left, u, 'rgba(255,255,255,0.025)');
  fill(left, top, right - left, u, C.lit);

  /** Draws text in the pixel font; s is the scale in art pixels; align is where x is. */
  const text = (str: string, x: number, y: number, s: number, color: string | ((row: number) => string), align: 'left' | 'center' | 'right' = 'left', shadow = false) => {
    const chars = [...str.toUpperCase()];
    const w = (chars.length * 4 - 1) * s * u;
    let cx = snap(align === 'left' ? x : align === 'center' ? x - w / 2 : x - w);
    const cy = snap(y);
    for (const ch of chars) {
      const g = GLYPHS[ch] ?? GLYPHS[' ']!;
      for (let r = 0; r < 5; r++)
        for (let c = 0; c < 3; c++) {
          if (g[r * 3 + c] !== '1') continue;
          if (shadow) fill(cx + (c * s + 1) * u, cy + (r * s + 1) * u, s * u, s * u, C.digitShadow);
          fill(cx + c * s * u, cy + r * s * u, s * u, s * u, typeof color === 'string' ? color : color(r));
        }
      cx += 4 * s * u;
    }
    return w;
  };
  /** Big digits, scale s or smaller to fit width w. */
  const digits = (str: string, x: number, y: number, s: number, on = true, w = Infinity) => {
    const fit = Math.max(1, Math.min(s, Math.floor(w / u / (str.length * 4 - 1))));
    return text(str, x, y + ((s - fit) * 5 * u) / 2, fit, on ? (r) => (r < 2 ? C.digits : C.digits_low) : () => C.dim, 'center', on);
  };

  /** A recessed panel; returns its inside. */
  const panel = (a: number, b: number): Rect => {
    const x0 = snap(P.x + a * P.w) + 2 * u, x1 = snap(P.x + b * P.w) - 2 * u;
    const y0 = top + 3 * u, y1 = bottom - 2 * u;
    fill(x0, y0, x1 - x0, y1 - y0, C.well);
    fill(x0, y0, x1 - x0, u, C.shade);
    fill(x0, y0, u, y1 - y0, C.shade);
    fill(x0, y1 - u, x1 - x0, u, C.lit);
    fill(x1 - u, y0, u, y1 - y0, C.lit);
    // Seams and rivets between panels.
    fill(snap(P.x + b * P.w) - u, top + u, u, bottom - top - u, C.seam);
    for (const ry of [top + 2 * u, bottom - 2 * u]) for (const rx of [x0 - 2 * u, x1 + u]) fill(rx, ry - u, u, u, C.rivet);
    return { x: x0 + u, y: y0 + u, w: x1 - x0 - 2 * u, h: y1 - y0 - 2 * u };
  };
  const label = (r: Rect, s: string, color = C.label) => text(s, r.x + r.w / 2, r.y + r.h - 6 * u, 1, color, 'center');
  const mid = (r: Rect) => r.x + r.w / 2;
  const bigY = (r: Rect) => r.y + u;

  for (const pn of st.layout) {
    const r = panel(pn.a, pn.b);
    // Nothing spills out of a narrow panel.
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x - u, r.y - u, r.w + 2 * u, r.h + 2 * u);
    ctx.clip();
    switch (pn.type) {
      // Ammo: rounds in the magazine. Also the reload button.
      case 'ammo': {
        const pulse = !h.shotsOnly && (h.low || h.ammo === 0) && Math.floor(clock * 4) % 2 === 0;
        digits(String(h.ammo), mid(r), bigY(r), 3, !h.holdFire);
        if (h.reloading) {
          fill(r.x + 2 * u, r.y + r.h - 9 * u, (r.w - 4 * u) * h.reloadProgress, 2 * u, C.digits_low);
          label(r, 'RELOADING');
        } else label(r, h.shotsOnly ? 'SHOTS' : pulse ? 'RELOAD' : pn.label, pulse ? C.digits : C.label);
        break;
      }
      // Health, as a percentage; dashes when nothing in the level can hurt.
      case 'health': {
        digits(h.showHealth ? `${Math.max(0, Math.round((100 * h.health) / h.healthMax))}%` : '--', mid(r), bigY(r), 3, h.showHealth);
        label(r, pn.label);
        break;
      }
      // Arms: the weapon in hand and what is left of it, and the magazine as rounds.
      case 'arms': {
        const name = h.weapon ? h.weapon.name : 'Sidearm';
        const fits = Math.max(4, Math.floor(r.w / (8 * u)));
        text(name.slice(0, fits), mid(r), r.y + 2 * u, 2, h.holdFire ? C.dim : h.weapon ? C.accent : C.label, 'center');
        if (h.weapon) {
          fill(r.x + 3 * u, r.y + 14 * u, r.w - 6 * u, 2 * u, C.shade);
          fill(r.x + 3 * u, r.y + 14 * u, (r.w - 6 * u) * h.weapon.left, 2 * u, C.accent);
        } else {
          // The magazine, one block a round.
          const n = Math.max(1, h.magazine), gap = u, bw = Math.max(u, snap((r.w - 6 * u - (n - 1) * gap) / n));
          for (let i = 0; i < n; i++) fill(r.x + 3 * u + i * (bw + gap), r.y + 14 * u, bw, 2 * u, i < h.ammo ? (h.holdFire ? C.dim : C.digits_low) : C.shade);
        }
        label(r, pn.label);
        break;
      }
      // Face: a helmet whose visor dims and cracks as health drops. A stand-in until the pack has a face sheet.
      case 'face': {
        if (pn.label) label(r, pn.label);
        // The pack's face sheet, over the label's room when it has one.
        if (st.face?.(faceWants(h, st), pn.label ? { ...r, h: r.h - 7 * u } : r)) break;
        const share = h.showHealth ? h.health / h.healthMax : 1;
        const cx = snap(mid(r)), s = u;
        const hw = 9, hy = r.y + 2 * u;
        // Helmet shell.
        for (let row = 0; row < 18; row++) {
          const half = row < 4 ? hw - 4 + row : row > 15 ? hw - (row - 15) : hw;
          fill(cx - half * s, hy + row * s, half * 2 * s, s, row < 2 ? '#6b7078' : '#4a4e55');
        }
        // Visor.
        const vis = st.down ? FIXED.dim : hurt > 0.3 ? '#e8f8ff' : share > 0.6 ? C.accent : share > 0.3 ? C.digits : '#7d8590';
        fill(cx - 7 * s, hy + 6 * s, 14 * s, 5 * s, vis);
        // A glint that drifts across.
        const gx = Math.floor((clock * 3) % 16) - 2;
        if (gx >= 0 && gx < 13) fill(cx + (gx - 7) * s, hy + 6 * s, 2 * s, s, '#ffffff');
        // Cracks as health goes.
        if (share <= 0.6) fill(cx - 3 * s, hy + 7 * s, s, 3 * s, C.shade);
        if (share <= 0.3) {
          fill(cx + 2 * s, hy + 6 * s, s, 2 * s, C.shade);
          fill(cx + 3 * s, hy + 8 * s, s, 2 * s, C.shade);
        }
        // Chin plate.
        fill(cx - 4 * s, hy + 13 * s, 8 * s, 2 * s, '#3a3d43');
        break;
      }
      // Armor, as a percentage of what can be worn.
      case 'armor': {
        digits(`${Math.round((100 * h.armor) / Math.max(1, armorMax))}%`, mid(r), bigY(r), 3, h.armor > 0);
        label(r, pn.label);
        break;
      }
      // Grenades: the count; also the grenade button (shoot it to arm, shoot again to put it away).
      case 'grenade': {
        if (h.grenadeMax) {
          // Steady, not blinking: a blink where the laser just hit read as new strikes on the button (2026-12-29).
          const on = h.grenadeArmed;
          if (on) {
            const c = C.digits;
            fill(r.x, r.y, r.w, u, c);
            fill(r.x, r.y + r.h - u, r.w, u, c);
            fill(r.x, r.y, u, r.h, c);
            fill(r.x + r.w - u, r.y, u, r.h, c);
          }
          // A little grenade, then the count.
          const gx = snap(r.x + r.w * 0.28), gy = r.y + 4 * u, have = h.grenades > 0 || on;
          const body = have ? '#7c8a52' : C.dim;
          for (let row = 0; row < 11; row++) {
            const half = row < 2 || row > 8 ? 2 : 3;
            fill(gx - half * u, gy + (row + 3) * u, half * 2 * u, u, body);
          }
          fill(gx - u, gy, 2 * u, 3 * u, have ? '#b0b4ba' : C.dim);
          fill(gx + u, gy + u, 3 * u, u, have ? '#b0b4ba' : C.dim);
          digits(String(h.grenades), snap(r.x + r.w * 0.66), bigY(r), 3, have);
          label(r, on ? 'ARMED' : pn.label, on ? C.digits : C.label);
        } else label(r, pn.label);
        break;
      }
      // Score.
      case 'score':
        digits(String(h.score), mid(r), bigY(r), 3, true, r.w - 2 * u);
        label(r, pn.label);
        break;
      // Time: the match stage clock, or the scene timer when shown.
      case 'timer': {
        const t = h.stageTime ?? h.timeLeft;
        digits(t === null ? '--' : h.stageTime !== null ? t.toFixed(1) : String(Math.ceil(t)), mid(r), bigY(r), 3, t !== null, r.w - 2 * u);
        label(r, pn.label);
        break;
      }
    }
    ctx.restore();
  }

  ctx.restore();
}
