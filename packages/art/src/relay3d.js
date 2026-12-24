// Relay Station's monsters in 3D, for trying them as live models in world levels. They follow the look of
// their Freedoom sprites (credited in the pack) in our own low-poly builds: the husk trooper and gunner are
// the soldier rig in two new looks (grunt.js), the brute a great grey worm and the wisp a tentacled thing
// on a ribbed body. Each pose list is in the order of its sprite sheet's cells, so the sheet's animations
// become the model's clips (models.js).
import * as THREE from 'three';
import { deg, mat, paint } from './kit.js';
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

/** Grey-blue hide with pale pink blotches and darker creases. */
function hide() {
  return paint(256, 256, (x, w, h) => {
    x.fillStyle = '#6d7b88';
    x.fillRect(0, 0, w, h);
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) {
      x.fillStyle = `rgba(${40 + r() * 30},${50 + r() * 30},${62 + r() * 30},0.35)`;
      x.beginPath();
      x.ellipse(r() * w, r() * h, 4 + r() * 14, 2 + r() * 6, r() * 3, 0, 7);
      x.fill();
    }
    for (let i = 0; i < 26; i++) {
      x.fillStyle = `rgba(214,${150 + r() * 20},${160 + r() * 20},0.8)`;
      x.beginPath();
      x.ellipse(r() * w, r() * h, 3 + r() * 6, 8 + r() * 14, 0, 0, 7);
      x.fill();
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

/**
 * The brute: a squat, heavy worm rising from a bulging base, its head a blunt dome whose face is five petals
 * that close over the mouth and open into a star of teeth to bite, spines along its sides. Pose: lean
 * (forward +), sway (to its left +), wave (side to side, degrees per segment), phase, mouth (0 to 1: petals
 * open), collapse (0 to 1: slumped into a heap), ry (facing), tint (flash when hit).
 */
export function buildBrute() {
  const skin = mat({ map: hide(), shininess: 30, specular: 0x333a40 });
  const dark = mat({ color: 0x232a30, shininess: 20 });
  const bone = mat({ color: 0xcfc6b0, shininess: 40 });
  const inner = mat({ color: 0x5a3a34, shininess: 10 });
  const all = [skin, dark, bone, inner];
  const root = new THREE.Group();
  const turn = new THREE.Group();
  root.add(turn);
  // The bulge it rests on, swelling out to its right.
  const bulge = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 12), skin);
  bulge.scale.set(1.2, 0.62, 1);
  bulge.position.set(0.12, 0.3, 0);
  turn.add(bulge);
  const base = new THREE.Group();
  base.position.set(0, 0.42, 0);
  turn.add(base);
  const N = 7, L = 0.24;
  const radius = (i) => 0.43 - i * 0.012;
  const joints = chain(base, N, L, (i, j) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(radius(i), 16, 10), skin);
    m.scale.set(1, 0.85, 0.95);
    m.position.y = L / 2;
    j.add(m);
    if (i > 0 && i % 2 === 1)
      for (const s of [-1, 1]) {
        const spine = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 5), dark);
        spine.position.set(s * radius(i) * 0.95, L / 2, -0.06);
        spine.rotation.z = -s * deg(65);
        j.add(spine);
      }
  });
  // The head on the end, facing the camera (+z).
  const head = new THREE.Group();
  head.position.y = L;
  joints[N - 1].add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 12), skin);
  skull.scale.set(1.05, 0.95, 0.9);
  skull.position.y = 0.22;
  head.add(skull);
  const mouth = new THREE.Group();
  mouth.position.set(0, 0.2, 0.3);
  head.add(mouth);
  const throat = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), inner);
  throat.position.z = 0.02;
  mouth.add(throat);
  for (let k = 0; k < 12; k++) {
    // A ring of small teeth round the throat, seen when the petals open.
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.09, 4), bone);
    const a = (k / 12) * Math.PI * 2;
    t.position.set(Math.sin(a) * 0.17, Math.cos(a) * 0.17, 0.04);
    t.rotation.z = -a + Math.PI;
    mouth.add(t);
  }
  // Five petals: shut, they meet in a blunt point over the mouth; open, they spread flat into a star.
  const petals = [];
  for (let k = 0; k < 5; k++) {
    const pivot = new THREE.Group();
    pivot.rotation.z = (k / 5) * Math.PI * 2;
    mouth.add(pivot);
    const hinge = new THREE.Group();
    hinge.position.y = 0.2;
    pivot.add(hinge);
    const petal = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.36, 4), skin);
    petal.scale.set(1, 1, 0.35);
    petal.position.y = 0.18;
    hinge.add(petal);
    for (const side of [-1, 1]) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.07, 4), bone);
      tooth.position.set(side * 0.06, 0.12, 0.04);
      tooth.rotation.x = deg(90);
      hinge.add(tooth);
    }
    petals.push(hinge);
  }
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mat({ color: 0xd8b84a, emissive: 0x4a3a10 }));
    eye.position.set(s * 0.26, 0.42, 0.26);
    head.add(eye);
    all.push(eye.material);
    // Ragged feelers off the sides of the head.
    for (let k = 0; k < 2; k++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.34, 4), dark);
      f.position.set(s * 0.42, 0.1 + k * 0.2, 0);
      f.rotation.z = -s * deg(70 + k * 25);
      head.add(f);
    }
  }
  return {
    object: root,
    pose(p) {
      const c = p.collapse ?? 0;
      turn.rotation.y = deg(p.ry ?? 0);
      bend(joints, { rx: (p.lean ?? 0) + c * 170, rz: (p.sway ?? 0) + c * 50, wave: p.wave ?? 0, phase: p.phase ?? 0, waveX: c * 4 });
      head.rotation.set(deg(-(p.lean ?? 0) * 0.3 - (p.mouth ?? 0) * 12 + c * 20), 0, 0);
      const o = p.mouth ?? 0;
      petals.forEach((h) => h.rotation.set(deg(100 - o * 95), 0, 0));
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
  crawl(18, -90, { lean: 30 });
  crawl(22, 90, { lean: 30 });
  return f;
})();

/** Brown chitin, ribbed: dark grooves between the plates. With chevrons: yellow V marks on each plate. */
function chitin(chevrons) {
  return paint(128, 128, (x, w, h) => {
    x.fillStyle = '#3e2f22';
    x.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      x.fillStyle = 'rgba(0,0,0,0.45)';
      x.fillRect(0, y, w, 3);
      x.fillStyle = 'rgba(120,96,70,0.5)';
      x.fillRect(0, y + 4, w, 2);
      if (chevrons)
        for (let cx = 8; cx < w; cx += 16) {
          x.strokeStyle = '#c29a2e';
          x.lineWidth = 3;
          x.beginPath();
          x.moveTo(cx - 6, y + 6);
          x.lineTo(cx, y + 12);
          x.lineTo(cx + 6, y + 6);
          x.stroke();
        }
    }
  });
}

/**
 * The wisp: a ribbed body, narrow at the top and broad at the bottom with yellow chevrons low down, a wide
 * flat hood with blue-grey crests at its corners and two glowing yellow eyes, and long tentacles from its
 * shoulders that hang to the ground and curl up into loops to strike. Pose: lean, sway, wave, phase, reach
 * (0 to 1: tentacles up and out), curl (0 to 1: tips curled in), eyes (glow scale), collapse, ry, tint.
 */
export function buildWisp() {
  const shell = mat({ map: chitin(false), shininess: 35, specular: 0x3a3020 });
  const marked = mat({ map: chitin(true), shininess: 35, specular: 0x3a3020 });
  const brown = mat({ color: 0x4a3828, shininess: 25 });
  const crest = mat({ color: 0x5f7486, shininess: 30 });
  const all = [shell, marked, brown, crest];
  const root = new THREE.Group();
  const turn = new THREE.Group();
  root.add(turn);
  const N = 7, L = 0.2;
  const base = new THREE.Group();
  base.position.y = 0.02;
  turn.add(base);
  const radius = (i) => 0.32 - i * 0.024;
  const joints = chain(base, N, L, (i, j) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius(i + 1), radius(i), L * 1.05, 14), i < 4 ? marked : shell);
    m.position.y = L / 2;
    j.add(m);
  });
  const top = joints[N - 1];
  const head = new THREE.Group();
  head.position.y = L;
  top.add(head);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 12), brown);
  hood.scale.set(1.8, 0.62, 0.8);
  hood.position.y = 0.16;
  head.add(hood);
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), crest);
    c.scale.set(1.4, 0.55, 0.9);
    c.position.set(s * 0.32, 0.27, -0.02);
    c.rotation.z = -s * 0.25;
    head.add(c);
  }
  const eyes = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd23a }));
    e.position.set(s * 0.17, 0.15, 0.22);
    head.add(e);
    eyes.push(e);
  }
  // A ribbed snout under the eyes, down to the chest.
  for (let k = 0; k < 5; k++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.11 - k * 0.012, 0.018, 5, 12, Math.PI), shell);
    rib.position.set(0, 0.06 - k * 0.06, 0.18 - k * 0.01);
    rib.rotation.x = deg(-15);
    head.add(rib);
  }
  // Tentacles from the shoulders: three a side.
  const arms = [];
  for (const s of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const holder = new THREE.Group();
      holder.position.set(s * 0.2, L * 0.6, (k - 1) * 0.1);
      top.add(holder);
      const segs = chain(holder, 8, 0.17, (i, j) => {
        const r = 0.065 - i * 0.0065;
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.85, r, 0.18, 7), brown);
        m.position.y = -0.085;
        j.add(m);
      });
      segs.forEach((j, i) => i > 0 && (j.position.y = -0.17));
      arms.push({ s, k, holder, segs });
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
        a.holder.rotation.set(deg((a.k - 1) * 14 - reach * 30), 0, deg(a.s * (22 + reach * 100 + (a.k - 1) * 10) * (1 - c * 0.6)));
        a.segs.forEach((j, i) => {
          if (i === 0) return;
          const sw = Math.sin((p.phase ?? 0) + a.k + i * 0.8) * (p.wave ?? 2) * 2;
          j.rotation.set(deg(c * 8), 0, deg(a.s * (-(curl * i * 9) + sw - c * 10)));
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
