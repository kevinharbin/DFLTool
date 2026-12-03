// Practical-shooting targets on their stands, drawn generic (no league's marks): a cardboard target
// with A/C/D scoring perforations, a cardboard target with -0/-1/-3 circles, white no-shoots of both
// (the second with open hands), a steel popper and a round plate on a stand. Paper turns edge-on when
// it is neutralized (and the reverse when it appears, like a turner); steel falls back on its hinge.
// No red anywhere: the laser detector reads red as shots.
//
// Sizes in meters. The targets' geometry is exported so the pack's hit zones can be worked out from
// the same numbers (see the range-day pack README).
import * as THREE from 'three';
import { box, deg, grain, mat, paint, rng } from './kit.js';

/** Where a paper target's bottom edge sits above the ground. */
export const PAPER_BASE = 0.98;

/** Outline of the classic cardboard target, origin at its bottom centre: shoulders cut off, square head. */
export const CLASSIC = [
  [-0.17, 0], [0.17, 0], [0.23, 0.06], [0.23, 0.46], [0.11, 0.58], [0.075, 0.58], [0.075, 0.71], [0.055, 0.74],
  [-0.055, 0.74], [-0.075, 0.71], [-0.075, 0.58], [-0.11, 0.58], [-0.23, 0.46], [-0.23, 0.06],
];
/** Its scoring areas: [x0, y0, x1, y1] rectangles; D is the rest of the outline. */
export const CLASSIC_ZONES = {
  headA: [-0.04, 0.625, 0.04, 0.705],
  bodyA: [-0.075, 0.2, 0.075, 0.48],
  C: [-0.15, 0.07, 0.15, 0.52],
  head: [-0.075, 0.58, 0.075, 0.74],
};

/** The defensive cardboard target: rounded shoulders and an oval head. Circles are [x, y, r]. */
export const DEFENSIVE_ZONES = {
  head0: [0, 0.645, 0.05],
  body0: [0, 0.36, 0.1],
  one: [-0.15, 0.1, 0.15, 0.53],
  head: [0, 0.645, 0.08, 0.1],
};

function defensiveShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.2, 0);
  s.lineTo(0.2, 0);
  s.quadraticCurveTo(0.23, 0, 0.23, 0.04);
  s.lineTo(0.23, 0.42);
  s.quadraticCurveTo(0.23, 0.53, 0.1, 0.54);
  s.lineTo(0.055, 0.545);
  // The head: an oval sitting on a short neck.
  s.absellipse(0, 0.645, 0.08, 0.1, deg(-45), deg(225), false);
  s.lineTo(-0.1, 0.54);
  s.quadraticCurveTo(-0.23, 0.53, -0.23, 0.42);
  s.lineTo(-0.23, 0.04);
  s.quadraticCurveTo(-0.23, 0, -0.2, 0);
  return s;
}

const polyShape = (pts) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));

/** Texture painted in target meters: (x, y) in [-0.25, 0.25] x [0, 0.76], y up. */
function face(draw, seed) {
  const W = 256, H = 390, sx = W / 0.5, sy = H / 0.78;
  return paint(W, H, (x, w, h) => {
    x.save();
    x.translate(w / 2, h);
    x.scale(sx, -sy);
    draw(x);
    x.restore();
    grain(x, w, h, 14, seed);
  });
}

/** Fine dashes, like the perforated scoring lines pressed into cardboard. */
function perf(x, path) {
  x.save();
  x.strokeStyle = 'rgba(70,48,24,0.55)';
  x.lineWidth = 0.003;
  x.setLineDash([0.008, 0.006]);
  path();
  x.stroke();
  x.restore();
}

function letter(x, t, px, py, color = 'rgba(70,48,24,0.6)') {
  x.save();
  x.translate(px, py);
  x.scale(0.001, -0.001);
  x.fillStyle = color;
  x.font = 'bold 30px sans-serif';
  x.textAlign = 'center';
  x.fillText(t, 0, 0);
  x.restore();
}

function cardboard(x, color) {
  x.fillStyle = color;
  x.fillRect(-0.3, -0.05, 0.6, 0.9);
  // Corrugation shows faintly as vertical bands.
  for (let i = -30; i < 30; i++) {
    x.fillStyle = `rgba(0,0,0,${i % 2 ? 0.025 : 0})`;
    x.fillRect(i * 0.01, 0, 0.005, 0.8);
  }
}

/** A few patched holes: tape squares over earlier hits. */
function pasters(x, seed, color) {
  const r = rng(seed);
  for (let i = 0; i < 7; i++) {
    x.fillStyle = color;
    const px = (r() - 0.5) * 0.36, py = 0.08 + r() * 0.55;
    x.fillRect(px, py, 0.016, 0.016);
  }
}

function classicFace(noShoot) {
  return face((x) => {
    cardboard(x, noShoot ? '#eeeee8' : '#c9a46c');
    if (noShoot) return pasters(x, 4, 'rgba(255,255,255,0.9)');
    const Z = CLASSIC_ZONES;
    const rect = (b) => () => {
      x.beginPath();
      x.rect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    };
    perf(x, rect(Z.headA));
    perf(x, rect(Z.bodyA));
    perf(x, () => {
      // C: the rectangle with its top corners cut like the shoulders.
      const [x0, y0, x1, y1] = Z.C;
      x.beginPath();
      x.moveTo(x0, y0);
      x.lineTo(x1, y0);
      x.lineTo(x1, y1 - 0.06);
      x.lineTo(x1 - 0.06, y1);
      x.lineTo(x0 + 0.06, y1);
      x.lineTo(x0, y1 - 0.06);
      x.closePath();
    });
    perf(x, () => {
      x.beginPath();
      x.moveTo(-0.075, 0.58);
      x.lineTo(0.075, 0.58);
    });
    letter(x, 'A', 0, 0.45);
    letter(x, 'C', 0.115, 0.08);
    letter(x, 'D', 0.195, 0.1);
    letter(x, 'B', 0.055, 0.6);
    pasters(x, 3, 'rgba(176,140,88,0.95)');
  }, noShoot ? 6 : 2);
}

function hand(x, px, py, s, flip) {
  // An open hand: palm and five fingers, outlined.
  x.save();
  x.translate(px, py);
  x.scale(flip ? -s : s, s);
  x.strokeStyle = 'rgba(25,25,25,0.85)';
  x.lineWidth = 0.006 / s;
  x.lineJoin = 'round';
  x.beginPath();
  x.moveTo(-0.03, 0);
  x.lineTo(-0.034, 0.05);
  const fingers = [[-0.03, 0.06, 0.095], [-0.012, 0.062, 0.11], [0.006, 0.062, 0.105], [0.024, 0.06, 0.09]];
  for (const [fx, y0, y1] of fingers) {
    x.lineTo(fx - 0.004, y1);
    x.arc(fx + 0.004, y1, 0.008, Math.PI, 0, true);
    x.lineTo(fx + 0.012, y0);
  }
  x.lineTo(0.036, 0.045);
  // Thumb out to the side.
  x.lineTo(0.06, 0.06);
  x.arc(0.066, 0.052, 0.009, deg(130), deg(-60), true);
  x.lineTo(0.034, 0.012);
  x.lineTo(0.03, 0);
  x.stroke();
  x.restore();
}

function defensiveFace(noShoot) {
  return face((x) => {
    cardboard(x, noShoot ? '#eeeee8' : '#c4a06a');
    if (noShoot) {
      hand(x, -0.085, 0.26, 1.15, true);
      hand(x, 0.085, 0.26, 1.15, false);
      return pasters(x, 8, 'rgba(255,255,255,0.9)');
    }
    const Z = DEFENSIVE_ZONES;
    const circ = (c) => () => {
      x.beginPath();
      x.arc(c[0], c[1], c[2], 0, Math.PI * 2);
    };
    perf(x, circ(Z.head0));
    perf(x, circ(Z.body0));
    perf(x, () => {
      const [x0, y0, x1, y1] = Z.one;
      x.beginPath();
      x.moveTo(x0, y0);
      x.lineTo(x1, y0);
      x.lineTo(x1, y1 - 0.05);
      x.quadraticCurveTo(x1, y1, x1 - 0.05, y1);
      x.lineTo(x0 + 0.05, y1);
      x.quadraticCurveTo(x0, y1, x0, y1 - 0.05);
      x.closePath();
    });
    letter(x, '0', 0, 0.37);
    letter(x, '-1', 0.12, 0.13);
    letter(x, '-3', 0.195, 0.07);
    pasters(x, 5, 'rgba(170,136,86,0.95)');
  }, noShoot ? 7 : 1);
}

/** A flat card from an outline, thick as cardboard, its texture laid on in target meters. */
function card(shape, tex, thick = 0.006) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 18 });
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 0.25) / 0.5, p.getY(i) / 0.78);
  g.translate(0, 0, -thick / 2);
  const edge = mat({ color: 0xa88956, shininess: 2 });
  return new THREE.Mesh(g, [mat({ map: tex, shininess: 3 }), edge]);
}

const wood = () =>
  paint(64, 128, (x, w, h) => {
    x.fillStyle = '#b48c58';
    x.fillRect(0, 0, w, h);
    const r = rng(9);
    x.strokeStyle = 'rgba(90,60,25,0.35)';
    for (let i = 0; i < 9; i++) {
      x.beginPath();
      const gx = r() * w;
      x.moveTo(gx, 0);
      x.bezierCurveTo(gx + 4, h * 0.3, gx - 4, h * 0.7, gx + 2, h);
      x.stroke();
    }
    grain(x, w, h, 16, 9);
  });

/** Two furring strips down to a wooden base: the usual target stand. */
function stand(woodTex) {
  const grp = new THREE.Group();
  const w = mat({ map: woodTex, shininess: 4 });
  for (const sx of [-0.13, 0.13]) {
    const stick = box(0.036, 1.32, 0.018, w);
    stick.position.set(sx, 0.06 + 0.66, -0.014);
    grp.add(stick);
  }
  const base = box(0.7, 0.09, 0.09, w);
  base.position.set(0, 0.045, -0.02);
  const foot = box(0.09, 0.07, 0.42, w);
  foot.position.set(0, 0.035, -0.02);
  const cross = box(0.4, 0.05, 0.04, w);
  cross.position.set(0, 0.32, -0.03);
  grp.add(base, foot, cross);
  return grp;
}

/** A paper target on its stand; turn(a) swings target and sticks about the vertical axis. */
function paper(shape, tex, woodTex) {
  const root = new THREE.Group();
  const sticks = stand(woodTex);
  const t = card(shape, tex);
  t.position.y = PAPER_BASE;
  const turner = new THREE.Group();
  turner.add(t);
  root.add(sticks, turner);
  return {
    object: root,
    turn(a) {
      turner.rotation.y = deg(a);
    },
  };
}

const steelPaint = (seed) =>
  paint(128, 256, (x, w, h) => {
    x.fillStyle = '#e9e9e3';
    x.fillRect(0, 0, w, h);
    const r = rng(seed);
    // Grey splash where earlier hits took the paint off, mostly high on the plate.
    for (let i = 0; i < 26; i++) {
      const cx = w * (0.3 + r() * 0.4), cy = h * (0.08 + r() * 0.5), rad = 1.5 + r() * 4;
      x.fillStyle = `rgba(90,92,96,${0.35 + r() * 0.4})`;
      x.beginPath();
      x.arc(cx, cy, rad, 0, 7);
      x.fill();
      x.strokeStyle = 'rgba(120,122,126,0.35)';
      for (let k = 0; k < 5; k++) {
        const a = r() * 7;
        x.beginPath();
        x.moveTo(cx, cy);
        x.lineTo(cx + Math.cos(a) * rad * 3, cy + Math.sin(a) * rad * 3);
        x.stroke();
      }
    }
    grain(x, w, h, 10, seed);
  });

const dark = () => mat({ color: 0x3b3f44, shininess: 30, specular: 0x444444 });

/** Popper outline: round head, narrow neck, body widening to the foot. 1.07 m tall. */
export const POPPER = { head: [0, 0.96, 0.1], body: [[-0.15, 0.06], [0.15, 0.06], [0.05, 0.84], [-0.05, 0.84]] };

function popper() {
  const s = new THREE.Shape();
  s.moveTo(-0.15, 0.06);
  s.lineTo(0.15, 0.06);
  s.lineTo(0.05, 0.82);
  s.lineTo(0.04, 0.87);
  s.absarc(0, 0.96, 0.1, deg(-66), deg(246), false);
  s.lineTo(-0.05, 0.82);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false, curveSegments: 24 });
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 0.2) / 0.4, p.getY(i) / 1.08);
  g.translate(0, -0.06, -0.006);
  const plate = new THREE.Mesh(g, [mat({ map: steelPaint(12), shininess: 18 }), mat({ color: 0x9a9c9e, shininess: 30 })]);
  const hinge = new THREE.Group();
  hinge.position.y = 0.06;
  hinge.add(plate);
  const root = new THREE.Group();
  // Base: a steel channel on the ground with a hinge block and a counterweight arm behind.
  const base = box(0.56, 0.05, 0.32, dark());
  base.position.set(0, 0.025, -0.06);
  const block = box(0.34, 0.06, 0.06, dark());
  block.position.set(0, 0.06, 0);
  root.add(base, block, hinge);
  return {
    object: root,
    fall(a) {
      hinge.rotation.x = -deg(a);
    },
  };
}

/** Round plate on a post: the plate's centre and radius. */
export const PLATE = [0, 1.06, 0.1];

function plateStand() {
  const root = new THREE.Group();
  const d = dark();
  const post = box(0.05, 0.92, 0.05, d);
  post.position.set(0, 0.48, -0.05);
  const foot = box(0.5, 0.05, 0.08, d);
  foot.position.set(0, 0.025, -0.05);
  const foot2 = box(0.08, 0.05, 0.45, d);
  foot2.position.set(0, 0.025, -0.05);
  const arm = box(0.14, 0.03, 0.06, d);
  arm.position.set(0, 0.95, -0.03);
  root.add(post, foot, foot2, arm);
  // The plate hangs from a hinge at its bottom edge on the arm and falls back when hit.
  const g = new THREE.CylinderGeometry(0.1, 0.1, 0.012, 32);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 0.12) / 0.24, (p.getY(i) + 0.12) / 0.24 * 0.6);
  g.translate(0, 0.1, 0);
  const plate = new THREE.Mesh(g, mat({ map: steelPaint(21), shininess: 18 }));
  const hinge = new THREE.Group();
  hinge.position.set(0, 0.96, 0);
  hinge.add(plate);
  root.add(hinge);
  return {
    object: root,
    fall(a) {
      hinge.rotation.x = -deg(a);
    },
  };
}

/** Every target; a pose shows one of them, turned or fallen by its angle. */
export function buildTargets() {
  const woodTex = wood();
  const kinds = [
    paper(polyShape(CLASSIC), classicFace(false), woodTex),
    paper(defensiveShape(), defensiveFace(false), woodTex),
    paper(polyShape(CLASSIC), classicFace(true), woodTex),
    paper(defensiveShape(), defensiveFace(true), woodTex),
    popper(),
    plateStand(),
  ];
  const root = new THREE.Group();
  for (const k of kinds) {
    // Seen from a little above, as from a shooter's eyes a few metres back.
    k.object.rotation.x = deg(4);
    root.add(k.object);
  }
  return {
    object: root,
    pose(p) {
      kinds.forEach((k, i) => (k.object.visible = i === p.show));
      const k = kinds[p.show];
      if (k.turn) k.turn(p.a ?? 0);
      else k.fall(p.a ?? 0);
    },
  };
}

// Rows of 8: idle, then the turn (paper) or fall (steel).
const TURN = [24, 48, 70, 88];
const FALL = [18, 40, 62, 80, 90];
export const targetFrames = {};
for (let row = 0; row < 6; row++) {
  targetFrames[row * 8] = { show: row, a: 0 };
  (row < 4 ? TURN : FALL).forEach((a, i) => (targetFrames[row * 8 + 1 + i] = { show: row, a }));
}
