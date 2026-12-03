// Stage props for a practical-shooting bay: tall plywood walls (one with a port cut through, so
// targets behind it show through), and low pieces: a row of plastic drums, a low wall, a fault line
// and a start box. Each fills its cell from the bottom, so the cell is its box in the game; the port's
// hole is listed as an opening on the barrier in the level, where shots pass through.
import * as THREE from 'three';
import { box, deg, grain, mat, paint, rng } from './kit.js';

function plywood(seed, w = 256, h = 256) {
  return paint(w, h, (x, W, H) => {
    const r = rng(seed);
    x.fillStyle = '#c8a675';
    x.fillRect(0, 0, W, H);
    // Long wavy grain and a few knots and patches.
    for (let i = 0; i < 60; i++) {
      x.strokeStyle = `rgba(${r() < 0.5 ? '120,80,40' : '235,205,160'},${0.12 + r() * 0.12})`;
      x.lineWidth = 1 + r() * 2;
      const y = r() * H;
      x.beginPath();
      x.moveTo(0, y);
      x.bezierCurveTo(W * 0.3, y + (r() - 0.5) * 18, W * 0.7, y + (r() - 0.5) * 18, W, y + (r() - 0.5) * 10);
      x.stroke();
    }
    for (let i = 0; i < 5; i++) {
      x.fillStyle = 'rgba(95,60,25,0.5)';
      x.beginPath();
      x.ellipse(r() * W, r() * H, 3 + r() * 4, 2 + r() * 2, 0, 0, 7);
      x.fill();
    }
    // Old hits patched over, and weathering at the bottom.
    for (let i = 0; i < 14; i++) {
      x.fillStyle = 'rgba(40,30,20,0.6)';
      x.beginPath();
      x.arc(r() * W, r() * H, 1.4, 0, 7);
      x.fill();
    }
    const g = x.createLinearGradient(0, H * 0.75, 0, H);
    g.addColorStop(0, 'rgba(70,50,30,0)');
    g.addColorStop(1, 'rgba(70,50,30,0.35)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    grain(x, W, H, 12, seed);
  });
}

const lumber = () => mat({ color: 0xb89466, shininess: 4 });

/** A wall 2.0 m wide and 2.0 m tall on braced feet; port: [cx, cy, w, h] of a hole, or none. */
function wall(port) {
  const grp = new THREE.Group();
  const W = 2.0, H = 2.0, y0 = 0.08;
  const s = new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(W / 2, H), new THREE.Vector2(-W / 2, H)]);
  if (port) {
    const [cx, cy, pw, ph] = port;
    const hole = new THREE.Path();
    hole.moveTo(cx - pw / 2, cy - ph / 2);
    hole.lineTo(cx - pw / 2, cy + ph / 2);
    hole.lineTo(cx + pw / 2, cy + ph / 2);
    hole.lineTo(cx + pw / 2, cy - ph / 2);
    hole.closePath();
    s.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: false });
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + W / 2) / W, p.getY(i) / H);
  g.translate(0, y0, 0);
  const face = new THREE.Mesh(g, [mat({ map: plywood(port ? 5 : 3), shininess: 3 }), mat({ color: 0xa8865a })]);
  grp.add(face);
  // The 2x4 frame behind it shows at the edges; the port gets a frame of its own.
  const l = lumber();
  for (const [w, h, x, y] of [[0.04, H, -W / 2 + 0.02, y0 + H / 2], [0.04, H, W / 2 - 0.02, y0 + H / 2], [W, 0.04, 0, y0 + H - 0.02], [0.04, H, 0, y0 + H / 2]]) {
    if (port && x === 0) continue;
    const b = box(w, h, 0.09, l);
    b.position.set(x, y, -0.045);
    grp.add(b);
  }
  if (port) {
    const [cx, cy, pw, ph] = port;
    for (const [w, h, x, y] of [[pw + 0.08, 0.04, cx, cy + ph / 2 + 0.02], [pw + 0.08, 0.04, cx, cy - ph / 2 - 0.02], [0.04, ph, cx - pw / 2 - 0.02, cy], [0.04, ph, cx + pw / 2 + 0.02, cy]]) {
      const b = box(w, h, 0.03, l);
      b.position.set(x, y0 + y, 0.024);
      grp.add(b);
    }
  }
  // Feet: a 2x4 on the ground at each end with a diagonal brace behind.
  for (const x of [-W / 2 + 0.1, W / 2 - 0.1]) {
    const foot = box(0.09, 0.05, 0.9, l);
    foot.position.set(x, 0.025, -0.3);
    const brace = box(0.05, 0.9, 0.04, l);
    brace.position.set(x, 0.4, -0.4);
    brace.rotation.x = deg(-38);
    grp.add(foot, brace);
  }
  return grp;
}

function drumTex(seed) {
  return paint(256, 128, (x, w, h) => {
    x.fillStyle = '#2f5d9c';
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 30; i++) {
      x.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.05})`;
      x.fillRect(r() * w, r() * h, 2 + r() * 30, 1 + r() * 2);
    }
    // Molded ribs.
    for (const y of [0.33, 0.66]) {
      x.fillStyle = 'rgba(0,0,0,0.25)';
      x.fillRect(0, h * y, w, 3);
      x.fillStyle = 'rgba(255,255,255,0.15)';
      x.fillRect(0, h * y + 3, w, 2);
    }
    grain(x, w, h, 10, seed);
  });
}

function drums() {
  const grp = new THREE.Group();
  const geo = new THREE.CylinderGeometry(0.29, 0.29, 0.88, 28, 1);
  const lid = new THREE.CylinderGeometry(0.3, 0.3, 0.03, 28);
  const xs = [-0.66, 0, 0.66];
  xs.forEach((x, i) => {
    const d = new THREE.Mesh(geo, mat({ map: drumTex(i + 2), shininess: 40, specular: 0x333333 }));
    d.position.set(x, 0.44, i === 1 ? 0.08 : 0);
    d.rotation.y = i * 1.3;
    const top = new THREE.Mesh(lid, mat({ color: 0x29548c, shininess: 40 }));
    top.position.set(x, 0.89, d.position.z);
    grp.add(d, top);
  });
  return grp;
}

/** A low plywood wall, 1 m tall: kneel or lean over it. */
function lowWall() {
  const grp = new THREE.Group();
  const face = box(2.2, 0.95, 0.02, mat({ map: plywood(8, 512, 256), shininess: 3 }));
  face.position.set(0, 0.5, 0);
  const l = lumber();
  const top = box(2.24, 0.05, 0.1, l);
  top.position.set(0, 0.99, -0.03);
  grp.add(face, top);
  for (const x of [-1.0, 1.0]) {
    const foot = box(0.09, 0.05, 0.6, l);
    foot.position.set(x, 0.025, -0.2);
    grp.add(foot);
  }
  return grp;
}

function stakes(grp, xs, z) {
  const l = lumber();
  for (const x of xs) {
    const s = box(0.03, 0.06, 0.03, l);
    s.position.set(x, 0.05, z);
    grp.add(s);
  }
}

/** A fault line: a long 2x4 on the ground, painted bright (yellow, not red), staked down. */
function faultLine() {
  const grp = new THREE.Group();
  const board = box(2.36, 0.09, 0.04, mat({ map: paint(256, 16, (x, w, h) => { x.fillStyle = '#e3c23a'; x.fillRect(0, 0, w, h); grain(x, w, h, 20, 4); }), shininess: 10 }));
  board.position.set(0, 0.045, 0);
  board.rotation.x = deg(-58);
  grp.add(board);
  stakes(grp, [-1.0, 0, 1.0], -0.05);
  return grp;
}

/** A start box: four boards in a square on the ground, seen from just behind it. */
function startBox() {
  const grp = new THREE.Group();
  const m = mat({ map: paint(128, 16, (x, w, h) => { x.fillStyle = '#f0efe8'; x.fillRect(0, 0, w, h); grain(x, w, h, 16, 6); }), shininess: 8 });
  const side = 1.0;
  const sq = new THREE.Group();
  for (const [w, d, x, z] of [[side, 0.09, 0, side / 2], [side, 0.09, 0, -side / 2], [0.09, side, side / 2, 0], [0.09, side, -side / 2, 0]]) {
    const b = box(w, 0.04, d, m);
    b.position.set(x, 0.02, z);
    sq.add(b);
  }
  // Tipped toward the camera so the square reads from a standing shooter's eye.
  sq.rotation.x = deg(55);
  sq.position.y = 0.45;
  grp.add(sq);
  return grp;
}

/** The two tall walls (cells 512 x 512). */
export function buildWalls() {
  const kinds = [wall(null), wall(PORT)];
  const root = new THREE.Group();
  for (const k of kinds) {
    k.rotation.set(deg(4), deg(-8), 0);
    root.add(k);
  }
  return { object: root, pose: (p) => kinds.forEach((k, i) => (k.visible = i === p.show)) };
}
/** The port in the second wall: [cx, cy, w, h] in meters, y above the wall's bottom edge. */
export const PORT = [0.1, 1.25, 0.5, 0.42];
export const wallFrames = { 0: { show: 0 }, 1: { show: 1 } };

/** The low pieces (cells 512 x 256). */
export function buildProps() {
  const kinds = [drums(), lowWall(), faultLine(), startBox()];
  const root = new THREE.Group();
  for (const k of kinds) {
    if (k.children.length && kinds.indexOf(k) < 2) k.rotation.set(deg(10), deg(-8), 0);
    root.add(k);
  }
  return { object: root, pose: (p) => kinds.forEach((k, i) => (k.visible = i === p.show)) };
}
export const propFrames = { 0: { show: 0 }, 1: { show: 1 }, 2: { show: 2 }, 3: { show: 3 } };
