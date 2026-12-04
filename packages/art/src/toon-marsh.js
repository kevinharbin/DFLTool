// Marsh Flight's cartoon places: the same marsh, cornfield and lake, painted in flat bright colors with
// dark outlines, puffy clouds, round hills and chunky reeds. Each has a far layer and a near layer along
// the bottom that the birds burst up from behind. No strong red or green: the laser detector looks for
// them, so the greens lean to olive and teal, the barn is blue and the dusk is violet, pink and amber.
import { rng } from './kit.js';

const W = 1280, H = 720;
const INK = '#1c1e2c';

function canvas() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  return [c, c.getContext('2d')];
}

function sky(x, stops, h) {
  const g = x.createLinearGradient(0, 0, 0, h);
  stops.forEach(([t, c]) => g.addColorStop(t, c));
  x.fillStyle = g;
  x.fillRect(0, 0, W, h);
}

/** Fill the current path, then outline it. */
function ink(x, fill, width = 3) {
  x.fillStyle = fill;
  x.fill();
  x.lineWidth = width;
  x.lineJoin = 'round';
  x.strokeStyle = INK;
  x.stroke();
}

/** A puffy cloud: a row of bumps on a flat bottom, outlined round the whole shape. */
function cloud(x, r, cx, cy, s, fill = '#ffffff') {
  const n = 3 + Math.floor(r() * 3);
  const bumps = Array.from({ length: n }, (_, i) => ({ dx: (i - (n - 1) / 2) * 34 * s, r: (22 + r() * 18) * s * (i === 0 || i === n - 1 ? 0.75 : 1) }));
  const left = bumps[0].dx - bumps[0].r * 0.8, right = bumps[n - 1].dx + bumps[n - 1].r * 0.8;
  const shape = () => {
    x.beginPath();
    for (const b of bumps) {
      x.moveTo(cx + b.dx + b.r, cy - b.r * 0.4);
      x.arc(cx + b.dx, cy - b.r * 0.4, b.r, 0, Math.PI * 2);
    }
    x.rect(cx + left, cy - 16 * s, right - left, 16 * s);
  };
  // The outline is a thick dark copy underneath; the fill on top covers its inner half and the overlaps.
  x.save();
  x.beginPath();
  x.rect(0, 0, W, cy);
  x.clip();
  shape();
  x.lineWidth = 6;
  x.strokeStyle = INK;
  x.stroke();
  x.restore();
  x.beginPath();
  x.moveTo(cx + left - 3, cy);
  x.lineTo(cx + right + 3, cy);
  x.lineWidth = 3;
  x.strokeStyle = INK;
  x.stroke();
  shape();
  x.fillStyle = fill;
  x.fill();
}

/** Rolling hills: a smooth band from a wavy top edge down to y1. */
function hills(x, r, y, amp, y1, fill) {
  const n = 3 + Math.floor(r() * 3), ph = r() * 7;
  x.beginPath();
  x.moveTo(-10, y1);
  for (let px = -10; px <= W + 10; px += 10) x.lineTo(px, y - amp * (0.5 + 0.5 * Math.sin((px / W) * n * Math.PI + ph)));
  x.lineTo(W + 10, y1);
  x.closePath();
  ink(x, fill);
}

/** A big round sun with short rays. */
function sun(x, cx, cy, rad, fill) {
  x.save();
  x.strokeStyle = fill;
  x.lineWidth = 6;
  x.lineCap = 'round';
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * rad * 1.25, cy + Math.sin(a) * rad * 1.25);
    x.lineTo(cx + Math.cos(a) * rad * 1.55, cy + Math.sin(a) * rad * 1.55);
    x.stroke();
  }
  x.restore();
  x.beginPath();
  x.arc(cx, cy, rad, 0, Math.PI * 2);
  ink(x, fill);
}

/** Water with short white wave marks. */
function water(x, r, y0, y1, fill, wave) {
  x.fillStyle = fill;
  x.fillRect(0, y0, W, y1 - y0);
  x.strokeStyle = wave;
  x.lineCap = 'round';
  for (let i = 0; i < 40; i++) {
    const py = y0 + 10 + r() * (y1 - y0 - 20), px = r() * W, s = 0.6 + ((py - y0) / (y1 - y0)) * 1.2;
    x.lineWidth = 2 + s;
    x.beginPath();
    x.arc(px, py, 10 * s, 1.15 * Math.PI, 1.85 * Math.PI);
    x.arc(px + 20 * s, py, 10 * s, 1.15 * Math.PI, 1.85 * Math.PI);
    x.stroke();
  }
  x.beginPath();
  x.moveTo(0, y0);
  x.lineTo(W, y0);
  x.lineWidth = 3;
  x.strokeStyle = INK;
  x.stroke();
}

/** One fat, outlined blade of reed or grass, from its base up to its tip; with a cattail head if asked. */
function blade(x, bx, by, h, w, lean, fill, head) {
  const tip = bx + lean * h;
  x.beginPath();
  x.moveTo(bx - w / 2, by);
  x.quadraticCurveTo(bx - w * 0.3 + (tip - bx) * 0.3, by - h * 0.55, tip, by - h);
  x.quadraticCurveTo(bx + w * 0.3 + (tip - bx) * 0.3, by - h * 0.55, bx + w / 2, by);
  x.closePath();
  ink(x, fill, 2.5);
  if (head) {
    const hx = bx + (tip - bx) * 0.8, hy = by - h * 0.8;
    x.beginPath();
    x.ellipse(hx, hy, w * 0.75, w * 2.2, Math.atan2(tip - bx, h), 0, Math.PI * 2);
    ink(x, head, 2.5);
  }
}

/** A clump of blades along a strip, back to front so the nearer ones overlap. */
function clumps(x, r, { n, y0, y1, hMin, hMax, w, colors, head = null, headChance = 0 }) {
  const list = Array.from({ length: n }, () => ({ bx: r() * (W + 40) - 20, by: y0 + r() * (y1 - y0), h: hMin + r() * (hMax - hMin), lean: (r() - 0.5) * 0.35, c: colors[Math.floor(r() * colors.length)], hd: r() < headChance }));
  list.sort((a, b) => a.by - b.by);
  for (const b of list) blade(x, b.bx, b.by, b.h, w * (0.8 + r() * 0.5), b.lean, b.c, b.hd ? head : null);
}

// ---------- Marsh in the morning ----------

export function toonMarsh() {
  const [c, x] = canvas();
  const r = rng(111);
  sky(x, [[0, '#7fc8ff'], [1, '#d8f2ff']], 430);
  sun(x, 1010, 140, 52, '#ffe066');
  for (const [cx, cy, s] of [[180, 120, 1.1], [520, 80, 0.8], [760, 190, 0.9], [1180, 260, 0.7]]) cloud(x, r, cx, cy, s);
  hills(x, r, 330, 50, 430, '#a9cdb8');
  hills(x, r, 370, 34, 430, '#86b89a');
  water(x, r, 400, 560, '#5ab4e6', '#c8ecff');
  // Little reed islands in the water.
  for (const [cx, cy, w] of [[200, 450, 120], [640, 430, 90], [1000, 470, 140]]) {
    x.beginPath();
    x.ellipse(cx, cy, w, 10, 0, 0, Math.PI * 2);
    ink(x, '#8a7a50');
    clumps(x, r, { n: Math.floor(w / 9), y0: cy - 4, y1: cy + 2, hMin: 18, hMax: 40, w: 7, colors: ['#a8b84e', '#94a84a'], head: '#8a5a32', headChance: 0.2 });
  }
  // The near bank.
  hills(x, r, 540, 14, H + 10, '#8a7a50');
  clumps(x, r, { n: 130, y0: 540, y1: H + 10, hMin: 40, hMax: 110, w: 12, colors: ['#a8b84e', '#bcc65a', '#94a84a'], head: '#8a5a32', headChance: 0.06 });
  return c.toDataURL('image/png');
}

export function toonMarshNear() {
  const [c, x] = canvas();
  const r = rng(112);
  clumps(x, r, { n: 120, y0: 650, y1: H + 30, hMin: 150, hMax: 280, w: 22, colors: ['#9cb04a', '#b2c058', '#88a044', '#c4c866'], head: '#8a5a32', headChance: 0.08 });
  return c.toDataURL('image/png');
}

// ---------- Cornfield at midday ----------

export function toonCorn() {
  const [c, x] = canvas();
  const r = rng(121);
  sky(x, [[0, '#62bdff'], [1, '#cdeeff']], 420);
  sun(x, 220, 120, 56, '#ffe066');
  for (const [cx, cy, s] of [[520, 110, 1], [860, 70, 0.8], [1120, 170, 1.1]]) cloud(x, r, cx, cy, s);
  hills(x, r, 330, 40, 430, '#b4d06e');
  hills(x, r, 360, 24, 430, '#9cc064');
  // A blue barn with a white trim, and a silo.
  x.beginPath();
  x.rect(860, 300, 110, 70);
  ink(x, '#5b8fd8');
  x.beginPath();
  x.moveTo(848, 304);
  x.lineTo(915, 258);
  x.lineTo(982, 304);
  x.closePath();
  ink(x, '#3f6fb8');
  x.beginPath();
  x.rect(898, 326, 34, 44);
  ink(x, '#ffffff');
  x.beginPath();
  x.moveTo(898, 326);
  x.lineTo(932, 370);
  x.moveTo(932, 326);
  x.lineTo(898, 370);
  x.lineWidth = 3;
  x.strokeStyle = INK;
  x.stroke();
  x.beginPath();
  x.rect(985, 270, 34, 100);
  ink(x, '#d8dce4');
  x.beginPath();
  x.arc(1002, 270, 17, Math.PI, 0);
  ink(x, '#b8bec8');
  // The field: golden rows with a darker furrow between.
  x.fillStyle = '#f0cc58';
  x.fillRect(0, 370, W, H - 370);
  for (let row = 0; row < 12; row++) {
    const y = 380 + Math.pow(row / 12, 1.6) * 320;
    x.beginPath();
    x.moveTo(0, y);
    for (let px = 0; px <= W; px += 20) x.lineTo(px, y + Math.sin(px / 30 + row) * (1 + row * 0.4));
    x.lineWidth = 2 + row * 0.6;
    x.strokeStyle = '#d4a83c';
    x.stroke();
  }
  x.beginPath();
  x.moveTo(0, 370);
  x.lineTo(W, 370);
  x.lineWidth = 3;
  x.strokeStyle = INK;
  x.stroke();
  return c.toDataURL('image/png');
}

export function toonCornNear() {
  const [c, x] = canvas();
  const r = rng(122);
  // Tall stalks with broad leaves and a yellow cob or two.
  const stalks = Array.from({ length: 34 }, () => ({ bx: r() * (W + 40) - 20, h: 220 + r() * 120 }));
  for (const s of stalks) {
    const by = H + 10;
    x.beginPath();
    x.rect(s.bx - 5, by - s.h, 10, s.h);
    ink(x, '#c8c25e', 2.5);
    for (let k = 0; k < 4; k++) {
      const ly = by - s.h * (0.3 + k * 0.17), side = k % 2 ? 1 : -1, len = 70 + r() * 40;
      x.beginPath();
      x.moveTo(s.bx, ly);
      x.quadraticCurveTo(s.bx + side * len * 0.6, ly - 40, s.bx + side * len, ly + 6);
      x.quadraticCurveTo(s.bx + side * len * 0.5, ly - 16, s.bx, ly + 12);
      x.closePath();
      ink(x, ['#b2c058', '#a4b852', '#c4c866'][k % 3], 2.5);
    }
    if (r() < 0.6) {
      x.beginPath();
      x.ellipse(s.bx + 10, by - s.h * 0.55, 9, 22, 0.3, 0, Math.PI * 2);
      ink(x, '#ffe070', 2.5);
    }
    // A tassel on top.
    for (let k = -2; k <= 2; k++) blade(x, s.bx, by - s.h + 2, 24, 4, k * 0.25, '#f4e08a', null);
  }
  clumps(x, r, { n: 70, y0: 670, y1: H + 30, hMin: 50, hMax: 120, w: 16, colors: ['#b2c058', '#c4c866', '#a4b852'] });
  return c.toDataURL('image/png');
}

// ---------- Lake at dusk ----------

export function toonLake() {
  const [c, x] = canvas();
  const r = rng(131);
  sky(x, [[0, '#5a56b0'], [0.55, '#c38ad0'], [0.85, '#f8b0c8'], [1, '#ffd490']], 400);
  // Stars high up.
  x.fillStyle = '#fff4c8';
  for (let i = 0; i < 30; i++) {
    x.beginPath();
    x.arc(r() * W, r() * 140, 1.5 + r() * 2, 0, Math.PI * 2);
    x.fill();
  }
  sun(x, 430, 390, 70, '#ffd85a');
  for (const [cx, cy, s] of [[180, 180, 0.9], [760, 130, 1], [1100, 220, 0.8]]) cloud(x, r, cx, cy, s, '#f6c8e0');
  hills(x, r, 330, 44, 400, '#6e62a8');
  hills(x, r, 370, 24, 400, '#4f4c8c');
  water(x, r, 400, 580, '#4a5aa8', '#ffd8a0');
  // A little jetty.
  x.beginPath();
  x.rect(860, 480, 300, 12);
  ink(x, '#8a6a4a');
  for (let k = 0; k < 7; k++) {
    x.beginPath();
    x.rect(870 + k * 45, 492, 9, 34);
    ink(x, '#6e5238', 2.5);
  }
  hills(x, r, 570, 12, H + 10, '#3e5a5a');
  clumps(x, r, { n: 120, y0: 570, y1: H + 10, hMin: 30, hMax: 90, w: 12, colors: ['#4a7068', '#557a6e', '#406460'] });
  return c.toDataURL('image/png');
}

export function toonLakeNear() {
  const [c, x] = canvas();
  const r = rng(132);
  clumps(x, r, { n: 110, y0: 650, y1: H + 30, hMin: 130, hMax: 260, w: 22, colors: ['#3e605a', '#4a7068', '#365450', '#557a6e'], head: '#6e4a30', headChance: 0.07 });
  return c.toDataURL('image/png');
}
