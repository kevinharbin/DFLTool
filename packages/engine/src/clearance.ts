/**
 * World levels: what stands in the way (spec 6.x, README "3D world levels"). Props and barrels as seen
 * from above, the walkers whose paths go through them, and the ground enemies that start fully behind
 * them. The set's own rock, walls and scattered dressing are built by the app; the editor's scene check
 * covers those. Used by the tests of the built-in levels and by the layout tool.
 */
import type { Level, Pack } from '@dfl/schema';
import { expandPath, pathAt } from './path.ts';
import { PROP_COVER, propCoverAt, scenePoint, spriteBox3, stationCam } from './world.ts';

type P2 = [number, number];

/** Distance from a ground point to a box seen from above (negative inside), in the box's own frame. */
function boxDist(lx: number, lz: number, cx: number, cz: number, w: number, l: number): number {
  const dx = Math.abs(lx - cx) - w / 2, dz = Math.abs(lz - cz) - l / 2;
  return dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz);
}

export interface Thing {
  name: string;
  /** Meters from its edge, seen from above; negative inside. */
  dist: (x: number, z: number) => number;
  /** Its height range, in meters. */
  y: [number, number];
}

/** A world level's props, as the blocks they are made of. */
export function propThings(level: Level): Thing[] {
  return level.world!.props.flatMap((p, i) => {
    const h = (p.heading * Math.PI) / 180, c = Math.cos(h), s = Math.sin(h), k = p.scale;
    return (PROP_COVER[p.type] ?? []).map(([cx, cy, cz, w, hh, l]) => ({
      name: `prop ${i} (${p.type} at ${p.at})`,
      // Into the prop's frame, as propBlocks does.
      dist: (x: number, z: number) => {
        const dx = x - p.at[0], dz = z - p.at[1];
        return boxDist((dx * c - dz * s) / k, (-dx * s - dz * c) / k, cx, cz, w, l) * k;
      },
      y: [(cy - hh / 2) * k, (cy + hh / 2) * k] as [number, number],
    }));
  });
}

/** The barrels and other objects of each scene, where they stand; placed ones stand from the start. */
export function objectThings(pack: Pack, level: Level): { scene: number; placed: boolean; self: string; thing: Thing }[] {
  const w = level.world!;
  return level.scenes.flatMap((sc, si) =>
    !sc.station
      ? []
      : sc.events.flatMap((e, ei) => {
          if (e.type !== 'spawn' || pack.actors.get(e.actor)?.kind !== 'object') return [];
          const g = scenePoint(stationCam(sc.station!, w), e.at[0], e.at[1], e.depth);
          return [{ scene: si, placed: !!e.placed, self: `${si}/${ei}`, thing: { name: `${e.actor} in ${sc.id}`, dist: (x: number, z: number) => Math.hypot(x - g[0], z - g[2]) - 0.42, y: [0, 1.2] as [number, number] } }];
        }),
  );
}

export interface WayProblem {
  scene: number;
  /** The event, by index in its scene (none for a survival arena's point). */
  event: number | null;
  text: string;
}

/** Walkers (spawns and moves on foot, and survival arenas' walk-ins) whose path goes through a prop or a barrel. */
export function walkProblems(pack: Pack, level: Level, only?: number): WayProblem[] {
  if (!level.world) return [];
  const w = level.world;
  const objects = objectThings(pack, level);
  const props = propThings(level);
  const out: WayProblem[] = [];
  const seen = new Set<string>();
  const walk = (where: string, si: number, ei: number | null, path: Parameters<typeof expandPath>[0], loop: 'cycle' | 'bounce' | undefined, at: P2, depth: number, self?: string) => {
    const sc = level.scenes[si];
    if (!sc?.station) return;
    const fr = stationCam(sc.station, w);
    // Knee height: what a walker would bump into.
    const things = [...props, ...objects.filter((o) => (o.placed || o.scene === si) && o.self !== self).map((o) => o.thing)].filter((t) => t.y[0] < 0.8 && t.y[1] > 0.2);
    const p = expandPath(path, loop, depth);
    for (let t = p.start; t <= p.end + 1e-6; t += 0.05) {
      const s = pathAt(p, t, at[0], at[1], depth);
      const g = scenePoint(fr, s.x, s.y, s.depth);
      if (g[1] > 0.3) continue;
      for (const th of things) {
        const text = `${where} through ${th.name}`;
        if (th.dist(g[0], g[2]) < 0 && !seen.has(text)) {
          seen.add(text);
          out.push({ scene: si, event: ei, text });
        }
      }
    }
  };
  level.scenes.forEach((sc, si) => {
    if (only !== undefined && si !== only) return;
    sc.events.forEach((e, ei) => {
      if (e.type === 'spawn' && e.path?.length) {
        const a = pack.actors.get(e.actor);
        if (a?.movement?.type === 'fly' || a?.kind === 'projectile') return;
        walk(`${sc.id} #${ei} ${e.actor}`, si, ei, e.path, e.loop, e.at, e.depth, `${si}/${ei}`);
      }
      if (e.type === 'move') {
        const sp = sc.events.find((o) => o.type === 'spawn' && o.tag === e.target);
        const a = sp?.type === 'spawn' ? pack.actors.get(sp.actor) : undefined;
        if (a?.movement?.type === 'fly') return;
        walk(`${sc.id} #${ei} move ${e.target}`, si, ei, e.path, e.loop, sp?.type === 'spawn' ? sp.at : [e.path[0]!.x, e.path[0]!.y], sp?.type === 'spawn' ? sp.depth : 0.5);
      }
    });
  });
  for (const ar of level.survival?.arenas ?? []) {
    const si = level.scenes.findIndex((s) => s.id === ar.scene);
    if (only !== undefined && si !== only) continue;
    ar.points.forEach((pt, pi) => pt.path?.length && !pt.air && walk(`arena ${ar.scene} point ${pi}`, si, null, pt.path, undefined, pt.at, pt.depth));
  }
  return out;
}

/**
 * Ground enemies whose body (the middle of the box, from the chest up) is behind props, seen from the
 * scene's station, where they first stand or at a stop on their path: no shot could reach them there.
 */
export function hiddenStarts(pack: Pack, level: Level, only?: number): WayProblem[] {
  if (!level.world) return [];
  const w = level.world;
  const out: WayProblem[] = [];
  level.scenes.forEach((s, si) => {
    if ((only !== undefined && si !== only) || !s.station) return;
    const cam = stationCam(s.station, w);
    s.events.forEach((e, ei) => {
      if (e.type !== 'spawn') return;
      const def = pack.actors.get(e.actor);
      if (!def || def.kind !== 'enemy' || def.movement?.type === 'fly') return;
      const sheet = pack.sheets.get(def.sprite.sheet)!;
      // Where it starts, and each place on its path where it stops.
      const spots: [number, number, number][] = [[e.at[0], e.at[1], e.depth]];
      for (const p of e.path ?? []) if (p.dwell) spots.push([p.x, p.y, p.depth ?? e.depth]);
      for (const [x, y, depth] of spots) {
        const b = spriteBox3(cam, cam, sheet, x, y, depth, def.sprite.height, def.sprite.anchor);
        let open = false;
        for (const fy of [0.15, 0.3, 0.45, 0.6]) for (const fx of [0.35, 0.5, 0.65]) if (propCoverAt(cam, w.props, b.left + b.w * fx, b.top + b.h * fy) > b.dist) open = true;
        if (!open) out.push({ scene: si, event: ei, text: `${s.id} t=${e.t} ${e.actor} at ${x.toFixed(2)},${depth.toFixed(2)}` });
      }
    });
  });
  return out;
}
