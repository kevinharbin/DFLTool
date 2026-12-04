/**
 * The status bar HUD (manifest hud: status_bar): a panelled bar under the picture with ammo, health, arms,
 * a face, armor and grenades, in a blocky pixel font. The ammo panel is the reload button and the grenade
 * panel the grenade button: a strike on them reloads or arms (Game.press), so nothing in the picture is a
 * button. No red anywhere: the laser detector looks for it.
 */
import type { Game } from '@dfl/engine';

type Hud = ReturnType<Game['hud']>;
interface Rect { x: number; y: number; w: number; h: number }

/** The bar's height as a share of the picture height. */
export const BAR = 0.16;

/**
 * The panels, left to right, in shares of the picture width. Grenades on the left and ammo on the right,
 * where the overlay HUD has its grenade button and reload spot.
 */
export const PANELS = {
  grenade: [0, 0.19],
  health: [0.19, 0.36],
  arms: [0.36, 0.56],
  face: [0.56, 0.68],
  armor: [0.68, 0.85],
  ammo: [0.85, 1],
} as const;

/** The play area: the picture with the bar under it, fitted to the window. */
export function barPicture(W: number, H: number): Rect {
  const w = Math.min(W, (H / (1 + BAR)) * (16 / 9)), h = (w * 9) / 16;
  return { x: (W - w) / 2, y: (H - h * (1 + BAR)) / 2, w, h };
}

/** What a strike at picture shares x, y does on the bar: a button, 'bar' (a panel that is not one), or null (not on the bar). */
export function barButton(x: number, y: number, hud: Hud): 'reload' | 'grenade' | 'bar' | null {
  if (x < 0 || x > 1 || y <= 1 || y > 1 + BAR) return null;
  const on = (p: readonly [number, number]) => x >= p[0] && x <= p[1];
  if (on(PANELS.ammo)) return hud.shotsOnly ? 'bar' : 'reload';
  if (on(PANELS.grenade)) return hud.grenadeMax ? 'grenade' : 'bar';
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

const C = {
  bar: '#2a2c30',
  seam: '#191a1d',
  well: '#16171a',
  lit: '#5a5d64',
  shade: '#0e0f11',
  rivet: '#8a8e96',
  label: '#b9bcc4',
  dim: '#5d6068',
  digitTop: '#ffd060',
  digitLow: '#e39a1e',
  digitShadow: '#2a1a00',
  cyan: '#6fe6ff',
};

/** Draws the bar under picture P. hurt is the hurt flash (0 to 1). */
export function drawStatusBar(ctx: CanvasRenderingContext2D, h: Hud, armorMax: number, P: Rect, clock: number, dpr: number, hurt: number) {
  // One art pixel: a 32nd of the bar height, whole device pixels so the blocks stay sharp.
  const barH = P.h * BAR;
  const u = Math.max(1, Math.floor((barH * dpr) / 32)) / dpr;
  const snap = (v: number) => Math.round(v * dpr) / dpr;
  const top = snap(P.y + P.h), left = snap(P.x), right = snap(P.x + P.w), bottom = snap(P.y + P.h + barH);
  const rows = Math.floor((bottom - top) / u);
  const fill = (x: number, y: number, w: number, hh: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, hh);
  };

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  fill(left, top, right - left, bottom - top, C.bar);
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
  const digits = (str: string, x: number, y: number, s: number, on = true) =>
    text(str, x, y, s, on ? (r) => (r < 2 ? C.digitTop : C.digitLow) : () => C.dim, 'center', on);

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

  // Ammo: rounds in the magazine. Also the reload button.
  {
    const r = panel(...PANELS.ammo);
    const pulse = !h.shotsOnly && (h.low || h.ammo === 0) && Math.floor(clock * 4) % 2 === 0;
    digits(String(h.ammo), mid(r), bigY(r), 3, !h.holdFire);
    if (h.reloading) {
      fill(r.x + 2 * u, r.y + r.h - 9 * u, (r.w - 4 * u) * h.reloadProgress, 2 * u, C.digitLow);
      label(r, 'RELOADING');
    } else label(r, h.shotsOnly ? 'SHOTS' : pulse ? 'RELOAD' : 'AMMO', pulse ? C.digitTop : C.label);
  }

  // Health, as a percentage; dashes when nothing in the level can hurt.
  {
    const r = panel(...PANELS.health);
    digits(h.showHealth ? `${Math.max(0, Math.round((100 * h.health) / h.healthMax))}%` : '--', mid(r), bigY(r), 3, h.showHealth);
    label(r, 'HEALTH');
  }

  // Arms: the weapon in hand and what is left of it, and the magazine as rounds.
  {
    const r = panel(...PANELS.arms);
    const name = h.weapon ? h.weapon.name : 'Sidearm';
    const fits = Math.max(4, Math.floor(r.w / (8 * u)));
    text(name.slice(0, fits), mid(r), r.y + 2 * u, 2, h.holdFire ? C.dim : h.weapon ? C.cyan : C.label, 'center');
    if (h.weapon) {
      fill(r.x + 3 * u, r.y + 14 * u, r.w - 6 * u, 2 * u, C.shade);
      fill(r.x + 3 * u, r.y + 14 * u, (r.w - 6 * u) * h.weapon.left, 2 * u, C.cyan);
    } else {
      // The magazine, one block a round.
      const n = Math.max(1, h.magazine), gap = u, bw = Math.max(u, snap((r.w - 6 * u - (n - 1) * gap) / n));
      for (let i = 0; i < n; i++) fill(r.x + 3 * u + i * (bw + gap), r.y + 14 * u, bw, 2 * u, i < h.ammo ? (h.holdFire ? C.dim : C.digitLow) : C.shade);
    }
    label(r, 'ARMS');
  }

  // Face: a helmet whose visor dims and cracks as health drops. A stand-in until the pack has a face sheet.
  {
    const r = panel(...PANELS.face);
    const share = h.showHealth ? h.health / h.healthMax : 1;
    const cx = snap(mid(r)), s = u;
    const hw = 9, hy = r.y + 2 * u;
    // Helmet shell.
    for (let row = 0; row < 18; row++) {
      const half = row < 4 ? hw - 4 + row : row > 15 ? hw - (row - 15) : hw;
      fill(cx - half * s, hy + row * s, half * 2 * s, s, row < 2 ? '#6b7078' : '#4a4e55');
    }
    // Visor.
    const vis = hurt > 0.3 ? '#e8f8ff' : share > 0.6 ? C.cyan : share > 0.3 ? C.digitTop : '#7d8590';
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
  }

  // Armor, as a percentage of what can be worn.
  {
    const r = panel(...PANELS.armor);
    digits(`${Math.round((100 * h.armor) / Math.max(1, armorMax))}%`, mid(r), bigY(r), 3, h.armor > 0);
    label(r, 'ARMOR');
  }

  // Grenades: the count; also the grenade button (shoot it to arm, shoot again to put it away).
  {
    const r = panel(...PANELS.grenade);
    if (h.grenadeMax) {
      const on = h.grenadeArmed, blink = on && Math.floor(clock * 6) % 2 === 0;
      if (on) {
        const c = blink ? C.digitTop : C.digitLow;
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
      label(r, on ? 'ARMED' : 'GRENADE', on ? C.digitTop : C.label);
    } else label(r, '');
  }

  ctx.restore();
}
