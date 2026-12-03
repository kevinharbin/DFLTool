// An outdoor range bay, painted in 2D at 1280 x 720: sky and a tree line, the impact berm at the back,
// grassy side berms closing in, and a gravel floor. bayNear is a parallax layer for the front: the
// side berms' timber faces at the edges, clear in the middle. Colors stay earthy; nothing red.
import { rng } from './kit.js';

const W = 1280, H = 720;
/** Where the back berm meets the floor, and the floor's vanishing point. */
const FOOT = 395, VX = 640;

function canvas() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  return c;
}

function speckle(x, x0, y0, w, h, n, colors, seed, size = 2) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    x.fillStyle = colors[Math.floor(r() * colors.length)];
    const py = y0 + r() * h;
    // Smaller toward the back.
    const s = size * (0.4 + ((py - FOOT) / (H - FOOT)) * 1.2);
    x.fillRect(x0 + r() * w, py, Math.max(0.6, s * (0.6 + r())), Math.max(0.6, s * (0.4 + r() * 0.6)));
  }
}

function grassTufts(x, pts, seed, dense = 1) {
  const r = rng(seed);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 0.6 * dense);
    for (let k = 0; k < n; k++) {
      const t = r(), px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
      x.strokeStyle = ['#5d6b34', '#6f7c3d', '#4c5a2b', '#8a8a4a'][Math.floor(r() * 4)];
      x.lineWidth = 1;
      x.beginPath();
      x.moveTo(px, py + 2);
      x.lineTo(px + (r() - 0.5) * 6, py - 3 - r() * 7);
      x.stroke();
    }
  }
}

/** The far layer: everything but the near berm faces. */
export function bayImage() {
  const c = canvas(), x = c.getContext('2d');
  const r = rng(31);
  // Sky.
  let g = x.createLinearGradient(0, 0, 0, 300);
  g.addColorStop(0, '#6f9fcf');
  g.addColorStop(1, '#cfe0ea');
  x.fillStyle = g;
  x.fillRect(0, 0, W, 320);
  // A few soft clouds.
  for (let i = 0; i < 7; i++) {
    const cx = r() * W, cy = 40 + r() * 120;
    for (let k = 0; k < 6; k++) {
      x.fillStyle = 'rgba(255,255,255,0.22)';
      x.beginPath();
      x.ellipse(cx + (k - 3) * 28 + r() * 10, cy + r() * 10, 40 + r() * 30, 12 + r() * 8, 0, 0, 7);
      x.fill();
    }
  }
  // Tree line in two shades.
  for (const [base, col, amp, seed] of [[250, '#566b4a', 26, 1], [262, '#3d5233', 20, 2]]) {
    const t = rng(seed);
    x.fillStyle = col;
    x.beginPath();
    x.moveTo(0, 330);
    for (let px = 0; px <= W; px += 12) x.lineTo(px, base - t() * amp - Math.sin(px / 90 + seed) * 8);
    x.lineTo(W, 330);
    x.fill();
  }
  // The back berm: a long mound of dirt, its face scarred by hits, grass along the top.
  const top = (px) => 262 + Math.sin(px / 140) * 5 + Math.sin(px / 37) * 2;
  g = x.createLinearGradient(0, 255, 0, FOOT);
  g.addColorStop(0, '#7c6346');
  g.addColorStop(1, '#94785a');
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(0, FOOT + 40);
  for (let px = 0; px <= W; px += 8) x.lineTo(px, top(px));
  x.lineTo(W, FOOT + 40);
  x.fill();
  // Impact area: darker, pocked, with streaks running down.
  for (let i = 0; i < 300; i++) {
    const px = 260 + r() * 760, py = 300 + r() * 80;
    x.fillStyle = `rgba(55,40,26,${0.12 + r() * 0.3})`;
    x.beginPath();
    x.ellipse(px, py, 1 + r() * 4, 1 + r() * 2.5, 0, 0, 7);
    x.fill();
  }
  for (let i = 0; i < 60; i++) {
    x.fillStyle = `rgba(60,45,30,${0.05 + r() * 0.08})`;
    x.fillRect(r() * W, 280 + r() * 40, 2 + r() * 5, 40 + r() * 60);
  }
  const ridge = [];
  for (let px = 0; px <= W; px += 10) ridge.push([px, top(px) + 2]);
  grassTufts(x, ridge, 5, 1.4);
  // Floor: gravel, lighter in the middle where people walk.
  g = x.createLinearGradient(0, FOOT, 0, H);
  g.addColorStop(0, '#a49a86');
  g.addColorStop(1, '#8f8571');
  x.fillStyle = g;
  x.fillRect(0, FOOT, W, H - FOOT);
  speckle(x, 0, FOOT, W, H - FOOT, 26000, ['#6e6656', '#b8af9c', '#7f7665', '#c9c0ac', '#5e574a'], 7, 2.2);
  // Worn paths fanning out from the camera toward the berm.
  for (const k of [-0.45, -0.1, 0.25]) {
    x.fillStyle = 'rgba(190,182,164,0.18)';
    x.beginPath();
    x.moveTo(VX + k * 120, FOOT);
    x.lineTo(VX + k * 120 + 30, FOOT);
    x.lineTo(VX + k * 1400 + 160, H);
    x.lineTo(VX + k * 1400 - 60, H);
    x.fill();
  }
  // Shadow at the berm's foot.
  g = x.createLinearGradient(0, FOOT - 8, 0, FOOT + 22);
  g.addColorStop(0, 'rgba(50,40,30,0)');
  g.addColorStop(0.4, 'rgba(50,40,30,0.25)');
  g.addColorStop(1, 'rgba(50,40,30,0)');
  x.fillStyle = g;
  x.fillRect(0, FOOT - 8, W, 30);
  // Side berms: grassy slopes from the back corners out to the frame.
  for (const side of [-1, 1]) {
    const ex = side < 0 ? 0 : W, inner = VX + side * 520, innerTop = top(inner) + 2;
    g = x.createLinearGradient(inner, 0, ex, 0);
    g.addColorStop(0, '#7d6a4c');
    g.addColorStop(1, '#6a5b40');
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(inner, innerTop);
    x.lineTo(inner, FOOT + 6);
    x.lineTo(ex, H * 0.66);
    x.lineTo(ex, 150);
    x.closePath();
    x.fill();
    // Grass over the top half of the slope.
    x.fillStyle = 'rgba(92,106,52,0.75)';
    x.beginPath();
    x.moveTo(inner, innerTop);
    x.lineTo(ex, 150);
    x.lineTo(ex, 260);
    x.lineTo(inner, innerTop + 40);
    x.fill();
    grassTufts(x, [[inner, innerTop], [ex, 150]], side < 0 ? 11 : 12, 2);
    speckle(x, Math.min(inner, ex), 250, Math.abs(ex - inner), 200, 1500, ['rgba(60,48,32,0.5)', 'rgba(140,120,90,0.4)'], side < 0 ? 13 : 14, 1.5);
  }
  // A bay number board on a post, top left, and a wind sock pole on the right berm.
  x.fillStyle = '#4b3a28';
  x.fillRect(278, 200, 8, 70);
  x.fillStyle = '#f2efe2';
  x.fillRect(246, 170, 72, 40);
  x.strokeStyle = '#2a2a2a';
  x.lineWidth = 3;
  x.strokeRect(246, 170, 72, 40);
  x.fillStyle = '#1d1d1d';
  x.font = 'bold 26px sans-serif';
  x.textAlign = 'center';
  x.fillText('BAY 4', 282, 200);
  x.fillStyle = '#5a5a5a';
  x.fillRect(1100, 110, 4, 120);
  x.fillStyle = '#e8d24a';
  x.beginPath();
  x.moveTo(1104, 112);
  x.lineTo(1150, 120);
  x.lineTo(1148, 130);
  x.lineTo(1104, 128);
  x.fill();
  return c.toDataURL('image/png');
}

/** Railroad-tie faces of the side berms close to the camera, for the parallax layer. */
export function bayNear() {
  const c = canvas(), x = c.getContext('2d');
  const r = rng(77);
  for (const side of [-1, 1]) {
    const e = side < 0 ? 0 : W, inner = side < 0 ? 170 : W - 170;
    // The wall leans in from the frame's edge: stacked ties, darker toward the bottom.
    x.save();
    x.beginPath();
    x.moveTo(e, 40);
    x.lineTo(inner, 170);
    x.lineTo(inner, 560);
    x.lineTo(e, H);
    x.closePath();
    x.clip();
    const rows = 14;
    for (let i = 0; i < rows; i++) {
      const y0 = 40 + i * 52;
      const shade = 70 + Math.floor(r() * 25) - i * 2;
      x.fillStyle = `rgb(${shade + 20},${shade + 8},${shade - 6})`;
      x.beginPath();
      x.moveTo(e, y0);
      x.lineTo(inner, 170 + (i * 390) / rows);
      x.lineTo(inner, 170 + ((i + 1) * 390) / rows);
      x.lineTo(e, y0 + 52);
      x.fill();
      x.strokeStyle = 'rgba(25,18,10,0.7)';
      x.lineWidth = 2;
      x.stroke();
      // Grain and old bullet scars.
      for (let k = 0; k < 40; k++) {
        const t = r(), px = e + (inner - e) * t;
        const yA = y0 + (170 + (i * 390) / rows - y0) * t, yB = y0 + 52 + (170 + ((i + 1) * 390) / rows - y0 - 52) * t;
        x.fillStyle = `rgba(${r() < 0.5 ? '30,20,10' : '160,140,110'},0.25)`;
        x.fillRect(px, yA + r() * (yB - yA), 6 + r() * 14, 1);
      }
    }
    x.restore();
    // Grass on top of the wall.
    grassTufts(x, [[e, 40], [inner, 170]], side < 0 ? 3 : 4, 3);
    // Shade on the floor below it.
    x.fillStyle = 'rgba(40,32,24,0.25)';
    x.beginPath();
    x.moveTo(e, H);
    x.lineTo(inner, 560);
    x.lineTo(inner + side * -40, 572);
    x.lineTo(e + side * -120, H);
    x.fill();
  }
  return c.toDataURL('image/png');
}
