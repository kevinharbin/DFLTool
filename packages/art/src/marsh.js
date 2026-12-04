// Marsh Flight's places, painted in 2D at 1280 x 720: a marsh at dawn, a dry cornfield at midday, and
// a lakeside at dusk. Each has a far layer (sky, land and water) and a near layer: a band of reeds, corn
// or grass along the bottom that the birds burst up from behind. No strong red or green anywhere: the
// laser detector looks for them, so sunrise and sunset stay peach and amber, and the plants stay olive,
// straw and brown.
import { rng } from './kit.js';

const W = 1280, H = 720;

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

/** A soft horizontal cloud bank. */
function clouds(x, r, n, y0, y1, color) {
  for (let i = 0; i < n; i++) {
    const cx = r() * W, cy = y0 + r() * (y1 - y0), w = 80 + r() * 200;
    for (let k = 0; k < 7; k++) {
      x.fillStyle = color;
      x.beginPath();
      x.ellipse(cx + (r() - 0.5) * w, cy + (r() - 0.5) * 12, w * (0.25 + r() * 0.25), 6 + r() * 10, 0, 0, 7);
      x.fill();
    }
  }
}

/** A ridge line across the picture: a filled band from a wobbling top edge down to y1. */
function ridge(x, r, yTop, amp, rough, y1, color) {
  x.fillStyle = color;
  x.beginPath();
  x.moveTo(0, y1);
  let y = yTop;
  for (let px = 0; px <= W; px += 8) {
    y += (r() - 0.5) * rough;
    y += (yTop - y) * 0.06;
    x.lineTo(px, y + Math.sin(px / 140) * amp);
  }
  x.lineTo(W, y1);
  x.fill();
}

/** A row of rounded tree crowns along a line. */
function treeLine(x, r, y, h, color, n = 60) {
  x.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const px = (i / n) * W + r() * 20, ph = h * (0.5 + r() * 0.7), pw = 18 + r() * 26;
    x.beginPath();
    x.ellipse(px, y - ph * 0.5, pw, ph * 0.6, 0, 0, 7);
    x.fill();
  }
  x.fillRect(0, y - 4, W, 8);
}

/** Water: a band with streaks of the sky's light. */
function water(x, r, y0, y1, base, glints) {
  const g = x.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, base[0]);
  g.addColorStop(1, base[1]);
  x.fillStyle = g;
  x.fillRect(0, y0, W, y1 - y0);
  for (let i = 0; i < 160; i++) {
    const py = y0 + Math.pow(r(), 1.6) * (y1 - y0), w = 10 + r() * 70 * (1 + (py - y0) / (y1 - y0));
    x.fillStyle = glints[Math.floor(r() * glints.length)];
    x.fillRect(r() * W, py, w, 1 + ((py - y0) / (y1 - y0)) * 2);
  }
}

/** Reeds, grasses or stalks: tapered blades from a base line up to a height, leaning a little. */
function blades(x, r, { n, y0, y1, hMin, hMax, colors, width = [1.5, 4], lean = 0.25, tops = null }) {
  for (let i = 0; i < n; i++) {
    const bx = r() * W, by = y0 + r() * (y1 - y0), h = hMin + r() * (hMax - hMin), w = width[0] + r() * (width[1] - width[0]);
    const tip = bx + (r() - 0.5) * h * lean;
    x.fillStyle = colors[Math.floor(r() * colors.length)];
    x.beginPath();
    x.moveTo(bx - w / 2, by);
    x.quadraticCurveTo(bx + (tip - bx) * 0.3, by - h * 0.6, tip, by - h);
    x.quadraticCurveTo(bx + (tip - bx) * 0.3 + w * 0.3, by - h * 0.6, bx + w / 2, by);
    x.fill();
    if (tops && r() < tops.chance) {
      // A cattail head or a tassel near the tip.
      x.fillStyle = tops.color;
      x.beginPath();
      x.ellipse(bx + (tip - bx) * 0.85, by - h * 0.85, tops.w, tops.h, Math.atan2(tip - bx, h) * 0.8, 0, 7);
      x.fill();
    }
  }
}

// ---------- Marsh at dawn ----------

export function marshDawn() {
  const [c, x] = canvas();
  const r = rng(11);
  sky(x, [[0, '#7f9cc0'], [0.45, '#c9c3c8'], [0.8, '#efd5ae'], [1, '#f4e2c0']], 420);
  // A low sun behind haze.
  const sun = x.createRadialGradient(880, 330, 4, 880, 330, 220);
  sun.addColorStop(0, 'rgba(255,246,220,0.95)');
  sun.addColorStop(0.15, 'rgba(250,230,190,0.6)');
  sun.addColorStop(1, 'rgba(250,230,190,0)');
  x.fillStyle = sun;
  x.fillRect(0, 0, W, 420);
  clouds(x, r, 9, 60, 250, 'rgba(240,226,214,0.18)');
  treeLine(x, r, 360, 46, '#6c7383', 70);
  treeLine(x, r, 372, 30, '#5a6070', 80);
  water(x, r, 372, 520, ['#c6c4c0', '#8d97a2'], ['rgba(255,240,214,0.35)', 'rgba(255,255,255,0.2)', 'rgba(70,80,90,0.25)']);
  // Mud banks and islands of reed in the water.
  for (let i = 0; i < 6; i++) {
    const cx = r() * W, cy = 400 + r() * 90, w = 60 + r() * 160;
    x.fillStyle = '#6b6250';
    x.beginPath();
    x.ellipse(cx, cy, w, 5 + r() * 5, 0, 0, 7);
    x.fill();
    blades(x, r, { n: Math.floor(w / 3), y0: cy - 2, y1: cy + 3, hMin: 10, hMax: 34, colors: ['#6e6a44', '#7f7650', '#5d5a3c'], width: [1, 2] });
  }
  // The near bank: wet ground and reeds the whole way across.
  ridge(x, r, 500, 8, 4, H, '#5a533f');
  blades(x, r, { n: 900, y0: 490, y1: H, hMin: 30, hMax: 90, colors: ['#757045', '#8a8250', '#646040', '#9a8f5e'], width: [1.5, 3.5], tops: { chance: 0.06, color: '#5a4430', w: 3, h: 9 } });
  return c.toDataURL('image/png');
}

export function marshDawnNear() {
  const [c, x] = canvas();
  const r = rng(12);
  blades(x, r, { n: 650, y0: 640, y1: H + 20, hMin: 150, hMax: 290, colors: ['#5f5a38', '#6d6740', '#7b7349', '#4f4b30', '#8a7f50'], width: [3, 8], lean: 0.3, tops: { chance: 0.16, color: '#4e3a28', w: 5, h: 16 } });
  // Darker roots at the very bottom.
  const g = x.createLinearGradient(0, 640, 0, H);
  g.addColorStop(0, 'rgba(40,36,24,0)');
  g.addColorStop(1, 'rgba(40,36,24,0.7)');
  x.fillStyle = g;
  x.fillRect(0, 640, W, H - 640);
  return c.toDataURL('image/png');
}

// ---------- Cornfield at midday ----------

export function cornfield() {
  const [c, x] = canvas();
  const r = rng(21);
  sky(x, [[0, '#5f8fc4'], [0.7, '#a9c6de'], [1, '#d6e2e6']], 400);
  clouds(x, r, 12, 50, 230, 'rgba(255,255,255,0.28)');
  // Rolling hills far off, a weathered grey barn and a silo, fence posts.
  ridge(x, r, 330, 10, 3, 420, '#8d9aa4');
  ridge(x, r, 352, 14, 4, 430, '#9b9670');
  x.fillStyle = '#7d7a72';
  x.fillRect(300, 312, 70, 44);
  x.fillStyle = '#5f5c56';
  x.beginPath();
  x.moveTo(292, 314);
  x.lineTo(335, 290);
  x.lineTo(378, 314);
  x.fill();
  x.fillStyle = '#4a4741';
  x.fillRect(326, 330, 18, 26);
  x.fillStyle = '#a9aaa6';
  x.fillRect(382, 290, 22, 66);
  x.beginPath();
  x.ellipse(393, 290, 11, 7, 0, Math.PI, 0);
  x.fill();
  treeLine(x, r, 360, 24, '#6f735a', 18);
  // The field: rows of dry corn running back to the hills.
  const g = x.createLinearGradient(0, 360, 0, H);
  g.addColorStop(0, '#b5a16a');
  g.addColorStop(1, '#8a7444');
  x.fillStyle = g;
  x.fillRect(0, 360, W, H - 360);
  for (let row = 0; row < 26; row++) {
    const y = 366 + Math.pow(row / 26, 1.7) * 340;
    const h = 6 + (row / 26) * 70;
    blades(x, r, { n: 90 + row * 6, y0: y, y1: y + 3, hMin: h * 0.6, hMax: h, colors: ['#c2ab6a', '#a68e52', '#d1bd80', '#8f7845'], width: [1 + row * 0.08, 2 + row * 0.18], lean: 0.4, tops: { chance: 0.15, color: '#e2d29a', w: 1 + row * 0.08, h: 2 + row * 0.25 } });
  }
  return c.toDataURL('image/png');
}

export function cornfieldNear() {
  const [c, x] = canvas();
  const r = rng(22);
  // Tall stalks with broad leaves and pale tassels.
  for (let i = 0; i < 70; i++) {
    const bx = r() * W, h = 200 + r() * 140, by = H + 10;
    x.strokeStyle = ['#a48c50', '#8c7642', '#b89e5e'][Math.floor(r() * 3)];
    x.lineWidth = 5 + r() * 4;
    x.beginPath();
    x.moveTo(bx, by);
    x.lineTo(bx + (r() - 0.5) * 30, by - h);
    x.stroke();
    for (let k = 0; k < 5; k++) {
      const t = 0.25 + k * 0.13, ly = by - h * t, side = k % 2 ? 1 : -1, len = 60 + r() * 50;
      x.fillStyle = ['#b49a5a', '#9c8448', '#c7b070'][Math.floor(r() * 3)];
      x.beginPath();
      x.moveTo(bx, ly);
      x.quadraticCurveTo(bx + side * len * 0.6, ly - 30, bx + side * len, ly + 10 + r() * 20);
      x.quadraticCurveTo(bx + side * len * 0.5, ly - 18, bx, ly + 6);
      x.fill();
    }
    x.fillStyle = '#e4d6a2';
    for (let k = 0; k < 6; k++) x.fillRect(bx - 6 + k * 2, by - h - 18 + r() * 6, 1.5, 18);
  }
  blades(x, r, { n: 500, y0: 650, y1: H + 20, hMin: 60, hMax: 160, colors: ['#9c8448', '#b49a5a', '#857040'], width: [3, 7], lean: 0.4 });
  return c.toDataURL('image/png');
}

// ---------- Lakeside at dusk ----------

export function lakeDusk() {
  const [c, x] = canvas();
  const r = rng(31);
  sky(x, [[0, '#33405f'], [0.4, '#6a6487'], [0.75, '#c69a7e'], [1, '#e6b884']], 380);
  clouds(x, r, 10, 80, 260, 'rgba(150,120,140,0.22)');
  const glow = x.createRadialGradient(420, 372, 4, 420, 372, 260);
  glow.addColorStop(0, 'rgba(250,214,150,0.8)');
  glow.addColorStop(1, 'rgba(250,214,150,0)');
  x.fillStyle = glow;
  x.fillRect(0, 0, W, 380);
  // Hills and a dark wooded shore across the lake.
  ridge(x, r, 300, 22, 5, 380, '#3f4560');
  treeLine(x, r, 378, 28, '#2c3044', 80);
  water(x, r, 378, 560, ['#b99a86', '#3d4560'], ['rgba(250,220,170,0.4)', 'rgba(255,240,210,0.25)', 'rgba(30,34,50,0.3)']);
  // An old jetty going out into the water.
  x.fillStyle = '#3a342e';
  x.fillRect(860, 470, 300, 8);
  for (let k = 0; k < 7; k++) x.fillRect(870 + k * 45, 470, 5, 34);
  // The near shore: dark grass.
  ridge(x, r, 548, 6, 3, H, '#2f2e2a');
  blades(x, r, { n: 700, y0: 540, y1: H, hMin: 24, hMax: 70, colors: ['#3c3b30', '#4a4838', '#55503c', '#34342c'], width: [1.5, 3] });
  return c.toDataURL('image/png');
}

export function lakeDuskNear() {
  const [c, x] = canvas();
  const r = rng(32);
  blades(x, r, { n: 600, y0: 640, y1: H + 20, hMin: 120, hMax: 260, colors: ['#2e2d26', '#3a382e', '#45422f', '#26251f'], width: [3, 7], lean: 0.35, tops: { chance: 0.1, color: '#2a2018', w: 5, h: 15 } });
  return c.toDataURL('image/png');
}
