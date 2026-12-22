/**
 * The level as the editor holds it: the raw JSON of a level file, with no defaults filled in, so saving
 * writes back only what the author set. Pure helpers here are unit-tested in Node.
 */
import { along, expandPath, legOf, makeRoute, pathAt, sceneCam, stationCam, type Loop, type PathState, type Route } from '@dfl/engine';

export interface PathPt {
  t: number;
  x: number;
  y: number;
  depth?: number;
  easing?: string;
  dwell?: number;
  crouch?: boolean;
}
export interface CamKey {
  t: number;
  x: number;
  y: number;
  zoom?: number;
  easing?: string;
}
export interface Layer {
  image: string;
  depth?: number;
  scroll?: number;
}
export interface Target {
  id: string;
  at: [number, number];
  depth?: number;
  sprite: { sheet: string; animation: string };
  goto: string;
  sets_flag?: string;
}
/** One level event. Fields beyond t and type depend on the type (spec 6.11.7). */
export interface Ev {
  t: number;
  type: string;
  [k: string]: unknown;
}
export interface Barrier {
  sprite: { sheet: string; animation: string };
  at: [number, number];
  depth?: number;
  height?: number;
  blocks?: boolean;
}
export interface SceneJ {
  id: string;
  name?: string;
  background: Layer[];
  barriers?: Barrier[];
  camera: CamKey[];
  duration?: number;
  events: Ev[];
  [k: string]: unknown;
}
export interface LevelJ {
  id: string;
  name: string;
  scenes: SceneJ[];
  [k: string]: unknown;
}

export const EVENT_TYPES = ['spawn', 'move', 'pickup', 'checkpoint', 'choice', 'hold', 'sound', 'message', 'effect', 'trigger', 'end_scene'] as const;

/** Rounds to 3 decimals, which is plenty for share-of-screen positions and keeps the JSON tidy. */
export const r3 = (v: number) => Math.round(v * 1000) / 1000;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Sorts events by time, keeping the order of events at the same time (the engine runs them in order). */
export function sortEvents(scene: SceneJ) {
  scene.events = scene.events.map((e, i) => [e, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([e]) => e);
}

export function sortCamera(scene: SceneJ) {
  scene.camera = scene.camera.map((k, i) => [k, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([k]) => k);
}

export function cameraAt(scene: SceneJ, t: number) {
  const c = scene.camera;
  return { x: along(c, t, (k) => k.x, c[0]!.x), y: along(c, t, (k) => k.y, c[0]!.y), zoom: along(c, t, (k) => k.zoom, 1) };
}

const at = (e: Ev) => (e.at as [number, number] | undefined) ?? [0.5, 0.5];
const depthOf = (e: Ev) => (e.depth as number | undefined) ?? 0.5;

/**
 * Where a spawned actor is at scene time t, as the engine moves it: along its path from its spawn time
 * (with stops and loops), then along the path of each later move event that names its tag, from where it was.
 */
export function spawnPos(scene: SceneJ, e: Ev, t: number): PathState {
  const [x0, y0] = at(e);
  const route = (p: PathPt[] | undefined, loop: unknown, depth: number) => (p?.length ? expandPath(p, loop as Loop | undefined, depth) : undefined);
  let r = route(e.path as PathPt[] | undefined, e.loop, depthOf(e));
  let born = e.t;
  let p: PathState = { x: x0, y: y0, depth: depthOf(e), dwelling: false, crouch: false };
  const moves = e.tag ? scene.events.filter((m) => m.type === 'move' && m.target === e.tag && m.t >= e.t && m.t <= t) : [];
  for (const m of moves) {
    if (r) p = pathAt(r, m.t - born, p.x, p.y, p.depth);
    r = route(m.path as PathPt[], m.loop, p.depth);
    born = m.t;
  }
  return r ? pathAt(r, Math.max(0, t - born), p.x, p.y, p.depth) : p;
}

/** How long a path takes once through, stops included (a loop then repeats). */
export function pathLength(path: PathPt[] | undefined): number {
  if (!path?.length) return 0;
  return path[path.length - 1]!.t + path.reduce((s, k) => s + (k.dwell ?? 0), 0);
}

type WorldJ = { speed?: number; turn_rate?: number; eye?: number; fov?: number };
type StationJ = { at: [number, number]; heading?: number; pitch?: number; eye?: number };

/** A scene's station camera as the game makes it (defaults filled in), at its view at time t; null without a station. */
function stationAt(level: LevelJ, s: SceneJ, t: number) {
  const w = level.world as WorldJ | undefined, st = s.station as StationJ | undefined;
  if (!w || !st) return null;
  const frame = stationCam({ at: st.at, heading: st.heading ?? 0, pitch: st.pitch ?? 0, eye: st.eye, via: [] }, { speed: w.speed ?? 6, turn_rate: w.turn_rate ?? 90, eye: w.eye ?? 1.7, fov: w.fov ?? 55 });
  return sceneCam(frame, cameraAt(s, t));
}

/**
 * The camera's travel in a world level from scene `from` (as it ends: its last camera key) to scene `to`'s
 * station, as the game makes it: along the way between them (its via points and speed). Null where either
 * has no station.
 */
export function travelRoute(level: LevelJ, from: number, to: number): Route | null {
  const a = level.scenes[from], b = level.scenes[to], w = level.world as WorldJ | undefined;
  const fromCam = a && stationAt(level, a, sceneSpan(a)), toCam = b && stationAt(level, b, 0);
  if (!w || !fromCam || !toCam) return null;
  const leg = legOf(level.scenes as never, from, to);
  return makeRoute(fromCam, toCam, leg.via, leg.speed ?? w.speed ?? 6, w.turn_rate ?? 90);
}

/** The scene length the timeline shows: the duration if set, else a little past the last event or camera key. */
export function sceneSpan(scene: SceneJ): number {
  if (scene.duration) return scene.duration;
  let end = 0;
  for (const e of scene.events) {
    let x = e.t;
    x += pathLength(e.path as PathPt[] | undefined);
    if (e.type === 'message') x += (e.duration as number | undefined) ?? 2;
    end = Math.max(end, x);
  }
  for (const k of scene.camera) end = Math.max(end, k.t);
  return Math.max(10, Math.ceil(end + 2));
}

/** Tags of spawns in the scene, for move targets. */
export const tags = (scene: SceneJ) => [...new Set(scene.events.filter((e) => e.type === 'spawn' && typeof e.tag === 'string').map((e) => e.tag as string))];

/** A tag no spawn in the scene uses yet. */
export function freeTag(scene: SceneJ, base: string) {
  const used = new Set(tags(scene));
  for (let i = 1; ; i++) if (!used.has(`${base}${i}`)) return `${base}${i}`;
}

/** An id like base, base-2, base-3 not in the list. */
export function freeId(used: string[], base: string) {
  if (!used.includes(base)) return base;
  for (let i = 2; ; i++) if (!used.includes(`${base}-${i}`)) return `${base}-${i}`;
}

/** Moves a whole path (and the spawn point) by a scene offset. */
export function shiftEvent(e: Ev, dx: number, dy: number) {
  if (Array.isArray(e.at)) e.at = [r3(e.at[0] + dx), r3(e.at[1] + dy)];
  for (const k of (e.path as PathPt[] | undefined) ?? []) {
    k.x = r3(k.x + dx);
    k.y = r3(k.y + dy);
  }
}

/** Moves where an event appears, leaving its path where it is: every point stays fixed until moved on its own.
 * A first point at 0 s is the spawn point itself, so it goes with it. */
export function moveStart(e: Ev, dx: number, dy: number) {
  if (!Array.isArray(e.at)) return;
  const [x, y] = e.at as [number, number];
  e.at = [r3(x + dx), r3(y + dy)];
  const k = (e.path as PathPt[] | undefined)?.[0];
  if (k && k.t === 0) {
    k.x = r3(k.x + dx);
    k.y = r3(k.y + dy);
  }
}

/** Which event a validator JSON pointer points into: /scenes/2/events/5/... gives scene 2, event 5. */
export function pointerTarget(path: string): { scene: number; event?: number; camera?: number; barrier?: number } | null {
  const m = /^\/scenes\/(\d+)(?:\/(events|camera|barriers)\/(\d+))?/.exec(path);
  if (!m) return null;
  const scene = Number(m[1]);
  if (m[2] === 'events') return { scene, event: Number(m[3]) };
  if (m[2] === 'camera') return { scene, camera: Number(m[3]) };
  if (m[2] === 'barriers') return { scene, barrier: Number(m[3]) };
  return { scene };
}

export function newScene(id: string, background: Layer[]): SceneJ {
  return { id, background: structuredClone(background), camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [] };
}

export interface Ids {
  actors: string[];
  enemies: string[];
  pickups: string[];
  /** Weapons in weapons.json, and whether the pack has grenades. */
  weapons: string[];
  grenades: boolean;
  sfx: string[];
  /** Songs in assets/audio.json music. */
  music: string[];
  particles: string[];
  sheets: { id: string; anims: string[] }[];
}

/** A new event of a type at time t, filled with the first ids the pack offers so it is valid at once. */
export function newEvent(type: string, t: number, scene: SceneJ, ids: Ids): Ev {
  t = r3(t);
  switch (type) {
    case 'spawn':
      return { t, type, actor: ids.enemies[0] ?? ids.actors[0] ?? 'actor', at: [0.5, 0.65] };
    case 'move': {
      const tag = tags(scene)[0] ?? 'tag';
      return { t, type, target: tag, path: [{ t: 0, x: 0.5, y: 0.6 }, { t: 2, x: 0.7, y: 0.6 }] };
    }
    case 'pickup':
      return { t, type, pickup: ids.pickups[0] ?? 'pickup', at: [0.5, 0.5] };
    case 'checkpoint':
      return { t, type, id: freeId(scene.events.filter((e) => e.type === 'checkpoint').map((e) => e.id as string), 'checkpoint') };
    case 'choice': {
      const sh = ids.sheets[0];
      const sprite = { sheet: sh?.id ?? 'sheet', animation: sh?.anims[0] ?? 'idle' };
      return {
        t,
        type,
        targets: [
          { id: 'left', at: [0.3, 0.5], sprite, goto: 'next' },
          { id: 'right', at: [0.7, 0.5], sprite: { ...sprite }, goto: 'next' },
        ],
        timeout: 5,
        default: 'left',
      };
    }
    case 'hold':
      return { t, type, until: 'clear', max_hold: 15 };
    case 'sound':
      return { t, type, sfx: ids.sfx[0] ?? 'sound' };
    case 'message':
      return { t, type, text: 'Text', duration: 2 };
    case 'effect':
      return { t, type, particle: ids.particles[0] ?? 'effect', at: [0.5, 0.5] };
    case 'trigger': {
      const sh = ids.sheets[0];
      return { t, type, id: freeId(scene.events.filter((e) => e.type === 'trigger').map((e) => e.id as string), 'trigger'), sprite: { sheet: sh?.id ?? 'sheet', animation: sh?.anims[0] ?? 'idle' }, at: [0.5, 0.5], goto: 'next' };
    }
    default:
      return { t, type: 'end_scene', goto: 'next' };
  }
}

/** A level to start from, using the first scene's background of a level already in the pack. */
export function newLevel(id: string, name: string, background: Layer[]): LevelJ {
  return { schema: 1, id, name, scenes: [newScene('scene-1', background)] };
}

/** How a level file is written: two-space JSON with a final newline, as the sample pack is. */
export const levelText = (l: LevelJ) => JSON.stringify(l, null, 2) + '\n';

/**
 * Preset colours for message text and outlines. None is a strong red or green (laserTint), the colours
 * of laser dots, so text in them is never taken for a shot; any other colour can still be picked as a
 * custom one, with a warning.
 */
export const MESSAGE_SWATCHES = [
  '#ffffff', '#d8dde4', '#9aa4b1', '#4a5463', '#20242c', '#000000',
  '#fff3c4', '#ffe7a0', '#ffd166', '#ffb85a', '#e8b04a', '#b8862c',
  '#ffb0d0', '#e0a0ff', '#b48cff', '#7f6cff',
  '#7fe0ff', '#7fc4e8', '#4fa6ee', '#2f6fc8', '#40c0c0',
] as const;

/** Each path point's depth as the game takes it: its own, else the point before's, else the spawn's. */
export function pathDepths(path: PathPt[], d0: number): number[] {
  let d = d0;
  return path.map((pt) => (d = pt.depth ?? d));
}
/** Writes every point's depth out, as the game takes it, so a change to one cannot move the points after it. */
export function pinDepths(path: PathPt[], d0: number) {
  pathDepths(path, d0).forEach((d, i) => (path[i]!.depth = d));
}
/** Where an actor shows first: its path's first point when that starts at once, else where it spawns. */
export function startOf(e: Record<string, unknown>): { at: [number, number]; depth: number } {
  const d0 = (e.depth as number | undefined) ?? 0.5, path = Array.isArray(e.path) ? (e.path as PathPt[]) : [];
  const p = path[0];
  return p && p.t <= 0 ? { at: [p.x, p.y], depth: p.depth ?? d0 } : { at: e.at as [number, number], depth: d0 };
}
