// Cover for enemies to hide behind, one per frame: a concrete road barrier, a pair of wooden crates,
// a sandbag wall and a steel barricade. Each sits on the ground at the bottom of its cell and fills
// its width, so the cell is the barrier's blocking box in the game. Turned a little so they read as
// solid, and lit like the enemies.
import * as THREE from 'three';
import { box, camo, cloth, deg, grain, mat, paint, panels, rng } from './kit.js';

function concrete(seed) {
  return paint(256, 128, (x, w, h) => {
    const r = rng(seed);
    x.fillStyle = '#8d8b84';
    x.fillRect(0, 0, w, h);
    grain(x, w, h, 26, seed);
    // Water stains running down, and chips.
    for (let i = 0; i < 18; i++) {
      x.fillStyle = `rgba(40,38,34,${0.05 + r() * 0.08})`;
      x.fillRect(r() * w, r() * h * 0.4, 3 + r() * 8, h * (0.3 + r() * 0.6));
    }
    for (let i = 0; i < 40; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.06 + r() * 0.08})`;
      x.beginPath();
      x.arc(r() * w, r() * h, 1 + r() * 3, 0, 7);
      x.fill();
    }
    // Reflective hazard band near the top.
    const y0 = h * 0.14, bh = h * 0.13;
    x.save();
    x.beginPath();
    x.rect(0, y0, w, bh);
    x.clip();
    x.fillStyle = '#e0c23e';
    x.fillRect(0, y0, w, bh);
    x.fillStyle = '#1c1c1e';
    for (let k = -2; k < 24; k++) {
      x.beginPath();
      x.moveTo(k * 20, y0 + bh);
      x.lineTo(k * 20 + 10, y0 + bh);
      x.lineTo(k * 20 + 20, y0);
      x.lineTo(k * 20 + 10, y0);
      x.fill();
    }
    x.restore();
  });
}

function wood(seed) {
  return paint(128, 128, (x, w, h) => {
    const r = rng(seed);
    x.fillStyle = '#9a7446';
    x.fillRect(0, 0, w, h);
    // Planks with grain lines.
    for (let p = 0; p < 4; p++) {
      const y = (p * h) / 4;
      x.fillStyle = `rgba(${p % 2 ? '255,230,190' : '60,35,15'},0.08)`;
      x.fillRect(0, y, w, h / 4);
      x.strokeStyle = 'rgba(55,35,15,0.35)';
      for (let k = 0; k < 6; k++) {
        x.beginPath();
        const gy = y + 3 + r() * (h / 4 - 6);
        x.moveTo(0, gy);
        x.bezierCurveTo(w * 0.3, gy + r() * 4 - 2, w * 0.7, gy + r() * 4 - 2, w, gy);
        x.stroke();
      }
      x.fillStyle = 'rgba(30,18,8,0.7)';
      x.fillRect(0, y, w, 2);
    }
    grain(x, w, h, 14, seed);
    // Stencil.
    x.fillStyle = 'rgba(30,30,30,0.55)';
    x.font = 'bold 15px monospace';
    x.fillText('FRAGILE', w * 0.2, h * 0.58);
  });
}

function jersey() {
  // Profile of a road barrier: wide foot, sloped face, narrow top.
  const s = new THREE.Shape();
  s.moveTo(-0.3, 0);
  s.lineTo(0.3, 0);
  s.lineTo(0.3, 0.08);
  s.lineTo(0.15, 0.3);
  s.lineTo(0.09, 0.82);
  s.lineTo(-0.09, 0.82);
  s.lineTo(-0.15, 0.3);
  s.lineTo(-0.3, 0.08);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 2.0, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
  g.translate(0, 0, -1.0);
  g.rotateY(Math.PI / 2);
  // Map the texture along the barrier's length (x) and height (y).
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 1) / 2 * 2, p.getY(i) / 0.82);
  const tex = concrete(11);
  const m = new THREE.Mesh(g, mat({ map: tex, shininess: 4 }));
  const grp = new THREE.Group();
  grp.add(m);
  // Lifting slots near the foot.
  for (const x of [-0.55, 0.55]) {
    const slot = box(0.3, 0.07, 0.62, mat({ color: 0x2b2a27 }));
    slot.position.set(x, 0.035, 0);
    grp.add(slot);
  }
  return grp;
}

function crates() {
  const grp = new THREE.Group();
  const trim = mat({ color: 0x5e4426 });
  const make = (size, seed) => {
    const c = new THREE.Group();
    c.add(box(size, size, size, mat({ map: wood(seed), shininess: 6 })));
    // Frame boards on the faces we see: edges and a diagonal brace.
    const t = 0.07, f = size / 2 + 0.012;
    for (const [w, h, x, y] of [[size, t, 0, size / 2 - t / 2], [size, t, 0, -size / 2 + t / 2], [t, size, size / 2 - t / 2, 0], [t, size, -size / 2 + t / 2, 0]]) {
      const b = box(w, h, 0.03, trim);
      b.position.set(x, y, f);
      c.add(b);
    }
    const d = box(size * 1.3, t, 0.03, trim);
    d.rotation.z = deg(45);
    d.position.z = f;
    c.add(d);
    return c;
  };
  const a = make(0.84, 3);
  a.position.set(-0.5, 0.42, 0);
  a.rotation.y = deg(6);
  const b = make(0.74, 7);
  b.position.set(0.48, 0.37, 0.05);
  b.rotation.y = deg(-9);
  grp.add(a, b);
  return grp;
}

function sandbags() {
  const grp = new THREE.Group();
  const r = rng(5);
  const tex = cloth('#a89468', 9, 30);
  const tex2 = cloth('#8f7d55', 13, 30);
  const geo = new THREE.SphereGeometry(1, 14, 8);
  const rows = 5, per = 6, bw = 0.38, bh = 0.165;
  for (let row = 0; row < rows; row++) {
    const n = per - (row % 2);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, mat({ map: r() < 0.5 ? tex : tex2, shininess: 3 }));
      m.scale.set(bw / 2 + 0.02, bh / 2 + 0.01, 0.15);
      m.position.set((i - (n - 1) / 2) * bw + (r() - 0.5) * 0.03, bh / 2 + row * bh * 0.94, (r() - 0.5) * 0.04);
      m.rotation.set((r() - 0.5) * 0.15, (r() - 0.5) * 0.2, (r() - 0.5) * 0.12);
      grp.add(m);
    }
  }
  return grp;
}

function barricade() {
  const grp = new THREE.Group();
  const plate = box(2.0, 0.88, 0.1, mat({ map: panels('#56606a', 21, { stripe: true }), shininess: 24, specular: 0x333333 }));
  plate.position.set(0, 0.5, 0);
  grp.add(plate);
  // Feet and braces behind.
  const steel = mat({ color: 0x3a4148, shininess: 30, specular: 0x444444 });
  for (const x of [-0.75, 0, 0.75]) {
    const foot = box(0.12, 0.08, 0.6, steel);
    foot.position.set(x, 0.04, -0.15);
    const brace = box(0.08, 0.6, 0.08, steel);
    brace.position.set(x, 0.32, -0.25);
    brace.rotation.x = deg(-35);
    grp.add(foot, brace);
  }
  // A camouflage net draped over the top edge.
  const net = box(1.6, 0.18, 0.14, mat({ map: camo(['#4b5233', '#2e3320', '#6b6a46'], 4, 0.6), shininess: 2 }));
  net.position.set(-0.1, 0.92, 0.01);
  net.rotation.z = deg(2);
  grp.add(net);
  return grp;
}

/** All four barriers; a pose shows one of them. */
export function buildBarriers() {
  const root = new THREE.Group();
  const kinds = [jersey(), crates(), sandbags(), barricade()];
  for (const k of kinds) {
    // Turned a little and seen slightly from above, so they read as solid.
    k.rotation.set(deg(12), deg(-10), 0);
    root.add(k);
  }
  return {
    object: root,
    pose(p) {
      kinds.forEach((k, i) => (k.visible = i === p.show));
    },
  };
}

export const barrierFrames = { 0: { show: 0 }, 1: { show: 1 }, 2: { show: 2 }, 3: { show: 3 } };
