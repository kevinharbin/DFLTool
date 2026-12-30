// Low-poly 3D worlds for world levels: a canyon, a hangar, a city street or a tech base, built around the level's route
// (its stations in order), plus the props the level places. Flat-shaded, a few colors per surface, fog for
// depth. Nothing strongly red or green: the laser detector looks for those.
//
// World axes are x east, y up, z north (meters). three.js looks down -z, so a world point (x, y, z) sits at
// three.js (x, y, -z), and a heading h (clockwise from north) is a rotation of -h about y.
import { ELEVATOR_WAIT } from '@dfl/engine';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { levelPaths, type WorldPath } from '@dfl/engine';
import type { Level } from '@dfl/schema';

type World = NonNullable<Level['world']>;
type Prop = World['props'][number];
type P2 = [number, number];

export function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, -z);
const rad = (d: number) => (d * Math.PI) / 180;

function mat(color: number | string, o: { emissive?: number; vertexColors?: boolean; side?: THREE.Side; map?: THREE.Texture } = {}) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: o.emissive ?? 0, vertexColors: o.vertexColors ?? false, side: o.side ?? THREE.FrontSide, map: o.map ?? null });
}

/** A texture painted on a canvas. */
function paint(w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void, repeat: P2 = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  return t;
}

/** Place an object at a world point, turned to a heading. */
function put(o: THREE.Object3D, x: number, z: number, heading = 0, y = 0) {
  o.position.copy(V(x, y, z));
  o.rotation.y = -rad(heading);
  return o;
}

/** Points every step meters along a polyline, with the unit direction there. */
function resample(pts: P2[], step: number): { p: P2; d: P2 }[] {
  const out: { p: P2; d: P2 }[] = [];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const d: P2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    for (let s = carry; s <= L; s += step) out.push({ p: [a[0] + d[0] * s, a[1] + d[1] * s], d });
    carry = (((carry - L) % step) + step) % step;
  }
  return out;
}

/** The route, run on straight past its ends (by at the start, byEnd at the end) so the set does not stop at a station. */
function extended(route: P2[], by: number, byEnd = by, run: [P2 | null, P2 | null] = [null, null]): P2[] {
  if (route.length < 2 || Math.hypot(route[1]![0] - route[0]![0], route[1]![1] - route[0]![1]) < 1e-6) {
    const p = route[0] ?? [0, 0];
    return [[p[0], p[1] - by], p, [p[0], p[1] + by]];
  }
  const dir = (a: P2, b: P2): P2 => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  };
  const a = route[0]!, a2 = route[Math.min(route.length - 1, 3)]!, z = route[route.length - 1]!, z2 = route[Math.max(0, route.length - 4)]!;
  const da = run[0] ?? dir(a2, a), dz = run[1] ?? dir(z2, z);
  const ends: [P2[], P2[]] = [by > 0 ? [[a[0] + da[0] * by, a[1] + da[1] * by]] : [], byEnd > 0 ? [[z[0] + dz[0] * byEnd, z[1] + dz[1] * byEnd]] : []];
  return [...ends[0], ...route, ...ends[1]];
}

/** Distance from a point to the route. */
function routeDist(route: P2[], p: P2): number {
  let best = Infinity;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!, b = route[i]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t));
  }
  return route.length === 1 ? Math.hypot(p[0] - route[0]![0], p[1] - route[0]![1]) : best;
}

/**
 * The set seen from above, as it is built: what the editor's map draws so the walls show. In world meters
 * (x east, z north).
 */
export interface WorldPlan {
  /** Solid ground the camera cannot pass: canyon rock, hangar walls. Filled polygons. */
  walls: P2[][];
  /** The faces of those walls, at their foot: polylines. */
  edges: P2[][];
  /** Buildings, crates and containers: filled polygons. */
  blocks: P2[][];
  /** Boulders: where and how big. */
  rocks: { at: P2; r: number }[];
  /** The walls as lines, the solid side on the right: what the level's own walls start from when edited. */
  lines: WallLine[];
}
/** A wall as the level stores it (world.walls): points along its foot, the solid side on the right. */
export interface WallLine {
  pts: P2[];
  closed?: boolean;
}
let plan: WorldPlan = { walls: [], edges: [], blocks: [], rocks: [], lines: [] };

/** A wall line's points, closed back to the first when it is closed. */
const wallPts = (w: WallLine): P2[] => (w.closed && w.pts.length > 2 ? [...w.pts, w.pts[0]!] : w.pts);

/** Fewer points along a line, none more than tol meters off it (Douglas-Peucker). */
export function simplify(pts: P2[], tol: number): P2[] {
  if (pts.length < 3) return pts.slice();
  const a = pts[0]!, b = pts[pts.length - 1]!;
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = routeDist([a, b], pts[i]!);
    if (d > far) [far, at] = [d, i];
  }
  if (far <= tol) return [a, b];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

/** Distance from a point to the nearest wall line, negative on its open side (left), positive on its solid side. */
export function wallSide(walls: WallLine[], p: P2): number {
  let best = Infinity, sign = -1;
  for (const w of walls) {
    const pts = wallPts(w);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!, d = routeDist([a, b], p);
      if (d < best) {
        best = d;
        // Right of a to b: the cross product of (b - a) and (p - a) is negative.
        sign = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0 ? 1 : -1;
      }
    }
  }
  return best * sign;
}
const flat = (v: THREE.Vector3): P2 => [v.x, -v.z];
/** Where an object stands, seen from above: its bounding box. */
function footprint(o: THREE.Object3D): { box: P2[]; at: P2; r: number } {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  const [x0, x1, z0, z1] = [b.min.x, b.max.x, -b.max.z, -b.min.z];
  return { box: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], at: [(x0 + x1) / 2, (z0 + z1) / 2], r: Math.max(x1 - x0, z1 - z0) / 2 };
}

/** A path the world is built along (see levelPaths), and the ground it keeps clear: itself, run on past its open ends. */
type Way = WorldPath & { reach: P2[] };

function reach(paths: WorldPath[], far: number): Way[] {
  return paths.map((w) => ({ ...w, reach: extended(w.pts, w.open[0] ? far : 0, w.open[1] ? far : 0, w.run) }));
}

/** A way run on past its ends: far where it leads nowhere else, a little where it meets other ways (to close the corner). */
function wayExtended(w: Way, far: number, near = 12): P2[] {
  return extended(w.pts, w.open[0] ? far : near, w.open[1] ? far : near, w.run);
}

/** Distance from a point to the nearest of some ways. */
function waysDist(ways: Way[], p: P2): number {
  let best = Infinity;
  for (const w of ways) best = Math.min(best, routeDist(w.reach, p));
  return best;
}

// ---------- Props ----------

/**
 * A boulder: a lumpy, chipped stone with flat cleaved faces and faint layers, each face its own shade.
 * It takes as many draws from r as the plain rock it replaced (180), so what is placed after a rock (the
 * canyon's boulders) stays where it was, and its size stays within the same bounds.
 */
function rock(r: () => number, size: number, color = 0x8f8272) {
  const seed = r();
  for (let i = 1; i < 180; i++) r();
  const q = rng(Math.floor(seed * 2 ** 31) + 7);
  const g = new THREE.IcosahedronGeometry(size, 1);
  const pos = g.attributes.position!;
  const stretch = new THREE.Vector3(0.85 + q() * 0.4, 0.6 + q() * 0.25, 0.85 + q() * 0.4);
  // Flat cleaved faces: corners past a plane are pressed onto it. One across the top, two on the sides.
  const cuts = [0, 1, 2].map((k) => {
    const a = q() * Math.PI * 2, up = k === 0 ? 0.75 + q() * 0.25 : (q() - 0.3) * 0.5;
    const n = new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - up * up), up, Math.sin(a) * Math.sqrt(1 - up * up));
    return { n, d: size * (k === 0 ? 0.45 + q() * 0.15 : 0.7 + q() * 0.15) };
  });
  // Each face has its own copy of its corners: move every copy of a corner alike, so the faces stay joined
  // and the rock is a closed shell.
  const moved = new Map<string, THREE.Vector3>();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let m = moved.get(key);
    if (!m) {
      m = v.clone().multiplyScalar(0.84 + q() * 0.26).multiply(stretch);
      for (const c of cuts) {
        const over = m.dot(c.n) - c.d;
        if (over > 0) m.addScaledVector(c.n, -over);
      }
      moved.set(key, m);
    }
    pos.setXYZ(i, m.x, m.y, m.z);
  }
  g.computeVertexNormals();
  // A shade per face: lighter where it faces up, darker low down, with faint bands of layered stone.
  const base = new THREE.Color(color);
  const cols = new Float32Array(pos.count * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const band = q() * 10;
  for (let f = 0; f < pos.count; f += 3) {
    a.fromBufferAttribute(pos, f);
    b.fromBufferAttribute(pos, f + 1);
    c.fromBufferAttribute(pos, f + 2);
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
    const y = (a.y + b.y + c.y) / 3 / size;
    const k = (0.76 + q() * 0.3) * (n.y > 0.55 ? 1.12 : 1) * (y < -0.15 ? 0.8 : 1) * (1 + 0.08 * Math.sin(y * 9 + band));
    // Some faces a little cooler and greyer, some warmer: weathered stone, never green.
    const warm = (q() - 0.5) * 0.08;
    for (let i = 0; i < 3; i++) {
      cols[(f + i) * 3] = Math.min(1, base.r * k * (1 + warm));
      cols[(f + i) * 3 + 1] = Math.min(1, base.g * k);
      cols[(f + i) * 3 + 2] = Math.min(1, base.b * k * (1 - warm));
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const m = new THREE.Mesh(g, mat(0xffffff, { vertexColors: true }));
  m.position.y = size * 0.25;
  const o = new THREE.Group();
  o.add(m);
  return o;
}

function wreck(r: () => number) {
  const g = new THREE.Group();
  const hull = mat(0x7d8894), dark = mat(0x3f454c), burnt = mat(0x2a2a2a);
  // Fuselage nose-down in the ground, tipped onto one side.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 13, 8), hull);
  body.rotation.set(rad(90), 0, rad(8));
  body.position.set(0, 1.6, 0);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.5, 8), hull);
  nose.rotation.x = rad(-90);
  nose.position.set(0, 1.2, -8.2);
  nose.rotation.z = rad(14);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x4d6b80));
  canopy.position.set(0, 3, -4.5);
  canopy.rotation.z = rad(8);
  // One wing whole, one torn off and stuck in the ground behind.
  const wing = new THREE.Mesh(new THREE.BoxGeometry(9, 0.35, 3.6), hull);
  wing.position.set(5, 1.2, 0.5);
  wing.rotation.z = rad(-6);
  const torn = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.35, 3.2), dark);
  torn.position.set(-6.5, 1.4, 7);
  torn.rotation.set(rad(20), rad(35), rad(55));
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.6, 2.6), hull);
  fin.position.set(0.5, 4.2, 5.4);
  fin.rotation.z = rad(8);
  const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 3, 8), dark);
  engine.rotation.x = rad(90);
  engine.position.set(2.6, 1.3, 4.5);
  // Scorched ground and scattered plates.
  const scorch = new THREE.Mesh(new THREE.CircleGeometry(8, 10), burnt);
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.06;
  scorch.userData.flat = true;
  g.add(body, nose, canopy, wing, torn, fin, engine, scorch);
  for (let i = 0; i < 7; i++) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.6 + r() * 1.4, 0.12, 0.5 + r() * 1.2), r() < 0.5 ? hull : dark);
    plate.position.set((r() - 0.5) * 14, 0.1, (r() - 0.5) * 18);
    plate.rotation.set((r() - 0.5) * 0.6, r() * 6, (r() - 0.5) * 0.6);
    plate.userData.flat = true;
    g.add(plate);
  }
  return g;
}

// ---------- Alien debris (the aliens' set: violet shell, pale bone, cyan and amber glows; never red or green) ----------

/** A crashed alien pod: a ribbed violet shell half sunk in the ground, split open, a cyan glow inside, on scorched ground. */
function alienPod(r: () => number) {
  const g = new THREE.Group();
  const shell = mat(0x4c3d70), bone = mat(0xd6cfc0), inner = mat(0x1e1628, { emissive: 0x0a3a48 }), burnt = mat(0x26222c);
  const tilt = new THREE.Group();
  tilt.rotation.set(rad(-18), rad(r() * 360), rad(12));
  tilt.position.y = 0.55;
  g.add(tilt);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 10), inner);
  core.scale.set(1, 0.9, 1.5);
  tilt.add(core);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), mat(0x4ae4ff, { emissive: 0x2ab4d8 }));
  glow.position.set(0, 0.25, 0.1);
  tilt.add(glow);
  // Four shell plates round it, one peeled back, each with a bone rib along it.
  for (let k = 0; k < 4; k++) {
    const peel = k === 1 ? 55 : 6 + r() * 8;
    const hinge = new THREE.Group();
    hinge.rotation.z = (k / 4) * Math.PI * 2;
    tilt.add(hinge);
    const piv = new THREE.Group();
    piv.position.y = 0.95;
    piv.rotation.x = 0;
    piv.rotation.z = rad(-peel);
    hinge.add(piv);
    const plate = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 10, Math.PI / 4 + 0.05, Math.PI / 2 - 0.1, 0, Math.PI), shell);
    plate.material.side = THREE.DoubleSide;
    plate.scale.set(1, 1, 1.55);
    plate.rotation.z = -Math.PI / 2;
    plate.position.y = -0.95;
    piv.add(plate);
    const rib = new THREE.Mesh(new THREE.TorusGeometry(1.07, 0.07, 5, 14, Math.PI), bone);
    rib.scale.set(1, 1, 1.55);
    rib.rotation.set(Math.PI / 2, 0, 0);
    rib.position.y = -0.95;
    piv.add(rib);
  }
  const scorch = new THREE.Mesh(new THREE.CircleGeometry(4.2, 12), burnt);
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.y = 0.05;
  scorch.userData.flat = true;
  g.add(scorch);
  for (let i = 0; i < 6; i++) {
    const shard = new THREE.Mesh(new THREE.ConeGeometry(0.15 + r() * 0.2, 0.5 + r() * 0.6, 5), r() < 0.5 ? shell : bone);
    const a = r() * Math.PI * 2, d = 2 + r() * 2;
    shard.position.set(Math.cos(a) * d, 0.15, Math.sin(a) * d);
    shard.rotation.set(rad(60 + r() * 50), r() * 6, 0);
    shard.userData.flat = true;
    g.add(shard);
  }
  return g;
}

/** A cluster of tall violet crystals on a stone foot, their tips faintly lit. */
function alienCrystals(r: () => number) {
  const g = new THREE.Group();
  const foot = rock(r, 0.9, 0x5a5462);
  foot.scale.set(1, 0.5, 1);
  g.add(foot);
  const crystal = mat(0x6e58b8, { emissive: 0x1c1240 }), tip = mat(0x9ad8ff, { emissive: 0x2a7090 });
  const n = 5 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const h = 1.2 + r() * 1.8 * (i === 0 ? 1.4 : 1), w = 0.16 + r() * 0.14;
    const c = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(w, w * 1.1, h, 6), crystal);
    shaft.position.y = h / 2;
    const point = new THREE.Mesh(new THREE.ConeGeometry(w, w * 2.6, 6), tip);
    point.position.y = h + w * 1.3;
    c.add(shaft, point);
    const a = r() * Math.PI * 2, d = i === 0 ? 0 : 0.25 + r() * 0.45;
    c.position.set(Math.cos(a) * d, 0.2, Math.sin(a) * d);
    c.rotation.set(Math.cos(a) * d * 0.7, r() * 3, -Math.sin(a) * d * 0.7);
    g.add(c);
  }
  return g;
}

/** A hive mound: dark resin heaped up round a few openings, tubes over it, amber light deep inside. */
function alienHive(r: () => number) {
  const g = new THREE.Group();
  const resin = mat(0x3a2e52), pale = mat(0x8a7aa0), lit = mat(0x24180c, { emissive: 0x6a3c10 });
  const mound = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), resin);
  mound.scale.set(1.1, 1.45, 1);
  g.add(mound);
  for (let i = 0; i < 4; i++) {
    const lump = new THREE.Mesh(new THREE.SphereGeometry(0.6 + r() * 0.4, 10, 8), resin);
    const a = (i / 4) * Math.PI * 2 + r();
    lump.position.set(Math.cos(a) * 1.2, 0.3 + r() * 0.5, Math.sin(a) * 1.1);
    lump.scale.y = 0.7;
    g.add(lump);
  }
  // Openings: dark rings with a faint amber glow in them.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + r() * 0.5, y = 0.6 + r() * 1.1;
    const o = new THREE.Group();
    o.position.set(Math.cos(a) * 1.35, y, Math.sin(a) * 1.25);
    o.lookAt(o.position.x * 2, y, o.position.z * 2);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.1, 6, 12), pale);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.3, 12), lit);
    hole.position.z = -0.02;
    o.add(ring, hole);
    g.add(o);
  }
  // Tubes arching over it.
  for (let i = 0; i < 3; i++) {
    const tube = new THREE.Mesh(new THREE.TorusGeometry(1.1 + r() * 0.4, 0.09, 6, 14, Math.PI), pale);
    tube.rotation.y = r() * Math.PI;
    tube.position.y = 0.2;
    g.add(tube);
  }
  return g;
}

/** Crate faces, painted once a page: boards with gaps and grain (one with a stencil), and a steel case. */
let crateLooks: { boards: THREE.Material[]; frame: THREE.Material; caseBody: THREE.Material; caseFrame: THREE.Material } | null = null;
function crateMaterials() {
  if (crateLooks) return crateLooks;
  const boards = (stencil: string) =>
    paint(128, 128, (x, w, h) => {
      const q = rng(stencil.length + 3);
      const rows = 4;
      for (let i = 0; i < rows; i++) {
        const tone = 118 + Math.floor(q() * 26);
        x.fillStyle = `rgb(${tone + 22},${tone - 8},${tone - 46})`;
        x.fillRect(0, (i * h) / rows, w, h / rows);
        // Grain: long thin darker streaks along the board.
        x.strokeStyle = 'rgba(70,45,25,0.25)';
        x.lineWidth = 1;
        for (let k = 0; k < 5; k++) {
          const y = (i + 0.15 + q() * 0.7) * (h / rows);
          x.beginPath();
          x.moveTo(0, y);
          x.bezierCurveTo(w * 0.3, y + (q() - 0.5) * 4, w * 0.7, y + (q() - 0.5) * 4, w, y);
          x.stroke();
        }
        // The gap between boards, and the nails at their ends.
        x.fillStyle = 'rgba(30,20,12,0.85)';
        x.fillRect(0, ((i + 1) * h) / rows - 2, w, 2);
        x.fillStyle = 'rgba(40,40,40,0.9)';
        for (const nx of [10, w - 10]) x.fillRect(nx, (i + 0.5) * (h / rows) - 1, 2, 2);
      }
      x.fillStyle = 'rgba(35,28,22,0.7)';
      if (stencil === 'up') {
        // Two "this way up" arrows.
        for (const ax of [w * 0.36, w * 0.64]) {
          x.beginPath();
          x.moveTo(ax, h * 0.3);
          x.lineTo(ax + 11, h * 0.45);
          x.lineTo(ax + 4, h * 0.45);
          x.lineTo(ax + 4, h * 0.66);
          x.lineTo(ax - 4, h * 0.66);
          x.lineTo(ax - 4, h * 0.45);
          x.lineTo(ax - 11, h * 0.45);
          x.closePath();
          x.fill();
        }
      } else if (stencil) {
        x.font = 'bold 22px sans-serif';
        x.textAlign = 'center';
        x.fillText(stencil, w / 2, h / 2 + 8);
      }
    });
  const steel = paint(128, 128, (x, w, h) => {
    x.fillStyle = '#56606b';
    x.fillRect(0, 0, w, h);
    // Pressed ribs and a stencilled number in a pale band.
    x.fillStyle = 'rgba(0,0,0,0.18)';
    for (let i = 1; i < 4; i++) x.fillRect(0, (i * h) / 4 - 2, w, 3);
    x.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 1; i < 4; i++) x.fillRect(0, (i * h) / 4 + 1, w, 2);
    x.fillStyle = '#c9a23c';
    x.fillRect(0, h * 0.06, w, h * 0.08);
    x.fillStyle = 'rgba(230,230,220,0.75)';
    x.font = 'bold 18px sans-serif';
    x.textAlign = 'center';
    x.fillText('DF-07', w / 2, h * 0.62);
  });
  const wood = (t: THREE.Texture) => new THREE.MeshLambertMaterial({ color: 0xffffff, map: t, flatShading: true });
  crateLooks = {
    boards: [wood(boards('')), wood(boards('up')), wood(boards('DFL-3'))],
    frame: mat(0x6b4e2e),
    caseBody: new THREE.MeshLambertMaterial({ color: 0xffffff, map: steel, flatShading: true }),
    caseFrame: mat(0x2f343a),
  };
  return crateLooks;
}

/**
 * A crate: boards inside a frame of battens on every edge and a brace across each side, or now and then a
 * ribbed steel case with dark corners. Its outer size is the plain cube it replaced (one draw from r), so
 * placement, cover and stacking stay as they were.
 */
function crate(r: () => number) {
  const s = 1.1 + r() * 0.4;
  const q = rng(Math.floor(s * 1e6));
  const steel = q() < 0.3;
  const look = crateMaterials();
  const g = new THREE.Group();
  const t = s * 0.085, inset = s * 0.94;
  const body = new THREE.Mesh(new THREE.BoxGeometry(inset, inset, inset), steel ? look.caseBody : look.boards[Math.floor(q() * look.boards.length)]!);
  body.position.y = s / 2;
  // The frame: twelve edge battens, and (wood only) a diagonal brace on each of the four sides, in one mesh.
  const parts: THREE.BufferGeometry[] = [];
  const h = s / 2 - t / 2;
  for (const [ax, ay] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    parts.push(new THREE.BoxGeometry(s, t, t).translate(0, ax * h, ay * h));
    parts.push(new THREE.BoxGeometry(t, s, t).translate(ax * h, 0, ay * h));
    parts.push(new THREE.BoxGeometry(t, t, s).translate(ax * h, ay * h, 0));
  }
  if (!steel) {
    const len = Math.SQRT2 * (s - 2 * t);
    for (let k = 0; k < 4; k++) {
      const brace = new THREE.BoxGeometry(len, t * 0.9, (s - inset) / 2 + 0.002).rotateZ((k % 2 ? 1 : -1) * Math.PI / 4).translate(0, 0, s / 2 - (s - inset) / 4);
      parts.push(brace.rotateY((k * Math.PI) / 2));
    }
  }
  const frame = new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, steel ? look.caseFrame : look.frame);
  frame.position.y = s / 2;
  g.add(body, frame);
  g.userData.crate = true;
  return g;
}

const CONTAINER_COLORS = [0x3f6f8f, 0x8a7a3a, 0x6b6f76, 0x40556e];
/** Corrugated steel, grey, to be tinted: pale ridges and dark grooves running up the wall, a little rust-brown grime low down. */
let corrugated: THREE.Texture | null = null;
function corrugation() {
  return (corrugated ??= paint(256, 64, (x, w, h) => {
    for (let i = 0; i < 32; i++) {
      const gx = (i * w) / 32;
      const grad = x.createLinearGradient(gx, 0, gx + w / 32, 0);
      grad.addColorStop(0, '#9c9c9c');
      grad.addColorStop(0.35, '#e6e6e6');
      grad.addColorStop(0.65, '#d0d0d0');
      grad.addColorStop(1, '#7a7a7a');
      x.fillStyle = grad;
      x.fillRect(gx, 0, w / 32, h);
    }
    const dirt = x.createLinearGradient(0, h, 0, h * 0.6);
    dirt.addColorStop(0, 'rgba(90,70,55,0.35)');
    dirt.addColorStop(1, 'rgba(90,70,55,0)');
    x.fillStyle = dirt;
    x.fillRect(0, 0, w, h);
  }));
}

/**
 * A shipping container: corrugated walls in its colour inside a darker steel frame (corner posts, top and
 * bottom rails), with doors at one end: four lock bars with handles. Two meshes; the same outer size as
 * the plain box it replaced, and one draw from r.
 */
function container(r: () => number) {
  const c = CONTAINER_COLORS[Math.floor(r() * CONTAINER_COLORS.length)]!;
  const g = new THREE.Group();
  const tex = corrugation().clone();
  tex.needsUpdate = true;
  tex.repeat.set(3, 1);
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.36, 2.5, 5.9), mat(c, { map: tex }));
  body.position.y = 1.3;
  const W = 2.46, H = 2.6, L = 6, t = 0.14;
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(t, H, t).translate((sx * (W - t)) / 2, H / 2, (sz * (L - t)) / 2));
      parts.push(new THREE.BoxGeometry(t, t, L).translate((sx * (W - t)) / 2, sz > 0 ? H - t / 2 : t / 2, 0));
      parts.push(new THREE.BoxGeometry(W, t, t).translate(0, sz > 0 ? H - t / 2 : t / 2, (sx * (L - t)) / 2));
    }
  // The doors' lock bars and handles, on the +z end (the back as placed).
  for (const bx of [-0.85, -0.35, 0.35, 0.85]) {
    parts.push(new THREE.CylinderGeometry(0.03, 0.03, H - 0.3, 6).translate(bx, H / 2, L / 2 - 0.02));
    parts.push(new THREE.BoxGeometry(0.06, 0.32, 0.06).translate(bx + 0.08, 1.15, L / 2 + 0.01));
  }
  // The seam down the middle between the two doors.
  parts.push(new THREE.BoxGeometry(0.05, H - 0.3, 0.04).translate(0, H / 2, L / 2 - 0.04));
  const frame = new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, mat(new THREE.Color(c).multiplyScalar(0.62).getHex()));
  g.add(body, frame);
  return g;
}

const CAR_COLORS = [0x3d5a80, 0xb8bcc2, 0xe8e4d8, 0xd9b84a, 0x4a4f57, 0x6f5d8a];
function car(r: () => number) {
  const g = new THREE.Group();
  const paint = mat(CAR_COLORS[Math.floor(r() * CAR_COLORS.length)]!);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 4.3), paint);
  body.position.y = 0.65;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6, 2.2), paint);
  cab.position.set(0, 1.25, 0.2);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.42, 2.0), mat(0x2b3a48));
  glass.position.set(0, 1.27, 0.2);
  g.add(body, cab, glass);
  for (const [x, z] of [[-0.85, -1.35], [0.85, -1.35], [-0.85, 1.35], [0.85, 1.35]] as const) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.3, 8), mat(0x1c1c1c));
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.36, z);
    g.add(w);
  }
  return g;
}

/** A steel drum: a dented-looking body with two rolling hoops and a rimmed lid with its bung. Two meshes. */
function barrel() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.2, 14), mat(0x3b5a7a));
  body.position.y = 0.6;
  const parts = [
    new THREE.TorusGeometry(0.43, 0.022, 5, 18).rotateX(Math.PI / 2).translate(0, 0.4, 0),
    new THREE.TorusGeometry(0.43, 0.022, 5, 18).rotateX(Math.PI / 2).translate(0, 0.8, 0),
    new THREE.TorusGeometry(0.41, 0.028, 5, 18).rotateX(Math.PI / 2).translate(0, 1.19, 0),
    new THREE.TorusGeometry(0.41, 0.028, 5, 18).rotateX(Math.PI / 2).translate(0, 0.02, 0),
    new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8).translate(0.22, 1.21, 0.08),
  ];
  const hoops = new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, mat(0x2c4258));
  g.add(body, hoops);
  return g;
}

/**
 * A street lamp: a tapered pole on a square plinth, an arm that curves out over the street and a cobra-head
 * housing with a glowing lens under it. Two meshes.
 */
function lamp() {
  const g = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(0.42, 0.5, 0.42).translate(0, 0.25, 0),
    new THREE.CylinderGeometry(0.07, 0.13, 5.2, 8).translate(0, 3.1, 0),
    // The arm: a quarter turn out from the top of the pole, then straight on to the head.
    new THREE.TorusGeometry(0.5, 0.05, 6, 8, Math.PI / 2).rotateY(-Math.PI / 2).translate(0, 5.7, -0.5),
    new THREE.CylinderGeometry(0.045, 0.05, 0.9, 6).rotateX(Math.PI / 2).translate(0, 6.2, -0.95),
    // The head: a long, low shell, tapering to the front.
    new THREE.CylinderGeometry(0.16, 0.24, 0.9, 8, 1).rotateX(Math.PI / 2).scale(1, 0.55, 1).translate(0, 6.18, -1.7),
  ];
  const metal = new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, mat(0x3a3f45));
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12).rotateX(Math.PI / 2).scale(1, 1, 1.8), mat(0xfff2c8, { emissive: 0x8a7a50, side: THREE.DoubleSide }));
  lens.position.set(0, 6.03, -1.7);
  g.add(metal, lens);
  return g;
}

function tree(r: () => number) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 1.6, 6), mat(0x5a4632));
  trunk.position.y = 0.8;
  const h = 3 + r() * 2;
  const top = new THREE.Mesh(new THREE.ConeGeometry(1.4 + r() * 0.5, h, 7), mat(0x55704a));
  top.position.y = 1.4 + h / 2;
  g.add(trunk, top);
  return g;
}

/** A square station column, with a wider foot and cap and a lit band. */
function pillar() {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.8, 5, 0.8), mat(0x6b7078));
  shaft.position.y = 2.5;
  const foot = new THREE.Mesh(new THREE.BoxGeometry(1, 0.4, 1), mat(0x4a4e55));
  foot.position.y = 0.2;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(1, 0.3, 1), mat(0x4a4e55));
  cap.position.y = 4.85;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.12, 0.84), mat(0x6fe6ff, { emissive: 0x2a8aa0 }));
  band.position.y = 2.2;
  g.add(shaft, foot, cap, band);
  return g;
}

/** A desk console: a base, a sloped keyboard and a lit screen facing its front (-z). */
function consoleDesk() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 0.9), mat(0x50555c));
  base.position.set(0, 0.45, 0.05);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.8), mat(0x34373c));
  top.rotation.x = -0.3;
  top.position.set(0, 0.98, -0.02);
  const keys = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.35), mat(0xd9a640, { emissive: 0x3a2a08 }));
  keys.rotation.x = -0.3;
  keys.position.set(0, 1.04, -0.12);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.5, 0.3), mat(0x50555c));
  hood.position.set(0, 1.25, 0.3);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.34, 0.02), mat(0x6fe6ff, { emissive: 0x2a8aa0 }));
  screen.position.set(0, 1.27, 0.14);
  g.add(base, top, keys, hood, screen);
  return g;
}

/** A tall computer cabinet with rows of lights on its front (-z). */
function mainframe(r: () => number) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 1.1), mat(0x5d636b));
  body.position.y = 1.2;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(2.64, 0.12, 1.14), mat(0x3a3e44));
  trim.position.y = 2.36;
  g.add(body, trim);
  const lit = [mat(0x6fe6ff, { emissive: 0x2a8aa0 }), mat(0xffd060, { emissive: 0x6a5010 }), mat(0x2a2d32)];
  for (let col = 0; col < 3; col++) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.9, 0.04), mat(0x40444a));
    panel.position.set((col - 1) * 0.82, 1.2, -0.57);
    g.add(panel);
    for (let row = 0; row < 6; row++) {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.03), lit[Math.floor(r() * 3)]!);
      led.position.set((col - 1) * 0.82 + (r() - 0.5) * 0.4, 0.55 + row * 0.24, -0.6);
      g.add(led);
    }
  }
  return g;
}

/**
 * A lift car seen from inside: steel walls, a handrail, a lit ceiling, a button panel and a floor display,
 * behind a 4 m front wall (to close off a corridor) with two sliding doors in it. The doors face its front
 * (-z). They stand open; userData.animate closes them once the camera has been inside a moment (WorldView).
 */
function elevator(going: 'up' | 'down' = 'up', arrive = false) {
  const g = new THREE.Group();
  const W = 2.8, D = 2.4, H = 2.9, FRONT = 4, TALL = 4, DW = 1.8, DH = 2.4;
  const steel = paint(64, 128, (x, w, h) => {
    x.fillStyle = '#8d959d';
    x.fillRect(0, 0, w, h);
    const rr = rng(11);
    // Brushed: fine vertical streaks.
    for (let i = 0; i < 260; i++) {
      x.fillStyle = `rgba(${rr() < 0.5 ? '255,255,255' : '30,34,40'},${0.04 + rr() * 0.06})`;
      x.fillRect(Math.floor(rr() * w), 0, 1, h);
    }
    // A panel seam down one side and across the middle.
    x.fillStyle = '#5c636b';
    x.fillRect(0, 0, 2, h);
    x.fillRect(0, h / 2, w, 1);
  });
  const steelMat = (sw: number, sh: number) => {
    const t = steel.clone();
    t.needsUpdate = true;
    t.repeat.set(sw / 0.9, sh / 1.8);
    return mat(0xffffff, { map: t });
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    g.add(b);
    return b;
  };
  const dark = mat(0x2a2e33), frame = mat(0x5c636b);
  // The car: side and back walls, floor and ceiling.
  box(0.08, H, D, steelMat(D, H), -W / 2 - 0.04, H / 2, 0);
  box(0.08, H, D, steelMat(D, H), W / 2 + 0.04, H / 2, 0);
  box(W + 0.16, H, 0.08, steelMat(W, H), 0, H / 2, D / 2 + 0.04);
  const plate = paint(64, 64, (x, w, h) => {
    x.fillStyle = '#3a3f45';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#596068';
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) x.fillRect(i * 8 + (j % 2) * 4 + 1, j * 8 + 3, 4, 1.5);
  }, [W / 0.5, D / 0.5]);
  box(W, 0.04, D, mat(0xffffff, { map: plate }), 0, 0.02, 0);
  box(W + 0.16, 0.08, D + 0.16, dark, 0, H + 0.04, 0);
  box(1.6, 0.04, 1.0, mat(0xf4f2e8, { emissive: 0xb0aa98 }), 0, H - 0.02, 0.1);
  // A handrail round the back and sides.
  const rail = mat(0xc8ccd0);
  box(W - 0.3, 0.05, 0.05, rail, 0, 0.95, D / 2 - 0.08);
  for (const sx of [-1, 1]) box(0.05, 0.05, D - 0.6, rail, sx * (W / 2 - 0.08), 0.95, 0.15);
  // The front wall, in two skins with the doors between, so open doors slide out of sight.
  const side = (FRONT - DW) / 2;
  for (const z of [-D / 2 - 0.02, -D / 2 - 0.2]) {
    for (const sx of [-1, 1]) box(side, TALL, 0.06, z > -D / 2 - 0.1 ? steelMat(side, TALL) : dark, sx * (DW / 2 + side / 2), TALL / 2, z);
    box(DW, TALL - DH, 0.06, z > -D / 2 - 0.1 ? steelMat(DW, TALL - DH) : dark, 0, DH + (TALL - DH) / 2, z);
  }
  // The door frame, on both faces.
  for (const z of [-D / 2 + 0.02, -D / 2 - 0.24]) {
    for (const sx of [-1, 1]) box(0.1, DH, 0.04, frame, sx * (DW / 2 + 0.05), DH / 2, z);
    box(DW + 0.2, 0.1, 0.04, frame, 0, DH + 0.05, z);
  }
  // The doors, open: each leaf slid into the wall beside the opening.
  const leafMat = steelMat(DW / 2, DH);
  const leaves = [-1, 1].map((sx) => box(DW / 2, DH, 0.05, leafMat, sx * DW * 0.75, DH / 2, -D / 2 - 0.11));
  // Inside, by the door: a button panel, and over it a floor display whose up arrow lights as the car leaves.
  box(0.32, 0.9, 0.03, frame, DW / 2 + 0.45, 1.25, -D / 2 + 0.02);
  const button = mat(0xffd060, { emissive: 0x6a5010 });
  for (let i = 0; i < 6; i++) box(0.07, 0.07, 0.03, button, DW / 2 + 0.45 + ((i % 2) - 0.5) * 0.12, 0.98 + Math.floor(i / 2) * 0.16, -D / 2 + 0.04);
  const digits = paint(64, 32, (x, w, h) => {
    x.fillStyle = '#101214';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#ffc040';
    x.font = 'bold 24px monospace';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('B2', w / 2, h / 2 + 1);
  });
  box(0.6, 0.3, 0.03, mat(0xffffff, { map: digits, emissive: 0x403020 }), 0.22, DH + 0.3, -D / 2 + 0.03);
  const arrowOff = mat(0x24272b), arrowOn = mat(0xffd060, { emissive: 0xc08a20 });
  // Upright, a three-sided cone shows the camera a triangle pointing up; turned over, down.
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 3), arrowOff);
  arrow.position.set(-0.28, DH + 0.3, -D / 2 + 0.05);
  if (going === 'down') arrow.rotation.x = Math.PI;
  g.add(arrow);
  let inside: number | null = null;
  /** An arriving car: when the camera was first inside. */
  let arrivedAt: number | null = null;
  g.userData.animate = (time: number, cam: THREE.Vector3): string => {
    const p = g.worldToLocal(cam.clone());
    const isIn = Math.abs(p.x) < W / 2 && p.z > -D / 2 && p.z < D / 2;
    if (!isIn) inside = null;
    else inside ??= time;
    let c: number, lit: boolean;
    if (arrive) {
      // Arriving: shut with the arrow lit until a moment after the camera is first inside, then open
      // over 1.5 s and stay open.
      arrivedAt ??= inside;
      const k = arrivedAt === null ? 0 : Math.min(1, Math.max(0, (time - arrivedAt - ELEVATOR_WAIT) / 1.5));
      c = 1 - k * k * (3 - 2 * k);
      lit = k === 0;
    } else {
      // The doors start to close a moment after the camera comes in, and take 1.5 s.
      const k = inside === null ? 0 : Math.min(1, Math.max(0, (time - inside - ELEVATOR_WAIT) / 1.5));
      c = k * k * (3 - 2 * k);
      lit = c >= 1 && time - inside! > ELEVATOR_WAIT + 1.8;
    }
    leaves.forEach((l, i) => (l.position.x = (i ? 1 : -1) * DW * (0.75 - 0.5 * c)));
    arrow.material = lit ? arrowOn : arrowOff;
    return `${c.toFixed(3)}${lit ? '^' : ''}`;
  };
  return g;
}

/** Seconds the elevator's doors wait, once the camera is inside, before they open or close: the engine's, which hides what is outside a shut car. */
export { ELEVATOR_WAIT };

/** One prop of a type on its own, at the origin (the models page shows them). */
export function propObject(type: Prop['type'], seed = 1): THREE.Object3D {
  return prop({ type, at: [0, 0], heading: 0, scale: 1 } as Prop, rng(seed));
}

function prop(p: Prop, r: () => number): THREE.Object3D {
  const o =
    p.type === 'wreck' ? wreck(r) : p.type === 'rock' ? rock(r, 1.6) : p.type === 'crate' ? crate(r) : p.type === 'container' ? container(r) : p.type === 'car' ? car(r) : p.type === 'barrel' ? barrel() : p.type === 'lamp' ? lamp() : p.type === 'pillar' ? pillar() : p.type === 'console' ? consoleDesk() : p.type === 'mainframe' ? mainframe(r) : p.type === 'pod' ? alienPod(r) : p.type === 'crystal' ? alienCrystals(r) : p.type === 'hive' ? alienHive(r) : p.type === 'elevator' ? elevator(p.going, p.arrive) : tree(r);
  o.scale.setScalar(p.scale);
  o.userData.prop = true;
  return put(o, p.at[0], p.at[1], p.heading);
}

// ---------- Kits ----------

/** Canyon walls along the route: jagged, banded rock rising on both sides, a sandy floor between. Or the level's own walls. */
function canyon(g: THREE.Group, paths: WorldPath[], r: () => number, own?: WallLine[], clutter = true) {
  const ways = reach(paths, 90);
  const sky = 0xcfc8b8;
  const floorTex = paint(128, 128, (x, w, h) => {
    x.fillStyle = '#b4a68c';
    x.fillRect(0, 0, w, h);
    const rr = rng(7);
    for (let i = 0; i < 900; i++) {
      x.fillStyle = rr() < 0.5 ? 'rgba(110,100,85,0.2)' : 'rgba(235,228,212,0.2)';
      x.fillRect(rr() * w, rr() * h, 2, 2);
    }
  }, [200, 200]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), mat(0xffffff, { map: floorTex }));
  floor.rotation.x = -Math.PI / 2;
  g.add(floor);
  const rows = [0, 1, 2.5, 5, 9]; // offsets out from the wall foot
  const heights = [0, 5, 12, 20, 26];
  const bands = [0x8e8070, 0x9c8b74, 0x857565, 0xa59680, 0x7f7263].map((c) => new THREE.Color(c));
  // A wall: the rock along a line through path, its foot foot[i] meters to the side (right for side 1), left
  // out where clearAt its foot is false.
  const rockWall = (path: { p: P2; d: P2 }[], side: number, foot: number[], clearAt: (q: P2) => boolean) => {
    const pos: number[] = [], col: number[] = [];
    const ring = path.map(({ p, d }, i) =>
      rows.map((o, k) => {
        const n: P2 = [d[1] * side, -d[0] * side]; // right of the way for side 1
        const off = foot[i]! + o + (k ? (r() - 0.5) * 1.6 : 0);
        return V(p[0] + n[0] * off, heights[k]! + (k ? (r() - 0.5) * 2.5 : 0), p[1] + n[1] * off);
      }),
    );
    const clear = ring.map((rw) => clearAt([rw[0]!.x, -rw[0]!.z]));
    // For the map: the rock from the wall foot back to its top, and the foot as a line, in unbroken runs.
    let run: P2[] = [];
    const endRun = () => {
      if (run.length > 1) {
        plan.edges.push(run);
        // As a line with the rock on its right.
        plan.lines.push({ pts: simplify(side > 0 ? run : [...run].reverse(), 1).map(([a, b]) => [Math.round(a * 2) / 2, Math.round(b * 2) / 2]) });
      }
      run = [];
    };
    for (let i = 1; i < ring.length; i++) {
      if (!clear[i - 1] || !clear[i]) {
        endRun();
        continue;
      }
      const top = rows.length - 1;
      plan.walls.push([flat(ring[i - 1]![0]!), flat(ring[i]![0]!), flat(ring[i]![top]!), flat(ring[i - 1]![top]!)]);
      if (!run.length) run.push(flat(ring[i - 1]![0]!));
      run.push(flat(ring[i]![0]!));
      for (let k = 1; k < rows.length; k++) {
        const a = ring[i - 1]![k - 1]!, b = ring[i]![k - 1]!, c = ring[i]![k]!, d = ring[i - 1]![k]!;
        const tri = side > 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
        const cc = bands[(k + Math.floor(i / 7)) % bands.length]!.clone().multiplyScalar(0.9 + r() * 0.2);
        for (const v of tri) {
          pos.push(v.x, v.y, v.z);
          col.push(cc.r, cc.g, cc.b);
        }
      }
    }
    endRun();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat(0xffffff, { vertexColors: true, side: THREE.DoubleSide })));
  };
  // Smoothed, so the wall foot wanders rather than zigzags.
  const smooth = (base: number[]) => base.map((_, i) => (base[Math.max(0, i - 1)]! + base[i]! + base[Math.min(base.length - 1, i + 1)]!) / 3);
  if (own) {
    // The level's walls: the foot on the line, give or take a little, the rock rising to its right.
    for (const w of own) {
      const path = resample(wallPts(w), 4);
      if (path.length < 2) continue;
      rockWall(path, 1, smooth(path.map(() => r() * 1.2)), () => true);
    }
  } else
    for (const way of ways) for (const side of [-1, 1]) {
      // Where another way opens off this one, the wall is left out: its foot would stand in the other corridor.
      const others = ways.filter((o) => o !== way);
      const path = resample(wayExtended(way, 90), 4);
      rockWall(path, side, smooth(path.map(() => 9 + r() * 3.5)), (q) => waysDist(others, q) > 9);
    }
  // Boulders on the canyon floor, off every way.
  if (clutter) for (const { p, d } of ways.flatMap((w) => resample(w.pts, 6))) {
    for (const side of [-1, 1]) {
      if (r() < 0.55) continue;
      const off = 6.5 + r() * 3;
      const q: P2 = [p[0] + d[1] * side * off, p[1] - d[0] * side * off];
      if (waysDist(ways, q) < 4) continue;
      // Not in the rock of the level's own walls.
      if (own && wallSide(own, q) > -1.5) continue;
      const b = put(rock(r, 0.5 + r() * 1.3), q[0], q[1], r() * 360);
      g.add(b);
      const f = footprint(b);
      plan.rocks.push({ at: f.at, r: f.r });
    }
  }
  return { sky, fog: [40, 160] as P2 };
}

/** A hall wall: its middle, length, and heading out of the hall. */
type HallWall = { at: P2; len: number; heading: number };
/**
 * The hall's walls, for the plan and to build: a rectangle around x0..x1, z0..z1, or the level's own walls,
 * each split into straight pieces. Each heading points out of the hall.
 */
function hallWalls(own: WallLine[] | undefined, [x0, x1, z0, z1]: [number, number, number, number]): HallWall[] {
  const W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const walls: HallWall[] = [];
  const T = 1.5;
  if (!own) {
    walls.push({ at: [cx, z1], len: W, heading: 0 }, { at: [cx, z0], len: W, heading: 180 }, { at: [x1, cz], len: D, heading: 90 }, { at: [x0, cz], len: D, heading: 270 });
    plan.edges.push([[x0, z0], [x1, z0], [x1, z1], [x0, z1], [x0, z0]]);
    plan.walls.push([[x0 - T, z0 - T], [x1 + T, z0 - T], [x1 + T, z0], [x0 - T, z0]], [[x0 - T, z1], [x1 + T, z1], [x1 + T, z1 + T], [x0 - T, z1 + T]], [[x0 - T, z0], [x0, z0], [x0, z1], [x0 - T, z1]], [[x1, z0], [x1 + T, z0], [x1 + T, z1], [x1, z1]]);
    // Counterclockwise, so the outside is on the right.
    const q = (v: number) => Math.round(v * 2) / 2;
    plan.lines.push({ pts: [[q(x0), q(z0)], [q(x1), q(z0)], [q(x1), q(z1)], [q(x0), q(z1)]], closed: true });
  }
  for (const l of own ?? []) {
    const pts = wallPts(l);
    plan.edges.push(pts);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.1) continue;
      // Its heading points out of the hall: to the right of a to b.
      const n: P2 = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
      walls.push({ at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len, heading: (Math.atan2(n[0], n[1]) * 180) / Math.PI });
      plan.walls.push([a, b, [b[0] + n[0] * T, b[1] + n[1] * T], [a[0] + n[0] * T, a[1] + n[1] * T]]);
    }
  }
  return walls;
}

/**
 * Industrial high-bay lamps at the given points (the lens's middle): a rod up to the truss, a cap, a wide
 * dark shade, and a glowing lens under it, all in two meshes (metal and lens) for the whole hall.
 */
function highBays(at: THREE.Vector3[], H: number): THREE.Mesh[] {
  const metal: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  for (const p of at) {
    const rod = H - 1.6 - (p.y + 0.5);
    if (rod > 0) metal.push(new THREE.CylinderGeometry(0.025, 0.025, rod, 5).translate(p.x, p.y + 0.5 + rod / 2, p.z));
    metal.push(new THREE.CylinderGeometry(0.12, 0.16, 0.18, 10).translate(p.x, p.y + 0.42, p.z));
    metal.push(new THREE.CylinderGeometry(0.2, 0.62, 0.36, 16, 1, true).translate(p.x, p.y + 0.18, p.z));
    metal.push(new THREE.TorusGeometry(0.62, 0.025, 4, 16).rotateX(Math.PI / 2).translate(p.x, p.y, p.z));
    glow.push(new THREE.CircleGeometry(0.58, 16).rotateX(Math.PI / 2).translate(p.x, p.y + 0.02, p.z));
  }
  const shade = new THREE.Mesh(mergeGeometries(metal.map((g) => g.toNonIndexed()))!, mat(0x3b4148, { side: THREE.DoubleSide }));
  const lens = new THREE.Mesh(mergeGeometries(glow.map((g) => g.toNonIndexed()))!, mat(0xf2efe0, { emissive: 0xc8c4b2, side: THREE.DoubleSide }));
  return [shade, lens];
}

/**
 * A hangar hall around the route: concrete floor with bay lines, ribbed walls, roof trusses, lights, crates and
 * containers along the walls. The level's own walls, if it has them, stand where they say, facing left.
 */
function hangar(g: THREE.Group, paths: WorldPath[], r: () => number, own?: WallLine[], clutter = true) {
  const ways = reach(paths, 0);
  const sky = 0x1d232b;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of own ? own.flatMap((w) => w.pts) : ways.flatMap((w) => w.pts)) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
  const pad = own ? 2 : 26;
  [x0, x1, z0, z1] = [x0 - pad, x1 + pad, z0 - pad, z1 + pad];
  const W = x1 - x0, D = z1 - z0, H = 15, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const floorTex = paint(256, 256, (x, w, h) => {
    x.fillStyle = '#6d7277';
    x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(30,34,38,0.5)';
    x.lineWidth = 2;
    x.strokeRect(0, 0, w, h);
    x.fillStyle = '#c9a940';
    x.fillRect(0, h / 2 - 3, w, 6);
    const rr = rng(3);
    for (let i = 0; i < 400; i++) {
      x.fillStyle = `rgba(${rr() < 0.5 ? '40,40,40' : '200,200,200'},0.08)`;
      x.fillRect(rr() * w, rr() * h, 3, 3);
    }
  }, [W / 8, D / 8]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(0xffffff, { map: floorTex }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.copy(V(cx, 0, cz));
  g.add(floor);
  const wallTex = paint(128, 256, (x, w, h) => {
    x.fillStyle = '#4d5660';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#434b54';
    for (let i = 0; i < w; i += 16) x.fillRect(i, 0, 8, h);
    x.fillStyle = '#c9a940';
    for (let i = 0; i < w; i += 32) {
      x.save();
      x.translate(i, h - 24);
      x.transform(1, 0, 0.6, 1, 0, 0);
      x.fillRect(0, 0, 14, 24);
      x.restore();
    }
    x.fillStyle = '#23272c';
    x.fillRect(0, h - 26, w, 2);
  });
  const walls = hallWalls(own, [x0, x1, z0, z1]);
  for (const w of walls) {
    const t = wallTex.clone();
    t.needsUpdate = true;
    t.repeat.set(w.len / 8, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w.len, H), mat(0xffffff, { map: t }));
    // The group turns to the wall's heading, which points out of the hall: its local -z is out (V flips z),
    // so the plane, facing +z, faces into the hall as it is, and what stands on the wall goes at +z.
    const o = new THREE.Group();
    m.position.y = H / 2;
    o.add(m);
    put(o, w.at[0], w.at[1], w.heading);
    g.add(o);
    // Columns along the wall.
    for (let s = -w.len / 2 + 4; s <= w.len / 2 - 4; s += 8) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.8, H, 0.8), mat(0x5f6872));
      col.position.set(s, H / 2, 0.4);
      o.add(col);
    }
    // A big door in the middle of the long walls.
    if (w.len >= 30) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(Math.min(18, w.len * 0.4), H * 0.62, 0.2), mat(0x39414a));
      door.position.set(0, H * 0.31, 0.15);
      o.add(door);
      for (let i = -3; i <= 3; i++) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.08, H * 0.62, 0.25), mat(0x2b3138));
        seam.position.set((i * Math.min(18, w.len * 0.4)) / 7, H * 0.31, 0.2);
        o.add(seam);
      }
    }
  }
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(0x262c33, { side: THREE.DoubleSide }));
  roof.rotation.x = Math.PI / 2;
  roof.position.copy(V(cx, H, cz));
  g.add(roof);
  // Trusses across the short way, with lamps hanging under each.
  const bays: THREE.Vector3[] = [];
  const along = W >= D;
  const span = along ? D : W, len = along ? W : D;
  for (let s = -len / 2 + 6; s < len / 2; s += 10) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(along ? 0.6 : span, 1.2, along ? span : 0.6), mat(0x4a525b));
    beam.position.copy(V(along ? cx + s : cx, H - 1, along ? cz : cz + s));
    g.add(beam);
    for (let k = -1; k <= 1; k += 2)
      for (const d of [-0.9, 0.9]) {
        // Two high-bay lamps hang from the truss on rods where one flat panel was.
        const at = V(along ? cx + s : cx + (k * span) / 4 + d, H - 2.6, along ? cz + (k * span) / 4 + d : cz + s);
        bays.push(at);
      }
  }
  if (bays.length) g.add(...highBays(bays, H));
  // Stacks of crates and containers along the walls, clear of the way.
  for (let i = 0; clutter && i < Math.round((W + D) / 5); i++) {
    const wall = walls[Math.floor(r() * walls.length)];
    if (!wall) break;
    const s = (r() - 0.5) * (wall.len - 6);
    const inward = 2 + r() * 3;
    const h = rad(wall.heading);
    // Along the wall is its right; into the hall is behind its facing.
    const q: P2 = [wall.at[0] + Math.cos(h) * s - Math.sin(h) * inward, wall.at[1] - Math.sin(h) * s - Math.cos(h) * inward];
    if (waysDist(ways, q) < 5 || (own && wallSide(own, q) > -1.5)) continue;
    const o = r() < 0.35 ? container(r) : crate(r);
    g.add(put(o, q[0], q[1], wall.heading + (r() - 0.5) * 20));
    plan.blocks.push(footprint(o).box);
    if (r() < 0.4 && o.userData.crate) g.add(put(crate(r), q[0], q[1], wall.heading + r() * 40, 1.2));
  }
  return { sky, fog: [30, 120] as P2 };
}

/** A city street down the route: asphalt with lane lines, curbs and sidewalks, rows of buildings, lamps and parked cars. */
function street(g: THREE.Group, paths: WorldPath[], r: () => number, own?: WallLine[], clutter = true) {
  const ways = reach(paths, 80);
  const sky = 0xa9bccd;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), mat(0x8c8f8a));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.15;
  g.add(ground);
  const ROAD = 5, WALK = 4;
  // Road and sidewalks as strips along each way. Where another street opens off it, its sidewalks and centre line give way.
  const strip = (path: { p: P2; d: P2 }[], others: Way[], from: number, to: number, y: number, color: number, clip = 0) => {
    const pos: number[] = [];
    const across = ({ p, d }: { p: P2; d: P2 }, o: number): P2 => [p[0] + d[1] * o, p[1] - d[0] * o];
    for (let i = 1; i < path.length; i++) {
      if (clip && [path[i - 1]!, path[i]!].some((s) => [from, to].some((o) => waysDist(others, across(s, o)) < clip))) continue;
      const pts = [path[i - 1]!, path[i]!].map(({ p, d }) => [from, to].map((o) => V(p[0] + d[1] * o, y, p[1] - d[0] * o)));
      const [[a, b], [c, e]] = pts as [[THREE.Vector3, THREE.Vector3], [THREE.Vector3, THREE.Vector3]];
      for (const v of [a, c, b, b, c, e]) pos.push(v.x, v.y, v.z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, mat(color, { side: THREE.DoubleSide })));
  };
  for (const way of ways) {
    const others = ways.filter((o) => o !== way);
    const path = resample(wayExtended(way, 80), 2);
    strip(path, others, -ROAD, ROAD, 0, 0x3c3f43);
    strip(path, others, ROAD, ROAD + WALK, 0.18, 0xa3a29b, ROAD);
    strip(path, others, -ROAD - WALK, -ROAD, 0.18, 0xa3a29b, ROAD);
    // Dashed centre line.
    path.forEach(({ p, d }, i) => {
      if (i % 3 || waysDist(others, p) < ROAD + 1) return;
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.02, 2), mat(0xe8e2c8));
      g.add(put(m, p[0], p[1], (Math.atan2(d[0], d[1]) * 180) / Math.PI, 0.04));
    });
  }
  const winTex = (base: string, lit: number) =>
    paint(64, 64, (x, w, h) => {
      x.fillStyle = base;
      x.fillRect(0, 0, w, h);
      for (let yy = 6; yy < h; yy += 16)
        for (let xx = 5; xx < w; xx += 16) {
          x.fillStyle = r() < lit ? '#e8dfb8' : '#2e3a46';
          x.fillRect(xx, yy, 8, 9);
        }
    });
  const FACADES = ['#8b8578', '#a08f78', '#6f7882', '#9a9a92', '#7d6f62', '#b1a58e'];
  // A row of buildings along a line through path, their fronts front meters to the side (right for side 1),
  // each kept clear meters from every way.
  const row = (path: { p: P2; d: P2 }[], side: number, front: number, clear: number) => {
    let skip = 0;
    for (const { p, d } of path) {
      if (skip-- > 0) continue;
      const wdt = 9 + r() * 8, dep = 10 + r() * 8, hgt = 7 + r() * (r() < 0.25 ? 30 : 14);
      const off = front + dep / 2;
      const q: P2 = [p[0] + d[1] * side * off, p[1] - d[0] * side * off];
      // Keep every corner clear of the street (corners and bends).
      const heading = (Math.atan2(d[0], d[1]) * 180) / Math.PI;
      const hr = rad(heading);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [q[0] + Math.cos(hr) * (a! * dep) / 2 + Math.sin(hr) * (b! * wdt) / 2, q[1] - Math.sin(hr) * (a! * dep) / 2 + Math.cos(hr) * (b! * wdt) / 2] as P2);
      if ([q, ...corners].some((c) => waysDist(ways, c) < clear)) continue;
      const tex = winTex(FACADES[Math.floor(r() * FACADES.length)]!, 0.25);
      tex.repeat.set(Math.max(1, Math.round(wdt / 4)), Math.max(1, Math.round(hgt / 4)));
      const m = new THREE.Mesh(new THREE.BoxGeometry(dep, hgt, wdt), mat(0xffffff, { map: tex }));
      m.position.y = hgt / 2;
      const top = new THREE.Mesh(new THREE.BoxGeometry(dep + 0.4, 0.5, wdt + 0.4), mat(0x55585c));
      top.position.y = hgt + 0.25;
      const o = new THREE.Group();
      o.add(m, top);
      g.add(put(o, q[0], q[1], heading));
      plan.blocks.push(corners);
      skip = Math.ceil(wdt) + (r() < 0.15 ? 6 : 0);
    }
  };
  if (own) for (const w of own) row(resample(wallPts(w), 1), 1, 0, ROAD + 0.3);
  else
    for (const way of ways) for (const side of [-1, 1]) {
      const path = resample(wayExtended(way, 80), 1);
      row(path, side, ROAD + WALK + 0.5, ROAD + WALK + 0.3);
      // For the editor: the line of the fronts where they can stand, the buildings on its right.
      let run: P2[] = [];
      const endRun = () => {
        if (run.length > 1) plan.lines.push({ pts: simplify(side > 0 ? run : [...run].reverse(), 1).map(([a, b]) => [Math.round(a * 2) / 2, Math.round(b * 2) / 2]) });
        run = [];
      };
      for (const { p, d } of path) {
        const f = ROAD + WALK + 0.5, q: P2 = [p[0] + d[1] * side * f, p[1] - d[0] * side * f];
        if (waysDist(ways, q) < f - 0.2) endRun();
        else run.push(q);
      }
      endRun();
    }
  // Lamps along both curbs and a few parked cars.
  for (const way of ways) resample(way.pts, 18).forEach(({ p, d }, i) => {
    for (const side of [-1, 1]) {
      const heading = (Math.atan2(d[0], d[1]) * 180) / Math.PI;
      const lq: P2 = [p[0] + d[1] * side * (ROAD + 0.6), p[1] - d[0] * side * (ROAD + 0.6)];
      if ((i + (side > 0 ? 0 : 1)) % 2 === 0 && waysDist(ways, lq) > ROAD + 0.3) g.add(put(lamp(), lq[0], lq[1], heading + (side > 0 ? -90 : 90), 0.15));
      if (r() < 0.45 && clutter) {
        const cq: P2 = [p[0] + d[1] * side * (ROAD - 1.3) + d[0] * 7, p[1] - d[0] * side * (ROAD - 1.3) + d[1] * 7];
        if (routeDist(way.pts, cq) > 2.6 && waysDist(ways.filter((o) => o !== way), cq) > ROAD + 1) g.add(put(car(r), cq[0], cq[1], heading + (r() < 0.5 ? 180 : 0)));
      }
    }
  });
  return { sky, fog: [50, 220] as P2 };
}

// ---------- The base kit ----------

/** An image a pack gives for a surface (an ImageBitmap in the browser). */
export type TexImage = CanvasImageSource & { width: number; height: number };
/** Pixels a meter of the images a pack gives the base kit: a 128-pixel wall is 4 m high. */
const TEX_PX_M = 32;
/** A repeating texture and the size of one tile in meters. */
type Tile = { tex: THREE.Texture; w: number; h: number };

/** A pack image as a tile: copied onto a canvas, drawn with sharp pixels. */
function imageTile(img: TexImage): Tile {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const x = c.getContext('2d')!;
  x.imageSmoothingEnabled = false;
  x.drawImage(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  return { tex: t, w: img.width / TEX_PX_M, h: img.height / TEX_PX_M };
}

/** The base kit's own painted surfaces, each a tile of w x h meters. Teal sludge and amber trim: no strong red or green. */
const BASE_PAINT: Record<'wall' | 'floor' | 'carpet' | 'sludge' | 'catwalk' | 'ceiling', () => Tile> = {
  wall: () => ({
    w: 4,
    h: 4,
    tex: paint(128, 128, (x, w, h) => {
      x.fillStyle = '#5a6068';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#4b5158';
      for (let i = 0; i < w; i += 32) x.fillRect(i, 14, 2, h - 30);
      x.fillStyle = '#3a3f45';
      x.fillRect(0, 0, w, 12);
      x.fillRect(0, h - 16, w, 16);
      x.fillStyle = '#6e757e';
      x.fillRect(0, 12, w, 2);
      const rr = rng(5);
      for (let i = 0; i < 300; i++) {
        x.fillStyle = `rgba(${rr() < 0.5 ? '30,30,30' : '220,220,220'},0.06)`;
        x.fillRect(rr() * w, rr() * h, 2, 2);
      }
    }),
  }),
  floor: () => ({
    w: 2,
    h: 2,
    tex: paint(64, 64, (x, w, h) => {
      x.fillStyle = '#585d63';
      x.fillRect(0, 0, w, h);
      x.strokeStyle = '#3b3f44';
      x.lineWidth = 2;
      x.strokeRect(1, 1, w - 2, h - 2);
      x.strokeRect(w / 2, 1, 0, h - 2);
      x.fillStyle = '#7a8089';
      for (const [a, b] of [[5, 5], [w - 6, 5], [5, h - 6], [w - 6, h - 6]]) x.fillRect(a!, b!, 2, 2);
    }),
  }),
  carpet: () => ({
    w: 2,
    h: 2,
    tex: paint(64, 64, (x, w, h) => {
      x.fillStyle = '#2b3566';
      x.fillRect(0, 0, w, h);
      const rr = rng(9);
      for (let i = 0; i < 500; i++) {
        x.fillStyle = `rgba(${rr() < 0.5 ? '10,14,40' : '90,110,190'},0.25)`;
        x.fillRect(rr() * w, rr() * h, 1, 1);
      }
    }),
  }),
  sludge: () => ({
    w: 2,
    h: 2,
    tex: paint(64, 64, (x, w, h) => {
      x.fillStyle = '#1c6f6a';
      x.fillRect(0, 0, w, h);
      x.strokeStyle = 'rgba(120,230,220,0.45)';
      x.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        x.beginPath();
        for (let k = 0; k <= w; k += 4) x.lineTo(k, i * 16 + 8 + Math.sin(k / 6 + i) * 3);
        x.stroke();
      }
    }),
  }),
  catwalk: () => ({
    w: 2,
    h: 2,
    tex: paint(64, 64, (x, w, h) => {
      x.fillStyle = '#6a7079';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#25282c';
      for (let i = 4; i < w; i += 8) for (let k = 4; k < h; k += 8) x.fillRect(i - 2, k - 2, 4, 4);
    }),
  }),
  ceiling: () => ({
    w: 4,
    h: 4,
    tex: paint(64, 64, (x, w, h) => {
      x.fillStyle = '#2f3338';
      x.fillRect(0, 0, w, h);
      x.strokeStyle = '#24272b';
      x.lineWidth = 2;
      x.strokeRect(0, 0, w, h);
    }),
  }),
};

/** A flat polygon of world [x, z] points at height y, with holes, as a mesh; its texture repeats every tile. */
function area(pts: P2[], y: number, tile: Tile, o: { holes?: P2[][]; emissive?: number; down?: boolean } = {}) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  for (const h of o.holes ?? []) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, z))));
  const t = tile.tex.clone();
  t.needsUpdate = true;
  t.repeat.set(1 / tile.w, 1 / tile.h);
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat(0xffffff, { map: t, emissive: o.emissive, side: THREE.DoubleSide }));
  // The shape's (x, y) is world (x, z): turned flat, its y runs north (three's -z).
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
}

/** Whether segment a-b crosses segment c-d. */
function crosses(a: P2, b: P2, c: P2, d: P2): boolean {
  const s = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0;
}

/** Sludge pits sink this far below the floor. */
const PIT = 0.5;
/** The base's height to its ceiling. */
const BASE_H = 4;

/**
 * A tech base: the level's own walls (or a rectangle around the ways) at 4 m, panelled, with a baseboard,
 * a lit strip every few meters, and a ceiling with light panels; a plated floor; and the level's floor
 * areas over it: carpet, sunken sludge pits that glow teal, and grated catwalks with rails where no way
 * runs off them. A pack can give its own images for the surfaces (world.textures). No clutter.
 */
function base(g: THREE.Group, paths: WorldPath[], own: WallLine[] | undefined, w: World, images?: ReadonlyMap<string, TexImage>) {
  const ways = reach(paths, 0);
  const sky = 0x15181c;
  const tile = (k: keyof typeof BASE_PAINT): Tile => {
    const f = w.textures?.[k], img = f ? images?.get(f) : undefined;
    return img ? imageTile(img) : BASE_PAINT[k]();
  };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of own ? own.flatMap((l) => l.pts) : ways.flatMap((l) => l.pts)) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
  const pad = own ? 1 : 6;
  [x0, x1, z0, z1] = [x0 - pad, x1 + pad, z0 - pad, z1 + pad];
  const H = BASE_H;
  const floors = w.floors ?? [];
  const pits = floors.filter((f) => f.type === 'sludge').map((f) => f.pts as P2[]);
  // The floor, with a hole for each pit.
  g.add(area([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], 0, tile('floor'), { holes: pits }));
  const tiles: Partial<Record<string, Tile>> = {};
  const tileOf = (k: 'carpet' | 'sludge' | 'catwalk'): Tile => (tiles[k] ??= tile(k));
  const sideMat = mat(0x2c3035, { side: THREE.DoubleSide });
  const railMat = mat(0xc9a940);
  const sludge: THREE.MeshLambertMaterial[] = [];
  floors.forEach((f, i) => {
    const pts = f.pts as P2[];
    if (f.type === 'sludge') {
      const pool = area(pts, -PIT + 0.08, tileOf('sludge'), { emissive: 0x0f3a37 });
      sludge.push(pool.material as THREE.MeshLambertMaterial);
      g.add(pool);
      // The pit's sides.
      for (let j = 0; j < pts.length; j++) {
        const a = pts[j]!, b = pts[(j + 1) % pts.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 0.01) continue;
        const side = new THREE.Mesh(new THREE.PlaneGeometry(len, PIT), sideMat);
        side.position.copy(V((a[0] + b[0]) / 2, -PIT / 2, (a[1] + b[1]) / 2));
        side.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
        g.add(side);
      }
      return;
    }
    // Later areas sit a little higher, so overlaps draw in order.
    const y = f.type === 'catwalk' ? 0.04 : 0.006 + i * 0.002;
    g.add(area(pts, y, f.type === 'tech' ? tile('floor') : tileOf(f.type)));
    if (f.type !== 'catwalk') return;
    // Rails along its edges, except where a way runs across one (the camera walks on and off there).
    for (let j = 0; j < pts.length; j++) {
      const a = pts[j]!, b = pts[(j + 1) % pts.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1 || ways.some((wy) => wy.pts.some((p, k) => k > 0 && crosses(wy.pts[k - 1]!, p, a, b)))) continue;
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (const hh of [0.5, 1.0]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.05), railMat);
        rail.position.copy(V((a[0] + b[0]) / 2, hh, (a[1] + b[1]) / 2));
        rail.rotation.y = ang;
        g.add(rail);
      }
      for (let s = 0; s <= len + 1e-6; s += Math.max(1, len / Math.ceil(len / 1.5))) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), railMat);
        post.position.copy(V(a[0] + ((b[0] - a[0]) * s) / len, 0.5, a[1] + ((b[1] - a[1]) * s) / len));
        g.add(post);
      }
    }
  });
  // Walls: panels, a baseboard and a lit strip every 6 m.
  const wallTile = tile('wall');
  const base = mat(0x24282d), lite = mat(0xbfefff, { emissive: 0x3c8ea0 });
  // The strips: rows of lit cells behind a ribbed cover, in a dark housing capped top and bottom.
  const cells = paint(16, 64, (x, w, h) => {
    x.fillStyle = '#4a5a60';
    x.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      x.fillStyle = '#ffffff';
      x.fillRect(3, i * 8 + 1.5, w - 6, 5);
    }
  });
  lite.map = lite.emissiveMap = cells;
  for (const hw of hallWalls(own, [x0, x1, z0, z1])) {
    const t = wallTile.tex.clone();
    t.needsUpdate = true;
    t.repeat.set(hw.len / wallTile.w, H / wallTile.h);
    const o = new THREE.Group();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(hw.len, H), mat(0xffffff, { map: t }));
    m.position.y = H / 2;
    o.add(m);
    const board = new THREE.Mesh(new THREE.BoxGeometry(hw.len, 0.22, 0.08), base);
    board.position.set(0, 0.11, 0.04);
    o.add(board);
    const housings: THREE.BufferGeometry[] = [];
    for (let s = -hw.len / 2 + 3; s <= hw.len / 2 - 3 + 1e-6; s += 6) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 0.05), lite);
      strip.position.set(s, 2.3, 0.03);
      o.add(strip);
      housings.push(new THREE.BoxGeometry(0.24, 1.22, 0.04).translate(s, 2.3, 0.015));
      for (const y of [2.3 - 0.62, 2.3 + 0.62]) housings.push(new THREE.BoxGeometry(0.3, 0.08, 0.1).translate(s, y, 0.05));
    }
    if (housings.length) o.add(new THREE.Mesh(mergeGeometries(housings.map((h) => h.toNonIndexed()))!, base));
    put(o, hw.at[0], hw.at[1], hw.heading);
    g.add(o);
  }
  // The ceiling, with a light panel every 6 m.
  const ceil = area([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], H, tile('ceiling'));
  g.add(ceil);
  const panel = mat(0xf2f4f0, { emissive: 0xa8b0b0 });
  // A recessed light: two tubes behind a louvre grid, in a dark frame.
  const louvre = paint(128, 40, (x, w, h) => {
    x.fillStyle = '#5c6366';
    x.fillRect(0, 0, w, h);
    for (const y of [0.3, 0.7]) {
      const t = x.createLinearGradient(0, h * y - 7, 0, h * y + 7);
      t.addColorStop(0, 'rgba(255,255,255,0)');
      t.addColorStop(0.5, '#ffffff');
      t.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = t;
      x.fillRect(0, h * y - 7, w, 14);
    }
    x.fillStyle = 'rgba(40,46,50,0.75)';
    for (let i = 1; i < 8; i++) x.fillRect((i * w) / 8 - 1, 0, 2, h);
  });
  panel.map = panel.emissiveMap = louvre;
  const frames: THREE.BufferGeometry[] = [];
  for (let x = x0 + 3; x < x1; x += 6)
    for (let z = z0 + 3; z < z1; z += 6) {
      if (own && wallSide(own, [x, z]) > -1) continue;
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.5), panel);
      p.position.copy(V(x, H - 0.03, z));
      g.add(p);
      const c = V(x, H - 0.05, z);
      for (const dz of [-0.29, 0.29]) frames.push(new THREE.BoxGeometry(1.76, 0.07, 0.08).translate(c.x, c.y, c.z + dz));
      for (const dx of [-0.84, 0.84]) frames.push(new THREE.BoxGeometry(0.08, 0.07, 0.5).translate(c.x + dx, c.y, c.z));
    }
  if (frames.length) g.add(new THREE.Mesh(mergeGeometries(frames.map((f) => f.toNonIndexed()))!, base));
  return { sky, fog: [18, 70] as P2, lights: animateLights(g, w, H, panel, lite, sludge) };
}

/** Whether q is inside the polygon pts (even-odd). */
function inArea(pts: P2[], q: P2): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i]!, [xj, zj] = pts[j]!;
    if (zi > q[1] !== zj > q[1] && q[0] < ((xj - xi) * (q[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** A number in [0, 1) from two integers, the same each time. */
function hash01(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * How bright a moving light is at a time (1 = its steady brightness): glow swells slowly between 0.55 and 1;
 * flicker stays at 1 and every couple of seconds may dip dark once or twice, for a few frames. Neither goes
 * above 1 or changes faster than about twice a second, so nothing flashes.
 */
export function lightLevel(effect: 'flicker' | 'glow', time: number, seed: number): number {
  if (effect === 'glow') return 0.775 + 0.225 * Math.sin((2 * Math.PI * time) / 3.4 + seed * 1.7);
  const WIN = 2.2, n = Math.floor(time / WIN), t = time - n * WIN;
  if (hash01(n, seed) > 0.7) return 1;
  const at = 0.3 + hash01(n, seed + 101) * 1.4;
  const dip = (t >= at && t < at + 0.08) || (hash01(n, seed + 202) < 0.5 && t >= at + 0.2 && t < at + 0.26);
  return dip ? 0.2 : 1;
}

/**
 * The level's light areas (world.lights): the ceiling panels and wall strips inside each get a material of
 * their own, and the area a point light over its middle, all dimmed together by lightLevel. The sludge pits
 * swell slowly. Moves through the scene's animate hook, so the editor (no time) shows them steady.
 */
function animateLights(g: THREE.Group, w: World, H: number, panel: THREE.Material, lite: THREE.Material, sludge: THREE.MeshLambertMaterial[]): THREE.Object3D | null {
  const areas = (w.lights ?? []) as { effect: 'flicker' | 'glow'; pts: P2[] }[];
  const parts: { mats: THREE.MeshLambertMaterial[]; light: THREE.PointLight; effect: 'flicker' | 'glow'; seed: number }[] = areas.map((a, i) => {
    const xs = a.pts.map((p) => p[0]), zs = a.pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const reach = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 3;
    const light = new THREE.PointLight(a.effect === 'glow' ? 0x9fe8f0 : 0xfff2dc, LIGHT_POWER, reach, 1.2);
    light.position.copy(V(cx, H - 0.8, cz));
    g.add(light);
    return { mats: [], light, effect: a.effect, seed: w.seed * 7 + i * 13 };
  });
  if (parts.length) {
    g.updateMatrixWorld(true);
    const own = new Map<string, THREE.MeshLambertMaterial>();
    const at = new THREE.Vector3();
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || (o.material !== panel && o.material !== lite)) return;
      o.getWorldPosition(at);
      const i = areas.findIndex((a) => inArea(a.pts, [at.x, -at.z]));
      if (i < 0) return;
      const key = `${i}${o.material === panel ? 'p' : 's'}`;
      let m = own.get(key);
      if (!m) {
        own.set(key, (m = (o.material as THREE.MeshLambertMaterial).clone()));
        parts[i]!.mats.push(m);
      }
      o.material = m;
    });
  }
  if (!parts.length && !sludge.length) return null;
  const mover = new THREE.Object3D();
  mover.userData.animate = (time: number): string => {
    let shown = '';
    for (const p of parts) {
      const k = lightLevel(p.effect, time, p.seed);
      for (const m of p.mats) m.emissiveIntensity = k;
      p.light.intensity = LIGHT_POWER * k;
      shown += Math.round(k * 40);
    }
    const s = 0.8 + 0.2 * Math.sin((2 * Math.PI * time) / 4.6);
    for (const m of sludge) m.emissiveIntensity = s;
    return `${shown}:${Math.round(s * 40)}`;
  };
  return mover;
}

/** A light area's point light at full brightness (candela). */
const LIGHT_POWER = 22;

/** The whole world of a level: its kit around the route, its props, lights, sky and fog. */
export function buildWorld(level: Level, images?: ReadonlyMap<string, TexImage>): THREE.Scene {
  const w = level.world!;
  const scene = new THREE.Scene();
  plan = { walls: [], edges: [], blocks: [], rocks: [], lines: [] };
  scene.userData.plan = plan;
  const g = new THREE.Group();
  const r = rng(w.seed);
  // Built along every way the camera can travel: forks and rejoins get corridors of their own that open into each other.
  const ways = levelPaths(level.scenes as Parameters<typeof levelPaths>[0]);
  // The level's own walls, when it lists them (even none), instead of the kit's.
  const own = w.walls ? (w.walls as WallLine[]) : undefined;
  const look = w.kit === 'canyon' ? canyon(g, ways, r, own, w.clutter) : w.kit === 'hangar' ? hangar(g, ways, r, own, w.clutter) : w.kit === 'base' ? base(g, ways, own, w, images) : street(g, ways, r, own, w.clutter);
  if (own) plan.lines = own.map((l) => ({ pts: l.pts.map((p) => [...p] as P2), closed: l.closed }));
  w.props.forEach((p, i) => g.add(prop(p, rng(w.seed * 31 + i))));
  // The moving lights after the props, so the props' own moving parts come first in the list.
  if ('lights' in look && look.lights) g.add(look.lights as THREE.Object3D);
  scene.add(g);
  scene.background = new THREE.Color(look.sky);
  scene.fog = new THREE.Fog(look.sky, look.fog[0], look.fog[1]);
  const indoor = w.kit === 'hangar' || w.kit === 'base';
  scene.add(new THREE.HemisphereLight(indoor ? 0xc8d0da : 0xe2e8ee, indoor ? 0x4a4a46 : 0x5f5c56, indoor ? 1.7 : 1.0));
  const sun = new THREE.DirectionalLight(indoor ? 0xe8e6dc : 0xfffaf0, indoor ? 0.9 : 1.2);
  sun.position.set(0.5, 1, 0.3);
  scene.add(sun);
  // Parts that move by themselves (an elevator's doors): each sets itself for a time and camera, and says what it shows.
  const animate: ((time: number, cam: THREE.Vector3) => string)[] = [];
  scene.traverse((o) => o.userData.animate && animate.push(o.userData.animate));
  scene.userData.animate = animate;
  return scene;
}
