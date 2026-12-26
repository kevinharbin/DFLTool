// Relay Station's monsters in 3D, for trying them as live models in world levels. They follow the look of
// their Freedoom sprites (credited in the pack) in our own low-poly builds: the husk trooper and gunner are
// the soldier rig in two new looks (grunt.js), the brute a great grey worm and the wisp a tentacled thing
// on a ribbed body. Each pose list is in the order of its sprite sheet's cells, so the sheet's animations
// become the model's clips (models.js).
import * as THREE from 'three';
import { deg, mat, paint, rng } from './kit.js';
import { gruntFrames, merge } from './grunt-anims.js';

/** A standing pose hunched and wide-legged, like the husks' sprites: angles added to the soldier's. */
function hunch(p) {
  const add = (o = {}, d) => Object.fromEntries([...new Set([...Object.keys(o), ...Object.keys(d)])].map((k) => [k, (o[k] ?? 0) + (d[k] ?? 0)]));
  const legs = p.legs ?? {};
  return {
    ...p,
    spine: add(p.spine, { rx: 9 }),
    chest: add(p.chest, { rx: 5 }),
    head: add(p.head, { rx: -10 }),
    legs: { L: add(legs.L, { rz: 7 }), R: add(legs.R, { rz: -7 }) },
  };
}

/** The husks' frames, in the order of their sheets: idle 0, attack 1-2, hit 3, die 4-8, then walks. */
export const huskFrames = (() => {
  const f = { 0: gruntFrames[4], 1: gruntFrames[9], 2: gruntFrames[10], 3: gruntFrames[12] };
  [20, 21, 22, 23, 24].forEach((g, i) => (f[4 + i] = gruntFrames[g]));
  // toward 0, 9-11; away 12-15; left 16-19; right 20-23 (every other frame of the soldier's 8-frame walks).
  [53, 55, 57].forEach((g, i) => (f[9 + i] = gruntFrames[g]));
  for (const [first, walk] of [[12, 59], [16, 35], [20, 43]]) for (let i = 0; i < 4; i++) f[first + i] = gruntFrames[walk + 2 * i];
  // Standing and walking hunched; the falls as they are.
  for (const k of Object.keys(f)) if (+k < 4 || +k > 8) f[k] = hunch(f[k]);
  return f;
})();

/**
 * The trooper's frames, as its sprite holds itself: standing and walking with its gun hanging low and out
 * in the right hand and the left arm reaching out to the side and forward; shooting and hit with the gun
 * held out at arm's length (the soldier's poses hug a rifle to the chest). The falls are as they are.
 */
const TROOPER_LOW = { rifle: { pos: [-0.36, -0.2, 0.14], rx: 62, ry: -28, rz: -10 }, arms: { L: { rx: -38, rz: 72, elbow: 18 } } };
const TROOPER_AIM = (v) => ({ rifle: { pos: [-0.17, 0.17, 0.5], rx: -14 + (v.flash ? -5 : 0), ry: 0, rz: 0 }, arms: { L: { rx: -20, rz: 58, elbow: 22 } } });
export const trooperFrames = (() => {
  const f = {};
  for (const [k, v] of Object.entries(huskFrames)) {
    const n = +k;
    f[k] = n >= 4 && n <= 8 ? v : { ...v, ...(n >= 1 && n <= 3 ? TROOPER_AIM(v) : TROOPER_LOW) };
  }
  return f;
})();

/** Grey-blue hide, mottled darker, with a few pale pink marks. */
function hide() {
  return paint(256, 256, (x, w, h) => {
    x.fillStyle = '#66737f';
    x.fillRect(0, 0, w, h);
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 320; i++) {
      x.fillStyle = `rgba(${36 + r() * 30},${46 + r() * 30},${58 + r() * 30},0.3)`;
      x.beginPath();
      x.ellipse(r() * w, r() * h, 4 + r() * 16, 2 + r() * 7, r() * 3, 0, 7);
      x.fill();
    }
    for (let i = 0; i < 160; i++) {
      x.fillStyle = `rgba(150,165,178,${0.08 + r() * 0.12})`;
      x.fillRect(r() * w, r() * h, 2 + r() * 5, 1 + r() * 3);
    }
    for (let i = 0; i < 7; i++) {
      x.fillStyle = 'rgba(214,160,170,0.7)';
      x.fillRect(r() * w, r() * h, 3 + r() * 6, 2 + r() * 4);
    }
  });
}

/**
 * A chain of segments, each a group set on the end of the one before: rotate them to bend the whole.
 * seg(i, group) adds segment i's meshes.
 */
function chain(parent, n, len, seg) {
  const joints = [];
  let at = parent;
  for (let i = 0; i < n; i++) {
    const j = new THREE.Group();
    j.position.y = i === 0 ? 0 : len;
    at.add(j);
    seg(i, j);
    joints.push(j);
    at = j;
  }
  return joints;
}

/** Bend a chain: total angles spread along it, plus a travelling wave. */
function bend(joints, { rx = 0, rz = 0, wave = 0, phase = 0, waveX = 0, from = 0 }) {
  const n = joints.length - from;
  joints.forEach((j, i) => {
    if (i < from) return;
    const k = i - from;
    j.rotation.set(deg(rx / n + waveX * Math.sin(phase + k * 0.9)), 0, deg(rz / n + wave * Math.sin(phase + k * 0.9)));
  });
}

/** A tube of capsules on a chain: overlapping at the joints, so it bends as one smooth body. */
function capsule(r, len, material, radial = 16) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, radial), material);
  m.position.y = len / 2;
  return m;
}

/** A thin wiry feeler: a few bent segments with a forked tip. */
function feeler(material, s, seed) {
  const g = new THREE.Group();
  let at = g, r = 0.032;
  const rr = rng(seed);
  for (let i = 0; i < 3; i++) {
    const j = new THREE.Group();
    j.position.y = i === 0 ? 0 : 0.16;
    j.rotation.z = -s * deg(i === 0 ? 70 : 25 - rr() * 40);
    j.rotation.x = deg(rr() * 30 - 15);
    at.add(j);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, 0.17, 5), material);
    m.position.y = 0.08;
    j.add(m);
    at = j;
    r *= 0.8;
  }
  for (const k of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.09, 4), material);
    tip.position.set(k * 0.02, 0.21, 0);
    tip.rotation.z = -k * deg(35);
    at.add(tip);
  }
  return g;
}

/**
 * The brute: a great grey slug, one smooth body rising from a heavy foot that curls out to its left, wiry
 * feelers along its sides and pale pink marks down its belly. Its blunt head has a star of a mouth ringed
 * with small yellow eyes; to bite, six grey petals round the mouth spread out into a great star. Pose: lean
 * (forward +), sway (to its left +), wave (side to side, degrees per segment), phase, mouth (0 to 1: petals
 * open), collapse (0 to 1: slumped into a heap), ry (facing), tint (flash when hit).
 */
export function buildBrute() {
  const skin = mat({ map: hide(), shininess: 34, specular: 0x3a4248 });
  const dark = mat({ color: 0x2e363e, shininess: 20 });
  const pink = mat({ color: 0xe8aab6, shininess: 30 });
  const bone = mat({ color: 0xb8ab90, shininess: 40 });
  const rust = mat({ color: 0x6a3a22, shininess: 10 });
  const throatM = mat({ color: 0x140e0c, shininess: 0 });
  const all = [skin, dark, pink, bone, rust, throatM];
  const root = new THREE.Group();
  const turn = new THREE.Group();
  root.add(turn);
  // The foot: a fat capsule lying along the floor, trailing behind it and a little to its left (the
  // sprite's side views), and a swell where the body meets it.
  // Seen from behind it is twice the body's width; from the side, long.
  const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.6, 8, 18), skin);
  foot.rotation.set(Math.PI / 2, 0, 0);
  foot.rotation.order = 'YXZ';
  foot.rotation.y = deg(-20);
  foot.scale.set(1.55, 1, 0.95);
  foot.position.set(0.12, 0.29, -0.28);
  turn.add(foot);
  const swell = new THREE.Mesh(new THREE.SphereGeometry(0.46, 20, 14), skin);
  swell.scale.set(1.2, 0.72, 1);
  swell.position.set(0, 0.36, 0);
  turn.add(swell);
  for (const [x, z, a] of [[0.24, -0.45, 0.2], [0.3, -0.64, -0.1], [0.36, -0.8, 0.3]]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), pink);
    m.scale.set(0.6, 0.4, 1.6);
    m.position.set(x, 0.56, z);
    m.rotation.set(0, deg(-35) + a, 0);
    turn.add(m);
  }
  const base = new THREE.Group();
  base.position.set(0, 0.42, 0);
  turn.add(base);
  const N = 6, L = 0.25;
  const radius = (i) => 0.38 - i * 0.012;
  // Wider than deep: from the front its sprite's body is broad, from the side it is as it was.
  const WIDE = 1.22;
  const joints = chain(base, N, L, (i, j) => {
    const seg = capsule(radius(i), L, skin);
    seg.scale.x = WIDE;
    j.add(seg);
    // Pink marks down the belly, in a ragged column.
    if (i < 5)
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), pink);
        m.scale.set(k === 1 ? 1.3 : 0.8, k === 1 ? 0.7 : 1.6, 0.3);
        m.position.set([-0.06, 0.05, -0.01][k] + (i % 2) * 0.03, L * (0.2 + k * 0.32), radius(i) - 0.005);
        j.add(m);
      }
    // Wiry feelers off its sides.
    if (i >= 1 && i <= 4)
      for (const sd of [-1, 1]) {
        if ((i + (sd > 0 ? 1 : 0)) % 2) continue;
        const f = feeler(dark, sd, i * 7 + (sd > 0 ? 3 : 0));
        f.position.set(sd * radius(i) * WIDE * 0.92, L * 0.5, 0.05);
        j.add(f);
      }
  });
  // The head on the end, facing the camera (+z): the body's end, a little fuller.
  const head = new THREE.Group();
  head.position.y = L;
  joints[N - 1].add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.37, 20, 14), skin);
  skull.scale.set(1.14, 0.95, 0.92);
  skull.position.y = 0.18;
  head.add(skull);
  // Pink dashes over the top of the head and down the back of it.
  for (let k = 0; k < 7; k++) {
    const a = deg(-30 + k * 22);
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), pink);
    m.scale.set(0.5, 0.35, 1.5);
    m.position.set((k % 2 ? 0.05 : -0.05), 0.18 + Math.cos(a) * 0.335, Math.sin(a) * 0.325);
    m.rotation.x = a;
    head.add(m);
  }
  const mouth = new THREE.Group();
  mouth.position.set(0, 0.17, 0.3);
  // Its maw fills most of its face, front on (the sprite's front and attack views).
  mouth.scale.setScalar(1.35);
  mouth.rotation.x = deg(-8);
  head.add(mouth);
  // The mouth: a dark six-pointed star hole, rust-brown gums and teeth along its points.
  const star = new THREE.Shape();
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, rr = k % 2 ? 0.07 : 0.19;
    const px = Math.sin(a) * rr, py = Math.cos(a) * rr;
    if (k) star.lineTo(px, py);
    else star.moveTo(px, py);
  }
  const hole = new THREE.Mesh(new THREE.ShapeGeometry(star), throatM);
  hole.position.z = 0.035;
  mouth.add(hole);
  const gum = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 6, 18), rust);
  gum.position.z = 0.01;
  mouth.add(gum);
  for (let k = 0; k < 12; k++) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.08, 4), bone);
    const a = (k / 12) * Math.PI * 2 + 0.26;
    t.position.set(Math.sin(a) * 0.12, Math.cos(a) * 0.12, 0.05);
    t.rotation.z = -a + Math.PI;
    mouth.add(t);
  }
  // Six petals round the mouth: shut, folded back into the head; open, spread out in a great star.
  const petals = [];
  for (let k = 0; k < 6; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.z = (k / 6) * Math.PI * 2 + Math.PI / 6;
    mouth.add(pivot);
    const hinge = new THREE.Group();
    hinge.position.y = 0.17;
    pivot.add(hinge);
    const petal = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.62, 4), skin);
    petal.scale.set(1, 1, 0.28);
    petal.position.y = 0.3;
    hinge.add(petal);
    const vein = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.5, 4), rust);
    vein.scale.set(1, 1, 0.3);
    vein.position.set(0, 0.24, 0.035);
    hinge.add(vein);
    petals.push(hinge);
  }
  const eyeM = new THREE.MeshBasicMaterial({ color: 0xd8b84a });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeM);
    e.position.set(Math.sin(a) * 0.27, 0.17 + Math.cos(a) * 0.24, 0.24 - Math.abs(Math.cos(a)) * 0.04);
    head.add(e);
  }
  for (const sd of [-1, 1]) {
    const f = feeler(dark, sd, 40 + sd);
    f.position.set(sd * 0.33, 0.15, 0.08);
    head.add(f);
  }
  return {
    object: root,
    pose(p) {
      const c = p.collapse ?? 0;
      turn.rotation.y = deg(p.ry ?? 0);
      bend(joints, { rx: (p.lean ?? 0) + c * 170, rz: (p.sway ?? 0) + c * 50, wave: p.wave ?? 0, phase: p.phase ?? 0, waveX: c * 4 });
      // Arch: the top half curls over on top of the lean, so it rises and then bends its head right over.
      const arch = p.arch ?? 0;
      joints.forEach((j, i) => i >= N / 2 && (j.rotation.x += deg((arch * (i - N / 2 + 1)) / 6)));
      head.rotation.set(deg(-(p.lean ?? 0) * 0.3 - (p.mouth ?? 0) * 12 + c * 20 + arch * 0.15), 0, 0);
      const o = p.mouth ?? 0;
      petals.forEach((h) => {
        // Opening fast, so half open is already well out.
        const q = Math.sqrt(o);
        h.rotation.set(deg(-100 + q * 112), 0, 0);
        h.scale.setScalar(0.4 + q * 0.7);
      });
      root.position.y = -c * 0.1;
      for (const m of all) m.emissive?.setScalar((p.tint ?? 0) * 0.08);
    },
  };
}

// The brute's sheet: idle 0, attack 1-3, hit 4, die 5-10, toward 0 11-13, away 14-17, left 18-21, right 22-25.
export const bruteFrames = (() => {
  const f = { 0: { wave: 2 } };
  f[1] = { lean: -28, mouth: 0.4, wave: 1 };
  f[2] = { lean: 30, mouth: 1, wave: 0 };
  f[3] = { lean: 10, mouth: 0.6 };
  f[4] = { lean: -14, sway: 24, tint: 0.7, mouth: 0.3 };
  [0.12, 0.3, 0.5, 0.72, 0.9, 1].forEach((c, i) => (f[5 + i] = { collapse: c, mouth: i < 2 ? 0.8 : 0.2, sway: 10, tint: i === 0 ? 0.5 : 0 }));
  const crawl = (first, ry, extra = {}, n = 4) => {
    for (let i = 0; i < n; i++) f[first + i] = { ry, wave: 9, phase: (i / 4) * Math.PI * 2, lean: 8, ...extra };
  };
  // Toward the camera: frame 11 on (its first frame is the idle).
  for (let i = 0; i < 3; i++) f[11 + i] = { wave: 9, phase: ((i + 1) / 4) * Math.PI * 2, lean: 10 };
  crawl(14, 180);
  // Side on, an S as its side views show: rising back and up from the front of its foot, then curling over
  // forward at the top, head out ahead and standing as tall as from the front (not hunched over).
  crawl(18, -90, { lean: -22, arch: 92 });
  crawl(22, 90, { lean: -22, arch: 92 });
  return f;
})();

/** Brown chitin, ribbed: dark grooves between the plates. */
function chitin() {
  return paint(128, 128, (x, w, h) => {
    x.fillStyle = '#3e2f22';
    x.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) {
      x.fillStyle = 'rgba(0,0,0,0.5)';
      x.fillRect(0, y, w, 2);
      x.fillStyle = 'rgba(130,104,76,0.45)';
      x.fillRect(0, y + 3, w, 1);
    }
    // A darker seam down the front and back.
    x.fillStyle = 'rgba(0,0,0,0.35)';
    for (const cx of [w * 0.25, w * 0.75]) x.fillRect(cx - 1, 0, 3, h);
  });
}

/** A swept fin in the hood's crest: from the brow out and up, then back over the head. */
function finGeometry() {
  const sh = new THREE.Shape();
  sh.moveTo(0.02, 0);
  sh.quadraticCurveTo(0.18, -0.03, 0.32, 0.03);
  sh.quadraticCurveTo(0.4, 0.07, 0.38, 0.13);
  sh.quadraticCurveTo(0.26, 0.1, 0.03, 0.08);
  sh.lineTo(0.02, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 2, curveSegments: 10 });
  // Taper it to a blade toward the back, rising as it goes.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), t = Math.max(0, Math.min(1, z / 0.5));
    // From the side a wedge, thick over the brow and thinning to a point at the back, rising a little as it
    // goes (the side views); not steeply, or from the front its back ends stand up like wings.
    p.setXYZ(i, p.getX(i) * (1 - t * 0.5), p.getY(i) * 1.6 * (1 - t * 0.75) + t * t * 0.3, -z * 1.55);
  }
  g.computeVertexNormals();
  return g;
}

/** The wisp's tail coil: back along the floor from the foot, then a shrinking loop up and forward over itself. */
const COIL = { cy: 0.47, cz: -0.85, r: 0.45 };
function coilAt(t) {
  // The first fifth runs straight back along the floor; the rest goes round one and a half times, closing in.
  if (t < 0.2) return new THREE.Vector3(0, 0.02 + COIL.r * 0.0, -0.05 - (t / 0.2) * (-COIL.cz - 0.05));
  const u = (t - 0.2) / 0.8, a = -Math.PI / 2 - u * Math.PI * 1.5, r = COIL.r * (1 - 0.45 * u);
  return new THREE.Vector3(0, COIL.cy + Math.sin(a) * r, COIL.cz + Math.cos(a) * r);
}
/** The coil as a tube that tapers from r0 at the foot to r1 at its tip, its ribs in the shell's texture. */
function tailCoil(r0, r1) {
  class C extends THREE.Curve {
    getPoint(t, out = new THREE.Vector3()) {
      return out.copy(coilAt(t));
    }
  }
  const TS = 40, RS = 10;
  const g = new THREE.TubeGeometry(new C(), TS, 1, RS, false);
  // Each ring of the tube round its point on the curve, scaled to the radius there.
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i <= TS; i++) {
    const c = coilAt(i / TS), r = r0 + (r1 - r0) * (i / TS);
    for (let k = 0; k <= RS; k++) {
      const n = i * (RS + 1) + k;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/**
 * The wisp: a ribbed body, narrow at the top and broad at the bottom, yellow claw marks slanting down its
 * sides and a fringe of yellow claws round its foot; a head under a crest of two blue-grey fins swept back,
 * a dark band with two glowing yellow eyes, a ribbed throat; and long thin tentacles from under its head
 * that hang to the ground and curl up into loops to strike. Pose: lean, sway, wave, phase, reach (0 to 1:
 * tentacles up and out), curl (0 to 1: tips curled in), eyes (glow scale), collapse, ry, tint.
 */
export function buildWisp() {
  const shell = mat({ map: chitin(), shininess: 40, specular: 0x3a3020 });
  const brown = mat({ color: 0x4a3828, shininess: 30, specular: 0x2a2218 });
  const ridge = mat({ color: 0x8a6448, shininess: 30 });
  const crest = mat({ color: 0x6a8aa6, shininess: 45, specular: 0x4a5a6a, side: THREE.DoubleSide });
  const gold = mat({ color: 0xc29a2e, shininess: 50, specular: 0x5a4a20 });
  const black = mat({ color: 0x120e0a, shininess: 60, specular: 0x333333 });
  const all = [shell, brown, ridge, crest, gold, black];
  const root = new THREE.Group();
  const turn = new THREE.Group();
  root.add(turn);
  const N = 7, L = 0.2;
  const base = new THREE.Group();
  base.position.y = 0.02;
  turn.add(base);
  // Broad, as all its sprite's views show: near half as wide as it is tall at the foot.
  const radius = (i) => 0.44 - i * 0.036;
  // The fringe of claws round the foot.
  for (let k = 0; k < 11; k++) {
    const a = ((k - 5) / 5) * deg(80);
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.13, 5), gold);
    c.position.set(Math.sin(a) * 0.44, 0.06, Math.cos(a) * 0.44);
    c.rotation.set(Math.cos(a) * deg(150), 0, -Math.sin(a) * deg(150));
    base.add(c);
  }
  // The tail: its foot runs back and curls up over itself in a ribbed coil, gold claws along the outside
  // of the curl (the side views' loop, the back views' spiral).
  const tail = new THREE.Mesh(tailCoil(0.2, 0.05), shell);
  tail.position.set(0, 0.04, -0.12);
  base.add(tail);
  for (let k = 0; k < 9; k++) {
    const t = 0.08 + k * 0.1, q = coilAt(t), out = q.clone().sub(new THREE.Vector3(0, COIL.cy, COIL.cz)).normalize();
    for (const sd of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2 * (1 - t * 0.5), 5), gold);
      c.position.set(sd * 0.11 * (1 - t * 0.6), q.y + out.y * 0.1 + 0.04, q.z + out.z * 0.1 - 0.12);
      c.lookAt(c.position.x + sd * 0.8, c.position.y + out.y, c.position.z + out.z);
      c.rotateX(Math.PI / 2);
      base.add(c);
    }
  }
  const joints = chain(base, N, L, (i, j) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius(i + 1), radius(i), L * 1.05, 16), shell);
    m.position.y = L / 2;
    j.add(m);
    // A raised rib at each plate's edge.
    const rib = new THREE.Mesh(new THREE.TorusGeometry(radius(i + 1) + 0.008, 0.016, 5, 18), brown);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = L;
    j.add(rib);
    // Yellow claw marks slanting down and out on the lower plates, a pair each side.
    if (i < 4)
      for (const sd of [-1, 1])
        for (let k = 0; k < 2; k++) {
          const a = sd * deg(28 + k * 30);
          const c = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.15, 0.025), gold);
          const r = (radius(i) + radius(i + 1)) / 2 + 0.008;
          c.position.set(Math.sin(a) * r, L * 0.5, Math.cos(a) * r);
          c.rotation.set(0, a, sd * deg(40));
          j.add(c);
        }
  });
  // On its back, a coiled relief: an oval ring with a knot in it (the back views).
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.028, 6, 18), brown);
  coil.scale.set(0.85, 1.5, 1);
  coil.position.set(0, L * 0.9, -radius(1) + 0.02);
  joints[1].add(coil);
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), shell);
  knot.scale.set(1, 1.5, 0.6);
  knot.position.set(0.02, L * 0.8, -radius(1) + 0.01);
  joints[1].add(knot);
  const top = joints[N - 1];
  // The throat: ribs down the front from the head to the chest.
  for (let k = 0; k < 6; k++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.1 - k * 0.006, 0.02, 5, 12, Math.PI), brown);
    rib.position.set(0, L - k * 0.05, radius(N) * 0.55);
    rib.rotation.set(deg(-8), 0, 0);
    rib.scale.set(1, 1, 1.4);
    top.add(rib);
  }
  const head = new THREE.Group();
  head.position.y = L + 0.02;
  head.scale.setScalar(1.45);
  top.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), brown);
  skull.scale.set(1.3, 0.85, 1);
  skull.position.y = 0.14;
  head.add(skull);
  // The hood swept up and back over it, a pale stripe down its middle (the back and side views).
  const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 14), brown);
  hoodBack.scale.set(1.05, 1.05, 1.55);
  hoodBack.position.set(0, 0.24, -0.17);
  hoodBack.rotation.x = deg(-18);
  head.add(hoodBack);
  const stripe = new THREE.Mesh(new THREE.SphereGeometry(0.224, 16, 12, -0.18, 0.36, 0, Math.PI * 0.75), ridge);
  stripe.scale.copy(hoodBack.scale);
  stripe.position.copy(hoodBack.position);
  stripe.rotation.set(deg(-18), Math.PI, 0);
  head.add(stripe);
  // The dark band across the face, with two yellow eyes; a ridge up the middle of the brow.
  const band = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 8, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.36, Math.PI * 0.22), black);
  band.scale.set(1.5, 0.95, 1.18);
  band.position.y = 0.14;
  head.add(band);
  const eyes = [];
  for (const sd of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd23a }));
    e.position.set(sd * 0.11, 0.15, 0.232);
    head.add(e);
    eyes.push(e);
    // A blue-grey line under each eye, and the fins of the crest over them.
    const cheek = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 4, 10, Math.PI * 0.4), crest);
    cheek.position.set(sd * 0.1, 0.17, 0.12);
    cheek.rotation.set(deg(-15), 0, sd > 0 ? deg(-110) : deg(-34));
    head.add(cheek);
    const fin = new THREE.Mesh(finGeometry(), crest);
    // On the head, not over it: from the front the crest caps the skull and droops at the sides over the
    // eyes, a little wider than the head; from the side it sweeps back from the brow (its sprite's views).
    fin.position.set(sd * 0.01, 0.2, 0.17);
    fin.scale.set(sd * 1.0, 1.15, 1.15);
    fin.rotation.set(deg(-6), 0, sd * deg(-20));
    head.add(fin);
  }
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.06), ridge);
  brow.position.set(0, 0.27, 0.16);
  brow.rotation.x = deg(-20);
  head.add(brow);
  // Tentacles from under the head: three a side, thin, in short capsules so they curve smoothly.
  const arms = [];
  // Seven segments each: every one is drawn on its own (they move), so fewer and longer keeps it cheap.
  const SEG = 7, SL = 0.22;
  for (const sd of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const holder = new THREE.Group();
      holder.position.set(sd * 0.2, L * 0.85, (k - 1) * 0.16 + 0.02);
      top.add(holder);
      const segs = chain(holder, SEG, SL, (i, j) => {
        // Thick at the root, tapering: its sprite's tentacles are heavy ropes, not wires.
        const r = Math.max(0.026, 0.078 - i * 0.008);
        const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, SL, 3, 8), i % 2 ? brown : shell);
        m.position.y = -SL / 2;
        j.add(m);
      });
      segs.forEach((j, i) => i > 0 && (j.position.y = -SL));
      arms.push({ s: sd, k, holder, segs });
    }
  return {
    object: root,
    pose(p) {
      const c = p.collapse ?? 0, reach = p.reach ?? 0, curl = p.curl ?? 0.2;
      turn.rotation.y = deg(p.ry ?? 0);
      bend(joints, { rx: (p.lean ?? 0) + c * 110, rz: (p.sway ?? 0) + c * 30, wave: p.wave ?? 0, phase: p.phase ?? 0 });
      root.position.y = -c * 0.12;
      head.rotation.set(deg(-(p.lean ?? 0) * 0.4 + c * 25), 0, 0);
      for (const a of arms) {
        // Out from the body, then each joint curling in toward the tip: loops when it strikes.
        // Fanned front to back, so from the side they loop out before and behind it.
        // Flared well out from the body, then hanging: from the front they spread wider than the crest.
        a.holder.rotation.set(deg((a.k - 1) * -34 - reach * 30), 0, deg(a.s * (55 + reach * 65 + (a.k - 1) * 9) * (1 - c * 0.6)));
        a.segs.forEach((j, i) => {
          if (i === 0) return;
          // Per joint as much again as the twelve short segments it had (12 / 7), so the whole bends as far.
          const K = 12 / SEG;
          const sw = Math.sin((p.phase ?? 0) + a.k + i * 0.6 * K) * (p.wave ?? 2) * 1.4 * K;
          // The front and back ones bend back down as they go, into hooks.
          j.rotation.set(deg((c * 5 + (a.k - 1) * (7 + curl * 4)) * K), 0, deg(a.s * (-(curl * i * K * 6) + sw - c * 7) * K));
        });
      }
      const g = p.eyes ?? 1;
      eyes.forEach((e) => e.scale.setScalar(Math.max(0.01, g)));
      for (const m of all) m.emissive?.setScalar((p.tint ?? 0) * 0.08);
    },
  };
}

// The wisp's sheet: idle 0, attack 1-3, hit 4, die 5-9, toward 0 10-12, away 13-16, left 17-20, right 21-24.
export const wispFrames = (() => {
  const f = { 0: { wave: 2 } };
  f[1] = { reach: 0.5, curl: 0.6, lean: -8, eyes: 1.3 };
  f[2] = { reach: 1, curl: 1, lean: 12, eyes: 1.7 };
  f[3] = { reach: 0.7, curl: 0.8, lean: 6, eyes: 1.4 };
  f[4] = { sway: -18, lean: -12, tint: 0.7, reach: 0.3 };
  [0.15, 0.4, 0.65, 0.88, 1].forEach((c, i) => (f[5 + i] = { collapse: c, eyes: [1, 0.8, 0.5, 0.25, 0.01][i], tint: i === 0 ? 0.5 : 0 }));
  const walk = (first, ry, n = 4, from = 0) => {
    for (let i = 0; i < n; i++) f[first + i] = merge({ ry, wave: 4, phase: ((i + from) / 4) * Math.PI * 2, sway: 5 * Math.sin(((i + from) / 4) * Math.PI * 2) });
  };
  walk(10, 0, 3, 1);
  walk(13, 180);
  walk(17, -90);
  walk(21, 90);
  return f;
})();
