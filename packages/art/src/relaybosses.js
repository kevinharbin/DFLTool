// Relay Station's two bosses in 3D, after their Freedoom sprites (credited in the pack), studied from every
// view their sheets draw (front, back, both sides, attacking, falling): the hulk, a great mound of flesh with
// a cannon on each shoulder, and the crawler, a green-shelled thing on four long legs with a cone on its
// back. Each pose list is in the order of its sprite sheet's cells, so the sheet's animations become the
// model's clips (models.js). Falls collapse; nothing splatters.
import * as THREE from 'three';
import { deg, mat, paint, rng } from './kit.js';

/** Push a geometry's vertices in and out along their normals: lumpy, organic. */
function lumps(g, amp, freq, seed = 1) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = Math.sin(x * freq + seed) * Math.cos(y * freq * 1.3 + seed * 2) + 0.6 * Math.sin(z * freq * 1.7 + y * freq * 0.7 + seed * 3);
    p.setXYZ(i, x + n.getX(i) * amp * k, y + n.getY(i) * amp * k, z + n.getZ(i) * amp * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A mesh stretched between two points, its geometry along +y from 0 to 1 (scaled to the length). */
function between(geo, material, a, b) {
  const m = new THREE.Mesh(geo, material);
  const d = new THREE.Vector3().subVectors(b, a);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  m.scale.y = d.length();
  return m;
}

/** A gun's flash: a bright star of crossed blades, scaled to nothing when not firing. */
function flash(size) {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: 0xffd36a });
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.45, 0), new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
  g.add(core);
  for (let k = 0; k < 6; k++) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(size * 0.22, size * 1.6, 4), m);
    b.rotation.z = (k / 6) * Math.PI * 2;
    b.rotation.x = k % 2 ? 0.5 : -0.5;
    b.position.set(-Math.sin(b.rotation.z) * size * 0.5, Math.cos(b.rotation.z) * size * 0.5, 0);
    g.add(b);
  }
  return g;
}

/** Tan flesh: warm, with darker creases and paler highlights. */
function flesh(base = '#c8885a', seed = 3) {
  return paint(256, 256, (x, w, h) => {
    x.fillStyle = base;
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 40; i++) {
      x.strokeStyle = `rgba(${90 + r() * 30},${50 + r() * 16},${30 + r() * 12},${0.12 + r() * 0.14})`;
      x.lineWidth = 4 + r() * 8;
      x.beginPath();
      const sx = r() * w, sy = r() * h;
      x.moveTo(sx, sy);
      x.bezierCurveTo(sx + r() * 60 - 30, sy + r() * 40, sx + r() * 60 - 30, sy + r() * 60, sx + r() * 40 - 20, sy + 40 + r() * 50);
      x.stroke();
    }
    for (let i = 0; i < 60; i++) {
      x.fillStyle = `rgba(240,190,140,${0.08 + r() * 0.12})`;
      x.beginPath();
      x.ellipse(r() * w, r() * h, 6 + r() * 16, 3 + r() * 8, r() * 3, 0, 7);
      x.fill();
    }
  });
}

/**
 * The hulk: a wide heap of flesh rising to a hump with a gaping tusked mouth, two thick arms folded down its
 * front to the ground, a grey plate on its back and a square-mouthed cannon on each shoulder pointing ahead.
 * Pose: ry (facing), open (mouth, 0 to 1), fire (cannon flashes), recoil, sway (degrees), bob (m), lean,
 * melt (0 to 1: slumps into a low heap, its cannons falling off), tint (flash when hit).
 */
export function buildHulk() {
  const skin = mat({ map: flesh(), shininess: 18, specular: 0x3a2a20 });
  const dark = mat({ color: 0x1c0f0c, shininess: 0 });
  const tongue = mat({ color: 0x4a6a8a, shininess: 40 });
  const tusk = mat({ color: 0xe8e4d8, shininess: 60, specular: 0x555555 });
  const gun = mat({ color: 0x55595e, shininess: 70, specular: 0x777777 });
  const gunDark = mat({ color: 0x16181b, shininess: 20 });
  const plate = mat({ color: 0x8a9096, shininess: 60, specular: 0x666666 });
  const all = [skin, dark, tongue, tusk, gun, gunDark, plate];
  const root = new THREE.Group();
  const turn = new THREE.Group();
  root.add(turn);
  // rig leans and sways; body, in it, also squashes as it melts; the cannons sit in rig, not squashed.
  const rig = new THREE.Group();
  turn.add(rig);
  const body = new THREE.Group();
  rig.add(body);
  const blob = (r, sx, sy, sz, x, y, z, amp = 0.05, seed = 1) => {
    const m = new THREE.Mesh(lumps(new THREE.SphereGeometry(r, 28, 18), amp, 3.2, seed), skin);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    body.add(m);
    return m;
  };
  // The heap: a wide base, the bulk on it, a hump with the mouth, and the shoulders under the cannons.
  // Long and low from the side, a broad peak from the front (its sprite's views).
  blob(1, 1.25, 0.5, 1.4, 0, 0.42, -0.05, 0.06, 1);
  blob(1, 0.95, 0.75, 1.0, 0, 0.92, 0.0, 0.05, 2);
  blob(0.6, 1.2, 0.85, 1.05, 0, 1.38, 0.1, 0.04, 3);
  for (const s of [-1, 1]) {
    blob(0.42, 1.1, 0.7, 1.2, s * 0.55, 1.42, -0.12, 0.03, 4 + s);
    // Rolls of fat round the base, and the thick arms folding down the front to the floor.
    blob(0.42, 1.2, 0.6, 1, s * 1.0, 0.32, 0.55, 0.04, 6 + s);
    blob(0.4, 1.3, 0.55, 1.2, s * 0.9, 0.3, -0.9, 0.04, 8 + s);
    const arm = between(lumps(new THREE.CylinderGeometry(0.2, 0.28, 1, 14, 6).translate(0, 0.5, 0), 0.03, 6, 9 + s), skin, new THREE.Vector3(s * 0.6, 1.4, 0.25), new THREE.Vector3(s * 0.85, 0.4, 1.0));
    body.add(arm);
    const hand = blob(0.28, 1.3, 0.6, 1.1, s * 0.88, 0.28, 1.08, 0.03, 11 + s);
    hand.rotation.y = s * 0.3;
  }
  // The mouth, on the front of the hump: dark, a blue tongue, a fat lip and two teeth up from the lower jaw,
  // inside the lip at its corners (as the sprite's white fangs).
  const mouth = new THREE.Group();
  mouth.position.set(0, 1.12, 0.98);
  mouth.scale.setScalar(1.5);
  mouth.rotation.x = deg(-10);
  body.add(mouth);
  const hole = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 10), dark);
  hole.scale.set(1, 1, 0.55);
  mouth.add(hole);
  const tng = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), tongue);
  tng.scale.set(1.2, 0.6, 1);
  mouth.add(tng);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.07, 8, 18), skin);
  lip.scale.set(1, 1, 0.8);
  mouth.add(lip);
  const tusks = [];
  for (const s of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.15, 6), tusk);
    t.position.set(s * 0.1, -0.075, 0.04);
    t.rotation.set(0.25, 0, -s * 0.2);
    mouth.add(t);
    tusks.push(t);
    // Heavy folds over the mouth, where the brows would be.
    const fold = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.22, 4, 10), skin);
    fold.rotation.z = Math.PI / 2 + s * 0.35;
    fold.position.set(s * 0.14, 0.28, -0.02);
    mouth.add(fold);
  }
  // The grey plates: one on its back, smaller ones on its flanks low down.
  for (const [x, y, z, ry, sz] of [[0.2, 1.0, -0.92, 0.3, 1], [-1.0, 0.5, -0.7, -0.9, 0.6], [1.12, 0.5, 0.1, 1.3, 0.55]]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.34 * sz, 0.26 * sz, 0.05), plate);
    p.position.set(x, y, z);
    p.rotation.set(-0.2, ry + Math.PI, 0.25);
    body.add(p);
  }
  // The cannons: square barrels, open at the front, strapped to the shoulders and angled out a little.
  const cannons = [];
  for (const s of [-1, 1]) {
    const mount = new THREE.Group();
    mount.position.set(s * 0.72, 1.8, -0.1);
    rig.add(mount);
    const c = new THREE.Group();
    mount.add(c);
    c.scale.setScalar(1.55);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.78, 2, 2, 2), gun);
    c.add(barrel);
    const bore = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.02), gunDark);
    bore.position.z = 0.395;
    c.add(bore);
    for (const z of [-0.2, 0.15]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.4, 0.06), gunDark);
      band.position.z = z;
      c.add(band);
    }
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.5), gunDark);
    strap.position.set(0, -0.28, -0.05);
    c.add(strap);
    const f = flash(0.45);
    f.position.z = 0.5;
    c.add(f);
    cannons.push({ s, mount, c, f });
  }
  return {
    object: root,
    pose(p) {
      const m = p.melt ?? 0, o = p.open ?? 0;
      turn.rotation.y = deg(p.ry ?? 0);
      rig.rotation.set(deg(p.lean ?? 0), 0, deg(p.sway ?? 0));
      rig.position.y = p.bob ?? 0;
      // Melting: lower and wider, and sinking.
      body.scale.set(1 + m * 0.35, 1 - m * 0.78, 1 + m * 0.3);
      hole.scale.set(1, 0.5 + o * 1.1, 0.55);
      lip.scale.set(1, 0.7 + o * 0.9, 0.8);
      tng.position.y = -0.05 - o * 0.08;
      // The teeth ride the lower jaw down as it opens.
      tusks.forEach((t) => (t.position.y = -0.075 - o * 0.1));
      for (const k of cannons) {
        k.mount.rotation.set(deg(-18 - (p.recoil ?? 0) * 10), deg(k.s * 10), deg(-k.s * 34));
        k.c.position.z = -(p.recoil ?? 0) * 0.12;
        // Falling off as it melts: down to the floor beside it, tipped over.
        k.mount.position.set(k.s * (0.72 + m * 0.7), 1.8 - m * 1.45, -0.1 + m * 0.2);
        k.c.rotation.set(deg(m * 70), 0, deg(k.s * m * 60));
        k.f.scale.setScalar(Math.max(0.001, p.fire ?? 0));
      }
      for (const mm of all) mm.emissive.setScalar((p.tint ?? 0) * 0.08);
    },
  };
}

// The hulk's sheet: idle 0, attack 1-3, hit 4, die 5-14, toward 0 15-19, away 20-25, left 26-31, right 32-37.
export const hulkFrames = (() => {
  const f = { 0: {} };
  f[1] = { open: 0.6, fire: 1, recoil: 1, lean: -4 };
  f[2] = { open: 0.9, fire: 1.2, recoil: 0.6, lean: -6 };
  f[3] = { open: 0.4, fire: 0, recoil: 0.2 };
  f[4] = { open: 0.8, tint: 0.7, lean: -8, sway: 4 };
  [0.05, 0.12, 0.22, 0.34, 0.48, 0.62, 0.75, 0.86, 0.95, 1].forEach((m, i) => (f[5 + i] = { melt: m, open: i < 4 ? 1 : 0.6, tint: i < 2 ? 0.5 : 0 }));
  const waddle = (first, ry, n, from = 0) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + from) / 6) * Math.PI * 2;
      f[first + i] = { ry, sway: 6 * Math.sin(a), bob: 0.05 * Math.abs(Math.sin(a)), lean: 3 };
    }
  };
  waddle(15, 0, 5, 1);
  waddle(20, 180, 6);
  waddle(26, -90, 6);
  waddle(32, 90, 6);
  return f;
})();

/** Olive shell plates with tan bands across them, as on the crawler's legs and hood. */
function banded(bands, seed) {
  return paint(64, 256, (x, w, h) => {
    x.fillStyle = '#4c5a36';
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 40; i++) {
      x.fillStyle = `rgba(${20 + r() * 30},${30 + r() * 30},${14 + r() * 20},0.35)`;
      x.fillRect(r() * w, r() * h, 4 + r() * 10, 3 + r() * 10);
    }
    for (let i = 0; i < bands; i++) {
      const y = ((i + 0.5) / bands) * h;
      x.fillStyle = 'rgba(176,146,104,0.9)';
      x.fillRect(0, y - 5, w, 7);
      x.fillStyle = 'rgba(20,24,14,0.7)';
      x.fillRect(0, y + 2, w, 3);
    }
  });
}

/** Pale bumpy flesh, as in the crawler's face and the panel on its back. */
function bumps(seed) {
  return paint(128, 128, (x, w, h) => {
    x.fillStyle = '#9a7c60';
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 160; i++) {
      const cx = r() * w, cy = r() * h, rr = 2 + r() * 6;
      x.fillStyle = `rgba(${200 + r() * 30},${170 + r() * 30},${130 + r() * 30},0.6)`;
      x.beginPath();
      x.arc(cx, cy, rr, 0, 7);
      x.fill();
      x.fillStyle = 'rgba(40,30,22,0.5)';
      x.beginPath();
      x.arc(cx + rr * 0.4, cy + rr * 0.4, rr * 0.5, 0, 7);
      x.fill();
    }
  });
}

/**
 * The crawler: a tall olive shell on four long legs, ribbed hood arching over a pale fleshy face with a
 * blue-grey mask, blue eyes and an amber grille; a grey band round its middle with two gun ports in front; a
 * grey cone on its back with two knobs beside it; a pale fleshy panel set in its back; two thin pale arms with
 * claws; and a spiked tail under it. Pose: ry, walk (phase, radians; 0 for none), stride (0 to 1), arms
 * (0 to 1: raised), fire (port flashes), lean, collapse (0 to 1: legs splayed, body down), tint.
 */
export function buildCrawler() {
  const shell = mat({ map: banded(5, 11), shininess: 40, specular: 0x333a28 });
  const legM = mat({ map: banded(6, 12), shininess: 40, specular: 0x333a28 });
  const pale = mat({ map: bumps(13), shininess: 14 });
  const metal = mat({ color: 0x5e6266, shininess: 70, specular: 0x777777 });
  const metalDark = mat({ color: 0x232527, shininess: 40, specular: 0x444444 });
  const maskM = mat({ color: 0x4c5c6c, shininess: 60, specular: 0x667788 });
  const amber = mat({ color: 0xc08a2a, shininess: 30 });
  const armM = mat({ color: 0xb09474, shininess: 16 });
  const all = [shell, legM, pale, metal, metalDark, maskM, amber, armM];
  const glow = new THREE.MeshBasicMaterial({ color: 0x3e6cf0 });
  const root = new THREE.Group();
  const turn = new THREE.Group();
  root.add(turn);
  const body = new THREE.Group();
  body.position.y = 1.05;
  turn.add(body);
  // The shell: tall, narrowing to the top, with a spiked tail under it.
  const carapace = new THREE.Mesh(lumps(new THREE.SphereGeometry(1, 26, 18), 0.025, 5, 2), shell);
  carapace.scale.set(0.56, 0.72, 0.62);
  carapace.position.y = 0.28;
  body.add(carapace);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.0, 12), legM);
  tail.rotation.x = Math.PI + 0.2;
  tail.position.set(0, -0.5, 0.2);
  body.add(tail);
  // The hood: ribbed arches over the face.
  // The face stands out from the shell's front, under ribbed arches of the hood.
  const F = 0.6;
  for (let k = 0; k < 4; k++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.3 + k * 0.055, 0.055, 6, 16, Math.PI * 1.1), k % 2 ? shell : armM);
    rib.rotation.z = -Math.PI * 0.05;
    rib.position.set(0, 0.36, F + 0.06 - k * 0.07);
    body.add(rib);
  }
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.29, 18, 12), pale);
  face.scale.set(1, 1.1, 0.4);
  face.position.set(0, 0.36, F);
  body.add(face);
  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), maskM);
  mask.scale.set(1, 1.35, 0.7);
  mask.position.set(0, 0.42, F + 0.1);
  body.add(mask);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.02), glow);
    e.position.set(s * 0.075, 0.5, F + 0.17);
    body.add(e);
  }
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.05), amber);
  grille.position.set(0, 0.3, F + 0.13);
  body.add(grille);
  for (let k = 0; k < 4; k++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.02), metalDark);
    slot.position.set(-0.054 + k * 0.036, 0.3, F + 0.16);
    body.add(slot);
  }
  // The band round its middle, the two gun ports in front, and their flashes.
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.59, 0.57, 0.16, 24, 1, true), metal);
  band.scale.z = 1.1;
  band.material.side = THREE.DoubleSide;
  band.position.y = 0.04;
  body.add(band);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.04), metalDark);
    bolt.position.set(Math.sin(a) * 0.59, 0.04, Math.cos(a) * 0.65);
    bolt.rotation.y = a;
    body.add(bolt);
  }
  const flashes = [];
  for (const s of [-1, 1]) {
    const port = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.16, 14), metalDark);
    port.rotation.x = Math.PI / 2;
    port.position.set(s * 0.2, 0.06, 0.62);
    body.add(port);
    const f = flash(0.3);
    f.position.set(s * 0.2, 0.06, 0.75);
    body.add(f);
    flashes.push(f);
  }
  // The cone on its back, ribbed as its sprite's is: a stack of ridged rings narrowing to the top (turned from
  // one profile, so it is still one mesh), with rings at its foot and two knobs beside it.
  const prof = [new THREE.Vector2(0, -0.31)];
  const RIBS = 6;
  for (let k = 0; k < RIBS; k++) {
    const y0 = -0.31 + (k / RIBS) * 0.62, y1 = -0.31 + ((k + 1) / RIBS) * 0.62;
    const r0 = 0.27 * (1 - k / RIBS) + 0.035, r1 = 0.27 * (1 - (k + 1) / RIBS) + 0.035;
    prof.push(new THREE.Vector2(r0 - 0.03, y0), new THREE.Vector2(r0 + 0.012, y0 + (y1 - y0) * 0.3), new THREE.Vector2(r0 - 0.005, y0 + (y1 - y0) * 0.75), new THREE.Vector2(r1 - 0.03, y1));
  }
  prof.push(new THREE.Vector2(0, 0.31));
  const cone = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), metal);
  cone.position.set(0, 1.24, -0.06);
  body.add(cone);
  for (const y of [1.0, 1.13]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.23 - (y - 1) * 0.7, 0.035, 6, 16), metalDark);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, y, -0.06);
    body.add(ring);
  }
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), metalDark);
  tip.position.set(0, 1.56, -0.06);
  body.add(tip);
  for (const s of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.16, 8), metalDark);
    stalk.position.set(s * 0.2, 0.98, -0.2);
    body.add(stalk);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), metal);
    knob.position.set(s * 0.2, 1.08, -0.2);
    body.add(knob);
  }
  // The panel in its back.
  const panel = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), pale);
  panel.scale.set(1.15, 0.75, 0.4);
  panel.position.set(0, 0.3, -0.52);
  body.add(panel);
  // Arms: thin, pale, out to the sides from under the hood, claws at the ends.
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.46, 0.38, 0.32);
    body.add(sh);
    // Its arms are plain to see from the front and side: stout, with big claws.
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.32, 4, 8).translate(0, -0.2, 0), armM);
    sh.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.4;
    sh.add(elbow);
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.26, 4, 8).translate(0, -0.17, 0), armM);
    elbow.add(fore);
    for (let k = 0; k < 3; k++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.18, 5), armM);
      claw.position.set((k - 1) * 0.05, -0.42, 0.02);
      claw.rotation.set(Math.PI + 0.3, 0, (k - 1) * 0.4);
      elbow.add(claw);
    }
    arms.push({ s, sh, elbow });
  }
  // Legs: four, out to the corners. Each from its hip: the thigh up and out, a grey joint, the long shin down.
  const legs = [];
  const THIGH = 0.8, SHIN = 1.05;
  for (const [s, front] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.4, -0.02, front * 0.26);
    hip.rotation.y = Math.atan2(-front * 0.85, s);
    body.add(hip);
    const thigh = new THREE.Group();
    hip.add(thigh);
    // Heavy and banded, as the sprite's legs are, with an armour plate along the top of the thigh.
    const tm = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, THIGH - 0.12, 4, 10).rotateZ(-Math.PI / 2).translate(THIGH / 2, 0, 0), legM);
    thigh.add(tm);
    const plate = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.32), shell);
    plate.scale.set(0.95, 0.5, 0.36);
    plate.position.set(THIGH * 0.48, 0.02, 0);
    thigh.add(plate);
    const knee = new THREE.Group();
    knee.position.x = THIGH;
    thigh.add(knee);
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), metal);
    knee.add(joint);
    for (const z of [-0.09, 0.09]) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 10), metalDark);
      pin.rotation.x = Math.PI / 2;
      pin.position.z = z;
      knee.add(pin);
    }
    const sm = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.09, SHIN - 0.25, 10).rotateZ(-Math.PI / 2).translate((SHIN - 0.25) / 2, 0, 0), legM);
    knee.add(sm);
    // Two raised bands down the shin: it reads as segmented.
    for (const x of [0.3, 0.55]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.125 - x * 0.05, 0.03, 5, 12).rotateY(Math.PI / 2).translate(x, 0, 0), metalDark);
      knee.add(band);
    }
    const point = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.34, 8).rotateZ(-Math.PI / 2).translate(SHIN - 0.1, 0, 0), legM);
    knee.add(point);
    legs.push({ s, front, hip, thigh, knee, yaw: hip.rotation.y });
  }
  return {
    object: root,
    pose(p) {
      const c = p.collapse ?? 0, ph = p.walk ?? 0, st = p.stride ?? 0;
      turn.rotation.y = deg(p.ry ?? 0);
      body.position.y = 1.05 - c * 0.8 + (st ? 0.03 * Math.sin(ph * 2) : 0);
      body.rotation.set(deg((p.lean ?? 0) + c * 14), 0, deg(c * 10));
      legs.forEach((l) => {
        // Diagonal pairs step together.
        const pair = l.s * l.front > 0 ? 0 : Math.PI;
        const lift = st * Math.max(0, Math.sin(ph + pair)) * 18;
        const swing = st * Math.cos(ph + pair) * 12 * l.front;
        l.hip.rotation.y = l.yaw + deg(swing);
        // Splayed like a spider's: the thigh out and a little down, the shin out and steeply down.
        l.thigh.rotation.z = deg(-12 + lift - c * 10);
        l.knee.rotation.z = deg(-58 - lift * 0.4 + c * 45);
      });
      const up = p.arms ?? 0;
      for (const a of arms) {
        // Out from beside the face and forward, bent at the elbow, the forearm reaching down and toward you so
        // the claws hang in front (its sprite's front and side views), not held straight out like a rail.
        a.sh.rotation.set(deg(-38 - up * 40 + c * 30), 0, deg(a.s * (72 + up * 15 - c * 35)));
        a.elbow.rotation.set(deg(-55 - up * 30), 0, deg(-a.s * 62));
      }
      flashes.forEach((f) => f.scale.setScalar(Math.max(0.001, p.fire ?? 0)));
      for (const m of all) m.emissive.setScalar((p.tint ?? 0) * 0.08);
    },
  };
}

// The crawler's sheet: idle 0, attack 1-2, hit 3, die 4-12, toward 0 13-15, away 16-19, left 20-23, right 24-27.
export const crawlerFrames = (() => {
  const f = { 0: {} };
  f[1] = { fire: 1.2, arms: 0.8, lean: -3 };
  f[2] = { fire: 0.3, arms: 0.6 };
  f[3] = { tint: 0.7, lean: -8, arms: 0.4 };
  [0.06, 0.18, 0.32, 0.48, 0.64, 0.78, 0.9, 0.97, 1].forEach((c, i) => (f[4 + i] = { collapse: c, tint: i < 2 ? 0.5 : 0, arms: 0.3 }));
  const walk = (first, ry, n, from = 0) => {
    for (let i = 0; i < n; i++) f[first + i] = { ry, walk: ((i + from) / 4) * Math.PI * 2, stride: 1 };
  };
  walk(13, 0, 3, 1);
  walk(16, 180, 4);
  walk(20, -90, 4);
  walk(24, 90, 4);
  return f;
})();
