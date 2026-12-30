// The drone: an armored hover drone with two ducted rotors, a twin cannon underneath and a large sensor
// eye in front (its weak point, matching the actor's "core" zone in the middle of the cell). The eye
// and its shots glow cyan, not red: the laser detector looks for red, so red glows on screen would
// read as strikes. And dim, a deep teal rather than a bright cyan: a laser dot on a bright spot is lost (the
// camera saw only a faint rise on the old eye, so shots on a flying drone were thrown away, 2026-12-30).
// Centered on the origin, facing +z, seen a little from below.
import * as THREE from 'three';
import { box, deg, mat, paint, panels } from './kit.js';

/** How bright the eye glows, against the old full cyan (1); linear light, so on screen it is about a third as bright. */
const EYE_DIM = 0.08;

function glowSprite(color, size) {
  const tex = paint(128, 128, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, color(0.95));
    g.addColorStop(0.5, color(0.35));
    g.addColorStop(1, color(0));
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.scale.set(size, size, 1);
  return s;
}

function bladeTexture() {
  return paint(128, 128, (x, w, h) => {
    x.translate(w / 2, h / 2);
    // Motion-blurred blades: soft wedges.
    for (let k = 0; k < 3; k++) {
      x.rotate((Math.PI * 2) / 3);
      const g = x.createLinearGradient(0, -8, 0, 8);
      g.addColorStop(0, 'rgba(40,44,50,0)');
      g.addColorStop(0.5, 'rgba(40,44,50,0.85)');
      g.addColorStop(1, 'rgba(40,44,50,0)');
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(0, 0);
      x.arc(0, 0, w * 0.48, -0.5, 0.1);
      x.fill();
    }
    x.fillStyle = 'rgba(60,64,70,0.25)';
    x.beginPath();
    x.arc(0, 0, w * 0.48, 0, 7);
    x.fill();
  });
}

function smokeSprite(seed) {
  const tex = paint(128, 128, (x, w, h) => {
    let s = seed;
    const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let k = 0; k < 14; k++) {
      const cx = w / 2 + (r() - 0.5) * w * 0.5, cy = h / 2 + (r() - 0.5) * h * 0.5, rad = w * (0.12 + r() * 0.18);
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, 'rgba(70,72,76,0.55)');
      g.addColorStop(1, 'rgba(70,72,76,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
    }
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  return s;
}

function sparkSprite() {
  const tex = paint(128, 128, (x, w, h) => {
    x.translate(w / 2, h / 2);
    x.strokeStyle = 'rgba(220,240,255,0.95)';
    x.lineCap = 'round';
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + (k % 2) * 0.2, l = w * (0.2 + (k % 3) * 0.1);
      x.lineWidth = 2 + (k % 2);
      x.beginPath();
      x.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
      x.lineTo(Math.cos(a) * l, Math.sin(a) * l);
      x.stroke();
    }
  });
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
}

export function buildDrone() {
  const hull = mat({ map: panels('#59606a', 31, { stripe: true, text: 'SD-7' }), shininess: 45, specular: 0x555555 });
  const armor = mat({ map: panels('#454b53', 32), shininess: 35, specular: 0x444444 });
  const dark = mat({ color: 0x1d1f23, shininess: 60, specular: 0x444444 });
  const duct = mat({ map: panels('#3d434b', 33, { stripe: true }), shininess: 40, specular: 0x444444 });
  const eyeMat = new THREE.MeshPhongMaterial({ color: 0x0a2a30, emissive: 0x3fe0ff, shininess: 150, specular: 0x333333 });
  const all = [hull, armor, dark, duct];
  const base = all.map((m) => m.color.clone());

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.3, 18, 12), hull);
  core.scale.set(1.25, 0.78, 1.05);
  body.add(core);
  // Armor plates.
  const top = box(0.42, 0.06, 0.4, armor);
  top.position.set(0, 0.22, -0.02);
  top.rotation.x = -0.15;
  body.add(top);
  for (const s of [-1, 1]) {
    const side = box(0.06, 0.24, 0.4, armor);
    side.position.set(s * 0.36, 0, -0.02);
    side.rotation.z = s * 0.25;
    body.add(side);
  }
  const fin = box(0.03, 0.14, 0.2, dark);
  fin.position.set(0, 0.3, -0.12);
  body.add(fin);
  // The antenna sways from its foot.
  const antennaFoot = new THREE.Group();
  antennaFoot.position.set(0.08, 0.22, -0.1);
  body.add(antennaFoot);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.26, 5), dark);
  antenna.position.set(0, 0.13, 0);
  antennaFoot.add(antenna);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc24a }));
  tip.position.set(0, 0.265, 0);
  antennaFoot.add(tip);
  // Eye: bezel, lens, glow.
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.04, 10, 28), dark);
  bezel.position.set(0, 0.0, 0.29);
  body.add(bezel);
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.12, 24, 1, true), armor);
  housing.rotation.x = Math.PI / 2;
  housing.position.set(0, 0, 0.25);
  body.add(housing);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), eyeMat);
  eye.scale.set(1, 1, 0.55);
  eye.position.set(0, 0, 0.29);
  body.add(eye);
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), new THREE.MeshBasicMaterial({ color: 0x3a8a96 }));
  pupil.position.set(0, 0, 0.375);
  body.add(pupil);
  const eyeAt = eye.position.clone(), pupilAt = pupil.position.clone();
  const glow = glowSprite((a) => `rgba(60,220,255,${a})`, 0.5);
  glow.position.set(0, 0, 0.4);
  body.add(glow);
  // Gun pod and barrels.
  const pod = box(0.2, 0.1, 0.26, dark);
  pod.position.set(0, -0.24, 0.05);
  body.add(pod);
  const muzzles = [];
  const barrels = [];
  for (const s of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.26, 8), dark);
    b.rotation.x = Math.PI / 2;
    b.position.set(s * 0.055, -0.26, 0.24);
    barrels.push(b);
    const m = glowSprite((a) => `rgba(120,230,255,${a})`, 0.28);
    m.position.set(s * 0.055, -0.26, 0.4);
    barrels.push(m);
    muzzles.push(m);
  }
  // Arms and ducted rotors: each pod turns on its arm's root (to fold up, or tilt its thrust).
  const rotors = [];
  const pods = [];
  const tilts = [];
  for (const s of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(s * 0.25, 0.02, -0.03);
    body.add(hinge);
    const tilt = new THREE.Group();
    hinge.add(tilt);
    tilts.push(tilt);
    const pod = new THREE.Group();
    pod.position.set(-s * 0.25, -0.02, 0.03);
    tilt.add(pod);
    const arm = box(0.3, 0.06, 0.1, armor);
    arm.position.set(s * 0.38, 0.02, -0.03);
    pod.add(arm);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 10, 28), duct);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(s * 0.58, 0.04, -0.03);
    pod.add(ring);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 28, 1, true), duct);
    lip.position.set(s * 0.58, 0.04, -0.03);
    pod.add(lip);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.08, 10), dark);
    hub.position.set(s * 0.58, 0.04, -0.03);
    pod.add(hub);
    const blade = new THREE.Mesh(new THREE.CircleGeometry(0.17, 24), new THREE.MeshBasicMaterial({ map: bladeTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    blade.rotation.x = -Math.PI / 2;
    blade.position.set(s * 0.58, 0.06, -0.03);
    pod.add(blade);
    rotors.push(blade);
    pods.push(hinge);
  }
  // Gun barrels, as a pair that kicks back when it fires.
  const guns = new THREE.Group();
  body.add(guns);
  barrels.forEach((b) => guns.add(b));
  const smoke = [smokeSprite(7), smokeSprite(9), smokeSprite(13)];
  smoke.forEach((s, i) => {
    s.position.set(-0.25 + i * 0.25, 0.02 + i * 0.04, 0.1);
    root.add(s);
  });
  const sparks = [sparkSprite(), sparkSprite()];
  sparks[0].position.set(0.3, 0.1, 0.35);
  sparks[1].position.set(-0.45, -0.05, 0.3);
  sparks.forEach((s) => root.add(s));

  function pose(p) {
    // Where the eye looks: [x, y], -1 to 1 (left/down to right/up on screen).
    const [lx, ly] = p.look ?? [0, 0];
    eye.position.set(eyeAt.x + lx * 0.022, eyeAt.y + ly * 0.022, eyeAt.z);
    pupil.position.set(pupilAt.x + lx * 0.065, pupilAt.y + ly * 0.065, pupilAt.z - Math.hypot(lx, ly) * 0.012);
    glow.position.set(pupil.position.x, pupil.position.y, 0.4);
    antennaFoot.rotation.set(deg(p.antennaX ?? 0), 0, deg(-16 + (p.antenna ?? 0)));
    tip.material.color.setRGB(1, 0.76, 0.29).multiplyScalar(p.blink ? 1 : 0.45);
    // Folded: the pods swing up over the body. Tilt: both pods turn their thrust forward (+) or back (-).
    const fold = p.fold ?? 0;
    pods.forEach((h, i) => h.rotation.set(0, 0, deg((i ? 1 : -1) * fold * 75)));
    tilts.forEach((t) => t.rotation.set(deg(p.tilt ?? 0), 0, 0));
    guns.position.set(0, 0, -(p.recoil ?? 0) * 0.07);
    root.position.set(0, p.y ?? 0, 0);
    root.rotation.set(deg(-12 + (p.rx ?? 0)), deg(18 + (p.ry ?? 0)), deg(p.rz ?? 0), 'YXZ');
    rotors.forEach((b, i) => (b.rotation.z = deg((p.blade ?? 0) * (i ? 1 : -1))));
    const e = p.eye ?? 1;
    eyeMat.emissive.setRGB(0.25 * e * EYE_DIM, 0.85 * Math.min(1, e) * EYE_DIM, Math.min(1, e) * EYE_DIM);
    eyeMat.emissiveIntensity = 1;
    const pe = Math.min(1, e);
    pupil.material.color.setRGB(0.02 + pe * 0.03, 0.04 + pe * 0.1, 0.04 + pe * 0.12);
    glow.material.opacity = Math.min(0.1, e * 0.07);
    glow.scale.setScalar(0.32 + 0.22 * e);
    muzzles.forEach((m) => (m.visible = !!p.fire));
    smoke.forEach((s, i) => {
      s.visible = (p.smoke ?? 0) > i;
      s.scale.setScalar(0.3 + 0.1 * i + 0.06 * (p.smoke ?? 0));
    });
    sparks.forEach((s, i) => (s.visible = (p.sparks ?? 0) > i));
    sparks.forEach((s) => s.scale.setScalar(0.35));
    // A broken drone: the right rotor pod tears loose and hangs.
    if (p.broken) {
      pods[1].position.set(0.25 + 0.1, 0.02 - 0.14, -0.03);
      pods[1].rotation.set(deg(15), 0, deg(-50));
    } else pods[1].position.set(0.25, 0.02, -0.03);
    const tint = p.tint ?? 0;
    // Emissive adds in linear light, so a little goes a long way on screen.
    all.forEach((m, i) => {
      m.emissive.setScalar(tint * 0.06);
      m.color.copy(base[i]).multiplyScalar(p.scorch ? 0.55 : 1);
    });
  }

  return { object: root, pose };
}

// The sheet: 8 columns, 6 rows (frames 0-46).
//   idle 0-7         hovering: a slow bob and sway, the eye scanning side to side, the antenna nodding
//   spawn 8-13       powering up: pods unfold from over the body, rotors spin up, the eye blinks on
//   attack 14-19     the eye charges, the guns fire twice (kicking back each time), then it settles
//   hit 20-22        knocked aside with sparks, then rights itself
//   die 23-30        sparking and smoking, spinning down as a pod tears loose, the eye flickering out
//   fly-left 31-34, fly-right 35-38, fly-toward 39-42, fly-away 43-46: banked, pods tilted into the
//                    way it flies, the eye looking there
export const droneFrames = {};
const TAU = 2 * Math.PI;
for (let i = 0; i < 8; i++) {
  const t = i / 8;
  droneFrames[i] = {
    blade: i * 45,
    y: 0.016 * Math.sin(TAU * t),
    rz: 1.6 * Math.sin(TAU * t + 1),
    rx: 1.5 * Math.sin(TAU * t + 2),
    tilt: 3 * Math.sin(TAU * t),
    look: [0.85 * Math.sin(TAU * t), 0.2 * Math.sin(2 * TAU * t)],
    antenna: 7 * Math.sin(TAU * t + 2.2),
    blink: i % 4 === 0,
  };
}
// spawn
[
  { fold: 1, eye: 0, y: -0.06, blade: 0, antenna: -10 },
  { fold: 0.8, eye: 0.05, y: -0.05, blade: 15, antenna: -6 },
  { fold: 0.5, eye: 0.35, y: -0.035, blade: 45, antenna: 4, blink: true },
  { fold: 0.2, eye: 0.02, y: -0.02, blade: 90, antenna: 8 },
  { fold: 0.05, eye: 0.7, y: -0.008, blade: 150, antenna: 2, blink: true },
  { fold: 0, eye: 1, y: 0, blade: 220, antenna: -2, look: [0, 0.2] },
].forEach((f, i) => (droneFrames[8 + i] = f));
// attack
[
  { blade: 20, eye: 1.3, rx: -3 },
  { blade: 60, eye: 1.7, rx: -6, tilt: 4 },
  { blade: 100, eye: 2, rx: -11, fire: true, recoil: 1, tilt: 8 },
  { blade: 140, eye: 1.6, rx: -7, recoil: 0.4, tilt: 5 },
  { blade: 180, eye: 1.9, rx: -10, fire: true, recoil: 1, tilt: 8 },
  { blade: 220, eye: 1.2, rx: -4, recoil: 0.2, tilt: 2 },
].forEach((f, i) => (droneFrames[14 + i] = f));
// hit
[
  { blade: 30, eye: 0.5, rz: 16, rx: -10, y: 0.02, tint: 0.7, sparks: 1, look: [-0.6, 0.4], antenna: 20 },
  { blade: 60, eye: 0.85, rz: -8, rx: -4, tint: 0.3, sparks: 2, look: [0.4, -0.2], antenna: -14 },
  { blade: 90, eye: 1, rz: 3, rx: -1, antenna: 6 },
].forEach((f, i) => (droneFrames[20 + i] = f));
// die
[
  { blade: 30, eye: 0.6, rz: 18, rx: 6, tint: 0.5, sparks: 2, antenna: 18 },
  { blade: 50, eye: 0.1, rz: 26, rx: 10, ry: 25, tint: 0.3, sparks: 1, smoke: 1, antenna: -16 },
  { blade: 60, eye: 0.7, rz: 32, rx: 12, ry: 60, y: -0.03, sparks: 2, smoke: 1, scorch: true, antenna: 22 },
  { blade: 65, eye: 0.05, rz: 38, rx: 14, ry: 100, y: -0.06, sparks: 1, smoke: 2, scorch: true, broken: true, antenna: -20 },
  { blade: 68, eye: 0.35, rz: 44, rx: 16, ry: 145, y: -0.1, sparks: 2, smoke: 2, scorch: true, broken: true, antenna: 25 },
  { blade: 70, eye: 0, rz: 50, rx: 18, ry: 190, y: -0.14, sparks: 1, smoke: 3, scorch: true, broken: true, antenna: -24 },
  { blade: 71, eye: 0.15, rz: 54, rx: 20, ry: 230, y: -0.18, smoke: 3, scorch: true, broken: true, antenna: 28 },
  { blade: 71, eye: 0, rz: 58, rx: 22, ry: 260, y: -0.22, smoke: 3, scorch: true, broken: true, antenna: 30 },
].forEach((f, i) => (droneFrames[23 + i] = f));
// Flying, 4 frames each with the rotors turning.
const fly = (first, pose) => {
  for (let i = 0; i < 4; i++) {
    const t = i / 4;
    droneFrames[first + i] = { ...pose, blade: i * 45 + 20, y: 0.01 * Math.sin(TAU * t), antenna: (pose.antenna ?? 0) + 4 * Math.sin(TAU * t), blink: i === 0 };
  }
};
fly(31, { rz: 16, ry: -14, rx: 4, tilt: 10, look: [-0.85, 0], antenna: 14 });
fly(35, { rz: -16, ry: 14, rx: 4, tilt: 10, look: [0.85, 0], antenna: -14 });
fly(39, { rx: 16, tilt: 14, look: [0, -0.35], antennaX: -12 });
fly(43, { rx: -12, ry: 6, tilt: -10, look: [0, 0.4], antennaX: 14 });
