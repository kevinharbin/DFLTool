// Relay Station's valve control and its three pickups in 3D, after their Freedoom sprites (credited in the
// pack): the wall panel with its lights, slider and keypad; the medkit; the armor vest; and the breacher.
// Each stands as its sprite does: the panel face on, the pickups on the ground facing +z, the breacher side
// on (as its sprite shows it), muzzle to the right.
import * as THREE from 'three';
import { deg, mat, paint, rng } from './kit.js';
import { buildBoom } from './barrel.js';

/** Brushed gray metal, a little worn. */
function steel(seed, base = '#8c9094') {
  return paint(128, 128, (x, w, h) => {
    x.fillStyle = base;
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 300; i++) {
      x.fillStyle = `rgba(${r() < 0.5 ? '40,44,48' : '210,214,218'},${0.04 + r() * 0.08})`;
      x.fillRect(r() * w, r() * h, 6 + r() * 30, 1);
    }
  });
}

/**
 * The valve control: a gray steel box on the wall with a recessed face, a small indicator light top left, a
 * square screen below it, a dial, a slider in its slot, a keypad of dark keys top right and a column of keys
 * below. Pose: state (0 or 1: which light is lit, which screen is bright and where the slider is), tint.
 */
export function buildValve() {
  const frame = mat({ map: steel(5), shininess: 50, specular: 0x555555 });
  const face = mat({ map: steel(6, '#7c8084'), shininess: 40, specular: 0x444444 });
  const keyM = mat({ color: 0x2c2f33, shininess: 50, specular: 0x444444 });
  const keyPale = mat({ color: 0x6c7074, shininess: 50 });
  const knobM = mat({ color: 0x8a6a48, shininess: 40 });
  const all = [frame, face, keyM, keyPale, knobM];
  const root = new THREE.Group();
  const S = 1;
  // The frame: four beveled bars round a recessed face.
  for (const [w, h, x, y] of [[S, 0.1, 0, 0.45], [S, 0.1, 0, -0.45], [0.1, S, -0.45, 0], [0.1, S, 0.45, 0]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), frame);
    b.position.set(x, y, 0);
    root.add(b);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.82, 0.06), face);
  back.position.z = -0.02;
  root.add(back);
  const at = (m, x, y, z = 0.02) => {
    m.position.set(x, y, z);
    root.add(m);
    return m;
  };
  // Two of each light, lit and dark, one scaled to nothing per state (a model cannot change color).
  const pair = (w, h, x, y, lit, dim) => {
    const a = at(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), new THREE.MeshBasicMaterial({ color: lit })), x, y);
    const b = at(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), mat({ color: dim, shininess: 60 })), x, y);
    all.push(b.material);
    return [a, b];
  };
  const lamp = pair(0.11, 0.11, -0.26, 0.24, 0x7ad8e8, 0x1c3a20);
  const screen = pair(0.15, 0.13, -0.26, 0.02, 0x5a8ab8, 0x16222c);
  const bezel = at(new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.17, 0.02), keyM), -0.26, 0.02, 0.005);
  bezel.scale.z = 1;
  const dial = at(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 14), keyPale), -0.26, -0.2, 0.03);
  dial.rotation.x = Math.PI / 2;
  // The slider: a dark slot and the knob that runs in it.
  at(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.62, 0.02), keyM), -0.06, -0.02, 0.01);
  const knob = at(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.05), knobM), -0.06, 0.2, 0.04);
  // The keypad: a 4 by 4 grid of small dark keys, then two columns of larger ones and a thin side slot.
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) at(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.03), keyM), 0.08 + c * 0.075, 0.3 - r * 0.075, 0.025);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 2; c++) at(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.03), keyPale), 0.1 + c * 0.1, -0.03 - r * 0.085, 0.025);
  at(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.02), keyM), 0.33, -0.15, 0.015);
  const side = pair(0.04, 0.06, 0.33, -0.06, 0x5a8ab8, 0x22303a);
  return {
    object: root,
    pose(p) {
      const s = p.state ?? 0;
      const show = (pr, on) => {
        pr[0].scale.setScalar(on ? 1 : 0.001);
        pr[1].scale.setScalar(on ? 0.001 : 1);
      };
      show(lamp, s === 1);
      show(screen, s === 0);
      show(side, s === 0);
      knob.position.y = s ? -0.22 : 0.2;
      for (const m of all) m.emissive?.setScalar((p.tint ?? 0) * 0.08);
    },
  };
}
// The switch sheet: frame 0 and frame 1, the two states.
export const valveFrames = { 0: { state: 0 }, 1: { state: 1 } };

/** The medkit: two steel canisters with teal caps, joined by a teal case with a white cross on its front. */
export function buildMedkit() {
  const can = mat({ map: steel(7, '#a8acb0'), shininess: 70, specular: 0x777777 });
  const teal = mat({ color: 0x2a8a9a, shininess: 50, specular: 0x446666 });
  const white = mat({ color: 0xf2f2f2, shininess: 30 });
  const root = new THREE.Group();
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.16, 6, 16), can);
    c.position.set(s * 0.2, 0.19, 0);
    root.add(c);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.05, 10), teal);
    cap.position.set(s * 0.2, 0.41, 0);
    root.add(cap);
  }
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.2, 2, 2, 2), teal);
  box.position.set(0, 0.17, 0);
  root.add(box);
  for (const [w, h] of [[0.12, 0.04], [0.04, 0.12]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), white);
    b.position.set(0, 0.15, 0.105);
    root.add(b);
  }
  return { object: root, pose() {} };
}
export const medkitFrames = { 0: {} };

/**
 * The armor: an olive vest with two teal chest plates, a small device between them with a light, dark
 * panels low down, and a gray dish on each shoulder angled out with a thin rod above it. Pose: light (0 to 1).
 */
export function buildArmor() {
  const olive = mat({ color: 0x3e5230, shininess: 30, specular: 0x2a3a20 });
  const oliveDark = mat({ color: 0x23301c, shininess: 20 });
  const teal = mat({ color: 0x3aa8b8, shininess: 80, specular: 0x88aaaa });
  const gray = mat({ map: steel(8, '#9a9ea2'), shininess: 70, specular: 0x777777 });
  const root = new THREE.Group();
  const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.2, 0.52, 18, 3), olive);
  vest.scale.z = 0.62;
  vest.position.y = 0.3;
  root.add(vest);
  // The lower vest in segments, as the sprite's: two rows of three dark plates with teal studs.
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < 3; k++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.075, 0.03), oliveDark);
      const x = (k - 1) * 0.105;
      seg.position.set(x, 0.1 + row * 0.085, 0.125 + row * 0.012 - Math.abs(x) * 0.25);
      seg.rotation.y = -x * 1.6;
      root.add(seg);
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 4), teal);
      stud.position.set(x, seg.position.y, seg.position.z + 0.017);
      root.add(stud);
    }
  // Angular chest plates either side of the spine, beveled, following the vest's curve.
  const pec = new THREE.Shape([
    new THREE.Vector2(0.012, 0.1),
    new THREE.Vector2(0.15, 0.12),
    new THREE.Vector2(0.19, 0.0),
    new THREE.Vector2(0.14, -0.1),
    new THREE.Vector2(0.012, -0.085),
  ]);
  const pecGeo = new THREE.ExtrudeGeometry(pec, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 2 });
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(pecGeo, teal);
    plate.scale.x = s;
    plate.position.set(s * 0.01, 0.39, 0.15);
    plate.rotation.set(-0.12, s * 0.42, 0);
    root.add(plate);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), gray);
    dish.material.side = THREE.DoubleSide;
    dish.scale.set(1, 0.55, 1);
    dish.position.set(s * 0.3, 0.52, 0);
    dish.rotation.z = -s * deg(40);
    root.add(dish);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 5), gray);
    rod.position.set(s * 0.22, 0.66, 0);
    root.add(rod);
  }
  const device = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.04), gray);
  device.position.set(0, 0.44, 0.17);
  root.add(device);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0xf0d0d8 }));
  light.position.set(0, 0.42, 0.195);
  root.add(light);
  return { object: root, pose: (p) => light.scale.setScalar(Math.max(0.001, p.light ?? 1)) };
}
// The items sheet's armor cells: 1 and 2 (its light blinks).
export const armorFrames = { 1: { light: 1 }, 2: { light: 0.4 } };

/**
 * Heavy armor, after the ARM2 sprite: a broad slate suit, its big shoulder plates in segments with steel
 * struts fanning out across them, a dark collar, a gold buckle at the breastbone, and a ribbed dark skirt.
 * Pose: glow (0 to 1): the struts light up amber, as in the sprite's second frame.
 */
export function buildArmorHeavy() {
  const slate = mat({ color: 0x2f4555, shininess: 45, specular: 0x4a6578 });
  const slateLight = mat({ color: 0x416076, shininess: 60, specular: 0x6a8aa0 });
  const dark = mat({ color: 0x1b1d1f, shininess: 25 });
  const gray = mat({ map: steel(11, '#8e9296'), shininess: 70, specular: 0x777777 });
  const gold = mat({ color: 0xb08a2c, shininess: 90, specular: 0xd8c070, emissive: 0x3a2806 });
  const amber = new THREE.MeshBasicMaterial({ color: 0xe0a040 });
  const root = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.42, 20, 3), slate);
  torso.scale.z = 0.66;
  torso.position.y = 0.36;
  root.add(torso);
  // Chest plates either side of a dark seam, and the gold buckle between them.
  for (const s of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.26, 0.05), slateLight);
    plate.position.set(s * 0.095, 0.42, 0.15);
    plate.rotation.y = s * 0.3;
    root.add(plate);
  }
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.3, 0.03), dark);
  seam.position.set(0, 0.42, 0.18);
  root.add(seam);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.04), gold);
  buckle.position.set(0, 0.38, 0.195);
  root.add(buckle);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 20), dark);
  collar.rotation.x = Math.PI / 2;
  collar.scale.y = 0.7;
  collar.position.y = 0.58;
  root.add(collar);
  // The skirt: two rows of dark ribbed plates over a gray band.
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.19, 0.03, 18), gray);
  band.scale.z = 0.66;
  band.position.y = 0.155;
  root.add(band);
  // Narrower toward the bottom, as the sprite's skirt comes to a point.
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < 5 - 2 * (1 - row); k++) {
      const n = 5 - 2 * (1 - row), x = (k - (n - 1) / 2) * 0.075;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.065, 0.035), dark);
      rib.position.set(x, 0.04 + row * 0.072, 0.12 - Math.abs(x) * 0.35);
      rib.rotation.y = -x * 1.5;
      root.add(rib);
    }
  // Shoulder plates: big slabs in three overlapping segments each side, rising to a point up and out,
  // and three steel struts lying across them from the collar out; an amber glow over each for the lit frame.
  const glows = [];
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.2 - k * 0.03, 0.1, 0.2 - k * 0.02), k % 2 ? slate : slateLight);
      seg.position.set(s * (0.27 + k * 0.07), 0.5 + k * 0.025, 0.02);
      seg.rotation.z = s * deg(22 + k * 10);
      root.add(seg);
    }
    // From one point on the shoulder: one strut rising, one level, one down and out (the one that glows).
    for (const [a, len, lit] of [[deg(68), 0.22, false], [deg(2), 0.34, false], [deg(-36), 0.3, true]]) {
      const x0 = s * 0.16, y0 = 0.52;
      const cx = x0 + s * Math.cos(a) * len * 0.5, cy = y0 + Math.sin(a) * len * 0.5;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.02, 0.02), gray);
      bar.position.set(cx, cy, 0.13);
      bar.rotation.z = s * a;
      root.add(bar);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(len * 0.8, 0.026, 0.01), amber);
      glow.position.set(cx, cy, 0.145);
      glow.rotation.z = s * a;
      if (!lit) continue;
      root.add(glow);
      glows.push(glow);
    }
  }
  return { object: root, pose: (p) => glows.forEach((g) => g.scale.setScalar(Math.max(0.001, p.glow ?? 0))) };
}
// The items sheet's heavy armor cells: 10 and 11 (its struts glow in the second).
export const armorHeavyFrames = { 10: { glow: 0 }, 11: { glow: 1 } };

/**
 * Light armor, after the BON2 sprite: a standing slate shield with pointed top corners and a gray rim, a
 * round pale emblem on its right, gold trim, and a glint that sweeps up across it. Pose: glint (0 to 1).
 */
export function buildArmorLight() {
  const slate = mat({ color: 0x2f4555, shininess: 60, specular: 0x5a7a90 });
  const rim = mat({ map: steel(12, '#55595d'), shininess: 60, specular: 0x666666 });
  const pale = mat({ color: 0xc8ccd0, shininess: 60 });
  const darkM = mat({ color: 0x2a2c2e, shininess: 30 });
  const gold = mat({ color: 0xb08a2c, shininess: 90, specular: 0xd8c070, emissive: 0x2a1d04 });
  const glintM = new THREE.MeshBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.9 });
  const root = new THREE.Group();
  const outline = (k) => {
    const w = 0.13 * k, top = 0.5 * k;
    const sh = new THREE.Shape();
    sh.moveTo(-w, top);
    sh.lineTo(-w * 0.75, top * 0.9);
    sh.lineTo(w * 0.75, top * 0.9);
    sh.lineTo(w, top);
    sh.lineTo(w, top * 0.42);
    sh.quadraticCurveTo(w, top * 0.08, 0, -top * 0.02);
    sh.quadraticCurveTo(-w, top * 0.08, -w, top * 0.42);
    sh.lineTo(-w, top);
    return sh;
  };
  const shield = new THREE.Group();
  const back = new THREE.Mesh(new THREE.ExtrudeGeometry(outline(1), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 }), rim);
  shield.add(back);
  const face = new THREE.Mesh(new THREE.ExtrudeGeometry(outline(0.86), { depth: 0.012, bevelEnabled: false }), slate);
  face.position.set(0, 0.035, 0.024);
  shield.add(face);
  const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.014, 16), pale);
  boss.rotation.x = Math.PI / 2;
  boss.position.set(0.045, 0.27, 0.042);
  shield.add(boss);
  const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12), darkM);
  eye.rotation.x = Math.PI / 2;
  eye.position.set(0.045, 0.27, 0.05);
  shield.add(eye);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.008), gold);
  trim.position.set(0.0, 0.22, 0.04);
  trim.rotation.z = deg(-18);
  shield.add(trim);
  const glint = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.004), glintM);
  shield.add(glint);
  // Standing on its point, leaning back a little.
  shield.position.y = 0.01;
  shield.rotation.x = deg(-8);
  root.add(shield);
  return {
    object: root,
    pose: (p) => {
      const g = p.glint ?? 0;
      glint.position.set(-0.02 + 0.02 * g, 0.12 + 0.3 * g, 0.045);
      glint.rotation.z = deg(35 * (1 - g));
    },
  };
}
// The items sheet's light armor cells: 6 to 9 (the glint climbs).
export const armorLightFrames = { 6: { glint: 0 }, 7: { glint: 0.33 }, 8: { glint: 0.66 }, 9: { glint: 1 } };

/**
 * The breacher: a heavy launcher, side on, muzzle to the right (+x): a wide rear tube, a boxy middle with
 * orange marks and a carry handle, a long barrel and a vented muzzle; a grip and trigger guard below.
 */
export function buildBreacher() {
  const g = mat({ map: steel(9, '#9a9ea2'), shininess: 70, specular: 0x777777 });
  const dark = mat({ color: 0x26282b, shininess: 40, specular: 0x444444 });
  const orange = mat({ color: 0xd08a2a, shininess: 40 });
  const root = new THREE.Group();
  const tube = (r1, r2, len, x, m = g) => {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 16), m);
    t.rotation.z = Math.PI / 2;
    t.position.set(x, 0.2, 0);
    root.add(t);
    return t;
  };
  tube(0.075, 0.075, 0.5, -0.62);
  tube(0.085, 0.085, 0.05, -0.86, dark);
  tube(0.05, 0.05, 0.62, 0.32);
  tube(0.075, 0.07, 0.22, 0.72);
  for (let k = 0; k < 4; k++) tube(0.08, 0.08, 0.02, 0.64 + k * 0.05, dark);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.16, 2, 2, 2), g);
  body.position.set(-0.15, 0.22, 0);
  root.add(body);
  for (const x of [-0.36, 0.06]) {
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.21, 0.165), orange);
    mark.position.set(x, 0.22, 0);
    root.add(mark);
  }
  for (let k = 0; k < 5; k++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.17), dark);
    rib.position.set(-0.24 + k * 0.05, 0.22, 0);
    root.add(rib);
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 6, 12, Math.PI), dark);
  handle.position.set(-0.15, 0.32, 0);
  root.add(handle);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), dark);
  grip.position.set(0.02, 0.085, 0);
  grip.rotation.z = -0.25;
  root.add(grip);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.01, 4, 10, Math.PI), dark);
  guard.rotation.z = Math.PI;
  guard.position.set(-0.06, 0.1, 0);
  root.add(guard);
  const fore = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.04), dark);
  fore.position.set(0.36, 0.1, 0);
  root.add(fore);
  return { object: root, pose() {} };
}
export const breacherFrames = { 5: {} };

/** A point of a sprite drawn `k` m to the pixel, as x and y in m: x from the middle `cx`, y up from the bottom `by`. */
const px = (k, cx, by) => (x, y) => [(x - cx) * k, (by - y) * k];

/**
 * Relay Station's shotgun, after its Freedoom sprite (SHOT), seen from the side: a dark receiver with a
 * light ejection slot, a pistol grip raked back with an open trigger guard, the barrel with a vented rib on
 * top and a magazine tube under it in the pump's fore-end, a vertical front grip, and a raised block at the
 * muzzle. It stands on its grips, about a meter long.
 */
export function buildRelayShotgun() {
  const k = 1 / 152, P = px(k, 76, 52);
  const dark = mat({ map: steel(21, '#2c2e31'), shininess: 50, specular: 0x444444 });
  const black = mat({ color: 0x141517, shininess: 30 });
  const light = mat({ map: steel(22, '#8c8f92'), shininess: 80, specular: 0x777777 });
  const slate = mat({ color: 0x35525e, shininess: 40 });
  const root = new THREE.Group();
  /** A box between two sprite corners, `d` m deep. */
  const box = (x0, y0, x1, y1, m, d = 0.06, z = 0) => {
    const [a, b] = P(x0, y1), [c, e] = P(x1, y0);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(c - a, e - b, d), m);
    mesh.position.set((a + c) / 2, (b + e) / 2, z);
    root.add(mesh);
    return mesh;
  };
  /** A round bar along x between two sprite xs, at sprite y, of sprite radius r. */
  const bar = (x0, x1, y, r, m) => {
    const [a, yy] = P(x0, y), [c] = P(x1, y);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r * k, r * k, c - a, 16), m);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set((a + c) / 2, yy, 0);
    root.add(mesh);
  };
  // The receiver and the light slot in its side (both sides: the sprite turns in 3D).
  box(4, 3, 52, 25, dark, 0.065);
  for (const z of [-1, 1]) box(20, 8, 34, 12, light, 0.004, z * 0.034);
  // Barrel, rib and the dark vents along it, then the magazine tube in the fore-end.
  bar(50, 126, 11, 4.5, dark);
  box(50, 5, 113, 8, light, 0.03);
  for (let x = 56; x < 110; x += 8) box(x, 5, x + 3, 8, mat({ color: 0x2e2012 }), 0.032);
  bar(50, 120, 21, 5, black);
  box(60, 15, 112, 27, dark, 0.07);
  for (let x = 64; x < 110; x += 6) box(x, 17, x + 2, 26, black, 0.072);
  // The front grip below the fore-end, and the block at the muzzle.
  box(92, 26, 103, 44, black, 0.05);
  box(112, 0, 127, 13, dark, 0.055);
  box(113, 1, 126, 5, light, 0.057);
  // The pistol grip, raked back, and the trigger guard with the slate trigger in it.
  const grip = box(2, 24, 15, 44, dark, 0.05);
  grip.rotation.z = deg(-30);
  grip.position.x += 0.02;
  box(0, 40, 12, 46, black, 0.052).rotation.z = deg(-30);
  const [gx, gy] = P(26, 33);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(7.5 * k, 1.3 * k, 6, 20, Math.PI * 1.15), black);
  guard.rotation.z = Math.PI * 1.02;
  guard.position.set(gx, gy, 0);
  root.add(guard);
  box(26, 24, 30, 31, slate, 0.012);
  return { object: root, pose() {} };
}
export const relayShotgunFrames = { 3: {} };

/**
 * Relay Station's grenade, after its Freedoom sprite (ROCK): a bright steel round standing on its base,
 * with a pointed nose, a dark groove above a band of amber and black hazard stripes, and a lower body in
 * rings.
 */
export function buildRelayGrenade() {
  const k = 0.3 / 96;
  const silver = mat({ map: steel(23, '#808489'), shininess: 140, specular: 0xdddddd });
  const black = mat({ color: 0x16171a, shininess: 30 });
  const band = mat({
    map: paint(256, 32, (x, w, h) => {
      x.fillStyle = '#d8a634';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#1b1b1d';
      for (let i = -2; i < 20; i++) {
        x.beginPath();
        x.moveTo(i * 20, h);
        x.lineTo(i * 20 + 9, h);
        x.lineTo(i * 20 + 21, 0);
        x.lineTo(i * 20 + 12, 0);
        x.fill();
      }
      x.fillStyle = 'rgba(150,80,20,0.55)';
      x.fillRect(0, h * 0.62, w, h * 0.38);
    }),
    shininess: 60,
  });
  const root = new THREE.Group();
  const lathe = (pts, m, seg = 28) => {
    const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * k, y * k)), seg), m);
    root.add(mesh);
    return mesh;
  };
  // Base, then the lower body with two shallow grooves.
  lathe([[0, 0], [7, 0], [8, 2], [8, 7], [12, 8], [15, 10], [15.5, 20], [14, 21.5], [15.5, 23], [15.5, 32], [14, 33.5], [15.5, 35], [15.5, 42], [13, 44]], silver);
  // The hazard band stands out a little, and the dark groove above it.
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(19 * k, 19 * k, 9 * k, 32, 1), band);
  ring.position.y = 51.5 * k;
  root.add(ring);
  lathe([[13, 56], [14, 56.5], [14, 59.5], [13, 60]], black);
  // The upper body to the nose, and its dark tip.
  lathe([[12, 60], [15.5, 61], [16, 66], [15, 74], [12.5, 81], [9, 87], [5, 92], [2, 95]], silver);
  lathe([[0, 96.5], [2.2, 95], [2.5, 94]], black, 12);
  return { object: root, pose() {} };
}
export const relayGrenadeFrames = { 4: {} };

/**
 * Relay Station's explosive barrel, after its Freedoom sprite (BAR1): a dark steel canister on a wider base
 * ringed in light bands, light pillars standing up its sides, a thick collar under a lid with slate vents,
 * a recessed window with a teal light over a brown strip, and a gold shield plaque with a slate keyhole.
 * Pose: light (the teal window and the vents: 1 bright, as the first idle frame; 0 dim, as the second),
 * show, swell and boom (core's 3D burst, barrel.js).
 */
export function buildRelayBarrel() {
  const R = 0.33, H = 1.05;
  const dark = mat({ map: steel(24, '#1b1c1e'), shininess: 40, specular: 0x333333 });
  const black = mat({ color: 0x0e0f10, shininess: 20 });
  const light = mat({ map: steel(25, '#8e9194'), shininess: 80, specular: 0x777777 });
  const slate = mat({ color: 0x2c4350, shininess: 30 });
  const gold = mat({ color: 0xd19a38, shininess: 70, specular: 0x664422 });
  const keyhole = mat({ color: 0x4d6a80, shininess: 40 });
  const drum = new THREE.Group();
  const cyl = (r0, r1, y0, y1, m, seg = 32) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, seg), m);
    c.position.y = (y0 + y1) / 2;
    drum.add(c);
    return c;
  };
  // The base: a wide skirt, rounded in at the floor, with a light band under the body and a fainter one low.
  const skirt = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.3, 0], [0.35, 0.03], [0.372, 0.08], [0.378, 0.2], [0.375, 0.34], [0.35, 0.41], [0, 0.41]].map(([r, y]) => new THREE.Vector2(r, y)), 36), dark);
  drum.add(skirt);
  cyl(0.38, 0.38, 0.32, 0.35, light);
  cyl(0.381, 0.381, 0.15, 0.165, mat({ color: 0x4a4c4f, shininess: 40 }));
  // The body, black, with light pillars: two flank the window and the plaque, two stand at the back.
  cyl(R, R, 0.41, 0.82, dark);
  for (const a of [35, -35, 145, -145].map(deg)) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.41, 0.04), light);
    p.position.set(Math.sin(a) * (R + 0.008), 0.615, Math.cos(a) * (R + 0.008));
    p.rotation.y = a;
    drum.add(p);
  }
  // The cap: a black collar, light at its rims, a light band round its middle, and a light boss on top.
  cyl(0.36, 0.36, 0.82, 0.85, light);
  cyl(0.36, 0.36, 0.85, 0.895, black);
  cyl(0.362, 0.362, 0.895, 0.925, light);
  cyl(0.36, 0.35, 0.925, 1.02, black);
  cyl(0.35, 0.34, 1.02, 1.03, light);
  cyl(0.12, 0.1, 1.03, 1.05, light, 20);
  // The window: a dark recess, a brown strip, a dull teal light, and the bright light over it (scaled away
  // to dim it: the model's clips move parts, they do not change colors).
  const front = (w, h, y, z, m) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), m);
    b.position.set(0, y, R + z);
    drum.add(b);
    return b;
  };
  front(0.38, 0.15, 0.735, 0.0, black);
  front(0.3, 0.035, 0.7, 0.008, mat({ color: 0x4a3618, shininess: 20 }));
  front(0.26, 0.035, 0.74, 0.008, mat({ color: 0x1d4a52, shininess: 20 }));
  const glow = front(0.26, 0.036, 0.74, 0.012, new THREE.MeshBasicMaterial({ color: 0x3fb6c4 }));
  // The vents along the cap's front, near its top, slate with the same light behind.
  const vents = [];
  for (let i = -2; i <= 2; i++) {
    const a = i * 0.2;
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.012), slate);
    v.position.set(Math.sin(a) * 0.362, 0.985, Math.cos(a) * 0.362);
    v.rotation.y = a;
    drum.add(v);
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.02, 0.01), new THREE.MeshBasicMaterial({ color: 0x5c8fb0 }));
    g.position.set(Math.sin(a) * 0.369, 0.985, Math.cos(a) * 0.369);
    g.rotation.y = a;
    drum.add(g);
    vents.push(g);
  }
  // The plaque: a slate frame, the gold shield and the keyhole in it.
  front(0.3, 0.21, 0.545, 0.0, slate);
  const shield = new THREE.Shape();
  shield.moveTo(-0.12, 0.09);
  shield.lineTo(0.12, 0.09);
  shield.lineTo(0.12, -0.01);
  shield.quadraticCurveTo(0.11, -0.07, 0, -0.1);
  shield.quadraticCurveTo(-0.11, -0.07, -0.12, -0.01);
  shield.closePath();
  const sh = new THREE.Mesh(new THREE.ExtrudeGeometry(shield, { depth: 0.015, bevelEnabled: false }), gold);
  sh.position.set(0, 0.545, R + 0.01);
  drum.add(sh);
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 16), keyhole);
  hole.rotation.x = Math.PI / 2;
  hole.position.set(0, 0.575, R + 0.027);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.075, 0.01), keyhole);
  slot.position.set(0, 0.525, R + 0.027);
  drum.add(hole, slot);

  const root = new THREE.Group();
  root.add(drum);
  // Tipped a little toward the camera, so the lid shows as in the sprite.
  root.rotation.x = deg(6);
  const boom = buildBoom(0.36, H, dark, light);
  root.add(boom.shell, boom.fire);
  return {
    object: root,
    pose(p) {
      root.visible = p.show || p.boom !== undefined;
      drum.visible = p.show && p.boom === undefined;
      root.scale.setScalar(p.swell ?? 1);
      const l = Math.max(0.001, p.light ?? 1);
      glow.scale.set(1, l, 1);
      for (const v of vents) v.scale.set(1, l, 1);
      boom.pose(p.boom);
    },
  };
}
/** Idle: bright, then dim. Die: from the first frame, swelling, then core's burst over the last three. */
export const relayBarrelFrames = { 0: { show: true, light: 1 }, 1: { show: true, light: 0.001 }, 2: { show: true, light: 1, swell: 1.06, boom: 0 } };
for (let k = 1; k <= 3; k++) relayBarrelFrames[2 + k] = { show: false, boom: k / 3 };
