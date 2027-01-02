// An explosive barrel: a yellow steel drum with ribs and a black hazard band (yellow, not red: the laser
// detector looks for red). Frame 0 stands, frame 1 rocks from a hit, frames 2-7 burst: the drum in the
// first, then a fireball that swells and goes to smoke, painted in 2D over the cell (it is a glow, not a model).
// The 3D model bursts in 3D instead (barrelModelFrames, boom): the drum breaks into painted pieces that fly
// out spinning and fall, the lid blows off upward, and a fireball of layered balls swells, rises and burns
// out into a column of smoke. Warm yellow and orange like the 2D blast, no strong red.
import * as THREE from 'three';
import { deg, grain, mat, paint, rng } from './kit.js';

/** The drum's side: yellow paint, a black and yellow hazard band, scuffs. */
function side() {
  return paint(256, 128, (x, w, h) => {
    x.fillStyle = '#e0b532';
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 18, 5);
    const y0 = h * 0.42, bh = h * 0.2;
    x.save();
    x.beginPath();
    x.rect(0, y0, w, bh);
    x.clip();
    x.fillStyle = '#1d1d1f';
    for (let k = -2; k < 20; k++) {
      x.beginPath();
      x.moveTo(k * 16, y0 + bh);
      x.lineTo(k * 16 + 8, y0 + bh);
      x.lineTo(k * 16 + 16, y0);
      x.lineTo(k * 16 + 8, y0);
      x.fill();
    }
    x.restore();
    const r = rng(9);
    for (let i = 0; i < 30; i++) {
      x.fillStyle = `rgba(60,45,20,${0.08 + r() * 0.12})`;
      x.fillRect(r() * w, r() * h, 2 + r() * 10, 1 + r() * 3);
    }
  });
}

export function buildBarrel() {
  const R = 0.29, H = 0.88;
  const paintMat = mat({ map: side() });
  const rib = mat({ color: 0xb08a24 });
  const drum = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 28, 1, true), paintMat);
  body.position.y = H / 2;
  drum.add(body);
  for (const y of [0.04, H * 0.33, H * 0.67, H - 0.04]) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(R + 0.006, 0.014, 6, 32), rib);
    t.rotation.x = Math.PI / 2;
    t.position.y = y;
    drum.add(t);
  }
  const lid = new THREE.Mesh(new THREE.CircleGeometry(R, 28), mat({ color: 0xa88524 }));
  lid.rotation.x = -Math.PI / 2;
  lid.position.y = H - 0.02;
  const bung = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), mat({ color: 0x4a4436 }));
  bung.position.set(0.14, H - 0.01, -0.06);
  drum.add(lid, bung);
  drum.rotation.y = deg(-20);
  // Tipped a little toward the camera so the lid shows.
  const root = new THREE.Group();
  root.add(drum);
  root.rotation.x = deg(10);
  const boom = buildBoom(R, H, paintMat, lid.material);
  root.add(boom.shell, boom.fire);
  return {
    object: root,
    pose(p) {
      root.visible = p.show || p.boom !== undefined;
      // Bursting, the drum is its pieces from the first frame (they stand where it stood, then fly).
      drum.visible = p.show && p.boom === undefined;
      root.rotation.z = deg(p.rock ?? 0);
      root.scale.setScalar(p.swell ?? 1);
      boom.pose(p.boom);
    },
  };
}

/** A value along a curve of [at, value] points, straight between them. */
function curve(u, pts) {
  if (u <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [a, va] = pts[i - 1], [b, vb] = pts[i];
    if (u <= b) return va + ((vb - va) * (u - a)) / (b - a);
  }
  return pts[pts.length - 1][1];
}

/** Seconds the burst takes, for the pieces' flight (the die clip's five steps at 12 frames a second, about). */
const BOOM_TIME = 0.45;
const GRAVITY = 9.8;
/** Nothing, until the burst: parts not in use are scaled to (almost) nothing, so a clip can grow them smoothly. */
const NONE = 1e-4;

/**
 * The 3D burst: the drum's pieces (in shell, turned as the drum is) and the fire and smoke (in fire). Its
 * pose takes the burst's progress, 0 to 1, or undefined for none.
 */
export function buildBoom(R, H, paintMat, lidMat) {
  const r = rng(77);
  const mid = new THREE.Vector3(0, H / 2, 0);
  const shell = new THREE.Group();
  shell.rotation.y = deg(-20);
  const inside = mat({ map: paintMat.map, side: THREE.DoubleSide });
  const flying = [];
  // The drum's side in ten pieces: five round, each cut across at its own height.
  const N = 5;
  for (let i = 0; i < N; i++) {
    const cut = H * (0.4 + 0.2 * r());
    for (const [y0, y1] of [[0, cut], [cut, H]]) {
      const t0 = (i / N) * Math.PI * 2, tl = (Math.PI * 2) / N;
      const g = new THREE.CylinderGeometry(R, R, y1 - y0, 6, 1, true, t0, tl);
      const a = t0 + tl / 2, at = new THREE.Vector3(Math.sin(a) * R * 0.9, (y0 + y1) / 2, Math.cos(a) * R * 0.9);
      g.translate(at.x - Math.sin(a) * R * 0.9, 0, at.z - Math.cos(a) * R * 0.9);
      const m = new THREE.Mesh(g, inside);
      m.position.copy(at);
      const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      flying.push({ m, at, vel: out.multiplyScalar(2.2 + 1.4 * r()).setY(1.2 + 2.4 * r() + (y0 > 0 ? 0.8 : 0)), axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), spin: deg(420 + 300 * r()), half: (y1 - y0) / 2 });
      shell.add(m);
    }
  }
  // The lid, blown straight up and turning over.
  const lid = new THREE.Mesh(new THREE.CircleGeometry(R, 28), new THREE.MeshPhongMaterial({ color: lidMat.color, side: THREE.DoubleSide, shininess: 12 }));
  const lidAt = new THREE.Vector3(0, H - 0.02, 0);
  lid.position.copy(lidAt);
  lid.rotation.x = -Math.PI / 2;
  flying.push({ m: lid, at: lidAt, vel: new THREE.Vector3(0.5, 4.6, -0.3), axis: new THREE.Vector3(1, 0, 0.3).normalize(), spin: deg(640), half: 0.02, base: lid.quaternion.clone() });
  shell.add(lid);

  // Fire and smoke, in balls that swell, rise and shrink away.
  const fire = new THREE.Group();
  const balls = [];
  // One round ball for all of them, each scaled to its size.
  const unit = new THREE.SphereGeometry(1, 14, 10);
  const ball = (rad, color, opacity, kind, lit = false) => {
    // Fire glows (emissive) but still shades a little round; smoke is lit like anything else.
    const c = new THREE.Color(color);
    const m = new THREE.Mesh(unit, new THREE.MeshPhongMaterial({ color, emissive: lit ? 0x000000 : c.clone().multiplyScalar(kind === 'core' ? 0.8 : 0.45), shininess: 4, specular: 0x111111, transparent: true, opacity }));
    const dir = new THREE.Vector3(r() - 0.5, r() * 0.8 - 0.2, r() - 0.5).normalize();
    balls.push({ m, dir, d: 0.12 + 0.26 * r(), kind, rad });
    fire.add(m);
  };
  for (let i = 0; i < 6; i++) ball(0.22 + 0.08 * r(), i % 2 ? 0x6a655d : 0x7d776d, 0.8, 'smoke', true);
  for (let i = 0; i < 9; i++) ball(0.27 + 0.12 * r(), i % 2 ? 0xffb04a : 0xffc766, 0.9, 'fire');
  for (let i = 0; i < 5; i++) ball(0.19 + 0.08 * r(), 0xfff0bf, 0.95, 'core');
  // Smoke behind the fire, the hottest at the front.
  balls.forEach((b) => (b.z = b.kind === 'smoke' ? -0.18 : b.kind === 'core' ? 0.12 : 0));

  const q = new THREE.Quaternion();
  return {
    shell,
    fire,
    pose(u) {
      for (const f of flying) {
        if (u === undefined) {
          f.m.scale.setScalar(NONE);
          f.m.position.copy(f.at);
          if (f.base) f.m.quaternion.copy(f.base);
          else f.m.quaternion.identity();
          continue;
        }
        const t = u * BOOM_TIME;
        f.m.position.copy(f.at).addScaledVector(f.vel, t);
        f.m.position.y = Math.max(f.half, f.m.position.y - (GRAVITY / 2) * t * t);
        q.setFromAxisAngle(f.axis, f.spin * u);
        f.m.quaternion.copy(q);
        if (f.base) f.m.quaternion.multiply(f.base);
        // Gone by the end.
        f.m.scale.setScalar(Math.max(NONE, curve(u, [[0, 1], [0.8, 1], [1, 0]])));
      }
      for (const b of balls) {
        if (u === undefined) {
          b.m.scale.setScalar(NONE);
          b.m.position.copy(mid);
          continue;
        }
        const grow = b.kind === 'smoke' ? 0.25 + 0.75 * u : Math.min(1, 0.3 + 2 * u);
        const rise = b.kind === 'smoke' ? 0.3 + 1.1 * u : 0.65 * u;
        b.m.position.copy(mid).addScaledVector(b.dir, b.d * grow * (b.kind === 'smoke' ? 1.8 : 1)).add(new THREE.Vector3(0, rise, b.z));
        const s =
          b.kind === 'core' ? curve(u, [[0, 0.35], [0.2, 1], [0.4, 0.8], [0.6, 0.35], [0.8, 0], [1, 0]])
          : b.kind === 'fire' ? curve(u, [[0, 0.15], [0.2, 1], [0.4, 1.2], [0.6, 1.05], [0.8, 0.5], [1, 0]])
          : curve(u, [[0, 0], [0.2, 0.3], [0.4, 0.75], [0.6, 1], [0.8, 0.8], [1, 0]]);
        b.m.scale.setScalar(Math.max(NONE, s * b.rad));
      }
    },
  };
}

export const barrelFrames = { 0: { show: true }, 1: { show: true, rock: 4 }, 2: { show: true, swell: 1.04, blast: 0 } };
for (let k = 1; k < 6; k++) barrelFrames[2 + k] = { show: false, blast: k / 5 };

/** The 3D model's frames: the same, but bursting in 3D (boom) where the sheet paints its blast. */
export const barrelModelFrames = { 0: { show: true }, 1: { show: true, rock: 4 }, 2: { show: true, swell: 1.06, boom: 0 } };
for (let k = 1; k < 6; k++) barrelModelFrames[2 + k] = { show: false, boom: k / 5 };

/** The burst over a cell: a fireball rising from the drum's middle, then smoke and flying scraps. */
export function paintBlast(o, f, fx, fy, w, h) {
  const r = rng(31 + Math.round(f * 10));
  // The drum's middle: 0.44 m up in a cell 2 m tall from -0.04 m.
  const cx = fx + w / 2, cy = fy + h * ((1.96 - 0.44) / 2) - h * 0.06 * f;
  const R = h * (0.17 + 0.24 * Math.pow(f, 0.6));
  const fade = 1 - Math.pow(f, 1.6);
  const blob = (x, y, rad, inner, outer, a) => {
    const g = o.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, inner.replace('A', a));
    g.addColorStop(0.75, outer.replace('A', a * 0.9));
    g.addColorStop(1, outer.replace('A', 0));
    o.fillStyle = g;
    o.beginPath();
    o.arc(x, y, rad, 0, 7);
    o.fill();
  };
  // Smoke behind, thickening as the fire dies.
  for (let i = 0; i < 12; i++) {
    const a = r() * Math.PI * 2, d = R * 0.6 * r();
    const g = Math.round(70 + 40 * f);
    blob(cx + Math.cos(a) * d, cy - Math.abs(Math.sin(a)) * d * 1.2, R * (0.45 + 0.3 * r()), `rgba(${g},${g - 6},${g - 14},A)`, `rgba(${g},${g - 6},${g - 14},A)`, fade * 0.75 * Math.min(1, f * 3 + 0.3));
  }
  if (f < 0.8) {
    const a0 = 1 - f / 0.8;
    for (const [rr, n, inner, outer] of [[1, 9, 'rgba(255,190,80,A)', 'rgba(235,140,45,A)'], [0.65, 6, 'rgba(255,240,190,A)', 'rgba(255,200,90,A)']]) {
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, d = R * rr * 0.45 * r();
        blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.9, R * rr * (0.5 + 0.25 * r()), inner, outer, a0);
      }
    }
  }
  // Scraps of the drum flung out and falling.
  o.fillStyle = `rgba(50,42,28,${fade})`;
  for (let i = 0; i < 10; i++) {
    const a = Math.PI + r() * Math.PI, d = R * (0.6 + 0.9 * f) * (0.6 + 0.5 * r());
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d + h * 0.1 * f * f, s = h * 0.014;
    o.beginPath();
    o.moveTo(x - s, y);
    o.lineTo(x, y - s * 0.7);
    o.lineTo(x + s, y + s * 0.3);
    o.fill();
  }
}
