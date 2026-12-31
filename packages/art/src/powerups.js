// Power-up pickups: a pump shotgun and a frag grenade, each turning slowly over a cyan ring so it reads
// as something to shoot and collect (not red: the laser detector looks for red). Row 0 is the shotgun,
// rocking from side to side so its length always shows; row 1 the grenade, a full turn. 8 frames each.
import * as THREE from 'three';
import { box, deg, grain, limb, mat, paint } from './kit.js';

const steel = () => mat({ color: 0x2d3136, shininess: 60, specular: 0x666666 });

function woodTex() {
  return paint(128, 32, (x, w, h) => {
    x.fillStyle = '#6b4424';
    x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(30,15,5,0.4)';
    for (let i = 0; i < 8; i++) {
      x.beginPath();
      x.moveTo(0, 3 + i * 4);
      x.bezierCurveTo(w * 0.3, 2 + i * 4, w * 0.6, 5 + i * 4, w, 3 + i * 4);
      x.stroke();
    }
    grain(x, w, h, 14, 3);
  });
}

function shotgun() {
  const g = new THREE.Group();
  const s = steel(), wood = mat({ map: woodTex(), shininess: 20 });
  // Barrel and magazine tube under it, along x.
  const barrel = limb(0.03, 0.03, 0.62, s, 12);
  barrel.rotation.z = deg(90);
  barrel.position.set(0.04, 0.05, 0);
  const tube = limb(0.025, 0.025, 0.5, s, 12);
  tube.rotation.z = deg(90);
  tube.position.set(0.06, -0.01, 0);
  // Receiver, pump fore-end, stock and grip.
  const receiver = box(0.26, 0.13, 0.075, s);
  receiver.position.set(-0.08, 0.03, 0);
  const pump = box(0.2, 0.08, 0.085, wood);
  pump.position.set(0.18, -0.01, 0);
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.065), wood);
  stock.position.set(-0.36, -0.03, 0);
  stock.rotation.z = deg(-8);
  const grip = box(0.07, 0.13, 0.06, wood);
  grip.position.set(-0.2, -0.06, 0);
  grip.rotation.z = deg(20);
  const guard = box(0.08, 0.015, 0.03, s);
  guard.position.set(-0.1, -0.04, 0);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), mat({ color: 0xf0f0e0 }));
  bead.position.set(0.65, 0.085, 0);
  g.add(barrel, tube, receiver, pump, stock, grip, guard, bead);
  // Centered on its middle, small enough to fit the cell at every angle, and tilted so its length reads.
  g.position.x = -0.06;
  const outer = new THREE.Group();
  outer.add(g);
  outer.scale.setScalar(0.76);
  outer.rotation.z = deg(14);
  return outer;
}

function grenade() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 24, 16),
    mat({
      map: paint(128, 64, (x, w, h) => {
        x.fillStyle = '#4f5a32';
        x.fillRect(0, 0, w, h);
        // Segment grooves.
        x.strokeStyle = 'rgba(20,25,10,0.6)';
        x.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
          x.beginPath();
          x.moveTo((i * w) / 8, 0);
          x.lineTo((i * w) / 8, h);
          x.stroke();
        }
        for (let j = 1; j < 4; j++) {
          x.beginPath();
          x.moveTo(0, (j * h) / 4);
          x.lineTo(w, (j * h) / 4);
          x.stroke();
        }
        x.fillStyle = '#d9c24a';
        x.fillRect(0, h * 0.46, w, 3);
        grain(x, w, h, 16, 5);
      }),
      shininess: 18,
    }),
  );
  body.scale.set(1, 1.2, 1);
  const s = steel();
  const fuse = limb(0.035, 0.035, 0.06, s, 12);
  fuse.position.y = 0.2;
  const lever = box(0.03, 0.17, 0.02, mat({ color: 0x7d8288, shininess: 50 }));
  lever.position.set(0.06, 0.1, 0);
  lever.rotation.z = deg(-12);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 16), mat({ color: 0xb8bcc2, shininess: 60 }));
  ring.position.set(-0.05, 0.2, 0);
  ring.rotation.y = deg(60);
  g.add(body, fuse, lever, ring);
  g.position.y = -0.03;
  return g;
}

/** The cyan ring each item turns over. */
function halo() {
  const m = new THREE.MeshBasicMaterial({ color: 0x6fe6ff, transparent: true, opacity: 0.85 });
  const r = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.018, 8, 48), m);
  r.rotation.x = deg(74);
  r.position.y = -0.2;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.37, 48), new THREE.MeshBasicMaterial({ color: 0x6fe6ff, transparent: true, opacity: 0.18 }));
  disc.rotation.x = deg(-74);
  disc.position.y = -0.2;
  return [r, disc];
}

export function buildPowerups() {
  const items = [shotgun(), grenade()];
  const spinners = items.map((it) => {
    const spin = new THREE.Group();
    spin.add(it);
    return spin;
  });
  const roots = spinners.map((sp) => {
    const r = new THREE.Group();
    r.add(sp, ...halo());
    r.rotation.x = deg(12);
    return r;
  });
  const root = new THREE.Group();
  root.add(...roots);
  return {
    object: root,
    pose(p) {
      roots.forEach((r, i) => (r.visible = i === p.show));
      spinners[p.show].rotation.y = deg(p.a);
    },
  };
}

/** One power-up on its own (0 the shotgun, 1 the grenade), posed by the same frames as the sheet: for its 3D model. */
export function buildPowerup(which) {
  const spin = new THREE.Group();
  spin.add(which === 0 ? shotgun() : grenade());
  const r = new THREE.Group();
  r.add(spin, ...halo());
  r.rotation.x = deg(12);
  const root = new THREE.Group();
  root.add(r);
  return {
    object: root,
    pose(p) {
      spin.rotation.y = deg(p.a ?? 0);
    },
  };
}

export const powerupFrames = {};
for (let f = 0; f < 8; f++) {
  powerupFrames[f] = { show: 0, a: 40 * Math.sin((f / 8) * 2 * Math.PI) };
  powerupFrames[8 + f] = { show: 1, a: (f * 360) / 8 };
}
