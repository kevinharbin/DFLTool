// Marsh birds for the Marsh Flight pack: an original long-winged marsh flier in three plumages (slate,
// russet-brown and a golden bonus bird), and a clay disc for the bonus round. Colors keep clear of strong
// red and green, which the laser detector looks for: slate blues, browns, cream, an ochre beak and a
// sky-blue wing bar. The bird is centered on the origin and faces +x (right); a pose flips it for left.
// The cartoon style is the same bird with a bigger head, big round eyes, toon shading and bright colors
// (sky blue, violet and sunny yellow); the sheet adds a dark outline around each frame.
import * as THREE from 'three';
import { deg, mat as realMat } from './kit.js';

export const PLUMAGES = {
  slate: { body: 0x5d6b7e, back: 0x46525f, belly: 0xd9d2bf, head: 0x3b4450, wing: 0x56616f, tips: 0x3e4855, bar: 0x7fc4e8 },
  brown: { body: 0x7a5f44, back: 0x5e4834, belly: 0xd8c6a0, head: 0x4e3b2a, wing: 0x6d553f, tips: 0x4a3a2b, bar: 0x8fd0e6 },
  gold: { body: 0xd6b34a, back: 0xb8952f, belly: 0xf3e7b8, head: 0x9a7a28, wing: 0xcfa940, tips: 0x7a6326, bar: 0xf7f2d8 },
  // Cartoon plumages.
  sky: { body: 0x4fa6ee, back: 0x3a88d8, belly: 0xfff3c8, head: 0x2f74c8, wing: 0x45a0ea, tips: 0x2a5aa8, bar: 0xffd84a, beak: 0xffc43a },
  violet: { body: 0xa27ce0, back: 0x8660cc, belly: 0xf8eaff, head: 0x7048b8, wing: 0x9670da, tips: 0x58349a, bar: 0x80e4f4, beak: 0xffc43a },
  sunny: { body: 0xffd640, back: 0xf4bc2c, belly: 0xfff8dc, head: 0xf0b020, wing: 0xffd04a, tips: 0xd89a24, bar: 0xffffff, beak: 0xffb85a },
};

/** Three flat bands of light and shade, for toon materials. */
let toonRamp = null;
function ramp() {
  if (!toonRamp) {
    toonRamp = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
    toonRamp.minFilter = toonRamp.magFilter = THREE.NearestFilter;
    toonRamp.needsUpdate = true;
  }
  return toonRamp;
}
const toon = (o) => new THREE.MeshToonMaterial({ gradientMap: ramp(), ...Object.fromEntries(Object.entries(o).filter(([k]) => !['shininess', 'specular'].includes(k))) });

/** A wing lying in the x-z plane: chord along x, span out along +z; split into an inner and an outer part. */
function wingShape(span, chord, tipBack) {
  const s = new THREE.Shape();
  s.moveTo(chord * 0.5, 0);
  s.quadraticCurveTo(chord * 0.55, span * 0.6, chord * 0.1 - tipBack, span);
  s.lineTo(-chord * 0.1 - tipBack, span * 0.97);
  s.quadraticCurveTo(-chord * 0.55, span * 0.5, -chord * 0.5, 0);
  s.closePath();
  return s;
}

function wingMesh(span, chord, tipBack, material) {
  const g = new THREE.ShapeGeometry(wingShape(span, chord, tipBack), 6);
  // The shape is drawn in x-y; lay it in x-z, span toward +z.
  g.rotateX(deg(90));
  return new THREE.Mesh(g, material);
}

/** One wing (side +1 near the camera, -1 far): an inner arm with the wing bar, and an outer hand that bends more. */
function buildWing(p, side, mat) {
  const root = new THREE.Group();
  const m = mat({ color: p.wing, side: THREE.DoubleSide, emissive: p.wing, emissiveIntensity: 0.35 });
  const inner = wingMesh(0.2, 0.17, 0.02, m);
  const bar = wingMesh(0.15, 0.05, 0.0, mat({ color: p.bar, side: THREE.DoubleSide, emissive: p.bar, emissiveIntensity: 0.3 }));
  bar.position.set(-0.05, 0.003, 0);
  const hand = new THREE.Group();
  hand.position.set(-0.02, 0, 0.195);
  const outer = wingMesh(0.24, 0.13, 0.08, mat({ color: p.tips, side: THREE.DoubleSide, emissive: p.tips, emissiveIntensity: 0.35 }));
  hand.add(outer);
  root.add(inner, bar, hand);
  if (side < 0) root.scale.z = -1;
  return { root, hand };
}

/** style 'cartoon' gives the big-headed, big-eyed, toon-shaded bird. */
export function buildBird(plumage, style = 'real') {
  const p = PLUMAGES[plumage];
  const cartoon = style === 'cartoon';
  const mat = cartoon ? toon : realMat;
  const bird = new THREE.Group();
  const body = new THREE.Group();
  bird.add(body);
  // Body: a long egg, darker back, cream belly.
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 12), mat({ color: p.body }));
  torso.scale.set(1.55, 0.78, 0.82);
  const back = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), mat({ color: p.back }));
  back.scale.set(1.5, 0.8, 0.84);
  back.position.y = 0.004;
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 12, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45), mat({ color: p.belly }));
  belly.scale.set(1.45, 0.8, 0.78);
  // Neck and head, forward and up.
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.1, 12), mat({ color: p.body }));
  neck.position.set(0.15, 0.04, 0);
  neck.rotation.z = deg(-60);
  const head = new THREE.Group();
  head.position.set(0.2, 0.07, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 12), mat({ color: p.head }));
  skull.scale.set(1.15, 0.95, 0.9);
  const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), mat({ color: p.belly }));
  cheek.position.set(0.012, -0.018, 0.026);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), mat({ color: 0x111111, shininess: 80, specular: 0xffffff }));
  eye.position.set(0.024, 0.012, 0.04);
  const eye2 = eye.clone();
  eye2.position.z = -0.04;
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.075, 10), mat({ color: 0xd9a640, shininess: 30 }));
  beak.rotation.z = deg(-90);
  beak.position.set(0.085, -0.004, 0);
  beak.scale.set(1, 1, 0.75);
  head.add(skull, cheek, eye, eye2, beak);
  if (cartoon) {
    // A big round head with big eyes: white with a black pupil looking ahead, and a short thick beak.
    head.scale.setScalar(1.55);
    head.position.set(0.215, 0.1, 0);
    for (const [e, z] of [[eye, 1], [eye2, -1]]) {
      e.geometry = new THREE.SphereGeometry(0.021, 16, 12);
      e.material = new THREE.MeshBasicMaterial({ color: 0xffffff });
      e.position.set(0.026, 0.016, z * 0.034);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 12, 8), new THREE.MeshBasicMaterial({ color: 0x111111 }));
      pupil.position.set(0.012, 0.002, z * 0.012);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      shine.position.set(0.019, 0.007, z * 0.016);
      e.add(pupil, shine);
    }
    beak.material = mat({ color: p.beak });
    beak.scale.set(1.5, 0.7, 1.1);
    beak.position.set(0.07, -0.01, 0);
    torso.scale.set(1.35, 0.92, 0.95);
    back.scale.set(1.3, 0.94, 0.97);
    belly.scale.set(1.28, 0.94, 0.92);
  }
  // Tail: a fan behind.
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 4), mat({ color: p.tips }));
  tail.rotation.z = deg(90);
  tail.scale.set(1, 1, 0.25);
  tail.position.set(-0.19, 0.0, 0);
  // Feet tucked under.
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 0.07, 6), mat({ color: 0x8a7350 }));
  foot.rotation.z = deg(80);
  foot.position.set(-0.1, -0.06, 0.015);
  body.add(torso, back, belly, neck, head, tail, foot);
  const near = buildWing(p, 1, mat), far = buildWing(p, -1, mat);
  for (const w of [near, far]) {
    w.root.position.set(0.03, 0.04, 0);
    body.add(w.root);
  }

  /**
   * Pose: dir 'right' | 'left'; climb: degrees nose-up; flap: 0..1 through a wingbeat;
   * hit: startled, wings flung up; fall: 0..1 through a tumble, wings folded; up: seen from below, climbing away.
   */
  function pose({ dir = 'right', climb = 0, flap = 0, hit = false, fall = null, up = false }) {
    bird.scale.x = dir === 'left' ? -1 : 1;
    bird.rotation.set(0, up ? deg(90) : 0, 0);
    body.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    // A little from below and in front, so both wings read.
    body.rotation.x = deg(-28);
    body.rotation.y = deg(-12);
    body.rotation.z = deg(climb);
    let a, h;
    if (hit) {
      a = deg(70);
      h = deg(20);
      head.rotation.z = deg(35);
      body.rotation.z = deg(18);
    } else if (fall !== null) {
      // Wings folded half open, the body turning over as it drops.
      a = deg(-15 + 25 * Math.sin(fall * Math.PI * 2));
      h = deg(-40);
      body.rotation.z = deg(-90 - fall * 360);
      body.rotation.x = deg(-28 + 20 * Math.sin(fall * Math.PI * 2));
      head.rotation.z = deg(-30);
    } else {
      // Downstroke is quicker than the upstroke: ease the phase.
      const s = Math.cos(flap * Math.PI * 2);
      a = deg(-50 + 110 * (0.5 + 0.5 * s));
      h = deg(-5 + 30 * s);
    }
    if (up) {
      // Straight up and away, seen from behind: nose up, wings out to the sides.
      body.rotation.set(deg(-25), 0, deg(75));
    }
    near.root.rotation.x = -a;
    far.root.rotation.x = a;
    near.hand.rotation.x = -h;
    far.hand.rotation.x = -h;
  }
  return { object: bird, pose };
}

const FLAP = 6;
/** Frames, in order: fly right and left, climb right and left, up and away, hit (2), fall (4). */
export function birdFrames() {
  const f = [];
  for (const dir of ['right', 'left']) for (let i = 0; i < FLAP; i++) f.push({ dir, flap: i / FLAP });
  for (const dir of ['right', 'left']) for (let i = 0; i < FLAP; i++) f.push({ dir, climb: 30, flap: i / FLAP });
  for (let i = 0; i < FLAP; i++) f.push({ up: true, flap: i / FLAP });
  f.push({ hit: true }, { hit: true, dir: 'left' });
  for (let i = 0; i < 4; i++) f.push({ fall: i / 4 });
  return f;
}

/** A clay disc: a shallow yellow dome with a pale ring, spinning flat; then broken into shards. */
export function buildClay() {
  const mat = realMat;
  const grp = new THREE.Group();
  const disc = new THREE.Group();
  grp.add(disc);
  const yellow = mat({ color: 0xe6c94a, shininess: 25 });
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 0.035, 28, 1), yellow);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.002, 28), mat({ color: 0xf6efcf }));
  top.position.y = 0.018;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.006, 6, 28), mat({ color: 0x8a7a40 }));
  ring.rotation.x = deg(90);
  ring.position.y = 0.006;
  // A notch so the spin shows.
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.012), mat({ color: 0x6e6030 }));
  mark.position.set(0.05, 0.02, 0);
  disc.add(dome, top, ring, mark);
  // Shards for the break.
  const shards = [];
  for (let k = 0; k < 7; k++) {
    const g = new THREE.CylinderGeometry(0.06 + (k % 3) * 0.01, 0.09, 0.03, 3, 1, false, (k / 7) * Math.PI * 2, (Math.PI * 2) / 7);
    const m = new THREE.Mesh(g, k % 2 ? yellow : mat({ color: 0xd8bd44 }));
    m.visible = false;
    grp.add(m);
    shards.push({ m, a: (k / 7) * Math.PI * 2 + 0.4 });
  }
  function pose({ spin = 0, broken = null }) {
    disc.visible = broken === null;
    grp.rotation.set(deg(28), 0, deg(-8));
    disc.rotation.y = spin * Math.PI * 2;
    for (const [k, s] of shards.entries()) {
      s.m.visible = broken !== null;
      if (broken === null) continue;
      const d = 0.03 + broken * 0.09;
      s.m.position.set(Math.cos(s.a) * d, Math.sin(s.a) * d * 0.6 - broken * broken * 0.08, Math.sin(s.a) * d * 0.4);
      s.m.rotation.set(broken * (3 + k), broken * (2 + k * 0.7), broken * 4);
      s.m.scale.setScalar(1 - broken * 0.35);
    }
  }
  return { object: grp, pose };
}

/** Frames: spin (6), break (4, the last nearly gone). */
export function clayFrames() {
  const f = [];
  for (let i = 0; i < 6; i++) f.push({ spin: i / 6 });
  for (let i = 0; i < 4; i++) f.push({ broken: 0.1 + i * 0.3 });
  return f;
}
