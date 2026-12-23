// 3D builds of pickups and targets that were drawn in 2D: the Basic Training practice plate and don't-shoot
// board (practice.py draws their sprites), and the health pack (health-pack.png, its cross cyan by health-pack.py). Same sizes, colours and
// movements as their sprites, so a live model stands where the sprite's hit zones are; see models.js.
import * as THREE from 'three';
import { box, deg, mat, paint } from './kit.js';

// The colours of practice.py.
const AMBER = '#ecb240', AMBER_DARK = '#96681e', WHITE = '#f4f4f0', INK = '#1c1f24', STEEL = 0x4e545c, STEEL_DARK = 0x30343a, SLATE = '#465c8c';

/** A post from the ground up to top (m) on a flat foot with a gusset, as practice.py's stand(). */
function stand(top) {
  const g = new THREE.Group();
  const steel = mat({ color: STEEL, shininess: 40, specular: 0x333333 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, top - 0.04, 12), steel);
  post.position.y = (top + 0.04) / 2;
  const foot = box(0.64, 0.05, 0.4, mat({ color: STEEL_DARK }));
  foot.position.y = 0.025;
  const gusset = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.17, 4), steel);
  gusset.rotation.y = deg(45);
  gusset.position.y = 0.05 + 0.085;
  g.add(post, foot, gusset);
  return g;
}

/** The plate's face: amber with a darker rim, an ink ring and a white centre. */
function plateFace() {
  return paint(256, 256, (x, w) => {
    const c = w / 2, ring = (r, f) => {
      x.fillStyle = f;
      x.beginPath();
      x.arc(c, c, r * c, 0, 7);
      x.fill();
    };
    ring(1, AMBER_DARK);
    ring(0.94, AMBER);
    ring(0.5, INK);
    ring(0.4, WHITE);
  });
}

/**
 * The steel practice plate: 0.6 m across with its centre at 1.35 m, on a 1.05 m post. Pose: tilt (degrees
 * fallen back about its bottom edge) and lean (m sideways, a rock when hit).
 */
export function buildPlate() {
  const root = new THREE.Group();
  root.add(stand(1.05));
  const hinge = new THREE.Group();
  hinge.position.y = 1.05;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.3, 48), mat({ map: plateFace(), shininess: 30 }));
  face.position.set(0, 0.3, 0.013);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.024, 48), mat({ color: AMBER_DARK, shininess: 50, specular: 0x444444 }));
  disc.rotation.x = deg(90);
  disc.position.y = 0.3;
  hinge.add(disc, face);
  root.add(hinge);
  return {
    object: root,
    pose(p) {
      hinge.rotation.x = -deg(p.tilt ?? 0);
      hinge.position.x = p.lean ?? 0;
    },
  };
}

/** The board's face: slate rim, white, and DON'T SHOOT in ink. */
function boardFace() {
  return paint(256, 384, (x, w, h) => {
    x.fillStyle = SLATE;
    x.fillRect(0, 0, w, h);
    const b = (0.05 / 0.6) * w;
    x.fillStyle = WHITE;
    x.fillRect(b, b, w - 2 * b, h - 2 * b);
    x.fillStyle = INK;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `900 ${Math.round((0.115 / 0.6) * w)}px sans-serif`;
    x.fillText("DON'T", w / 2, h * 0.38);
    x.fillText('SHOOT', w / 2, h * 0.64);
  });
}

/** The don't-shoot board: 0.6 by 0.9 m on a 0.75 m post. Pose: tilt (degrees fallen back about its bottom edge). */
export function buildBoard() {
  const root = new THREE.Group();
  root.add(stand(0.75));
  const hinge = new THREE.Group();
  hinge.position.y = 0.75;
  const slab = box(0.6, 0.9, 0.03, mat({ color: SLATE }));
  slab.position.y = 0.45;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.9), mat({ map: boardFace() }));
  face.position.set(0, 0.45, 0.0155);
  hinge.add(slab, face);
  root.add(hinge);
  return {
    object: root,
    pose(p) {
      hinge.rotation.x = -deg(p.tilt ?? 0);
    },
  };
}

/** The tilt (degrees) that shows a face as squash of its height, as practice.py's frames squash it. */
const tiltOf = (squash) => (Math.acos(Math.min(1, squash)) * 180) / Math.PI;

/** The plate's poses, in the practice sheet's order: standing, rocking (hit), falling back. */
export const plateFrames = {
  0: {},
  1: { tilt: tiltOf(0.96), lean: 0.03 },
  2: { tilt: tiltOf(0.96), lean: -0.03 },
  3: { tilt: tiltOf(0.75) },
  4: { tilt: tiltOf(0.45) },
  5: { tilt: tiltOf(0.18) },
  6: { tilt: tiltOf(0.04) },
};
/** The board's poses: standing (cell 7), falling back (8 to 11). */
export const boardFrames = { 7: {}, 8: { tilt: tiltOf(0.7) }, 9: { tilt: tiltOf(0.4) }, 10: { tilt: tiltOf(0.15) }, 11: { tilt: tiltOf(0.03) } };

/**
 * The health pack: a pale case with a handle and the cross of its sprite on both faces, 0.3 by 0.22 m,
 * its middle at the origin. Pose: a (degrees turned about the vertical).
 */
export function buildHealthPack() {
  const root = new THREE.Group();
  const spin = new THREE.Group();
  const shell = mat({ color: 0xf2f2f2, shininess: 40, specular: 0x333333 });
  const caseBox = box(0.3, 0.22, 0.12, shell);
  const cross = paint(128, 128, (x, w) => {
    x.fillStyle = '#f2f2f2';
    x.fillRect(0, 0, w, w);
    // The sprite's cross (health-pack.png), in its cyan: not red, which the laser detector looks for.
    x.fillStyle = '#20a8c8';
    x.fillRect(w * 0.38, w * 0.14, w * 0.24, w * 0.72);
    x.fillRect(w * 0.14, w * 0.38, w * 0.72, w * 0.24);
  });
  const faceMat = mat({ map: cross, shininess: 40 });
  for (const z of [0.061, -0.061]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), faceMat);
    f.position.z = z;
    if (z < 0) f.rotation.y = Math.PI;
    spin.add(f);
  }
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 20, Math.PI), mat({ color: 0x5a6068 }));
  handle.position.y = 0.11;
  spin.add(caseBox, handle);
  root.add(spin);
  return {
    object: root,
    pose(p) {
      spin.rotation.y = deg(p.a ?? 0);
    },
  };
}

/** The health pack's turn: a gentle rock either way, as its four sprite frames bob. */
export const healthPackFrames = { 0: { a: 0 }, 1: { a: 25 }, 2: { a: 0 }, 3: { a: -25 } };
