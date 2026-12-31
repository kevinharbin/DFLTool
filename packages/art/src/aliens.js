// The aliens: a set of our own creatures for any pack. The skitter (a six-legged runner that lunges), the
// stalker (a tall biped with a bio-launcher), the drifter (a floating bell that trails tendrils), the spore
// pod (a growth that bursts when shot), the Hive Mother (their boss), their spit, and the Lancer (their
// weapon, as a pickup). One palette for them all: violet shell with a blue sheen, pale bone, and cyan and
// amber glows; never green or red (the laser detector reads red as a shot) and no blood: they fall apart
// into motes. Each build faces +z with its feet at y 0 (the drifter, spit and Lancer centered), and each
// frame list is in its sheet's cell order (sheets.js), so the sheets' animations become the models' clips.
import * as THREE from 'three';
import { deg, limb, mat, paint, rng } from './kit.js';

const TAU = Math.PI * 2;

/** Violet shell plates with a blue-cyan sheen, dark seams and pale flecks. */
function shellTex(seed, base = '#4c3d70') {
  return paint(256, 256, (x, w, h) => {
    x.fillStyle = base;
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 26; i++) {
      x.strokeStyle = `rgba(110,210,240,${0.06 + r() * 0.1})`;
      x.lineWidth = 6 + r() * 14;
      x.beginPath();
      x.moveTo(r() * w, 0);
      x.bezierCurveTo(r() * w, h * 0.3, r() * w, h * 0.7, r() * w, h);
      x.stroke();
    }
    x.strokeStyle = 'rgba(18,10,30,0.6)';
    x.lineWidth = 3;
    for (let k = 1; k < 5; k++) {
      x.beginPath();
      x.moveTo(0, (k / 5) * h + (r() - 0.5) * 10);
      x.quadraticCurveTo(w / 2, (k / 5) * h + 14, w, (k / 5) * h + (r() - 0.5) * 10);
      x.stroke();
    }
    for (let i = 0; i < 120; i++) {
      x.fillStyle = `rgba(220,210,240,${0.08 + r() * 0.15})`;
      x.fillRect(r() * w, r() * h, 2, 2);
    }
  });
}

/** Pale lavender flesh with faint darker veins. */
function fleshTex(seed) {
  return paint(128, 128, (x, w, h) => {
    x.fillStyle = '#a898bc';
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let i = 0; i < 40; i++) {
      x.strokeStyle = `rgba(70,50,100,${0.15 + r() * 0.2})`;
      x.lineWidth = 1 + r() * 2;
      x.beginPath();
      const sx = r() * w, sy = r() * h;
      x.moveTo(sx, sy);
      x.quadraticCurveTo(sx + r() * 30 - 15, sy + r() * 30 - 15, sx + r() * 40 - 20, sy + r() * 40 - 20);
      x.stroke();
    }
  });
}

function palette(seed) {
  const shell = mat({ map: shellTex(seed), shininess: 80, specular: 0x6a90b0 });
  const flesh = mat({ map: fleshTex(seed + 1), shininess: 24, specular: 0x3a3450 });
  const bone = mat({ color: 0xd6cfc0, shininess: 45, specular: 0x555555 });
  const dark = mat({ color: 0x1e1628, shininess: 50, specular: 0x444466 });
  const cyan = new THREE.MeshBasicMaterial({ color: 0x4ae4ff });
  const amber = new THREE.MeshBasicMaterial({ color: 0xffb84a });
  return { shell, flesh, bone, dark, cyan, amber, all: [shell, flesh, bone, dark] };
}

/** The sheets' view of a ground creature: turned a little and seen from a little above, as the drone is. */
const VIEW = { x: 10, y: 22 };
const tintAll = (all, t) => all.forEach((m) => m.emissive.setScalar((t ?? 0) * 0.08));
const show = (o, on, k = 1) => o.scale.setScalar(on ? k : 0.001);

/** A soft glow, additive: brightens what is behind it. */
function glow(color, size) {
  const tex = paint(128, 128, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, color(0.85));
    g.addColorStop(0.6, color(0.25));
    g.addColorStop(1, color(0));
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  });
  // A sprite, as the drone's glows are: drawn in the sheets, left out of the 3D models (a flat card there
  // would show as an opaque disc). Held in a group so it scales with its parent and can be hidden by scale.
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sprite.scale.set(size, size, 1);
  const g = new THREE.Group();
  g.add(sprite);
  g.material = sprite.material;
  return g;
}
const cyanGlow = (s) => glow((a) => `rgba(70,220,255,${a})`, s);

/** A curved horn or claw: a cone bent along its length. */
function horn(r, len, bendAmt, material, seg = 8) {
  const g = new THREE.ConeGeometry(r, len, seg, 8);
  g.translate(0, len / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / len;
    p.setZ(i, p.getZ(i) + bendAmt * t * t * len);
  }
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

/**
 * Spider-style legs round a body: each from its hip, the thigh up and out, the shin steeply down to the
 * floor. dirs: [side, forward] per leg. Returns a poser: (phase, stride, lift, curl).
 */
function legs(parent, P, dirs, { hipY, hipR, thigh, shin, r, up = 34, down = 66 }) {
  const out = dirs.map(([s, f], i) => {
    const hip = new THREE.Group();
    const len = Math.hypot(s, f);
    hip.position.set((s / len) * hipR.x, hipY, (f / len) * hipR.z);
    const yaw = Math.atan2(-f, s);
    hip.rotation.y = yaw;
    parent.add(hip);
    const th = new THREE.Group();
    hip.add(th);
    const tm = new THREE.Mesh(new THREE.CapsuleGeometry(r, thigh - r * 2, 4, 8).rotateZ(-Math.PI / 2).translate(thigh / 2, 0, 0), P.shell);
    th.add(tm);
    const knee = new THREE.Group();
    knee.position.x = thigh;
    th.add(knee);
    knee.add(new THREE.Mesh(new THREE.SphereGeometry(r * 1.25, 10, 8), P.flesh));
    const sm = new THREE.Mesh(new THREE.ConeGeometry(r * 0.9, shin, 8).rotateZ(Math.PI / 2).translate(shin / 2, 0, 0), P.shell);
    knee.add(sm);
    const spur = horn(r * 0.5, r * 3, 0.3, P.bone);
    spur.rotation.z = -Math.PI / 2 + 0.6;
    spur.position.set(shin * 0.3, r * 0.6, 0);
    knee.add(spur);
    return { hip, th, knee, yaw, pair: i % 2 ? Math.PI : 0, f };
  });
  return (phase = 0, stride = 0, lift = 0, curl = 0) =>
    out.forEach((l) => {
      const a = phase + l.pair;
      const raise = stride * Math.max(0, Math.sin(a)) * 16;
      l.hip.rotation.y = l.yaw + deg(stride * Math.cos(a) * 14 * Math.sign(l.f || 1));
      l.th.rotation.z = deg(up + raise + lift * (l.f > 0 ? 30 : 0) + curl * 40);
      l.knee.rotation.z = deg(-(up + down) - raise * 0.5 - curl * 50 - lift * (l.f > 0 ? 40 : 0));
    });
}

// ---------------------------------------------------------------------------------------------------------
/**
 * The skitter: a low six-legged runner the size of a big dog. A ridged shell over a long abdomen with a
 * raised tail spike, a wedge head with a cluster of cyan eyes (its weak point) and two hooked mandibles.
 * Pose: ry, walk (phase), stride, rear (0 to 1: front up), jaw (0 to 1), lunge (m forward), curl (0 to 1:
 * dead, legs folded under, body down), tint.
 */
export function buildSkitter() {
  const P = palette(51);
  const root = new THREE.Group();
  root.rotation.set(deg(VIEW.x), deg(VIEW.y), 0, 'YXZ');
  const turn = new THREE.Group();
  root.add(turn);
  const body = new THREE.Group();
  turn.add(body);
  const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 12), P.shell);
  thorax.scale.set(1.05, 0.72, 1.15);
  thorax.position.set(0, 0.5, 0.12);
  body.add(thorax);
  // The abdomen: overlapping plates, smaller toward the tail, rising to the spike.
  for (let k = 0; k < 5; k++) {
    const pl = new THREE.Mesh(new THREE.SphereGeometry(0.42 - k * 0.05, 16, 10), k % 2 ? P.shell : P.flesh);
    pl.scale.set(1, 0.62, 0.7);
    pl.position.set(0, 0.52 + k * 0.05, -0.22 - k * 0.2);
    body.add(pl);
  }
  const tail = horn(0.07, 0.45, -0.5, P.bone);
  tail.rotation.x = -0.9;
  tail.position.set(0, 0.72, -1.05);
  body.add(tail);
  for (let k = 0; k < 3; k++) {
    const sp = horn(0.04, 0.18, -0.4, P.bone);
    sp.position.set(0, 0.68 + k * 0.04, 0.0 - k * 0.3);
    sp.rotation.x = -0.4;
    body.add(sp);
  }
  // The head: a wedge, the eye cluster on top of its snout, mandibles under it.
  const head = new THREE.Group();
  head.position.set(0, 0.5, 0.56);
  head.scale.setScalar(1.35);
  body.add(head);
  const skull = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 6), P.shell);
  skull.rotation.x = Math.PI / 2;
  skull.scale.set(1, 1, 0.65);
  skull.position.z = 0.16;
  head.add(skull);
  const eyes = new THREE.Group();
  head.add(eyes);
  for (const [x, y, z, r] of [[0, 0.1, 0.18, 0.06], [-0.08, 0.06, 0.13, 0.045], [0.08, 0.06, 0.13, 0.045], [-0.12, 0.02, 0.05, 0.03], [0.12, 0.02, 0.05, 0.03]]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), P.cyan);
    e.position.set(x, y, z);
    eyes.add(e);
  }
  const eg = cyanGlow(0.45);
  eg.position.set(0, 0.08, 0.24);
  eyes.add(eg);
  const jaws = [];
  for (const s of [-1, 1]) {
    const j = new THREE.Group();
    j.position.set(s * 0.1, -0.06, 0.28);
    head.add(j);
    const m = horn(0.035, 0.24, 0.0, P.bone);
    m.rotation.set(Math.PI / 2 - 0.2, 0, -s * 0.5);
    j.add(m);
    jaws.push({ s, j });
  }
  const poseLegs = legs(body, P, [[1, 0.8], [-1, 0.8], [1, 0], [-1, 0], [1, -0.8], [-1, -0.8]], { hipY: 0.45, hipR: { x: 0.34, z: 0.36 }, thigh: 0.36, shin: 0.56, r: 0.055, up: 40, down: 76 });
  return {
    object: root,
    pose(p) {
      const c = p.curl ?? 0, rear = p.rear ?? 0;
      turn.rotation.y = deg(p.ry ?? 0);
      body.position.set(0, -c * 0.17 + (p.stride ? 0.03 * Math.abs(Math.sin(p.walk ?? 0)) : 0), p.lunge ?? 0);
      body.rotation.set(deg(-rear * 24 + c * 6), 0, deg(c * 14));
      head.rotation.x = deg(rear * 18 - (p.jaw ?? 0) * 6);
      jaws.forEach(({ s, j }) => (j.rotation.y = deg(s * (p.jaw ?? 0) * 35)));
      show(eyes, true, 1 - c * 0.5);
      eg.material.opacity = 1 - c * 0.9;
      poseLegs(p.walk ?? 0, p.stride ?? 0, rear, c);
      tintAll(P.all, p.tint);
    },
  };
}
// Sheet (8 columns): idle 0-3, attack 4-9, hit 10-12, die 13-20, run left 21-24, right 25-28, toward 29-32,
// away 33-36.
export const skitterFrames = (() => {
  const f = {};
  for (let i = 0; i < 4; i++) f[i] = { jaw: 0.2 + 0.2 * Math.sin((i / 4) * TAU), walk: (i / 4) * TAU, stride: 0.15 };
  [{ rear: 0.3, jaw: 0.3 }, { rear: 0.7, jaw: 0.7 }, { rear: 1, jaw: 1 }, { rear: 0.4, jaw: 1, lunge: 0.35 }, { rear: 0, jaw: 0.6, lunge: 0.4 }, { rear: 0, jaw: 0.2, lunge: 0.1 }].forEach((p, i) => (f[4 + i] = p));
  [{ tint: 0.8, rear: 0.4, jaw: 1 }, { tint: 0.4, rear: 0.2, jaw: 0.6 }, { jaw: 0.2 }].forEach((p, i) => (f[10 + i] = p));
  [0.1, 0.25, 0.4, 0.55, 0.7, 0.82, 0.93, 1].forEach((c, i) => (f[13 + i] = { curl: c, jaw: 1 - c * 0.5, rear: i < 2 ? 0.5 : 0, tint: i < 2 ? 0.5 : 0 }));
  const run = (first, ry) => {
    for (let i = 0; i < 4; i++) f[first + i] = { ry, walk: (i / 4) * TAU, stride: 1.2, jaw: 0.3 };
  };
  run(21, -90);
  run(25, 90);
  run(29, 0);
  run(33, 180);
  return f;
})();

// ---------------------------------------------------------------------------------------------------------
/**
 * The stalker: a tall, thin biped on bird-like legs, a hunched ribbed torso, a long swept-back crested head
 * with a cyan eye slit (its weak point), shoulder spines, and a bone-and-shell bio-launcher held in both
 * hands, its muzzle glowing cyan. Pose: ry, walk (phase), stride, aim (0 to 1: launcher raised), fire (muzzle
 * flare), recoil, flinch, fall (0 to 1: dead, knees buckling then toppling sideways), tint.
 */
export function buildStalker() {
  const P = palette(61);
  const root = new THREE.Group();
  root.rotation.set(deg(VIEW.x), deg(VIEW.y), 0, 'YXZ');
  const turn = new THREE.Group();
  root.add(turn);
  const fallPivot = new THREE.Group();
  turn.add(fallPivot);
  const pelvis = new THREE.Group();
  pelvis.position.y = 1.32;
  fallPivot.add(pelvis);
  const hips = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), P.shell);
  hips.scale.set(1.3, 0.8, 1);
  pelvis.add(hips);
  // Legs: thigh forward, shin back, the long foot forward again, three toes.
  const legsG = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.16, 0, 0);
    pelvis.add(hip);
    hip.add(limb(0.11, 0.075, 0.55, P.shell));
    const knee = new THREE.Group();
    knee.position.y = -0.55;
    hip.add(knee);
    knee.add(limb(0.07, 0.05, 0.55, P.flesh));
    const kspur = horn(0.03, 0.16, -0.2, P.bone);
    kspur.rotation.x = Math.PI / 2 + 0.6;
    knee.add(kspur);
    const ankle = new THREE.Group();
    ankle.position.y = -0.55;
    knee.add(ankle);
    ankle.add(limb(0.055, 0.045, 0.45, P.shell));
    const foot = new THREE.Group();
    foot.position.y = -0.45;
    ankle.add(foot);
    for (const a of [-0.35, 0, 0.35]) {
      const toe = horn(0.025, 0.2, 0.3, P.bone);
      toe.rotation.set(Math.PI / 2 - 0.2, a, 0);
      foot.add(toe);
    }
    legsG.push({ s, hip, knee, ankle, foot });
  }
  // The torso: a narrow waist, a ribbed chest, leaning forward.
  const spine = new THREE.Group();
  pelvis.add(spine);
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.3, 10), P.flesh);
  waist.position.y = 0.17;
  spine.add(waist);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), P.shell);
  chest.scale.set(1.25, 1.3, 0.85);
  chest.position.y = 0.55;
  spine.add(chest);
  for (let k = 0; k < 4; k++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.2 - k * 0.015, 0.022, 6, 16, Math.PI), P.bone);
    rib.rotation.set(0, 0, Math.PI);
    rib.rotation.x = 0;
    rib.position.set(0, 0.42 + k * 0.1, 0.06);
    rib.scale.set(1.1, 0.5, 1.2);
    spine.add(rib);
  }
  for (const s of [-1, 1]) {
    const sp = horn(0.04, 0.32, -0.6, P.bone);
    sp.position.set(s * 0.22, 0.78, -0.05);
    sp.rotation.set(-0.3, 0, -s * 0.5);
    spine.add(sp);
  }
  // The head on a long neck: swept back to a crest, the eye slit across its front.
  const neck = new THREE.Group();
  neck.position.y = 0.85;
  spine.add(neck);
  const throat = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.2, 8), P.flesh);
  throat.position.y = 0.08;
  neck.add(throat);
  const head = new THREE.Group();
  head.position.set(0, 0.22, 0.02);
  neck.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), P.shell);
  skull.scale.set(0.9, 1, 1.2);
  head.add(skull);
  const crest = horn(0.1, 0.55, -0.9, P.shell);
  crest.rotation.x = -1.2;
  crest.position.set(0, 0.06, -0.06);
  head.add(crest);
  const slit = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.03), P.cyan);
  slit.position.set(0, 0.02, 0.15);
  head.add(slit);
  const sg = cyanGlow(0.35);
  sg.scale.set(1.3, 0.6, 1);
  sg.position.set(0, 0.02, 0.18);
  head.add(sg);
  const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 6), P.bone);
  jaw.rotation.x = Math.PI / 2 + 0.6;
  jaw.position.set(0, -0.08, 0.1);
  head.add(jaw);
  // The arms and the launcher in both hands.
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.27, 0.72, 0);
    spine.add(sh);
    sh.add(limb(0.065, 0.05, 0.38, P.flesh));
    const el = new THREE.Group();
    el.position.y = -0.38;
    sh.add(el);
    el.add(limb(0.055, 0.045, 0.36, P.shell));
    arms.push({ s, sh, el });
  }
  const gun = new THREE.Group();
  gun.position.set(0.06, 0.42, 0.3);
  spine.add(gun);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.75, 10), P.bone);
  tube.rotation.x = Math.PI / 2;
  gun.add(tube);
  const sac = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), P.shell);
  sac.scale.set(1, 0.8, 1.4);
  sac.position.set(0, 0.09, -0.12);
  gun.add(sac);
  for (let k = 0; k < 3; k++) {
    const vein = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 4, 10), P.amber);
    vein.position.z = -0.2 + k * 0.14;
    gun.add(vein);
  }
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), P.cyan);
  muzzle.position.z = 0.39;
  gun.add(muzzle);
  const flare = cyanGlow(0.6);
  flare.position.z = 0.45;
  gun.add(flare);
  return {
    object: root,
    pose(p) {
      const fl = p.fall ?? 0, aim = p.aim ?? 0, ph = p.walk ?? 0, st = p.stride ?? 0;
      turn.rotation.y = deg(p.ry ?? 0);
      // Dead: knees buckle (first half), then it falls back onto its back.
      const buckle = Math.min(1, fl * 2), topple = Math.max(0, fl * 2 - 1);
      fallPivot.rotation.x = deg(-topple * 84);
      fallPivot.position.z = -topple * 0.3;
      pelvis.position.y = 1.32 - buckle * 0.55 + (st ? 0.04 * Math.abs(Math.cos(ph)) : 0);
      legsG.forEach((l, i) => {
        const a = ph + (i ? Math.PI : 0);
        const swing = st * Math.sin(a) * 26;
        const lift = st * Math.max(0, Math.cos(a)) * 22;
        l.hip.rotation.x = deg(-35 - swing - lift * 0.5 - buckle * 40);
        l.knee.rotation.x = deg(75 + lift + buckle * 60);
        l.ankle.rotation.x = deg(-55 - lift * 0.6 - buckle * 30);
        l.foot.rotation.x = deg(15 + swing * 0.3);
      });
      spine.rotation.set(deg(18 - aim * 8 + buckle * 25 + (p.flinch ?? 0) * -15), 0, 0);
      neck.rotation.set(deg(-18 + aim * 6), 0, 0);
      head.rotation.set(deg(10 - aim * 6 + (p.flinch ?? 0) * -20), 0, 0);
      // The launcher: low at the hip, raised to the shoulder to fire.
      gun.position.set(0.06, 0.42 + aim * 0.18, 0.3 - (p.recoil ?? 0) * 0.08);
      gun.rotation.set(deg(10 - aim * 14), 0, 0);
      arms.forEach(({ s, sh, el }) => {
        sh.rotation.set(deg(-40 - aim * 35), 0, deg(s * (12 - aim * 6) - (s > 0 ? 18 : -8)));
        el.rotation.set(deg(-50 + aim * 10), 0, 0);
      });
      show(flare, !!p.fire, 1.2);
      muzzle.scale.setScalar(p.fire ? 1.5 : 1);
      tintAll(P.all, p.tint);
    },
  };
}
// Sheet (10 columns, the grunt's cell): idle 0-3, attack 4-9, hit 10-12, die 13-20, walk left 21-26, right
// 27-32, toward 33-38, away 39-44.
export const stalkerFrames = (() => {
  const f = {};
  for (let i = 0; i < 4; i++) f[i] = { walk: (i / 4) * TAU, stride: 0.06, aim: 0.05 * Math.sin((i / 4) * TAU) };
  [{ aim: 0.4 }, { aim: 0.8 }, { aim: 1 }, { aim: 1, fire: true, recoil: 1 }, { aim: 1, recoil: 0.4 }, { aim: 0.6 }].forEach((p, i) => (f[4 + i] = p));
  [{ tint: 0.8, flinch: 1 }, { tint: 0.4, flinch: 0.5 }, { flinch: 0.1 }].forEach((p, i) => (f[10 + i] = p));
  [0.08, 0.2, 0.35, 0.5, 0.64, 0.78, 0.9, 1].forEach((v, i) => (f[13 + i] = { fall: v, flinch: i < 3 ? 1 : 0, tint: i < 2 ? 0.5 : 0 }));
  const walk = (first, ry) => {
    for (let i = 0; i < 6; i++) f[first + i] = { ry, walk: (i / 6) * TAU, stride: 1 };
  };
  walk(21, -90);
  walk(27, 90);
  walk(33, 0);
  walk(39, 180);
  return f;
})();

// ---------------------------------------------------------------------------------------------------------
/**
 * The drifter: a floating bell, violet with an amber-spotted rim and a frilled skirt, a glowing cyan core
 * inside (its weak point), six trailing tendrils and two long barbed arms. Centered on the origin. Pose:
 * pulse (-1 to 1: bell squeezed to spread), sway (phase), core (glow, 0 to 2), fire (a flare under the bell),
 * lean ([x, z] degrees: the way it drifts), limp (0 to 1: dead, deflating, tendrils hanging), tint.
 */
export function buildDrifter() {
  const P = palette(71);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const bellG = new THREE.Group();
  bellG.position.y = 0.3;
  body.add(bellG);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 14, 0, TAU, 0, Math.PI * 0.55), P.shell);
  bell.material.side = THREE.DoubleSide;
  bellG.add(bell);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.02, 4, 16, Math.PI * 0.5), P.bone);
    rib.rotation.set(0, a, Math.PI / 2);
    bellG.add(rib);
    const spot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), P.amber);
    spot.position.set(Math.cos(a) * 0.53, -0.08, Math.sin(a) * 0.53);
    bellG.add(spot);
  }
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 0.16, 24, 1, true), P.flesh);
  skirt.material.side = THREE.DoubleSide;
  skirt.position.y = -0.1;
  bellG.add(skirt);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), P.cyan);
  core.position.y = 0.05;
  bellG.add(core);
  const cg = cyanGlow(0.9);
  cg.position.set(0, 0.05, 0.4);
  bellG.add(cg);
  const flare = cyanGlow(0.7);
  flare.position.set(0, -0.28, 0.35);
  bellG.add(flare);
  // Tendrils: chains of short segments hanging from under the rim, each joint swaying.
  const chains = [];
  const tendril = (x, z, n, seg, r, mat, barbs) => {
    let parent = bellG;
    const joints = [];
    for (let i = 0; i < n; i++) {
      const j = new THREE.Group();
      if (i === 0) j.position.set(x, -0.12, z);
      else j.position.y = -seg;
      parent.add(j);
      j.add(new THREE.Mesh(new THREE.CapsuleGeometry(r * (1 - i / (n + 2)), seg, 3, 6).translate(0, -seg / 2, 0), mat));
      if (barbs && i % 2) {
        const b = horn(r * 0.6, r * 4, 0.3, P.bone);
        b.rotation.x = Math.PI / 2 + 0.4;
        j.add(b);
      }
      joints.push(j);
      parent = j;
    }
    return joints;
  };
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + 0.3;
    chains.push({ joints: tendril(Math.cos(a) * 0.32, Math.sin(a) * 0.32, 6, 0.13, 0.03, P.flesh, false), phase: k * 1.1, weight: 1 });
  }
  for (const s of [-1, 1]) chains.push({ joints: tendril(s * 0.2, 0.18, 7, 0.16, 0.045, P.shell, true), phase: s, weight: 1.6, arm: s });
  return {
    object: root,
    pose(p) {
      const lp = p.limp ?? 0, pu = (p.pulse ?? 0) * (1 - lp), sw = p.sway ?? 0;
      bellG.scale.set(1 + pu * 0.12 + lp * 0.15, (1 - pu * 0.16) * (1 - lp * 0.45), 1 + pu * 0.12 + lp * 0.15);
      const [lx, lz] = p.lean ?? [0, 0];
      body.rotation.set(deg(lz + lp * 20), 0, deg(lx + lp * 12));
      body.position.y = -lp * 0.25;
      const c = (p.core ?? 1) * (1 - lp * 0.85);
      core.scale.setScalar(0.8 + 0.25 * Math.min(2, c));
      cg.material.opacity = Math.min(1, c * 0.7);
      show(flare, !!p.fire, 1.3);
      chains.forEach((ch) => {
        ch.joints.forEach((j, i) => {
          const amp = (1 - lp * 0.8) * (6 + i * 3) * ch.weight;
          j.rotation.set(deg(amp * Math.sin(sw + ch.phase + i * 0.6) - lz * 0.4 * (i ? 1 : 0) + (ch.arm && p.fire ? -25 : 0)), 0, deg(amp * 0.6 * Math.cos(sw * 0.8 + ch.phase + i * 0.5) - lx * 0.4 * (i ? 1 : 0)));
        });
      });
      tintAll(P.all, p.tint);
    },
  };
}
// Sheet (8 columns): idle 0-7, attack 8-13, hit 14-16, die 17-24, fly left 25-28, right 29-32, toward 33-36,
// away 37-40.
export const drifterFrames = (() => {
  const f = {};
  for (let i = 0; i < 8; i++) f[i] = { pulse: Math.sin((i / 8) * TAU), sway: (i / 8) * TAU, core: 1 + 0.2 * Math.sin((i / 8) * TAU) };
  [{ pulse: 0.6, core: 1.4 }, { pulse: 1, core: 1.8 }, { pulse: -0.6, core: 2, fire: true }, { pulse: -1, core: 1.4, fire: true }, { pulse: -0.2, core: 1.1 }, { pulse: 0.3, core: 1 }].forEach((p, i) => (f[8 + i] = { ...p, sway: i * 0.8 }));
  [{ tint: 0.8, pulse: 1, lean: [14, -10], core: 0.4 }, { tint: 0.4, pulse: 0.4, lean: [-6, 4], core: 0.8 }, { lean: [2, 0] }].forEach((p, i) => (f[14 + i] = { ...p, sway: 1 + i }));
  [0.1, 0.25, 0.4, 0.55, 0.7, 0.82, 0.93, 1].forEach((v, i) => (f[17 + i] = { limp: v, sway: 2 + i * 0.4, tint: i < 2 ? 0.5 : 0, core: i % 2 ? 0.3 : 0.8 }));
  const fly = (first, lean) => {
    for (let i = 0; i < 4; i++) f[first + i] = { lean, pulse: Math.sin((i / 4) * TAU), sway: (i / 4) * TAU };
  };
  fly(25, [14, 0]);
  fly(29, [-14, 0]);
  fly(33, [0, 14]);
  fly(37, [0, -12]);
  return f;
})();

// ---------------------------------------------------------------------------------------------------------
/**
 * The spore pod: a growth as tall as a man on a knot of roots, bone ribs round a pale membrane with amber
 * veins and a cyan glow inside. Shot, it bursts: its four petals split open and the glow flashes out.
 * Pose: pulse (-1 to 1), shake (degrees), open (0 to 1), flash (0 to 1), spent (0 to 1: the glow gone), tint.
 */
export function buildSporePod() {
  const P = palette(81);
  // The membrane: pale lavender with amber veins up it, a little cyan showing through.
  const skin = mat({
    map: paint(128, 256, (x, w, h) => {
      x.fillStyle = '#b4a4c8';
      x.fillRect(0, 0, w, h);
      const r = rng(83);
      for (let i = 0; i < 7; i++) {
        x.strokeStyle = `rgba(255,176,70,${0.55 + r() * 0.3})`;
        x.lineWidth = 2 + r() * 2;
        x.beginPath();
        let vx = (i / 7) * w + r() * 8;
        x.moveTo(vx, h);
        for (let y = h; y > 0; y -= 20) x.lineTo((vx += (r() - 0.5) * 10), y);
        x.stroke();
      }
    }),
    emissive: 0x0c2a36,
    shininess: 40,
    specular: 0x55607a,
    side: THREE.DoubleSide,
  });
  const R = 0.43, TALL = 1.45;
  const root = new THREE.Group();
  root.rotation.x = deg(VIEW.x + 4);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * TAU;
    const r = horn(0.06, 0.55, 0.25, P.shell);
    r.rotation.set(Math.PI / 2 - 0.35, a, 0, 'YXZ');
    r.position.set(Math.sin(a) * 0.12, 0.12, Math.cos(a) * 0.12);
    root.add(r);
  }
  const shake = new THREE.Group();
  shake.position.y = 0.14;
  root.add(shake);
  const inner = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12), P.cyan);
  inner.scale.set(1, 1.3, 1);
  inner.position.y = R * TALL;
  shake.add(inner);
  const ig = cyanGlow(1.4);
  ig.position.set(0, R * TALL, 0.5);
  shake.add(ig);
  // Four petals: each a quarter of the pod, hinged at its foot, a bone rib up its middle.
  const petals = [];
  for (let k = 0; k < 4; k++) {
    const hinge = new THREE.Group();
    hinge.rotation.y = (k / 4) * TAU;
    shake.add(hinge);
    const pivot = new THREE.Group();
    hinge.add(pivot);
    const g = new THREE.SphereGeometry(R, 12, 16, Math.PI / 4 + 0.01, Math.PI / 2 - 0.02);
    g.scale(1, TALL, 1).translate(0, R * TALL, 0);
    pivot.add(new THREE.Mesh(g, skin));
    const rg = new THREE.TorusGeometry(R + 0.012, 0.028, 5, 18, Math.PI);
    rg.rotateZ(-Math.PI / 2).rotateY(-Math.PI / 2).scale(1, TALL, 1).translate(0, R * TALL, 0);
    pivot.add(new THREE.Mesh(rg, P.bone));
    petals.push(pivot);
  }
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 8), P.shell);
  cap.position.y = R * TALL * 2 + 0.05;
  shake.add(cap);
  return {
    object: root,
    pose(p) {
      const o = p.open ?? 0, pu = (p.pulse ?? 0) * (1 - o);
      shake.rotation.set(0, 0, deg(p.shake ?? 0));
      shake.scale.set(1 + pu * 0.04, 1 - pu * 0.03, 1 + pu * 0.04);
      petals.forEach((pv) => (pv.rotation.x = deg(o * 100)));
      show(cap, o < 0.2);
      const sp = p.spent ?? 0;
      show(inner, sp < 0.98, 1 - sp * 0.8 + (p.flash ?? 0) * 0.4);
      ig.material.opacity = Math.min(1, (0.25 + 0.15 * pu + (p.flash ?? 0)) * (1 - sp));
      show(ig, sp < 0.98, 1 + (p.flash ?? 0) * 0.6);
      skin.emissive.setRGB(0.05 + (p.tint ?? 0) * 0.08, 0.16 * (1 - sp) + (p.tint ?? 0) * 0.08, 0.2 * (1 - sp) + (p.tint ?? 0) * 0.08);
      tintAll(P.all, p.tint);
    },
  };
}
// Sheet (6 columns): idle 0-3, hit 4-5, die 6-11.
export const sporePodFrames = (() => {
  const f = {};
  for (let i = 0; i < 4; i++) f[i] = { pulse: Math.sin((i / 4) * TAU) };
  f[4] = { shake: 6, tint: 0.7 };
  f[5] = { shake: -3, tint: 0.3 };
  [{ open: 0.15, flash: 0.6, shake: 4 }, { open: 0.45, flash: 1 }, { open: 0.75, flash: 1, spent: 0.2 }, { open: 0.92, flash: 0.5, spent: 0.6 }, { open: 1, spent: 0.9 }, { open: 1, spent: 1 }].forEach((p, i) => (f[6 + i] = p));
  return f;
})();

// ---------------------------------------------------------------------------------------------------------
/**
 * The Hive Mother: their boss, as tall as a two-story house. A plated body slung between six long spiked
 * legs, a great egg sac behind it banded with amber light, and rising from its front a torso with two
 * scythe arms and two smaller hands, under a crowned head with a large cyan crown eye (its weak point) and
 * a maw of mandibles that spits. Pose: ry, walk, stride, rear (0 to 1), maw (0 to 1), fire (a flare at the
 * maw), scythe (0 to 1: raised), flinch, die (0 to 1: legs buckling, torso slumping forward), tint.
 */
export function buildHiveMother() {
  const P = palette(91);
  const root = new THREE.Group();
  root.rotation.set(deg(VIEW.x), deg(VIEW.y), 0, 'YXZ');
  const turn = new THREE.Group();
  root.add(turn);
  const body = new THREE.Group();
  body.position.y = 1.55;
  turn.add(body);
  const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.75, 22, 16), P.shell);
  thorax.scale.set(1.15, 0.6, 1.1);
  body.add(thorax);
  for (let k = 0; k < 4; k++) {
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.4, 6), P.bone);
    ridge.position.set(0, 0.45, 0.4 - k * 0.3);
    ridge.rotation.x = -0.4;
    body.add(ridge);
  }
  // The egg sac: big, rising behind, banded with amber light.
  const sac = new THREE.Group();
  sac.position.set(0, 0.35, -1.1);
  body.add(sac);
  const sacM = new THREE.Mesh(new THREE.SphereGeometry(0.95, 22, 16), P.flesh);
  sacM.scale.set(1, 0.85, 1.25);
  sac.add(sacM);
  for (let k = 0; k < 4; k++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.88 - Math.abs(k - 1.5) * 0.14, 0.03, 4, 28), P.amber);
    band.scale.set(1, 0.85, 1);
    band.rotation.x = Math.PI / 2 + 0.2;
    band.position.set(0, 0, -0.7 + k * 0.45);
    sac.add(band);
  }
  for (let k = 0; k < 5; k++) {
    const pl = new THREE.Mesh(new THREE.SphereGeometry(0.5 - k * 0.05, 14, 10), P.shell);
    pl.scale.set(1.25, 0.35, 0.8);
    pl.position.set(0, 0.68 - k * 0.04, 0.4 - k * 0.42);
    sac.add(pl);
  }
  const poseLegs = legs(body, P, [[1, 0.9], [-1, 0.9], [1, 0.1], [-1, 0.1], [1, -0.7], [-1, -0.7]], { hipY: -0.05, hipR: { x: 0.75, z: 0.7 }, thigh: 1.1, shin: 2.0, r: 0.11, up: 38, down: 64 });
  // The torso rising from the front, the arms, the head.
  const torso = new THREE.Group();
  torso.position.set(0, 0.35, 0.7);
  torso.scale.setScalar(1.3);
  body.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.45, 18, 14), P.shell);
  chest.scale.set(1.1, 1.4, 0.85);
  chest.position.y = 0.6;
  torso.add(chest);
  const belly = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.5, 12), P.flesh);
  belly.position.y = 0.1;
  torso.add(belly);
  for (let k = 0; k < 4; k++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.36 - k * 0.02, 0.035, 6, 16, Math.PI), P.bone);
    rib.rotation.z = Math.PI;
    rib.scale.set(1.1, 0.45, 1.2);
    rib.position.set(0, 0.35 + k * 0.17, 0.12);
    torso.add(rib);
  }
  const scythes = [], hands = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.52, 0.95, 0);
    torso.add(sh);
    sh.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), P.shell));
    sh.add(limb(0.12, 0.09, 0.85, P.shell));
    const el = new THREE.Group();
    el.position.y = -0.85;
    sh.add(el);
    el.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), P.flesh));
    const blade = horn(0.11, 1.4, 0.45, P.bone);
    blade.scale.set(1, 1, 0.35);
    el.add(blade);
    scythes.push({ s, sh, el });
    const hs = new THREE.Group();
    hs.position.set(s * 0.32, 0.45, 0.25);
    torso.add(hs);
    hs.add(limb(0.05, 0.04, 0.4, P.flesh));
    for (let k = 0; k < 3; k++) {
      const c = horn(0.02, 0.12, 0.3, P.bone);
      c.position.set((k - 1) * 0.03, -0.42, 0);
      c.rotation.x = Math.PI - 0.3;
      hs.add(c);
    }
    hands.push({ s, hs });
  }
  const head = new THREE.Group();
  head.position.set(0, 1.35, 0.1);
  head.scale.setScalar(1.25);
  torso.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), P.shell);
  skull.scale.set(1.1, 0.9, 1.1);
  head.add(skull);
  for (let k = 0; k < 7; k++) {
    const a = (k / 6 - 0.5) * 2.4;
    const sp = horn(0.06, 0.45 + (3 - Math.abs(k - 3)) * 0.1, -0.5, P.bone);
    sp.position.set(Math.sin(a) * 0.28, 0.18, -0.08 + Math.cos(a) * 0.05);
    sp.rotation.set(-0.5, 0, -Math.sin(a) * 0.9);
    head.add(sp);
  }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), P.cyan);
  eye.scale.set(1, 0.8, 0.5);
  eye.position.set(0, 0.12, 0.3);
  head.add(eye);
  const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 6, 18), P.bone);
  eyeRing.position.set(0, 0.12, 0.31);
  head.add(eyeRing);
  const eg = cyanGlow(0.9);
  eg.position.set(0, 0.12, 0.42);
  head.add(eg);
  const maw = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), P.dark);
  maw.scale.set(1.2, 0.8, 0.5);
  maw.position.set(0, -0.14, 0.26);
  head.add(maw);
  const mands = [];
  for (const s of [-1, 1]) {
    const m = new THREE.Group();
    m.position.set(s * 0.12, -0.16, 0.24);
    head.add(m);
    const h = horn(0.05, 0.3, 0.2, P.bone);
    h.rotation.set(Math.PI - 0.3, 0, s * 0.3);
    m.add(h);
    mands.push({ s, m });
  }
  const flare = cyanGlow(1.0);
  flare.position.set(0, -0.15, 0.5);
  head.add(flare);
  return {
    object: root,
    pose(p) {
      const d = p.die ?? 0, rear = p.rear ?? 0, sc = p.scythe ?? 0, mw = p.maw ?? 0;
      turn.rotation.y = deg(p.ry ?? 0);
      body.position.y = 1.55 - d * 1.1 + (p.stride ? 0.05 * Math.abs(Math.sin(p.walk ?? 0)) : 0);
      body.rotation.set(deg(-rear * 8 + d * 10), 0, deg(d * 6));
      poseLegs(p.walk ?? 0, p.stride ?? 0, 0, d * 0.9);
      torso.rotation.set(deg(-rear * 18 + d * 55 + (p.flinch ?? 0) * -12), 0, 0);
      head.rotation.set(deg(rear * 10 - d * 20 + (p.flinch ?? 0) * -15), 0, deg(d * 15));
      scythes.forEach(({ s, sh, el }) => {
        sh.rotation.set(deg(-30 - sc * 90 + d * 50), 0, deg(s * (25 + sc * 10 - d * 15)));
        el.rotation.set(deg(-60 + sc * 30 - d * 40), 0, 0);
      });
      hands.forEach(({ s, hs }) => hs.rotation.set(deg(-30 - rear * 30), 0, deg(s * 15)));
      mands.forEach(({ s, m }) => (m.rotation.z = deg(s * mw * 30)));
      maw.scale.set(1.2, 0.8 + mw * 0.8, 0.5);
      const e = 1 - d * 0.9;
      eye.scale.set(1 * e + 0.1, 0.8 * e + 0.08, 0.5);
      eg.material.opacity = Math.min(1, e * 0.8 + (p.fire ? 0.3 : 0));
      show(flare, !!p.fire, 1.4);
      tintAll(P.all, p.tint);
    },
  };
}
// Sheet (8 columns): idle 0-5, attack 6-13, hit 14-16, die 17-26, walk left 27-32, right 33-38, toward
// 39-44, away 45-50.
export const hiveMotherFrames = (() => {
  const f = {};
  for (let i = 0; i < 6; i++) f[i] = { walk: (i / 6) * TAU, stride: 0.08, scythe: 0.35 + 0.08 * Math.sin((i / 6) * TAU), maw: 0.15 + 0.1 * Math.sin((i / 6) * TAU) };
  [{ rear: 0.3, scythe: 0.4, maw: 0.2 }, { rear: 0.7, scythe: 0.8, maw: 0.5 }, { rear: 1, scythe: 1, maw: 1 }, { rear: 0.8, scythe: 1, maw: 1, fire: true }, { rear: 0.6, scythe: 0.9, maw: 0.9, fire: true }, { rear: 0.7, scythe: 0.9, maw: 1, fire: true }, { rear: 0.4, scythe: 0.6, maw: 0.5 }, { rear: 0.1, scythe: 0.3, maw: 0.2 }].forEach((p, i) => (f[6 + i] = p));
  [{ tint: 0.8, flinch: 1, maw: 1 }, { tint: 0.4, flinch: 0.5, maw: 0.6 }, { flinch: 0.1, maw: 0.2 }].forEach((p, i) => (f[14 + i] = p));
  [0.06, 0.15, 0.25, 0.36, 0.48, 0.6, 0.72, 0.84, 0.94, 1].forEach((v, i) => (f[17 + i] = { die: v, maw: i < 5 ? 1 : 0.4, flinch: i < 3 ? 1 : 0, tint: i < 2 ? 0.5 : 0, scythe: i < 3 ? 0.8 : 0 }));
  const walk = (first, ry) => {
    for (let i = 0; i < 6; i++) f[first + i] = { ry, walk: (i / 6) * TAU, stride: 1, scythe: 0.35, maw: 0.2 };
  };
  walk(27, -90);
  walk(33, 90);
  walk(39, 0);
  walk(45, 180);
  return f;
})();

// ---------------------------------------------------------------------------------------------------------
/** Their spit: a wobbling cyan glob in a violet skin; it splashes into sparkles. Pose: wobble, splash (0 to 1). */
export function buildSpit() {
  const root = new THREE.Group();
  const skin = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshPhongMaterial({ color: 0x6a4ab0, emissive: 0x2a1850, shininess: 90, specular: 0xaaccff }));
  root.add(skin);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), new THREE.MeshBasicMaterial({ color: 0x7af0ff }));
  core.position.z = 0.1;
  root.add(core);
  const g = cyanGlow(0.9);
  g.position.z = 0.3;
  root.add(g);
  const drops = [];
  for (let k = 0; k < 8; k++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: k % 2 ? 0x7af0ff : 0xb898ff }));
    root.add(d);
    drops.push({ d, a: (k / 8) * TAU });
  }
  return {
    object: root,
    pose(p) {
      const s = p.splash ?? 0, w = p.wobble ?? 0;
      if (s < 0.3) skin.scale.set(1 + 0.1 * Math.sin(w), 1 - 0.1 * Math.sin(w), 1);
      else skin.scale.setScalar(0.001);
      show(core, s < 0.6, 1 + s);
      g.material.opacity = 1 - s;
      show(g, s < 0.99, 1 + s);
      drops.forEach(({ d, a }) => {
        d.position.set(Math.cos(a) * s * 0.45, Math.sin(a) * s * 0.45, 0.1);
        show(d, s > 0 && s < 0.99, 1 - s * 0.7);
      });
    },
  };
}
// Sheet (4 columns): idle 0-1, die 2-5.
export const spitFrames = { 0: { wobble: 0 }, 1: { wobble: Math.PI }, 2: { splash: 0.2 }, 3: { splash: 0.45 }, 4: { splash: 0.7 }, 5: { splash: 0.92 } };

// ---------------------------------------------------------------------------------------------------------
/**
 * The Lancer, their weapon, as a pickup lying on its side, muzzle to the right (+x): a bone stock and grip,
 * a ribbed violet body with an amber cell, and three crystal prongs at the muzzle round a cyan core.
 */
export function buildLancer() {
  const P = palette(101);
  const root = new THREE.Group();
  const along = (geo, m, x, y = 0.2) => {
    const o = new THREE.Mesh(geo, m);
    o.rotation.z = Math.PI / 2;
    o.position.set(x, y, 0);
    root.add(o);
    return o;
  };
  along(new THREE.CylinderGeometry(0.06, 0.09, 0.42, 10), P.bone, -0.7, 0.18);
  along(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 12), P.shell, -0.15);
  for (let k = 0; k < 5; k++) along(new THREE.TorusGeometry(0.1, 0.018, 5, 12), P.bone, -0.4 + k * 0.12).rotation.set(0, Math.PI / 2, 0);
  along(new THREE.CylinderGeometry(0.055, 0.07, 0.45, 10), P.flesh, 0.42);
  const cell = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), P.amber);
  cell.scale.set(1.6, 1, 1);
  cell.position.set(-0.12, 0.31, 0);
  root.add(cell);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.18, 8), P.bone);
  grip.rotation.z = -0.3;
  grip.position.set(-0.3, 0.06, 0);
  root.add(grip);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU;
    const prong = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.32, 5), new THREE.MeshPhongMaterial({ color: 0x8a70d8, emissive: 0x241850, shininess: 120, specular: 0xddeeff }));
    prong.rotation.z = -Math.PI / 2;
    prong.position.set(0.78, 0.2 + Math.cos(a) * 0.07, Math.sin(a) * 0.07);
    root.add(prong);
  }
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), P.cyan);
  core.position.set(0.7, 0.2, 0);
  root.add(core);
  const g = cyanGlow(0.4);
  g.position.set(0.72, 0.2, 0.1);
  root.add(g);
  return { object: root, pose() {} };
}
export const lancerFrames = { 0: {} };
