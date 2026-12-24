// Relay Station's valve control and its three pickups in 3D, after their Freedoom sprites (credited in the
// pack): the wall panel with its lights, slider and keypad; the medkit; the armour vest; and the breacher.
// Each stands as its sprite does: the panel face on, the pickups on the ground facing +z, the breacher side
// on (as its sprite shows it), muzzle to the right.
import * as THREE from 'three';
import { deg, mat, paint, rng } from './kit.js';

/** Brushed grey metal, a little worn. */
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
 * The valve control: a grey steel box on the wall with a recessed face, a small indicator light top left, a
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
  // The frame: four bevelled bars round a recessed face.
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
  // Two of each light, lit and dark, one scaled to nothing per state (a model cannot change colour).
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
 * The armour: an olive vest with two teal chest plates, a small device between them with a light, dark
 * panels low down, and a grey dish on each shoulder angled out with a thin rod above it. Pose: light (0 to 1).
 */
export function buildArmor() {
  const olive = mat({ color: 0x3e5230, shininess: 30, specular: 0x2a3a20 });
  const oliveDark = mat({ color: 0x23301c, shininess: 20 });
  const teal = mat({ color: 0x3aa8b8, shininess: 80, specular: 0x88aaaa });
  const grey = mat({ map: steel(8, '#9a9ea2'), shininess: 70, specular: 0x777777 });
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
  // Angular chest plates either side of the spine, bevelled, following the vest's curve.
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
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), grey);
    dish.material.side = THREE.DoubleSide;
    dish.scale.set(1, 0.55, 1);
    dish.position.set(s * 0.3, 0.52, 0);
    dish.rotation.z = -s * deg(40);
    root.add(dish);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 5), grey);
    rod.position.set(s * 0.22, 0.66, 0);
    root.add(rod);
  }
  const device = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.04), grey);
  device.position.set(0, 0.44, 0.17);
  root.add(device);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0xf0d0d8 }));
  light.position.set(0, 0.42, 0.195);
  root.add(light);
  return { object: root, pose: (p) => light.scale.setScalar(Math.max(0.001, p.light ?? 1)) };
}
// The items sheet's armour cells: 1 and 2 (its light blinks).
export const armorFrames = { 1: { light: 1 }, 2: { light: 0.4 } };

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
