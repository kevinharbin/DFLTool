// Survival levels in the editor: the level's survival settings and each arena's points, as plain JSON.
// The engine makes the waves as you play (packages/engine/src/survival.ts); the editor only sets out
// what it picks from: which scenes are arenas, where enemies come on in each, and who comes.
import { clamp, r3, type LevelJ } from './model.ts';

export interface SPathPt {
  t: number;
  x: number;
  y: number;
  depth?: number;
}
/** A place in an arena where an enemy, crew member or barrel can come on. */
export interface SPoint {
  at: [number, number];
  depth?: number;
  /** How it comes on: walking in from behind cover, say. It appears at the first point. */
  path?: SPathPt[];
  /** A point in the air, for flyers. */
  air?: boolean;
}
export interface ArenaJ {
  scene: string;
  points: SPoint[];
}
export interface EnemyJ {
  actor: string;
  weight?: number;
  cost?: number;
  from_wave?: number;
}
export interface SurvJ {
  arenas: ArenaJ[];
  enemies: EnemyJ[];
  arena_waves?: number;
  friendlies?: string[];
  objects?: string[];
  bosses?: string[];
  boss_every?: number;
  supply?: string;
  supply_every?: number;
  strength?: number;
  growth?: number;
  waves?: number;
  [k: string]: unknown;
}

export const survivalOf = (l: LevelJ) => l.survival as SurvJ | undefined;
export const arenaOf = (l: LevelJ, scene: string) => survivalOf(l)?.arenas.find((a) => a.scene === scene);

/**
 * Makes the level a survival level: this scene its first arena, with two points to start from, and the
 * first enemy offered. Its scenes' events are then not used: the waves take their place.
 */
export function startSurvival(l: LevelJ, scene: string, enemy: string | undefined) {
  l.survival = {
    arenas: [{ scene, points: [{ at: [0.35, 0.62], depth: 0.5 }, { at: [0.65, 0.62], depth: 0.5 }] }],
    enemies: enemy ? [{ actor: enemy, weight: 1, cost: 1 }] : [],
    arena_waves: 3,
    strength: 3,
    growth: 1.3,
  } satisfies SurvJ;
}

/** Makes a scene an arena (with two points to start from) or not. */
export function setArena(l: LevelJ, scene: string, on: boolean) {
  const sv = survivalOf(l);
  if (!sv) return;
  const i = sv.arenas.findIndex((a) => a.scene === scene);
  if (on && i < 0) sv.arenas.push({ scene, points: [{ at: [0.35, 0.62], depth: 0.5 }, { at: [0.65, 0.62], depth: 0.5 }] });
  if (!on && i >= 0) sv.arenas.splice(i, 1);
}

/** A scene renamed: its arena follows it. A scene deleted (to undefined): its arena goes. */
export function renameArena(l: LevelJ, from: string, to: string | undefined) {
  const sv = survivalOf(l);
  if (!sv) return;
  const i = sv.arenas.findIndex((a) => a.scene === from);
  if (i < 0) return;
  if (to === undefined) sv.arenas.splice(i, 1);
  else sv.arenas[i]!.scene = to;
}

const lim = (v: number) => r3(clamp(v, -0.5, 1.5));

/**
 * Moves a point and its walk-in together, by a share of the picture. A walk-in that starts off the side of
 * the picture stays starting there, only moving up or down with the point.
 */
export function movePoint(p: SPoint, from: SPoint, dx: number, dy: number) {
  const off = (x: number) => x < 0 || x > 1;
  if (!from.path) return void (p.at = [lim(from.at[0] + dx), lim(from.at[1] + dy)]);
  p.path = from.path.map((k, i) => ({ ...k, x: i === 0 && off(k.x) ? k.x : lim(k.x + dx), y: lim(k.y + dy) }));
  p.at = [p.path[0]!.x, p.path[0]!.y];
}
/** Moves where a point's walk-in starts (where it appears), leaving where it walks to. */
export function moveFrom(p: SPoint, from: SPoint, dx: number, dy: number) {
  const k = p.path?.[0], o = from.path?.[0];
  if (!k || !o || p.path!.length < 2) return;
  k.x = lim(o.x + dx);
  k.y = lim(o.y + dy);
  p.at = [k.x, k.y];
}
/** Nearer or farther, with its walk-in. */
export function pushDepth(p: SPoint, d: number) {
  const was = p.depth ?? 0.5;
  p.depth = r3(clamp(was + d, 0, 1));
  for (const k of p.path ?? []) k.depth = r3(clamp((k.depth ?? was) + d, 0, 1));
}

/** Where the point ends up: the end of its walk-in, or the point itself. */
export function pointEnd(p: SPoint): { x: number; y: number; depth: number } {
  const k = p.path?.[p.path.length - 1];
  const d = p.depth ?? 0.5;
  return k && p.path!.length > 1 ? { x: k.x, y: k.y, depth: k.depth ?? d } : { x: p.at[0], y: p.at[1], depth: d };
}

/**
 * Gives a point a walk-in: it now comes on from just off the nearer side of the picture and walks to
 * where the point was, about 1.6 m/s for a share of the picture (a rough guess the inspector can change).
 */
export function addWalkIn(p: SPoint) {
  const [x, y] = p.at, d = p.depth ?? 0.5;
  const from = x < 0.5 ? -0.04 : 1.04;
  const secs = r3(Math.max(0.6, Math.abs(x - from) * 3));
  p.path = [{ t: 0, x: from, y, depth: d }, { t: secs, x, y, depth: d }];
  p.at = [from, y];
}
/** Takes a point's walk-in away: it then appears where the walk-in ended. */
export function dropWalkIn(p: SPoint) {
  const e = pointEnd(p);
  p.at = [e.x, e.y];
  p.depth = e.depth;
  delete p.path;
}
