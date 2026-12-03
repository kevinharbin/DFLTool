/**
 * Paths for actors: timed points, with stops (dwell, optionally crouched) and looping. A dwell holds
 * the actor at its point for that many seconds and moves every later point that much later. A loop
 * plays the path again from its first point: cycle walks back to the first point (taking as long as
 * an average leg of the path) and goes round again; bounce goes back along the path and forth again.
 */
import { along } from './view.ts';

export interface PathPoint {
  t: number;
  x: number;
  y: number;
  depth?: number | undefined;
  easing?: string | undefined;
  dwell?: number | undefined;
  crouch?: boolean | undefined;
}
export type Loop = 'cycle' | 'bounce';

interface Key {
  t: number;
  x: number;
  y: number;
  depth?: number | undefined;
  easing?: string | undefined;
  /** The stretch that ends at this key is a stop. */
  stop?: { crouch: boolean };
}

export interface Expanded {
  keys: Key[];
  start: number;
  end: number;
  loop: Loop | undefined;
}

export interface PathState {
  x: number;
  y: number;
  depth: number;
  /** In a dwell. */
  dwelling: boolean;
  crouch: boolean;
}

/** Turns dwells into pairs of keys and adds the return leg of a cycle. */
export function expandPath(path: PathPoint[], loop?: Loop, depth = 0.5): Expanded {
  const keys: Key[] = [];
  let offset = 0;
  for (const k of path) {
    keys.push({ t: k.t + offset, x: k.x, y: k.y, depth: k.depth, easing: k.easing });
    if (k.dwell && k.dwell > 0) {
      offset += k.dwell;
      keys.push({ t: k.t + offset, x: k.x, y: k.y, depth: k.depth, stop: { crouch: !!k.crouch } });
    }
  }
  const first = keys[0]!, last = keys[keys.length - 1]!;
  if (loop === 'cycle' && keys.length > 1) {
    const d0 = first.depth ?? depth;
    let lastDepth = depth;
    for (const k of keys) lastDepth = k.depth ?? lastDepth;
    if (first.x !== last.x || first.y !== last.y || d0 !== lastDepth) {
      const leg = path.length > 1 ? (path[path.length - 1]!.t - path[0]!.t) / (path.length - 1) : 1;
      keys.push({ t: last.t + Math.max(0.1, leg), x: first.x, y: first.y, depth: d0 });
    }
  }
  return { keys, start: first.t, end: keys[keys.length - 1]!.t, loop: keys.length > 1 ? loop : undefined };
}

/** Where on the path at time t (seconds from when the path began), and whether it is stopped there. */
export function pathAt(p: Expanded, t: number, x: number, y: number, depth: number): PathState {
  const span = p.end - p.start;
  if (p.loop && span > 0 && t > p.end) {
    if (p.loop === 'cycle') t = p.start + ((t - p.start) % span);
    else {
      const ph = (t - p.start) % (2 * span);
      t = p.start + (ph <= span ? ph : 2 * span - ph);
    }
  }
  let dwelling = false, crouch = false;
  for (let i = 1; i < p.keys.length; i++) {
    const k = p.keys[i]!;
    if (t <= k.t) {
      if (k.stop && t >= p.keys[i - 1]!.t) [dwelling, crouch] = [true, k.stop.crouch];
      break;
    }
  }
  return {
    x: along(p.keys, t, (k) => k.x, x),
    y: along(p.keys, t, (k) => k.y, y),
    depth: along(p.keys, t, (k) => k.depth, depth),
    dwelling,
    crouch,
  };
}

/** Whether a path has any stop, which makes its actor attack only while stopped. */
export const hasDwell = (path: PathPoint[] | undefined) => !!path?.some((k) => k.dwell && k.dwell > 0);
