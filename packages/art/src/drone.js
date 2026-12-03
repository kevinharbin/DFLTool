// The drone: an armored hover drone with two ducted rotors, a twin cannon underneath and a large sensor
// eye in front (its weak point, matching the actor's "core" zone in the middle of the cell). The eye
// and its shots glow cyan, not red: the laser detector looks for red, so red glows on screen would
// read as strikes. Centered on the origin, facing +z, seen a little from below.
import * as THREE from 'three';
import { box, deg, mat, paint, panels } from './kit.js';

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
  const eyeMat = new THREE.MeshPhongMaterial({ color: 0x0a2a30, emissive: 0x3fe0ff, shininess: 150, specular: 0xffffff });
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
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.26, 5), dark);
  antenna.position.set(0.12, 0.34, -0.1);
  antenna.rotation.z = -0.3;
  body.add(antenna);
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
  const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.05, 16), new THREE.MeshBasicMaterial({ color: 0xeaffff }));
  pupil.position.set(0, 0, 0.375);
  body.add(pupil);
  const glow = glowSprite((a) => `rgba(60,220,255,${a})`, 0.5);
  glow.position.set(0, 0, 0.4);
  body.add(glow);
  // Gun pod and barrels.
  const pod = box(0.2, 0.1, 0.26, dark);
  pod.position.set(0, -0.24, 0.05);
  body.add(pod);
  const muzzles = [];
  for (const s of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.26, 8), dark);
    b.rotation.x = Math.PI / 2;
    b.position.set(s * 0.055, -0.26, 0.24);
    body.add(b);
    const m = glowSprite((a) => `rgba(120,230,255,${a})`, 0.28);
    m.position.set(s * 0.055, -0.26, 0.4);
    body.add(m);
    muzzles.push(m);
  }
  // Arms and ducted rotors.
  const rotors = [];
  const pods = [];
  for (const s of [-1, 1]) {
    const pod = new THREE.Group();
    body.add(pod);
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
    pods.push(pod);
  }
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
    root.position.set(0, p.y ?? 0, 0);
    root.rotation.set(deg(-12 + (p.rx ?? 0)), deg(18 + (p.ry ?? 0)), deg(p.rz ?? 0), 'YXZ');
    rotors.forEach((b, i) => (b.rotation.z = deg((p.blade ?? 0) * (i ? 1 : -1))));
    const e = p.eye ?? 1;
    eyeMat.emissive.setRGB(0.25 * e, 0.85 * Math.min(1, e), Math.min(1, e));
    eyeMat.emissiveIntensity = 1;
    pupil.material.color.setRGB(Math.min(1, 0.2 + e * 0.8), Math.min(1, 0.25 + e * 0.75), Math.min(1, 0.25 + e * 0.75));
    glow.material.opacity = Math.min(0.75, e * 0.6);
    glow.scale.setScalar(0.32 + 0.22 * e);
    muzzles.forEach((m) => (m.visible = !!p.fire));
    smoke.forEach((s, i) => {
      s.visible = (p.smoke ?? 0) > i;
      s.scale.setScalar(0.3 + 0.1 * i + 0.06 * (p.smoke ?? 0));
    });
    sparks.forEach((s, i) => (s.visible = (p.sparks ?? 0) > i));
    sparks.forEach((s) => s.scale.setScalar(0.35));
    // A broken drone: the right rotor pod tears loose.
    pods[1].position.set(p.broken ? 0.12 : 0, p.broken ? -0.12 : 0, 0);
    pods[1].rotation.set(0, 0, deg(p.broken ? -35 : 0));
    const tint = p.tint ?? 0;
    // Emissive adds in linear light, so a little goes a long way on screen.
    all.forEach((m, i) => {
      m.emissive.setScalar(tint * 0.06);
      m.color.copy(base[i]).multiplyScalar(p.scorch ? 0.55 : 1);
    });
  }

  return { object: root, pose };
}

export const droneFrames = {
  // idle 0-3: rotors turning, a slight bob.
  0: { blade: 0, y: 0 },
  1: { blade: 40, y: 0.012, rz: 1 },
  2: { blade: 80, y: 0.018, rz: 0 },
  3: { blade: 120, y: 0.01, rz: -1 },
  // spawn 4-6: powering up.
  4: { blade: 10, eye: 0.08, y: -0.03 },
  5: { blade: 30, eye: 0.4, y: -0.015 },
  6: { blade: 60, eye: 0.8 },
  // attack 7-8: eye flares, cannons fire.
  7: { blade: 20, eye: 1.6, rx: -4 },
  8: { blade: 60, eye: 1.8, fire: true, rx: -10 },
  // hit 9.
  9: { blade: 30, eye: 0.6, rz: 14, rx: -8, tint: 0.6, sparks: 1 },
  // die 10-11: failing, then breaking up.
  10: { blade: 15, eye: 0.25, rz: 28, rx: 10, tint: 0.2, sparks: 2, smoke: 1, scorch: true },
  11: { blade: 5, eye: 0.02, rz: 45, rx: 20, y: -0.08, sparks: 1, smoke: 3, scorch: true, broken: true },
};

// Flying, 4 frames each with the rotors turning: banked into a turn to the screen's left 12-15 and
// right 16-19, nose dipped toward the camera 20-23, tipped back flying away 24-27.
const fly = (first, pose) => {
  for (let i = 0; i < 4; i++) droneFrames[first + i] = { ...pose, blade: i * 40 + 20, y: 0.01 * Math.sin((i / 4) * 2 * Math.PI) };
};
fly(12, { rz: 16, ry: -14, rx: 4 });
fly(16, { rz: -16, ry: 14, rx: 4 });
fly(20, { rx: 16 });
fly(24, { rx: -12, ry: 6 });
