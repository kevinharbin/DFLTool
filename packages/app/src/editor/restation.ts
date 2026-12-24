// Moving a scene's station in a world level: what the scene places (actors, pickups, switches, choice
// targets, effects, cover, survival points) keeps its place in the world. A scene's positions are laid
// out in front of its station, so moving the station rewrites them to the same world points seen from
// the new one.
import { sceneOfWorld, scenePoint, type Cam3 } from '@dfl/engine';
import { pathDepths, type PathPt } from './model.ts';

type J = Record<string, unknown>;
type Pos = { x: number; y: number; depth: number };

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * The scene position, seen from frame `to`, of a scene position seen from `from`. Where the world point
 * is out of the new station's reach (behind it, or nearer or farther than depth 0 to 1 reaches), null.
 */
export function carryPoint(from: Cam3, to: Cam3, p: Pos): Pos | null {
  const q = sceneOfWorld(to, scenePoint(from, p.x, p.y, p.depth));
  return q ? { x: r3(q.x), y: r4(q.y), depth: r3(q.depth) } : null;
}

/**
 * Rewrites the positions in dst (the scene with its new station) from the same items in src (a copy of
 * it before the station moved), so each stays where it was in the world. Items the new station cannot
 * reach are left as they were in src and counted. Survival points of arenas on this scene go too
 * (arenas: the level's survival arenas, after and before).
 * Returns how many items could not keep their place.
 */
export function carryScene(dst: J, src: J, from: Cam3, to: Cam3, arenas: { dst: J[]; src: J[] } = { dst: [], src: [] }): number {
  let lost = 0;
  /** One item at (at, depth) with an optional path: all or nothing, so a path never splits. */
  const item = (d: J, s: J, depthKey = 'depth') => {
    const at = s.at as [number, number] | undefined, d0 = (s[depthKey] as number | undefined) ?? 0.5;
    const path = Array.isArray(s.path) ? (s.path as PathPt[]) : null;
    const pts: (Pos | null)[] = [];
    if (at) pts.push(carryPoint(from, to, { x: at[0], y: at[1], depth: d0 }));
    if (path) {
      const ds = pathDepths(path, d0);
      path.forEach((pt, i) => pts.push(carryPoint(from, to, { x: pt.x, y: pt.y, depth: ds[i]! })));
    }
    if (pts.some((p) => !p)) {
      // Back where it was in the scene (a drag may have moved it a step ago).
      lost++;
      if (at) d.at = [...at];
      if (s[depthKey] !== undefined) d[depthKey] = s[depthKey];
      if (path) d.path = structuredClone(path);
      return;
    }
    let k = 0;
    if (at) {
      const p = pts[k++]!;
      d.at = [p.x, p.y];
      d[depthKey] = p.depth;
    }
    if (path) {
      const dp = d.path as PathPt[];
      // Written out: a point without its own depth takes the one before's, which may move by another amount.
      path.forEach((_, i) => {
        const p = pts[k++]!;
        dp[i]!.x = p.x;
        dp[i]!.y = p.y;
        dp[i]!.depth = p.depth;
      });
    }
  };
  const evs = (src.events as J[] | undefined) ?? [], out = (dst.events as J[] | undefined) ?? [];
  // A move's path has no depth of its own: it starts from its actor's.
  const tagDepth = new Map(evs.filter((e) => e.type === 'spawn' && e.tag).map((e) => [e.tag as string, (e.depth as number | undefined) ?? 0.5]));
  evs.forEach((e, i) => {
    const d = out[i];
    if (!d) return;
    switch (e.type) {
      case 'spawn':
      case 'pickup':
      case 'effect':
      case 'trigger':
        item(d, e);
        break;
      case 'move':
        item(d, { ...e, depth: tagDepth.get(e.target as string) ?? 0.5 });
        delete d.depth;
        break;
      case 'choice':
        ((e.targets as J[] | undefined) ?? []).forEach((t, k) => item((d.targets as J[])[k]!, t));
        break;
    }
  });
  ((src.barriers as J[] | undefined) ?? []).forEach((b, k) => item((dst.barriers as J[])[k]!, b));
  arenas.src.forEach((a, k) => {
    const da = arenas.dst[k];
    if (da && a.scene === src.id) ((a.points as J[] | undefined) ?? []).forEach((pt, j) => item((da.points as J[])[j]!, pt));
  });
  return lost;
}
