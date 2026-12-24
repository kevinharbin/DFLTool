// The gunship: the boss of the hangar, canyon and city levels. A heavy armoured hover gunship, bigger
// brother to the drone: a long six-sided hull with a cyan sensor visor across its nose (its weak point, the
// actor's "sensor" zone), a rotary cannon in a chin turret, stub wings with a ducted fan at each tip, rocket
// pods under the wings, twin exhausts and a tail boom with two fins. Its glows are cyan and amber, never red
// or green: the laser detector reads red as a shot. Centred on the origin, facing +z, seen a little from
// below and to one side, as the drone is.
import * as THREE from 'three';
import { box, deg, mat, paint, panels } from './kit.js';

function bladeTexture() {
  return paint(128, 128, (x, w, h) => {
    x.translate(w / 2, h / 2);
    for (let k = 0; k < 4; k++) {
      x.rotate(Math.PI / 2);
      const g = x.createLinearGradient(0, -10, 0, 10);
      g.addColorStop(0, 'rgba(36,40,46,0)');
      g.addColorStop(0.5, 'rgba(36,40,46,0.8)');
      g.addColorStop(1, 'rgba(36,40,46,0)');
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(0, 0);
      x.arc(0, 0, w * 0.48, -0.45, 0.12);
      x.fill();
    }
    x.fillStyle = 'rgba(60,64,70,0.22)';
    x.beginPath();
    x.arc(0, 0, w * 0.48, 0, 7);
    x.fill();
  });
}

/** A soft round glow: additive, so it brightens what is behind it. */
function glowCard(color, size) {
  const tex = paint(128, 128, (x, w, h) => {
    const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, color(0.9));
    g.addColorStop(0.6, color(0.3));
    g.addColorStop(1, color(0));
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  });
  // A sprite, as the drone's glows are: in the sheet, left out of the 3D model (where a flat card would show as
  // an opaque disc). Held in a group so it scales with its parent and can be hidden by scale.
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sprite.scale.set(size, size, 1);
  const g = new THREE.Group();
  g.add(sprite);
  g.material = sprite.material;
  return g;
}

/** A muzzle flash: crossed pale blades round a white core. */
// Shared by every flash, hole and glow of a kind: one material each keeps the live model's draws down.
const FLASH_BLADE = new THREE.MeshBasicMaterial({ color: 0xffe2a0 });
const FLASH_CORE = new THREE.MeshBasicMaterial({ color: 0xfff8e8 });
const HOLE = new THREE.MeshBasicMaterial({ color: 0x08090a });
const EXHAUST = new THREE.MeshBasicMaterial({ color: 0x9ae8ff, side: THREE.DoubleSide });
function flash(size) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.35, 0), FLASH_CORE));
  for (let k = 0; k < 5; k++) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(size * 0.16, size * 1.4, 4), FLASH_BLADE);
    b.rotation.x = Math.PI / 2;
    b.rotation.y = (k - 2) * 0.35;
    b.rotation.z = k * 1.3;
    b.position.z = size * 0.55;
    g.add(b);
  }
  return g;
}

export function buildGunship() {
  const hull = mat({ map: panels('#808892', 41, { stripe: true, text: 'GX-9' }), shininess: 50, specular: 0x666666 });
  const armor = mat({ map: panels('#68707a', 42), shininess: 40, specular: 0x4a4a4a });
  const dark = mat({ color: 0x2c3036, shininess: 60, specular: 0x444444 });
  const duct = mat({ map: panels('#58606a', 43, { stripe: true }), shininess: 40, specular: 0x444444 });
  const amber = mat({ color: 0xc88a2c, shininess: 40 });
  const glass = mat({ color: 0x14202a, shininess: 120, specular: 0x9ab4c8 });
  const all = [hull, armor, dark, duct, amber, glass];
  const base = all.map((m) => m.color.clone());
  const visorM = new THREE.MeshBasicMaterial({ color: 0x46dcff });
  const lampM = new THREE.MeshBasicMaterial({ color: 0xffc24a });

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  // The hull: six-sided, wider at the bottom, lying along z, with a tapering nose and a raised spine.
  const hullGeo = new THREE.CylinderGeometry(0.42, 0.52, 2.0, 6, 1);
  hullGeo.rotateX(Math.PI / 2).rotateZ(Math.PI / 6);
  const core = new THREE.Mesh(hullGeo, hull);
  core.scale.set(1, 0.72, 1);
  body.add(core);
  const noseGeo = new THREE.CylinderGeometry(0.2, 0.42, 0.7, 6, 1);
  noseGeo.rotateX(Math.PI / 2).rotateZ(Math.PI / 6);
  const nose = new THREE.Mesh(noseGeo, armor);
  nose.scale.set(1, 0.72, 1);
  nose.position.z = 1.35;
  body.add(nose);
  const spine = box(0.34, 0.16, 1.5, armor);
  spine.position.set(0, 0.36, -0.1);
  body.add(spine);
  // The canopy over the nose, dark glass, and the sensor visor across its front: the weak point.
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  canopy.scale.set(1, 0.7, 1.5);
  canopy.position.set(0, 0.22, 0.95);
  body.add(canopy);
  const visorFrame = box(0.5, 0.14, 0.06, dark);
  visorFrame.position.set(0, 0.02, 1.71);
  body.add(visorFrame);
  const visor = box(0.42, 0.07, 0.04, visorM);
  visor.position.set(0, 0.02, 1.74);
  body.add(visor);
  const visorGlow = glowCard((a) => `rgba(70,220,255,${a})`, 0.9);
  visorGlow.scale.set(1.2, 0.5, 1);
  visorGlow.position.set(0, 0.02, 1.8);
  body.add(visorGlow);
  // A searchlight under the nose, and amber running lights.
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.05, 14), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
  lamp.rotation.x = Math.PI / 2 - 0.4;
  lamp.position.set(0.18, -0.2, 1.5);
  body.add(lamp);
  const blinkers = [];
  for (const [x, y, z] of [[0, 0.46, -0.8], [0, 0.2, -2.15]]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), lampM);
    b.position.set(x, y, z);
    body.add(b);
    blinkers.push(b);
  }
  // Amber hazard bands round the hull.
  for (const z of [0.55, -0.55]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.53, 0.08, 6, 1, true), amber);
    band.geometry.rotateX(Math.PI / 2).rotateZ(Math.PI / 6);
    band.scale.set(1.01, 0.73, 1);
    band.position.z = z;
    body.add(band);
  }
  // The chin turret: a ball under the nose with a three-barrelled rotary cannon that spins as it fires.
  const turret = new THREE.Group();
  turret.position.set(0, -0.36, 1.05);
  body.add(turret);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), dark);
  turret.add(ball);
  const gun = new THREE.Group();
  gun.position.z = 0.12;
  turret.add(gun);
  const barrels = new THREE.Group();
  gun.add(barrels);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.55, 8), dark);
    b.rotation.x = Math.PI / 2;
    b.position.set(Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0.28);
    barrels.add(b);
  }
  for (const z of [0.12, 0.5]) {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12), armor);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = z;
    gun.add(collar);
  }
  const muzzle = flash(0.55);
  muzzle.position.z = 0.62;
  gun.add(muzzle);
  // Twin exhausts at the back, glowing pale cyan, then the tail boom and its two fins.
  const exhausts = [];
  for (const s of [-1, 1]) {
    const n = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.25, 14, 1, true), dark);
    n.material.side = THREE.DoubleSide;
    n.rotation.x = Math.PI / 2;
    n.position.set(s * 0.22, 0.05, -1.08);
    body.add(n);
    const g = new THREE.Mesh(new THREE.CircleGeometry(0.11, 14), EXHAUST);
    g.position.set(s * 0.22, 0.05, -1.04);
    body.add(g);
    exhausts.push(g);
  }
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.2, 1.1, 6), hull);
  boom.rotation.x = Math.PI / 2;
  boom.position.set(0, 0.2, -1.6);
  body.add(boom);
  for (const s of [-1, 1]) {
    const fin = box(0.05, 0.5, 0.4, armor);
    fin.position.set(s * 0.16, 0.42, -2.0);
    fin.rotation.set(-0.3, 0, s * 0.35);
    body.add(fin);
    const tip = box(0.06, 0.06, 0.42, amber);
    tip.position.set(s * 0.24, 0.65, -2.07);
    tip.rotation.set(-0.3, 0, s * 0.35);
    body.add(tip);
  }
  const stab = box(0.9, 0.04, 0.24, armor);
  stab.position.set(0, 0.22, -1.98);
  body.add(stab);
  // Stub wings, a rocket pod under each, and a ducted fan at each tip that tilts with the way it flies.
  const pods = [], tilts = [], rotors = [], rocketFlashes = [];
  const bladeM = new THREE.MeshBasicMaterial({ map: bladeTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const wing = box(0.75, 0.08, 0.55, armor);
    wing.position.set(s * 0.72, 0.08, 0.05);
    wing.rotation.z = -s * 0.06;
    body.add(wing);
    const rack = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.62, 10), dark);
    rack.rotation.x = Math.PI / 2;
    rack.position.set(s * 0.7, -0.12, 0.12);
    body.add(rack);
    const rband = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.08, 10), amber);
    rband.rotation.x = Math.PI / 2;
    rband.position.set(s * 0.7, -0.12, 0.3);
    body.add(rband);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.6;
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.035, 8), HOLE);
      hole.position.set(s * 0.7 + Math.cos(a) * 0.065, -0.12 + Math.sin(a) * 0.065, 0.435);
      body.add(hole);
    }
    const rf = flash(0.4);
    rf.position.set(s * 0.7, -0.12, 0.55);
    body.add(rf);
    rocketFlashes.push(rf);
    // The fan: it turns on a pivot at the wing tip.
    const hinge = new THREE.Group();
    hinge.position.set(s * 1.08, 0.08, 0.05);
    body.add(hinge);
    const tilt = new THREE.Group();
    hinge.add(tilt);
    tilts.push(tilt);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 10, 32), duct);
    ring.rotation.x = Math.PI / 2;
    ring.position.x = s * 0.4;
    tilt.add(ring);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.16, 32, 1, true), duct);
    lip.material.side = THREE.DoubleSide;
    lip.position.x = s * 0.4;
    tilt.add(lip);
    for (const a of [0, Math.PI / 2]) {
      const strut = box(0.8, 0.03, 0.05, dark);
      strut.rotation.y = a;
      strut.position.set(s * 0.4, -0.02, 0);
      tilt.add(strut);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.14, 12), dark);
    hub.position.x = s * 0.4;
    tilt.add(hub);
    const blade = new THREE.Mesh(new THREE.CircleGeometry(0.38, 28), bladeM);
    blade.rotation.x = -Math.PI / 2;
    blade.position.set(s * 0.4, 0.03, 0);
    tilt.add(blade);
    rotors.push(blade);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), lampM);
    cap.position.set(s * 0.84, 0.04, 0);
    tilt.add(cap);
    pods.push(hinge);
  }
  // Smoke and sparks for a hit and the fall: grey puffs and pale sparks, scaled to nothing when not shown.
  const smokeM = new THREE.MeshLambertMaterial({ color: 0x4a4c50, transparent: true, opacity: 0.75, depthWrite: false });
  const smoke = [];
  for (let i = 0; i < 4; i++) {
    const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22 + i * 0.05, 1), smokeM);
    puff.position.set(1.2 - i * 0.25, 0.25 + i * 0.22, -0.2 - i * 0.1);
    body.add(puff);
    smoke.push(puff);
  }
  const sparkM = new THREE.MeshBasicMaterial({ color: 0xe6f6ff });
  const sparks = [];
  for (const [x, y, z] of [[0.7, 0.3, 0.6], [-0.5, -0.1, 0.9]]) {
    const s = new THREE.Group();
    for (let k = 0; k < 6; k++) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.22, 0.02), sparkM);
      r.rotation.z = (k / 6) * Math.PI * 2;
      r.position.set(-Math.sin(r.rotation.z) * 0.12, Math.cos(r.rotation.z) * 0.12, 0);
      s.add(r);
    }
    s.position.set(x, y, z);
    body.add(s);
    sparks.push(s);
  }

  function pose(p) {
    const hide = (o, on, k = 1) => o.scale.setScalar(on ? k : 0.001);
    root.position.set(0, p.y ?? 0, 0);
    root.rotation.set(deg(-16 + (p.rx ?? 0)), deg(14 + (p.ry ?? 0)), deg(p.rz ?? 0), 'YXZ');
    tilts.forEach((t) => t.rotation.set(deg(p.tilt ?? 0), 0, 0));
    rotors.forEach((b, i) => (b.rotation.z = deg((p.blade ?? 0) * (i ? 1 : -1))));
    turret.rotation.set(deg(p.aimY ?? 0), deg(p.aimX ?? 0), 0);
    barrels.rotation.z = deg(p.spin ?? 0);
    gun.position.z = 0.12 - (p.recoil ?? 0) * 0.06;
    hide(muzzle, !!p.fire);
    rocketFlashes.forEach((f, i) => hide(f, (p.rockets ?? 0) > i));
    const e = p.eye ?? 1;
    visorM.color.setRGB(0.27 * e, 0.86 * Math.min(1, e), Math.min(1, e));
    visorGlow.material.opacity = Math.min(1, e * 0.7);
    hide(visorGlow, e > 0.05, 0.6 + 0.4 * Math.min(1.5, e));
    blinkers.forEach((b) => hide(b, p.blink !== false));
    exhausts.forEach((x) => hide(x, true, p.thrust ?? 1));
    smoke.forEach((s, i) => hide(s, (p.smoke ?? 0) > i, 0.8 + 0.12 * (p.smoke ?? 0)));
    sparks.forEach((s, i) => hide(s, (p.sparks ?? 0) > i));
    // Broken: the left fan tears loose and hangs from the wing tip.
    if (p.broken) pods[0].rotation.set(deg(25), 0, deg(55));
    else pods[0].rotation.set(0, 0, 0);
    const tint = p.tint ?? 0;
    all.forEach((m, i) => {
      m.emissive.setScalar(tint * 0.07);
      m.color.copy(base[i]).multiplyScalar(p.scorch ? 0.55 : 1);
    });
  }

  return { object: root, pose };
}

// The sheet: 8 columns, 7 rows (frames 0-48).
//   idle 0-7         hovering: a slow bob and sway, the turret sweeping, the lights blinking
//   spawn 8-13       arriving: dropping in from above, nose up and fans tilted back, levelling out
//   attack 14-21     the cannon spins up, fires four times (kicking back), a rocket from each pod, settles
//   hit 22-24        knocked aside with sparks, then rights itself
//   die 25-32        smoking, the visor flickering, a fan tearing loose, spinning round as it goes down
//   fly-left 33-36, fly-right 37-40, fly-toward 41-44, fly-away 45-48: banked, fans tilted the way it flies
export const gunshipFrames = {};
const TAU = 2 * Math.PI;
for (let i = 0; i < 8; i++) {
  const t = i / 8;
  gunshipFrames[i] = {
    blade: i * 40,
    y: 0.03 * Math.sin(TAU * t),
    rz: 2 * Math.sin(TAU * t + 1),
    rx: 1.5 * Math.sin(TAU * t + 2),
    tilt: 2 * Math.sin(TAU * t),
    aimX: 25 * Math.sin(TAU * t),
    aimY: 6 + 4 * Math.sin(2 * TAU * t),
    blink: i % 4 < 2,
  };
}
[
  { y: 0.95, rx: -16, tilt: -20, blade: 0, eye: 0.2 },
  { y: 0.7, rx: -13, tilt: -16, blade: 40, eye: 0.5 },
  { y: 0.45, rx: -9, tilt: -10, blade: 80, eye: 0.8 },
  { y: 0.22, rx: -5, tilt: -5, blade: 120, eye: 1 },
  { y: 0.06, rx: -1, tilt: 0, blade: 160, eye: 1.2 },
  { y: 0, rx: 0, tilt: 0, blade: 200, eye: 1, aimY: 8 },
].forEach((f, i) => (gunshipFrames[8 + i] = f));
[
  { blade: 20, eye: 1.3, spin: 0, aimY: 10 },
  { blade: 60, eye: 1.5, spin: 40, aimY: 12, rx: -2 },
  { blade: 100, eye: 1.6, spin: 80, aimY: 12, rx: -4, fire: true, recoil: 1 },
  { blade: 140, eye: 1.6, spin: 120, aimY: 12, rx: -5, fire: true, recoil: 0.6 },
  { blade: 180, eye: 1.5, spin: 160, aimY: 12, rx: -6, rockets: 2, recoil: 0.3, rz: 2 },
  { blade: 220, eye: 1.6, spin: 200, aimY: 12, rx: -6, fire: true, recoil: 1 },
  { blade: 260, eye: 1.6, spin: 240, aimY: 12, rx: -5, fire: true, recoil: 0.6 },
  { blade: 300, eye: 1.2, spin: 270, aimY: 10, rx: -2, recoil: 0.1 },
].forEach((f, i) => (gunshipFrames[14 + i] = f));
[
  { blade: 30, eye: 0.5, rz: 12, rx: -8, y: 0.05, tint: 0.7, sparks: 2 },
  { blade: 70, eye: 0.85, rz: -6, rx: -3, tint: 0.3, sparks: 1 },
  { blade: 110, eye: 1, rz: 2, rx: -1 },
].forEach((f, i) => (gunshipFrames[22 + i] = f));
[
  { blade: 30, eye: 0.6, rz: 14, rx: 4, tint: 0.5, sparks: 2, smoke: 1 },
  { blade: 50, eye: 0.1, rz: 20, rx: 8, ry: 20, tint: 0.3, sparks: 1, smoke: 2 },
  { blade: 60, eye: 0.7, rz: 26, rx: 10, ry: 50, y: -0.08, sparks: 2, smoke: 2, scorch: true, broken: true },
  { blade: 65, eye: 0.05, rz: 32, rx: 12, ry: 85, y: -0.16, sparks: 1, smoke: 3, scorch: true, broken: true, thrust: 0.5 },
  { blade: 68, eye: 0.35, rz: 38, rx: 14, ry: 120, y: -0.25, sparks: 2, smoke: 3, scorch: true, broken: true, thrust: 0.4 },
  { blade: 70, eye: 0, rz: 42, rx: 16, ry: 160, y: -0.34, sparks: 1, smoke: 4, scorch: true, broken: true, thrust: 0.2 },
  { blade: 71, eye: 0.12, rz: 46, rx: 18, ry: 195, y: -0.42, smoke: 4, scorch: true, broken: true, thrust: 0.1 },
  { blade: 71, eye: 0, rz: 50, rx: 20, ry: 225, y: -0.5, smoke: 4, scorch: true, broken: true, thrust: 0.05 },
].forEach((f, i) => (gunshipFrames[25 + i] = f));
const fly = (first, pose) => {
  for (let i = 0; i < 4; i++) {
    const t = i / 4;
    gunshipFrames[first + i] = { ...pose, blade: i * 40 + 20, y: 0.02 * Math.sin(TAU * t), blink: i < 2 };
  }
};
fly(33, { ry: -64, rz: 16, rx: 4, tilt: 14, aimX: -20 });
fly(37, { ry: 36, rz: -16, rx: 4, tilt: 14, aimX: 20 });
fly(41, { rx: 14, tilt: 16, aimY: 4 });
fly(45, { ry: 166, rx: 10, tilt: 16, thrust: 1.3 });
