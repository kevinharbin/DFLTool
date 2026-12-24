/**
 * 3D world levels. A level with a world places each scene at a station: where the camera stands, which way
 * it looks. A scene's own positions (x, y across and down the picture, depth 0 near to 1 far) are laid out
 * in front of its station, so that from the station they land exactly where they would in a flat scene.
 * Between scenes the camera travels the route at the world's speed, turning at its turn rate.
 *
 * World axes: x east, y up, z north, in meters. Heading is degrees clockwise from north.
 */
import { sceneLinks } from '@dfl/schema';
import { ASPECT, depthSize, frameAspect, type Box, type View } from './view.ts';
import type { Sheet } from '@dfl/schema';

/** How far (m) a scene's depth 0.5 is from its station; sizes there are as given in the actor's sprite. */
export const D0 = 10;

export interface Cam3 {
  x: number;
  y: number;
  z: number;
  /** Radians clockwise from north. */
  yaw: number;
  /** Radians up. */
  pitch: number;
  /** Vertical field of view in degrees at zoom 1. */
  fov: number;
  zoom: number;
}

export type V3 = [number, number, number];

/** Forward, right and up unit vectors of a camera. */
export function axes(c: Pick<Cam3, 'yaw' | 'pitch'>): { f: V3; r: V3; u: V3 } {
  const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
  return { f: [sy * cp, sp, cy * cp], r: [cy, 0, -sy], u: [-sy * sp, cp, -cy * sp] };
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const tanV = (c: Cam3) => Math.tan((c.fov * Math.PI) / 360) / c.zoom;

/** Distance in front of the station of a scene depth. */
export const depthDistance = (depth: number) => D0 / depthSize(depth);

/** World point of a scene position, laid out in front of the scene's frame (its station camera). */
export function scenePoint(frame: Cam3, x: number, y: number, depth: number): V3 {
  const { f, r, u } = axes(frame);
  const d = depthDistance(depth), tv = tanV(frame), th = tv * ASPECT;
  const a = (x - 0.5) * 2 * d * th, b = (0.5 - y) * 2 * d * tv;
  return [frame.x + f[0] * d + r[0] * a + u[0] * b, frame.y + f[1] * d + r[1] * a + u[1] * b, frame.z + f[2] * d + r[2] * a + u[2] * b];
}

/** Screen point of a world point, and k: how many times its sprite size it shows at (1 at depth 0.5 seen from its station). */
export function projectWorld(cam: Cam3, p: V3): { x: number; y: number; k: number; dist: number } {
  const { f, r, u } = axes(cam);
  const d: V3 = [p[0] - cam.x, p[1] - cam.y, p[2] - cam.z];
  const zc = dot(d, f);
  if (zc < 0.05) return { x: -9, y: -9, k: 0, dist: zc };
  const tv = tanV(cam), th = tv * ASPECT;
  return { x: 0.5 + dot(d, r) / (2 * zc * th), y: 0.5 - dot(d, u) / (2 * zc * tv), k: (D0 * cam.zoom) / zc, dist: zc };
}

/** Scene position seen through a camera; the frame is the scene's station. */
export function projectScene(cam: Cam3, frame: Cam3, x: number, y: number, depth: number) {
  return projectWorld(cam, scenePoint(frame, x, y, depth));
}

/**
 * The scene position (x, y and depth, in the scene's own layout) of a world point seen from the scene's frame:
 * the reverse of scenePoint. Null when the point is behind the frame or nearer or farther than depth 0 to 1 reaches.
 */
export function sceneOfWorld(frame: Cam3, p: V3): { x: number; y: number; depth: number } | null {
  const q = projectWorld({ ...frame, zoom: 1 }, p);
  if (q.dist < 0.05) return null;
  const depth = 0.5 - (D0 / q.dist - 1) / 1.2;
  if (depth < 0 || depth > 1) return null;
  return { x: q.x, y: q.y, depth };
}

/** The scene position at depth whose projection through cam is the screen point (sx, sy). */
export function unprojectScene(cam: Cam3, frame: Cam3, sx: number, sy: number, depth: number): { x: number; y: number } {
  const ca = axes(cam), fa = axes(frame);
  const tv = tanV(cam), th = tv * ASPECT;
  // The ray through the screen point.
  const dir: V3 = [0, 1, 2].map((i) => ca.f[i]! + ca.r[i]! * (sx - 0.5) * 2 * th + ca.u[i]! * (0.5 - sy) * 2 * tv) as V3;
  // The plane of that depth in front of the frame.
  const dist = depthDistance(depth);
  const o: V3 = [cam.x - frame.x, cam.y - frame.y, cam.z - frame.z];
  const den = dot(dir, fa.f);
  const t = Math.abs(den) < 1e-6 ? 0 : (dist - dot(o, fa.f)) / den;
  const q: V3 = [o[0] + dir[0] * t, o[1] + dir[1] * t, o[2] + dir[2] * t];
  const ftv = tanV(frame), fth = ftv * ASPECT;
  return { x: 0.5 + dot(q, fa.r) / (2 * dist * fth), y: 0.5 - dot(q, fa.u) / (2 * dist * ftv) };
}

/** Screen box of a sprite through a 3D camera, as spriteBox does for a flat view. */
export function spriteBox3(cam: Cam3, frame: Cam3, sheet: Sheet, x: number, y: number, depth: number, height: number, anchor: readonly [number, number] = [0.5, 1]): Box & { dist: number } {
  const p = projectScene(cam, frame, x, y, depth);
  const h = height * p.k;
  const w = (h * frameAspect(sheet)) / ASPECT;
  return { left: p.x - anchor[0] * w, top: p.y - anchor[1] * h, w, h, dist: p.dist };
}

export interface Station {
  at: [number, number];
  heading: number;
  pitch: number;
  eye?: number;
  via: [number, number][];
  speed?: number;
  /** Ways here from scenes other than the one before it in the list, by scene id. */
  arrive_from?: Record<string, { via: [number, number][]; speed?: number }>;
}
export interface WorldDef {
  speed: number;
  turn_rate: number;
  eye: number;
  fov: number;
}

const rad = (d: number) => (d * Math.PI) / 180;

/** A station's camera, before the scene's own camera keys move it. */
export function stationCam(st: Station, w: WorldDef): Cam3 {
  return { x: st.at[0], y: st.eye ?? w.eye, z: st.at[1], yaw: rad(st.heading), pitch: rad(st.pitch), fov: w.fov, zoom: 1 };
}

/**
 * The scene camera at a flat view: the station camera moved by the scene's camera key. Panning by a whole
 * picture width at depth 0.5 moves it that many meters sideways; zoom narrows the view.
 */
export function sceneCam(frame: Cam3, view: View): Cam3 {
  const { r, u } = axes(frame);
  const tv = tanV(frame), th = tv * ASPECT;
  const a = (view.x - 0.5) * 2 * D0 * th, b = (0.5 - view.y) * 2 * D0 * tv;
  return { ...frame, x: frame.x + r[0] * a + u[0] * b, y: frame.y + r[1] * a + u[1] * b, z: frame.z + r[2] * a + u[2] * b, zoom: frame.zoom * view.zoom };
}

/** The shortest signed turn from angle a to b, radians. */
export const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** A route between two stations: turn toward the way, travel it, turn to the new heading. */
export interface Route {
  from: Cam3;
  to: Cam3;
  pts: [number, number][];
  /** Cumulative length at each point. */
  len: number[];
  turnIn: number;
  travel: number;
  turnOut: number;
  /** Seconds in all. */
  time: number;
  speed: number;
  turnRate: number;
}

/** Smooth points along a polyline (Catmull-Rom through its points), about one every half meter. */
export function smoothPath(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) {
    const [a, b] = [pts[0]!, pts[pts.length - 1]!];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  }
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.5));
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const c = (a: number, b: number, cc: number, d: number) => 0.5 * (2 * b + (-a + cc) * t + (2 * a - 5 * b + 4 * cc - d) * t2 + (-a + 3 * b - 3 * cc + d) * t3);
      out.push([c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

/** Seconds to cover a length at top speed v, speeding up and slowing down over ACC seconds at each end. */
const ACC = 0.8;
function travelTime(len: number, v: number) {
  const ramp = v * ACC; // distance covered by both ramps together
  return len >= ramp ? ACC * 2 + (len - ramp) / v : 2 * Math.sqrt((len * ACC) / v);
}
/** Distance covered after t seconds of a travel of length len at top speed v. */
function travelled(t: number, len: number, v: number) {
  const T = travelTime(len, v);
  t = Math.max(0, Math.min(T, t));
  const a = len >= v * ACC ? v / ACC : len / ((T / 2) * (T / 2));
  const tr = len >= v * ACC ? ACC : T / 2, vmax = a * tr;
  if (t <= tr) return 0.5 * a * t * t;
  const dRamp = 0.5 * a * tr * tr;
  if (t <= T - tr) return dRamp + vmax * (t - tr);
  const left = T - t;
  return len - 0.5 * a * left * left;
}

/** Heading (radians) to go from a to b. */
const headingOf = (a: [number, number], b: [number, number]) => Math.atan2(b[0] - a[0], b[1] - a[1]);

export function makeRoute(from: Cam3, to: Cam3, via: [number, number][], speed: number, turnRate: number): Route {
  const raw: [number, number][] = [[from.x, from.z], ...via, [to.x, to.z]];
  const pts = smoothPath(raw);
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = len[len.length - 1]!;
  const tr = rad(turnRate);
  const moving = total > 0.3;
  const startH = moving ? headingOf(pts[0]!, pts[Math.min(pts.length - 1, 2)]!) : to.yaw;
  const endH = moving ? headingOf(pts[Math.max(0, pts.length - 3)]!, pts[pts.length - 1]!) : to.yaw;
  const turnIn = Math.abs(turnBetween(from.yaw, startH)) / tr;
  const travel = moving ? travelTime(total, speed) : 0;
  const turnOut = moving ? Math.abs(turnBetween(endH, to.yaw)) / tr : 0;
  return { from, to, pts, len, turnIn, travel, turnOut, time: Math.max(0.05, turnIn + travel + turnOut), speed, turnRate: tr };
}

function pointAt(r: Route, s: number): [number, number] {
  const { pts, len } = r;
  if (s <= 0) return pts[0]!;
  let i = 1;
  while (i < len.length - 1 && len[i]! < s) i++;
  const a = pts[i - 1]!, b = pts[i]!, seg = len[i]! - len[i - 1]! || 1, f = Math.min(1, (s - len[i - 1]!) / seg);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** Ease a turn in and out. */
const easeTurn = (f: number) => (f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) * (1 - f));

/** The camera t seconds into a route. */
export function routeCam(r: Route, t: number): Cam3 {
  const total = r.len[r.len.length - 1]!;
  const { from, to } = r;
  const moving = r.travel > 0;
  const startH = moving ? headingOf(r.pts[0]!, r.pts[Math.min(r.pts.length - 1, 2)]!) : to.yaw;
  const endH = moving ? headingOf(r.pts[Math.max(0, r.pts.length - 3)]!, r.pts[r.pts.length - 1]!) : to.yaw;
  // Height, pitch, field of view and zoom ease from one station to the next over the whole route.
  const g = easeTurn(Math.max(0, Math.min(1, t / r.time)));
  const mix = (a: number, b: number) => a + (b - a) * g;
  const base = { y: mix(from.y, to.y), pitch: mix(from.pitch, to.pitch), fov: mix(from.fov, to.fov), zoom: mix(from.zoom, to.zoom) };
  if (t < r.turnIn) {
    const f = easeTurn(t / r.turnIn);
    return { ...base, x: from.x, z: from.z, yaw: from.yaw + turnBetween(from.yaw, startH) * f };
  }
  t -= r.turnIn;
  if (t < r.travel) {
    const s = travelled(t, total, r.speed);
    const [x, z] = pointAt(r, s);
    // Look a little ahead along the way, so the turns through bends are smooth.
    const ahead = pointAt(r, Math.min(total, s + 3)), behind = pointAt(r, Math.max(0, s - 0.5));
    const h = Math.hypot(ahead[0] - behind[0], ahead[1] - behind[1]) > 0.01 ? headingOf(behind, ahead) : endH;
    return { ...base, x, z, yaw: h };
  }
  t -= r.travel;
  const f = r.turnOut > 0 ? easeTurn(Math.min(1, t / r.turnOut)) : 1;
  return { ...base, x: to.x, z: to.z, yaw: endH + turnBetween(endH, to.yaw) * f };
}

/** The whole route of a world level in meters: every station in scene order, through each one's via points, smoothed. */
export function levelRoute(scenes: { station?: Station }[]): [number, number][] {
  const raw: [number, number][] = [];
  for (const sc of scenes) {
    if (!sc.station) continue;
    if (raw.length) raw.push(...sc.station.via);
    raw.push(sc.station.at);
  }
  const dedup = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1]![0], p[1] - raw[i - 1]![1]) > 0.01);
  return dedup.length ? smoothPath(dedup.length === 1 ? [dedup[0]!, dedup[0]!] : dedup) : [[0, 0]];
}

type SceneLinked = Parameters<typeof sceneLinks>[0][number] & { station?: Station };

/**
 * The way from one scene's station to another's: its own entry in arrive_from, else, from the scene just
 * before it in the list, the station's via; from anywhere else, straight there.
 */
export function legOf(scenes: readonly SceneLinked[], from: number, to: number): { via: [number, number][]; speed?: number } {
  const st = scenes[to]?.station, id = scenes[from]?.id;
  if (!st) return { via: [] };
  const own = id !== undefined ? st.arrive_from?.[id] : undefined;
  // Raw level JSON (the editor's) may leave an empty via out.
  if (own) return { via: own.via ?? [], ...(own.speed !== undefined ? { speed: own.speed } : st.speed !== undefined ? { speed: st.speed } : {}) };
  return { via: from === to - 1 ? (st.via ?? []) : [], ...(st.speed !== undefined ? { speed: st.speed } : {}) };
}

/** One way between two stations, as raw points: from, its via points, to. */
export interface Leg {
  from: number;
  to: number;
  pts: [number, number][];
}

/** Every way the camera can travel in a world level: one per link between scenes that both have stations. */
export function levelLegs(scenes: readonly SceneLinked[]): Leg[] {
  const links = sceneLinks(scenes);
  const out: Leg[] = [];
  links.forEach((tos, i) => {
    const a = scenes[i]!.station;
    if (!a) return;
    for (const j of tos) {
      const b = scenes[j]!.station;
      if (b) out.push({ from: i, to: j, pts: [a.at, ...legOf(scenes, i, j).via, b.at] });
    }
  });
  return out;
}

/** A path a world is built along. */
export interface WorldPath {
  pts: [number, number][];
  /** Whether the scenery runs on past each end. */
  open: [boolean, boolean];
  /**
   * Which way it runs on, where that is not straight on along the path: at a start several ways leave, or a
   * finish several ways reach, it runs on along the station's heading (back from it at a start).
   */
  run?: [[number, number] | null, [number, number] | null];
}

/**
 * The paths a world is built along: the level's ways joined end to end wherever a station has just one way
 * in and one way out, and smoothed. A level that only runs scene after scene is one path (the same as
 * levelRoute); a fork, a rejoin or a loop gives several, meeting at their stations. open says which ends
 * the scenery runs on past: the start, the finish or a dead end (once each).
 */
export function levelPaths(scenes: readonly SceneLinked[]): WorldPath[] {
  // The same way both ways round is built once.
  const key = (l: Leg) => l.pts.map((p) => p.join(',')).join(';');
  const seen = new Set<string>();
  const legs = levelLegs(scenes).filter((l) => {
    const k = key(l), back = l.pts.slice().reverse().map((p) => p.join(',')).join(';');
    if (seen.has(k) || seen.has(back)) return false;
    seen.add(k);
    return true;
  });
  if (!legs.length) {
    const st = scenes.find((s) => s.station)?.station;
    return [{ pts: st ? [st.at, st.at] : [[0, 0], [0, 0]], open: [true, true] }];
  }
  const ins = new Map<number, number>(), outs = new Map<number, number>();
  for (const l of legs) {
    outs.set(l.from, (outs.get(l.from) ?? 0) + 1);
    ins.set(l.to, (ins.get(l.to) ?? 0) + 1);
  }
  const through = (n: number) => ins.get(n) === 1 && outs.get(n) === 1;
  const used = new Set<Leg>();
  const chains: Leg[][] = [];
  const follow = (first: Leg) => {
    const c = [first];
    used.add(first);
    let cur = first;
    while (through(cur.to)) {
      const nx = legs.find((l) => l.from === cur.to && !used.has(l));
      if (!nx) break;
      c.push(nx);
      used.add(nx);
      cur = nx;
    }
    chains.push(c);
  };
  for (const l of legs) if (!used.has(l) && !through(l.from)) follow(l);
  // What is left is a loop of stations passed straight through.
  for (const l of legs) if (!used.has(l)) follow(l);
  // A station no way comes into (the start) or goes on from (the finish, a dead end) is an open end, run on
  // past by the first path that reaches it; the others stop short there, so the scenery is not doubled.
  const claimed = new Set<number>();
  const open = (n: number, first: boolean) => {
    if ((first ? ins.get(n) : outs.get(n)) || claimed.has(n)) return false;
    claimed.add(n);
    return true;
  };
  const facing = (n: number, back: boolean): [number, number] => {
    const h = rad(scenes[n]!.station!.heading ?? 0) + (back ? Math.PI : 0);
    return [Math.sin(h), Math.cos(h)];
  };
  return chains.map((c) => {
    const raw: [number, number][] = [c[0]!.pts[0]!];
    for (const l of c) raw.push(...l.pts.slice(1));
    const dedup = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1]![0], p[1] - raw[i - 1]![1]) > 0.01);
    const a = c[0]!.from, z = c[c.length - 1]!.to;
    const out: WorldPath = { pts: smoothPath(dedup.length === 1 ? [dedup[0]!, dedup[0]!] : dedup), open: [open(a, true), open(z, false)] };
    const run: [[number, number] | null, [number, number] | null] = [out.open[0] && (outs.get(a) ?? 0) > 1 ? facing(a, true) : null, out.open[1] && (ins.get(z) ?? 0) > 1 ? facing(z, false) : null];
    if (run[0] || run[1]) out.run = run;
    return out;
  });
}

/** Screen y (in the scene's own layout) of the ground at a depth, seen from the scene's frame: where to stand an actor's feet. */
export function groundY(frame: Cam3, depth: number): number {
  const { f, u } = axes(frame);
  const d = depthDistance(depth), tv = tanV(frame);
  const b = Math.abs(u[1]) < 1e-6 ? 0 : -(frame.y + f[1] * d) / u[1];
  return 0.5 - b / (2 * d * tv);
}

/**
 * Cover shapes of the world's props: boxes [center x, y, z, width, height, length] in a prop's own meters
 * (x to its right, y up, z toward its back, before its heading and scale), roughly matching the low-poly
 * models. Shots that meet one before reaching an actor hit the prop.
 */
export const PROP_COVER: Record<string, [number, number, number, number, number, number][]> = {
  wreck: [
    [0, 1.6, 0, 3.6, 3.4, 13],
    [0, 1.2, -8.2, 2.6, 2.6, 3.5],
    [0, 3.3, -4.5, 2.2, 1.2, 2.2],
    [5, 1.2, 0.5, 9, 0.5, 3.6],
    [0.5, 4.2, 5.4, 0.5, 3.6, 2.6],
    [2.6, 1.3, 4.5, 2, 2, 3],
    [-6.5, 1.6, 7, 4, 3.4, 3.4],
  ],
  rock: [[0, 0.7, 0, 2.6, 1.5, 2.6]],
  crate: [[0, 0.65, 0, 1.3, 1.3, 1.3]],
  container: [[0, 1.3, 0, 2.4, 2.6, 6]],
  car: [[0, 0.55, 0, 1.8, 1.1, 4.3], [0, 1.25, 0.2, 1.6, 0.6, 2.2]],
  barrel: [[0, 0.6, 0, 0.84, 1.2, 0.84]],
  lamp: [[0, 3, 0, 0.2, 6, 0.2]],
  tree: [[0, 0.8, 0, 0.4, 1.6, 0.4], [0, 3.4, 0, 2.2, 4, 2.2]],
  pillar: [[0, 2.5, 0, 1, 5, 1]],
  console: [[0, 0.55, 0.05, 1.8, 1.1, 0.9], [0, 1.25, 0.3, 1.8, 0.5, 0.3]],
  mainframe: [[0, 1.2, 0, 2.6, 2.4, 1.1]],
  // The aliens' debris: the crashed pod, a crystal cluster, a hive mound.
  pod: [[0, 0.8, 0, 2.4, 1.8, 3.4]],
  crystal: [[0, 1.3, 0, 1.6, 2.6, 1.6]],
  hive: [[0, 1.1, 0, 3, 2.2, 2.8]],
  // Its walls: the sides and back of the car, and the front wall either side of and over the door.
  elevator: [[-1.44, 1.45, 0, 0.08, 2.9, 2.4], [1.44, 1.45, 0, 0.08, 2.9, 2.4], [0, 1.45, 1.24, 2.96, 2.9, 0.08], [-1.45, 2, -1.31, 1.1, 4, 0.24], [1.45, 2, -1.31, 1.1, 4, 0.24], [0, 3.2, -1.31, 1.8, 1.6, 0.24]],
};

export interface PropDef {
  type: string;
  at: [number, number];
  heading: number;
  scale: number;
}

/**
 * How far in front of the camera (along its view, as projectWorld's dist) a shot through the screen point
 * (sx, sy) first meets a prop; Infinity when it meets none.
 */
export function propCoverAt(cam: Cam3, props: readonly PropDef[], sx: number, sy: number): number {
  const { f, r, u } = axes(cam);
  const tv = tanV(cam), th = tv * ASPECT;
  // The ray; its forward part is 1, so t along it is the view distance.
  const dir: V3 = [0, 1, 2].map((i) => f[i]! + r[i]! * (sx - 0.5) * 2 * th + u[i]! * (0.5 - sy) * 2 * tv) as V3;
  let best = Infinity;
  for (const p of props) {
    const boxes = PROP_COVER[p.type];
    if (!boxes) continue;
    // Into the prop's own frame: its model axes have z pointing south at heading 0 (z flipped from north).
    const h = rad(p.heading), c = Math.cos(h), s = Math.sin(h), k = 1 / p.scale;
    const local = (x: number, y: number, z: number): V3 => [(x * c - z * s) * k, y * k, (-x * s - z * c) * k];
    const o = local(cam.x - p.at[0], cam.y, cam.z - p.at[1]);
    const d = local(dir[0], dir[1], dir[2]);
    for (const [cx, cy, cz, w, hh, l] of boxes) {
      let t0 = 0, t1 = best;
      const half = [w / 2, hh / 2, l / 2], ctr = [cx, cy, cz];
      for (let i = 0; i < 3 && t0 <= t1; i++) {
        const lo = ctr[i]! - half[i]! - o[i]!, hi = ctr[i]! + half[i]! - o[i]!;
        if (Math.abs(d[i]!) < 1e-9) {
          if (lo > 0 || hi < 0) t0 = Infinity;
          continue;
        }
        const a = lo / d[i]!, b = hi / d[i]!;
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && t0 < best) best = t0;
    }
  }
  return best;
}

/** A screen polygon (display shares) where props hide what is behind them. */
export type CoverPoly = [number, number][];

const NEAR = 0.05;

/**
 * Where props nearer than dist (along the view, as projectWorld's dist) hide things on screen: one convex
 * polygon per cover box, the part of it between the camera and dist, projected. A screen point is inside
 * one exactly when propCoverAt there is less than dist, so what a shot passes through is what shows.
 */
export function coverPolys(cam: Cam3, props: readonly PropDef[], dist: number): CoverPoly[] {
  const { f, r, u } = axes(cam);
  const tv = tanV(cam), th = tv * ASPECT;
  const out: CoverPoly[] = [];
  if (dist <= NEAR) return out;
  const cz = new Float64Array(8), cr = new Float64Array(8), cu = new Float64Array(8);
  for (const p of props) {
    const boxes = PROP_COVER[p.type];
    if (!boxes) continue;
    const h = rad(p.heading), c = Math.cos(h), s = Math.sin(h), k = p.scale;
    for (const [bx, by, bz, w, hh, l] of boxes) {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < 8; i++) {
        // A corner in the prop's frame, back into the world (local's matrix is its own inverse), then the view.
        const lx = bx + (i & 1 ? w : -w) / 2, ly = by + (i & 2 ? hh : -hh) / 2, lz = bz + (i & 4 ? l : -l) / 2;
        const dx = p.at[0] + (lx * c - lz * s) * k - cam.x, dy = ly * k - cam.y, dz = p.at[1] + (-lx * s - lz * c) * k - cam.z;
        cz[i] = dx * f[0] + dy * f[1] + dz * f[2];
        cr[i] = dx * r[0] + dy * r[1] + dz * r[2];
        cu[i] = dx * u[0] + dy * u[1] + dz * u[2];
        lo = Math.min(lo, cz[i]!);
        hi = Math.max(hi, cz[i]!);
      }
      if (lo >= dist || hi <= NEAR) continue;
      // The box cut to the slab between the near plane and dist: its corners inside, and where its edges cross.
      const pts: [number, number][] = [];
      const put = (z: number, x: number, y: number) => pts.push([0.5 + x / (2 * z * th), 0.5 - y / (2 * z * tv)]);
      for (let i = 0; i < 8; i++) if (cz[i]! >= NEAR && cz[i]! <= dist) put(cz[i]!, cr[i]!, cu[i]!);
      for (let i = 0; i < 8; i++)
        for (const bit of [1, 2, 4]) {
          if (i & bit) continue;
          const j = i | bit, za = cz[i]!, zb = cz[j]!;
          for (const zp of [NEAR, dist]) {
            if ((za - zp) * (zb - zp) >= 0) continue;
            const t = (zp - za) / (zb - za);
            put(zp, cr[i]! + (cr[j]! - cr[i]!) * t, cu[i]! + (cu[j]! - cu[i]!) * t);
          }
        }
      if (pts.length >= 3) out.push(hull(pts));
    }
  }
  return out;
}

/** Convex hull of points, counterclockwise on screen (monotone chain). */
function hull(pts: [number, number][]): [number, number][] {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Whether a screen point is inside a convex polygon from coverPolys. */
export function inPoly(poly: CoverPoly, x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (c === 0) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

/** Flat-picture levels: an exploding actor's blast reaches only actors within this much depth of it. */
export const BLAST_DEPTH = 0.2;

/** The meters a scene's picture height spans at depth 0.5 (D0 away), for a vertical field of view in degrees: a sprite's height in meters is its height (share of the scene) times this. */
export const sceneMeters = (fov: number) => 2 * D0 * Math.tan((fov * Math.PI) / 360);

/** The ray from a camera through a screen point; its forward part is 1, so t along it is the view distance. */
export function viewRay(cam: Cam3, sx: number, sy: number): V3 {
  const { f, r, u } = axes(cam);
  const tv = tanV(cam), th = tv * ASPECT;
  return [0, 1, 2].map((i) => f[i]! + r[i]! * (sx - 0.5) * 2 * th + u[i]! * (0.5 - sy) * 2 * tv) as V3;
}

/** How far off a shot that meets nothing lands (m, along the view): a grenade thrown at the sky comes down there. */
export const FAR_LANDING = 60;

/**
 * Where a shot through a screen point lands in the world: at the view distance dist of what it hit when given,
 * else on the first prop in the way, else on the ground (y 0), else FAR_LANDING away.
 */
export function landingPoint(cam: Cam3, props: readonly PropDef[], sx: number, sy: number, dist = Infinity): V3 {
  const d = viewRay(cam, sx, sy);
  let t = Math.min(dist, props.length ? propCoverAt(cam, props, sx, sy) : Infinity);
  if (d[1] < -1e-6) t = Math.min(t, -cam.y / d[1]);
  if (!Number.isFinite(t)) t = FAR_LANDING;
  // A little short of what it met: on its near side, not inside it.
  t = Math.max(0, t - 0.08);
  return [cam.x + d[0] * t, cam.y + d[1] * t, cam.z + d[2] * t];
}

/** Whether the straight line from a to b passes through a prop's cover box (a column, a crate, a lift's walls). */
export function propBlocks(props: readonly PropDef[], a: V3, b: V3): boolean {
  const dir: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const p of props) {
    const boxes = PROP_COVER[p.type];
    if (!boxes) continue;
    // Into the prop's own frame, as propCoverAt.
    const h = rad(p.heading), c = Math.cos(h), s = Math.sin(h), k = 1 / p.scale;
    const local = (x: number, y: number, z: number): V3 => [(x * c - z * s) * k, y * k, (-x * s - z * c) * k];
    const o = local(a[0] - p.at[0], a[1], a[2] - p.at[1]);
    const d = local(dir[0], dir[1], dir[2]);
    for (const [cx, cy, cz, w, hh, l] of boxes) {
      let t0 = 0, t1 = 1;
      const half = [w / 2, hh / 2, l / 2], ctr = [cx, cy, cz];
      for (let i = 0; i < 3 && t0 <= t1; i++) {
        const lo = ctr[i]! - half[i]! - o[i]!, hi = ctr[i]! + half[i]! - o[i]!;
        if (Math.abs(d[i]!) < 1e-9) {
          if (lo > 0 || hi < 0) t0 = Infinity;
          continue;
        }
        const ta = lo / d[i]!, tb = hi / d[i]!;
        t0 = Math.max(t0, Math.min(ta, tb));
        t1 = Math.min(t1, Math.max(ta, tb));
      }
      if (t0 <= t1) return true;
    }
  }
  return false;
}

/** Whether a segment (ax, az)-(bx, bz) crosses a line of [x, z] points, seen from above. */
export function crossesLine(ax: number, az: number, bx: number, bz: number, line: readonly (readonly [number, number])[]): boolean {
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1]!, q = line[i]!;
    const d1x = bx - ax, d1z = bz - az, d2x = q[0] - p[0], d2z = q[1] - p[1];
    const den = d1x * d2z - d1z * d2x;
    if (Math.abs(den) < 1e-12) continue;
    const ex = p[0] - ax, ez = p[1] - az;
    const t = (ex * d2z - ez * d2x) / den, u = (ex * d1z - ez * d1x) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) return true;
  }
  return false;
}

/** How far along the view (as projectWorld's dist) a shot through a screen point meets a line of walls seen from above; Infinity for none. */
export function wallAlong(cam: Cam3, line: readonly (readonly [number, number])[], sx: number, sy: number): number {
  const d = viewRay(cam, sx, sy);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1]!, q = line[i]!;
    const d2x = q[0] - p[0], d2z = q[1] - p[1];
    const den = d[0] * d2z - d[2] * d2x;
    if (Math.abs(den) < 1e-12) continue;
    const ex = p[0] - cam.x, ez = p[1] - cam.z;
    const t = (ex * d2z - ez * d2x) / den, u = (ex * d[2] - ez * d[0]) / den;
    if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

/** Distance (m) from a point to an upright body: from y0 to y1 above its foot point (x, z), r round; 0 inside it. */
export function distToBody(p: V3, foot: V3, y0: number, y1: number, r: number): number {
  const y = Math.max(foot[1] + y0, Math.min(p[1], foot[1] + y1));
  return Math.max(0, Math.hypot(p[0] - foot[0], p[1] - y, p[2] - foot[2]) - r);
}

/**
 * Where an exploding actor's blast reaches on the ground, seen from above (world [x, z] points, a closed
 * outline): a circle of its radius in meters round the actor at (x, y, depth) in the scene laid out in front
 * of frame. In a world level a blast reaches that far all round, nearer and farther as well as to the sides.
 */
export function blastZone(frame: Cam3, x: number, y: number, depth: number, radiusM: number): [number, number][] {
  const c = scenePoint(frame, x, y, depth), n = 24;
  return Array.from({ length: n }, (_, i) => [c[0] + Math.cos((i / n) * Math.PI * 2) * radiusM, c[2] + Math.sin((i / n) * Math.PI * 2) * radiusM] as [number, number]);
}
