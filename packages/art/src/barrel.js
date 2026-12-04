// An explosive barrel: a yellow steel drum with ribs and a black hazard band (yellow, not red: the laser
// detector looks for red). Frame 0 stands, frame 1 rocks from a hit, frames 2-7 burst: the drum in the
// first, then a fireball that swells and goes to smoke, painted in 2D over the cell (it is a glow, not a model).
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
  return {
    object: root,
    pose(p) {
      root.visible = p.show;
      root.rotation.z = deg(p.rock ?? 0);
      root.scale.setScalar(p.swell ?? 1);
    },
  };
}

export const barrelFrames = { 0: { show: true }, 1: { show: true, rock: 4 }, 2: { show: true, swell: 1.04, blast: 0 } };
for (let k = 1; k < 6; k++) barrelFrames[2 + k] = { show: false, blast: k / 5 };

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
