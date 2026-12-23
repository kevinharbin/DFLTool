// Midway Nights, a night carnival's shooting galleries: tin cutout ducks and rabbits on rails, milk
// bottles on shelves, pop-up cards (a bandit to shoot, a pal to leave), balloons, a counter to hide
// the cards behind, and the booths painted in 2D at 1280 x 720. The booths stay dark where the
// targets are, so a laser dot shows on them; their lights are warm white, amber and blue, never red
// or green (the laser detector reads red as shots).
import * as THREE from 'three';
import { box, deg, grain, mat, paint, rng } from './kit.js';

// ---------- Tin cutouts ----------

/** A flat tin shape, edges rounded a little, from a list of points or a THREE.Shape. */
function tin(shape, color, depth = 0.008, z = 0, extra = {}) {
  const s = Array.isArray(shape) ? new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y))) : shape;
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 18 });
  const m = new THREE.Mesh(g, mat({ color: new THREE.Color(color), shininess: 55, specular: 0x5a5a5a, side: THREE.DoubleSide, ...extra }));
  m.position.z = z;
  return m;
}

function ellipse(cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2) {
  const s = new THREE.Shape();
  s.absellipse(cx, cy, rx, ry, a0, a1, false);
  return s;
}

/** The duck's profile, facing right: a round body with a raised tail, a head on a short neck, a flat bill. */
function duckShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.16, 0.16);
  s.quadraticCurveTo(-0.2, 0.24, -0.17, 0.27); // tail tip
  s.quadraticCurveTo(-0.12, 0.22, -0.06, 0.23);
  s.quadraticCurveTo(0.02, 0.24, 0.06, 0.25);
  s.quadraticCurveTo(0.03, 0.3, 0.05, 0.35); // neck to head
  s.quadraticCurveTo(0.08, 0.41, 0.13, 0.39);
  s.quadraticCurveTo(0.17, 0.37, 0.16, 0.32);
  s.quadraticCurveTo(0.15, 0.29, 0.12, 0.27);
  s.quadraticCurveTo(0.16, 0.22, 0.15, 0.17); // chest
  s.quadraticCurveTo(0.12, 0.09, 0.0, 0.09);
  s.quadraticCurveTo(-0.12, 0.09, -0.16, 0.16);
  return s;
}

function rabbitShape() {
  const s = new THREE.Shape();
  // Sitting up, facing right: haunch, back, head, two tall ears, chest.
  s.moveTo(-0.13, 0.09);
  s.quadraticCurveTo(-0.19, 0.16, -0.14, 0.24);
  s.quadraticCurveTo(-0.08, 0.3, -0.02, 0.3);
  s.quadraticCurveTo(-0.03, 0.38, 0.02, 0.4);
  s.quadraticCurveTo(-0.04, 0.5, -0.02, 0.56); // back ear
  s.quadraticCurveTo(0.02, 0.58, 0.04, 0.5);
  s.lineTo(0.05, 0.43);
  s.quadraticCurveTo(0.07, 0.53, 0.1, 0.57); // front ear
  s.quadraticCurveTo(0.14, 0.56, 0.11, 0.46);
  s.lineTo(0.08, 0.4);
  s.quadraticCurveTo(0.14, 0.38, 0.13, 0.33);
  s.quadraticCurveTo(0.12, 0.29, 0.07, 0.28);
  s.quadraticCurveTo(0.1, 0.2, 0.07, 0.12);
  s.quadraticCurveTo(0.06, 0.09, 0.0, 0.09);
  s.lineTo(-0.13, 0.09);
  return s;
}

const TIN = {
  duck: { body: '#7f9cc0', wing: '#a9bfd8', bill: '#d9be4c', eye: '#1c1f26', post: '#55585e' },
  gold: { body: '#c9a440', wing: '#e3c76a', bill: '#f2e0a0', eye: '#1c1f26', post: '#55585e' },
  rabbit: { body: '#e6e3dc', wing: '#c8c6c0', bill: '#3f63a8', eye: '#1c1f26', post: '#55585e' },
};

/** A tin duck (blue or gold) or rabbit on a short post that slides along a rail. Feet of the post at y 0. */
export function buildTin(kind = 'duck') {
  const c = TIN[kind];
  const root = new THREE.Group();
  const pivot = new THREE.Group(); // at the rail: the cutout falls back about it
  root.add(pivot);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), mat({ color: new THREE.Color(c.post), shininess: 70 }));
  post.position.y = 0.05;
  pivot.add(post);
  const foot = box(0.07, 0.02, 0.04, mat({ color: 0x3a3c40 }));
  foot.position.y = 0.01;
  root.add(foot);
  const fig = new THREE.Group();
  pivot.add(fig);
  if (kind === 'rabbit') {
    fig.add(tin(rabbitShape(), c.body));
    // Ear insides, eye, a blue bow at the neck, a round tail.
    fig.add(tin([[0.075, 0.45], [0.085, 0.43], [0.105, 0.53], [0.095, 0.54]], c.wing, 0.002, 0.01));
    fig.add(tin(ellipse(0.075, 0.355, 0.012, 0.015), c.eye, 0.002, 0.01));
    fig.add(tin([[0.0, 0.27], [0.05, 0.3], [0.05, 0.25]], c.bill, 0.003, 0.01));
    fig.add(tin([[0.1, 0.27], [0.05, 0.3], [0.05, 0.25]], c.bill, 0.003, 0.01));
    fig.add(tin(ellipse(-0.165, 0.15, 0.035, 0.035), '#f2f0ea', 0.004, 0.006));
  } else {
    fig.add(tin(duckShape(), c.body));
    // A wing, an eye with a white ring, the bill.
    const wing = new THREE.Shape();
    wing.moveTo(-0.1, 0.2);
    wing.quadraticCurveTo(-0.02, 0.23, 0.06, 0.19);
    wing.quadraticCurveTo(0.02, 0.13, -0.08, 0.15);
    wing.quadraticCurveTo(-0.12, 0.17, -0.1, 0.2);
    fig.add(tin(wing, c.wing, 0.003, 0.01));
    fig.add(tin(ellipse(0.115, 0.345, 0.02, 0.02), '#f2f0ea', 0.002, 0.01));
    fig.add(tin(ellipse(0.118, 0.345, 0.011, 0.011), c.eye, 0.002, 0.013));
    fig.add(tin([[0.15, 0.33], [0.22, 0.325], [0.215, 0.305], [0.15, 0.3]], c.bill, 0.006, 0.002));
    if (kind === 'gold') {
      // A star on the wing: worth more.
      const st = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.014 : 0.034;
        const p = [-0.02 + Math.cos(a) * r, 0.185 + Math.sin(a) * r];
        if (i) st.lineTo(...p);
        else st.moveTo(...p);
      }
      fig.add(tin(st, '#fff3c4', 0.002, 0.014, { emissive: new THREE.Color(0x3a3010) }));
    }
  }
  fig.position.z = -0.004;
  const all = [];
  root.traverse((o) => o.material && all.push(o.material));
  return {
    object: root,
    pose(p) {
      pivot.rotation.set(deg(p.rx ?? 0), 0, deg(p.rz ?? 0));
      pivot.position.y = p.y ?? 0;
      // Facing left: the same cutout mirrored, painted side still to the front.
      root.scale.x = p.left ? -1 : 1;
      for (const m of all) m.emissive?.setScalar?.(p.flash ? 0.25 : 0);
    },
  };
}

/** Frames of a tin target, facing right then left: 0-3 and 4-7 a little rock on its rail, 8-13 and 16-21 knocked flat backward. */
export function tinFrames() {
  const f = {};
  for (const [bob, down, left] of [[0, 8, false], [4, 16, true]]) {
    for (let i = 0; i < 4; i++) f[bob + i] = { rz: Math.sin((i / 4) * Math.PI * 2) * 3, y: Math.abs(Math.sin((i / 4) * Math.PI * 2)) * 0.004, left };
    // Knocked back, away from the camera, whichever way it faces.
    [12, 30, 52, 72, 86, 90].forEach((a, i) => (f[down + i] = { rx: -a, flash: i === 0, left }));
  }
  return f;
}

// ---------- Bottles ----------

export function buildBottle() {
  const pts = [[0, 0], [0.034, 0], [0.04, 0.006], [0.042, 0.12], [0.038, 0.16], [0.022, 0.2], [0.018, 0.25], [0.02, 0.26], [0.0, 0.262]].map(([x, y]) => new THREE.Vector2(x, y));
  const glass = mat({ color: 0xe8e4da, shininess: 90, specular: 0x9a9a9a, transparent: true, opacity: 0.96 });
  const root = new THREE.Group();
  const b = new THREE.Group();
  root.add(b);
  b.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 20), glass));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.02, 16), mat({ color: 0x3f63a8, shininess: 40 }));
  cap.position.y = 0.262;
  b.add(cap);
  // A blue label band.
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0425, 0.0425, 0.05, 20, 1, true), mat({ color: 0x5577b0, shininess: 20 }));
  label.position.y = 0.07;
  b.add(label);
  return {
    object: root,
    pose(p) {
      b.rotation.set(0, deg(20), deg(p.rz ?? 0));
      b.position.set(p.x ?? 0, p.y ?? 0, 0);
    },
  };
}

/** 0 standing, 1-6 tipping over sideways and dropping off the shelf. */
export function bottleFrames() {
  return { 0: {}, 1: { rz: -18, x: 0.005 }, 2: { rz: -45, x: 0.02 }, 3: { rz: -75, x: 0.05, y: 0.0 }, 4: { rz: -95, x: 0.07, y: -0.06 }, 5: { rz: -115, x: 0.08, y: -0.16 }, 6: { rz: -130, x: 0.085, y: -0.3 } };
}

// ---------- Pop-up cards ----------

function cardFace(kind) {
  return paint(256, 352, (x, w, h) => {
    x.fillStyle = '#d8ccb0';
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 18, kind === 'bandit' ? 61 : 62);
    x.strokeStyle = '#6a5a40';
    x.lineWidth = 10;
    x.strokeRect(5, 5, w - 10, h - 10);
    const cx = w / 2;
    if (kind === 'bandit') {
      // A cartoon bandit: wide black hat, a dark mask across the eyes, stubble, a raised pistol.
      x.fillStyle = '#3e3550';
      x.beginPath();
      x.moveTo(cx - 70, 330);
      x.quadraticCurveTo(cx - 70, 215, cx, 210);
      x.quadraticCurveTo(cx + 70, 215, cx + 70, 330);
      x.fill();
      x.fillStyle = '#b48c6c';
      x.beginPath();
      x.ellipse(cx, 150, 52, 62, 0, 0, 7);
      x.fill();
      x.fillStyle = 'rgba(60,40,30,0.35)';
      x.beginPath();
      x.ellipse(cx, 182, 40, 26, 0, 0, Math.PI);
      x.fill();
      x.fillStyle = '#16141c';
      x.fillRect(cx - 54, 128, 108, 24);
      x.fillStyle = '#e8e2d6';
      for (const s of [-1, 1]) {
        x.beginPath();
        x.ellipse(cx + s * 22, 140, 9, 6, 0, 0, 7);
        x.fill();
      }
      x.fillStyle = '#1a1614';
      for (const s of [-1, 1]) {
        x.beginPath();
        x.arc(cx + s * 22, 140, 3.5, 0, 7);
        x.fill();
      }
      x.strokeStyle = '#2a1c14';
      x.lineWidth = 5;
      x.beginPath();
      x.moveTo(cx - 18, 186);
      x.quadraticCurveTo(cx, 178, cx + 18, 186);
      x.stroke();
      x.fillStyle = '#16141c';
      x.fillRect(cx - 82, 88, 164, 14);
      x.beginPath();
      x.moveTo(cx - 48, 92);
      x.quadraticCurveTo(cx - 44, 36, cx, 38);
      x.quadraticCurveTo(cx + 44, 36, cx + 48, 92);
      x.fill();
      // The pistol, held up by the shoulder.
      x.fillStyle = '#2c2c30';
      x.fillRect(cx + 62, 196, 54, 16);
      x.fillRect(cx + 62, 196, 16, 40);
      x.fillStyle = '#b48c6c';
      x.beginPath();
      x.arc(cx + 70, 238, 13, 0, 7);
      x.fill();
    } else {
      // A pal: a smiling face under a wide straw hat, waving.
      x.fillStyle = '#5470a8';
      x.beginPath();
      x.moveTo(cx - 70, 330);
      x.quadraticCurveTo(cx - 70, 215, cx, 210);
      x.quadraticCurveTo(cx + 70, 215, cx + 70, 330);
      x.fill();
      x.fillStyle = '#f0ece2';
      x.beginPath();
      x.moveTo(cx - 16, 214);
      x.lineTo(cx, 250);
      x.lineTo(cx + 16, 214);
      x.fill();
      x.fillStyle = '#c69c7c';
      x.beginPath();
      x.ellipse(cx, 150, 52, 62, 0, 0, 7);
      x.fill();
      x.fillStyle = '#1a1614';
      for (const s of [-1, 1]) {
        x.beginPath();
        x.arc(cx + s * 20, 140, 6, 0, 7);
        x.fill();
      }
      x.strokeStyle = '#3a2418';
      x.lineWidth = 6;
      x.beginPath();
      x.arc(cx, 165, 26, 0.2, Math.PI - 0.2);
      x.stroke();
      x.fillStyle = '#d8bb6a';
      x.beginPath();
      x.ellipse(cx, 98, 98, 20, 0, 0, 7);
      x.fill();
      x.beginPath();
      x.moveTo(cx - 50, 100);
      x.quadraticCurveTo(cx - 46, 50, cx, 50);
      x.quadraticCurveTo(cx + 46, 50, cx + 50, 100);
      x.fill();
      x.fillStyle = '#5470a8';
      x.fillRect(cx - 50, 84, 100, 12);
      // A hand up, waving.
      x.fillStyle = '#c69c7c';
      x.beginPath();
      x.ellipse(cx + 92, 200, 16, 20, 0.3, 0, 7);
      x.fill();
      x.fillRect(cx + 72, 212, 18, 60);
    }
  });
}

/** A painted board on a stick: kind bandit (shoot) or pal (leave). Bottom of the stick at y 0. */
export function buildCard(kind = 'bandit') {
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 8), mat({ color: 0x6b5a44 }));
  stick.position.y = 0.15;
  pivot.add(stick);
  const board = box(0.5, 0.69, 0.018, mat({ color: 0x8a7a5e }));
  board.position.y = 0.3 + 0.345;
  pivot.add(board);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.49, 0.675), mat({ map: cardFace(kind), shininess: 6 }));
  face.position.set(0, 0.645, 0.0095);
  pivot.add(face);
  const mats = [board.material, face.material, stick.material];
  return {
    object: root,
    pose(p) {
      pivot.rotation.set(deg(p.rx ?? 0), deg(p.ry ?? 0), deg(p.rz ?? 0));
      for (const m of mats) m.emissive.setScalar(p.flash ? 0.2 : 0);
    },
  };
}

/** 0-1 a little wobble, 2-6 knocked flat backward. */
export function cardFrames() {
  return { 0: { rz: 1 }, 1: { rz: -1 }, 2: { rx: -14, flash: true }, 3: { rx: -36 }, 4: { rx: -60 }, 5: { rx: -80 }, 6: { rx: -90 } };
}

// ---------- Balloons ----------

export const BALLOONS = { blue: '#4f74c8', yellow: '#d8bc3e', violet: '#8a5cc0', silver: '#c8ccd6' };

/** A balloon, its middle at the origin, with a knot and a string hanging down. */
export function buildBalloon(color) {
  const root = new THREE.Group();
  const sway = new THREE.Group();
  root.add(sway);
  const m = mat({ color: new THREE.Color(color), shininess: 110, specular: 0xaaaaaa });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 18), m);
  ball.scale.set(1, 1.18, 1);
  sway.add(ball);
  const knot = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.035, 10), m);
  knot.position.y = -0.17;
  sway.add(knot);
  const pts = [];
  for (let i = 0; i <= 12; i++) pts.push(new THREE.Vector3(Math.sin(i * 0.9) * 0.012, -0.185 - i * 0.016, 0));
  const string = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xd8d4c8 }));
  sway.add(string);
  return {
    object: root,
    pose(p) {
      sway.rotation.z = deg(p.rz ?? 0);
      sway.visible = !p.pop;
    },
  };
}

export function balloonFrames(color) {
  const f = {};
  for (let i = 0; i < 4; i++) f[i] = { rz: Math.sin((i / 4) * Math.PI * 2) * 5 };
  for (let i = 0; i < 4; i++) f[4 + i] = { pop: i + 1, color };
  return f;
}

/** The burst, painted over a cell: ragged scraps of the balloon flying out and fading. */
export function paintPop(o, p, fx, fy, w, h) {
  if (!p.pop) return;
  const r = rng(90 + p.pop), k = p.pop / 4, cx = fx + w / 2, cy = fy + h * 0.38;
  o.save();
  o.globalAlpha = 1 - k * 0.7;
  o.fillStyle = p.color;
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2, d = (0.12 + 0.3 * k) * w * (0.6 + r() * 0.5);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d * 0.9 + k * k * h * 0.1;
    o.beginPath();
    o.moveTo(x, y);
    o.lineTo(x + (r() - 0.5) * 22, y + (r() - 0.2) * 16);
    o.lineTo(x + (r() - 0.5) * 18, y + (r() - 0.5) * 20);
    o.fill();
  }
  if (p.pop === 1) {
    o.strokeStyle = 'rgba(255,250,230,0.8)';
    o.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      o.beginPath();
      o.moveTo(cx + Math.cos(a) * w * 0.1, cy + Math.sin(a) * w * 0.1);
      o.lineTo(cx + Math.cos(a) * w * 0.22, cy + Math.sin(a) * w * 0.22);
      o.stroke();
    }
  }
  o.restore();
}

// ---------- The counter (cover for the pop-up cards) ----------

export function buildCounter() {
  const wood = paint(256, 64, (x, w, h) => {
    x.fillStyle = '#3a2a1e';
    x.fillRect(0, 0, w, h);
    const r = rng(71);
    for (let i = 0; i < 40; i++) {
      x.strokeStyle = `rgba(${r() < 0.5 ? '20,12,8' : '90,66,44'},0.35)`;
      x.beginPath();
      const y = r() * h;
      x.moveTo(0, y);
      x.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 6, w * 0.6, y + (r() - 0.5) * 6, w, y);
      x.stroke();
    }
  }, [6, 1]);
  const root = new THREE.Group();
  const front = box(3.1, 0.62, 0.1, mat({ map: wood, shininess: 10 }));
  front.position.y = 0.31;
  root.add(front);
  const top = box(3.2, 0.06, 0.3, mat({ color: 0x4b3624, shininess: 25 }));
  top.position.set(0, 0.65, 0.05);
  root.add(top);
  // Blue and cream panels with brass studs.
  for (let i = 0; i < 6; i++) {
    const pnl = box(0.42, 0.3, 0.02, mat({ color: i % 2 ? 0x2f4470 : 0x77705c, shininess: 20 }));
    pnl.position.set(-1.3 + i * 0.52, 0.32, 0.06);
    root.add(pnl);
    const stud = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), mat({ color: 0xb59848, shininess: 80, specular: 0x777777 }));
    stud.position.set(-1.3 + i * 0.52, 0.52, 0.07);
    root.add(stud);
  }
  return { object: root, pose() {} };
}

// ---------- The booths, painted ----------

const W = 1280, H = 720;
function canvas() {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  return c;
}

/** Dark velvet curtain with soft folds. */
function curtain(x, y0, y1, base, seed) {
  const g = x.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, base[0]);
  g.addColorStop(1, base[1]);
  x.fillStyle = g;
  x.fillRect(0, y0, W, y1 - y0);
  const r = rng(seed);
  for (let i = 0; i < W; i += 38 + r() * 20) {
    const fold = x.createLinearGradient(i, 0, i + 40, 0);
    fold.addColorStop(0, 'rgba(0,0,0,0)');
    fold.addColorStop(0.5, 'rgba(0,0,0,0.28)');
    fold.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = fold;
    x.fillRect(i, y0, 40, y1 - y0);
  }
}

/** The striped valance along the top, with a row of bulbs under it. */
function valance(x, seed) {
  for (let i = 0; i < W; i += 80) {
    x.fillStyle = (i / 80) % 2 ? '#26366a' : '#6e6450';
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i + 80, 0);
    x.lineTo(i + 80, 62);
    x.quadraticCurveTo(i + 40, 96, i, 62);
    x.fill();
  }
  x.fillStyle = 'rgba(0,0,0,0.25)';
  x.fillRect(0, 0, W, 10);
  bulbs(x, 30, W - 30, 70, 22, seed);
}

function bulbs(x, x0, x1, y, n, seed, sag = 8) {
  const r = rng(seed);
  x.strokeStyle = '#1c1a18';
  x.lineWidth = 2;
  x.beginPath();
  for (let i = 0; i <= n; i++) {
    const px = x0 + ((x1 - x0) * i) / n, py = y + Math.sin((i / n) * Math.PI) * sag;
    if (i) x.lineTo(px, py);
    else x.moveTo(px, py);
  }
  x.stroke();
  for (let i = 0; i <= n; i++) {
    const px = x0 + ((x1 - x0) * i) / n, py = y + Math.sin((i / n) * Math.PI) * sag + 6;
    const col = i % 3 === 2 ? '150,180,255' : '255,226,160';
    const glow = x.createRadialGradient(px, py, 0, px, py, 16);
    glow.addColorStop(0, `rgba(${col},${0.5 + r() * 0.2})`);
    glow.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = glow;
    x.fillRect(px - 16, py - 16, 32, 32);
    x.fillStyle = `rgba(${col},0.95)`;
    x.beginPath();
    x.arc(px, py, 3.5, 0, 7);
    x.fill();
  }
}

/** The duck gallery: three rails across a dark curtain, the rows' y at RAILS (share of the height). */
export const RAILS = [0.4, 0.56, 0.72];
export function midwayDucks() {
  const c = canvas(), x = c.getContext('2d');
  curtain(x, 0, H, ['#151a2c', '#0f1220'], 5);
  valance(x, 6);
  for (const [i, ry] of RAILS.entries()) {
    const y = ry * H;
    x.fillStyle = '#2b2118';
    x.fillRect(0, y, W, 16 + i * 3);
    x.fillStyle = '#4a3828';
    x.fillRect(0, y, W, 3);
    x.fillStyle = 'rgba(0,0,0,0.45)';
    x.fillRect(0, y + 16 + i * 3, W, 8);
    // Little scalloped boards under each rail.
    for (let k = 0; k < W; k += 64) {
      x.fillStyle = (k / 64 + i) % 2 ? '#1d2440' : '#28243a';
      x.beginPath();
      x.moveTo(k, y + 16 + i * 3);
      x.lineTo(k + 64, y + 16 + i * 3);
      x.quadraticCurveTo(k + 32, y + 40 + i * 3, k, y + 16 + i * 3);
      x.fill();
    }
  }
  counterFront(x);
  return c.toDataURL('image/png');
}

/** The bottle stand: three shelves, the shelves' tops at SHELVES (share of the height). */
export const SHELVES = [0.42, 0.6, 0.78];
export function midwayShelves() {
  const c = canvas(), x = c.getContext('2d');
  curtain(x, 0, H, ['#1a1626', '#100e18'], 8);
  valance(x, 9);
  for (const [i, sy] of SHELVES.entries()) {
    const y = sy * H, inset = 150 - i * 40;
    x.fillStyle = '#3a2b1e';
    x.fillRect(inset, y, W - inset * 2, 14);
    x.fillStyle = '#56412c';
    x.fillRect(inset, y, W - inset * 2, 3);
    x.fillStyle = 'rgba(0,0,0,0.5)';
    x.fillRect(inset, y + 14, W - inset * 2, 10);
    for (const bx of [inset + 20, W - inset - 30]) {
      x.fillStyle = '#2a1f16';
      x.fillRect(bx, y + 14, 10, 40);
    }
  }
  counterFront(x);
  return c.toDataURL('image/png');
}

/** Pop-up alley: a dark booth with a back wall of panels; the cards rise from behind the counter barrier. */
export function midwayAlley() {
  const c = canvas(), x = c.getContext('2d');
  curtain(x, 0, H, ['#121826', '#0c0f18'], 11);
  valance(x, 12);
  // Painted wooden flats far back, dim.
  const r = rng(13);
  for (let i = 0; i < 7; i++) {
    const fx = 40 + i * 175 + r() * 20, fh = 160 + r() * 80;
    x.fillStyle = i % 2 ? '#1b2234' : '#211d2e';
    x.fillRect(fx, 470 - fh, 130, fh);
    x.strokeStyle = '#2c2a3a';
    x.lineWidth = 3;
    x.strokeRect(fx, 470 - fh, 130, fh);
  }
  x.fillStyle = '#16120e';
  x.fillRect(0, 470, W, H - 470);
  return c.toDataURL('image/png');
}

/** The balloon release: night sky over the midway, a big wheel and tents in silhouette, dim lights. */
export function midwaySky() {
  const c = canvas(), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a0e1e');
  g.addColorStop(0.7, '#141a32');
  g.addColorStop(1, '#1c1a2a');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  const r = rng(21);
  for (let i = 0; i < 90; i++) {
    x.fillStyle = `rgba(220,226,255,${0.15 + r() * 0.35})`;
    x.fillRect(r() * W, r() * H * 0.6, 1.5, 1.5);
  }
  // The big wheel, off to the right.
  const wx = 1010, wy = 330, wr = 220;
  x.strokeStyle = '#2a3150';
  x.lineWidth = 6;
  x.beginPath();
  x.arc(wx, wy, wr, 0, 7);
  x.stroke();
  x.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    x.beginPath();
    x.moveTo(wx, wy);
    x.lineTo(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr);
    x.stroke();
    const px = wx + Math.cos(a) * wr, py = wy + Math.sin(a) * wr;
    const glow = x.createRadialGradient(px, py, 0, px, py, 10);
    glow.addColorStop(0, i % 2 ? 'rgba(150,180,255,0.6)' : 'rgba(255,226,160,0.6)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = glow;
    x.fillRect(px - 10, py - 10, 20, 20);
  }
  x.lineWidth = 8;
  x.beginPath();
  x.moveTo(wx - 120, H - 120);
  x.lineTo(wx, wy);
  x.lineTo(wx + 120, H - 120);
  x.stroke();
  // Tent tops along the bottom.
  for (let i = 0; i < 6; i++) {
    const tx = i * 240 - 40, tw = 260, ty = 560 + (i % 2) * 20;
    x.fillStyle = i % 2 ? '#1a1f36' : '#221c30';
    x.beginPath();
    x.moveTo(tx, H);
    x.lineTo(tx, ty + 40);
    x.lineTo(tx + tw / 2, ty - 50);
    x.lineTo(tx + tw, ty + 40);
    x.lineTo(tx + tw, H);
    x.fill();
    bulbs(x, tx + 10, tx + tw - 10, ty + 40, 8, 30 + i, 4);
  }
  return c.toDataURL('image/png');
}

/** The gallery counter along the bottom of the duck and bottle booths. */
function counterFront(x) {
  const y = H * 0.88;
  x.fillStyle = '#2e2117';
  x.fillRect(0, y, W, H - y);
  x.fillStyle = '#4b3624';
  x.fillRect(0, y - 8, W, 12);
  for (let i = 0; i < 8; i++) {
    x.fillStyle = i % 2 ? '#25365e' : '#4e4838';
    x.fillRect(40 + i * 155, y + 20, 120, H - y - 32);
  }
}
