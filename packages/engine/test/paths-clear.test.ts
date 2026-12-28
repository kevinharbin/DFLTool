// The built-in world levels: no camera way and no walking path goes through a prop or a barrel. (The set's
// own rock, walls and scattered dressing are built by the app; the editor's checks cover those.)
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validatePack, type Level, type Pack } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { describe, expect, it } from 'vitest';
import { expandPath, levelLegs, pathAt, PROP_COVER, scenePoint, smoothPath, stationCam } from '../src/index.ts';

type P2 = [number, number];
const PACKS = fileURLToPath(new URL('../../../packs', import.meta.url));

/** Distance from a ground point to a box seen from above (negative inside), in the box's own frame. */
function boxDist(lx: number, lz: number, cx: number, cz: number, w: number, l: number): number {
  const dx = Math.abs(lx - cx) - w / 2, dz = Math.abs(lz - cz) - l / 2;
  return dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz);
}

interface Thing {
  name: string;
  /** Meters from its edge, seen from above; negative inside. */
  dist: (x: number, z: number) => number;
  /** Its height range, in meters. */
  y: [number, number];
}

function propsOf(level: Level): Thing[] {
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
function objectsOf(pack: Pack, level: Level): { scene: number; placed: boolean; self: string; thing: Thing }[] {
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

const worldLevels: [string, string, Pack, Level][] = [];
for (const dir of readdirSync(PACKS).filter((d) => d !== 'core' && existsSync(`${PACKS}/${d}/manifest.json`))) {
  const pack = validatePack(readPackDir(`${PACKS}/${dir}`)).pack;
  if (!pack) continue;
  for (const [id, level] of pack.levels) if (level.world) worldLevels.push([dir, id, pack, level]);
}

describe('built-in world levels keep their ways clear', () => {
  it('finds the world levels', () => {
    expect(worldLevels.length).toBeGreaterThanOrEqual(8);
  });

  it.each(worldLevels.map(([d, id, p, l]) => [`${d}/${id}`, p, l] as const))('%s: the camera travels through no prop or barrel', (_, pack, level) => {
    const w = level.world!;
    const objects = objectsOf(pack, level);
    const hits: string[] = [];
    for (const leg of levelLegs(level.scenes)) {
      // The player's body, up to eye height; things standing then, or placed from the start.
      const things = [...propsOf(level), ...objects.filter((o) => o.placed || o.scene === leg.from).map((o) => o.thing)].filter((t) => t.y[0] < w.eye);
      const sp = smoothPath(leg.pts);
      for (let i = 1; i < sp.length; i++) {
        const a = sp[i - 1]!, b = sp[i]!, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
        for (let k = 0; k <= n; k++) {
          const x = a[0] + ((b[0] - a[0]) * k) / n, z = a[1] + ((b[1] - a[1]) * k) / n;
          for (const t of things) if (t.dist(x, z) < 0) hits.push(`${level.scenes[leg.from]!.id} -> ${level.scenes[leg.to]!.id} through ${t.name}`);
        }
      }
    }
    expect([...new Set(hits)]).toEqual([]);
  });

  it.each(worldLevels.map(([d, id, p, l]) => [`${d}/${id}`, p, l] as const))('%s: nothing on foot walks through a prop or barrel', (_, pack, level) => {
    const w = level.world!;
    const objects = objectsOf(pack, level);
    const hits: string[] = [];
    const walk = (where: string, si: number, path: Parameters<typeof expandPath>[0], loop: 'cycle' | 'bounce' | undefined, at: P2, depth: number, self?: string) => {
      const sc = level.scenes[si];
      if (!sc?.station) return;
      const fr = stationCam(sc.station, w);
      // Knee height: what a walker would bump into.
      const things = [...propsOf(level), ...objects.filter((o) => (o.placed || o.scene === si) && o.self !== self).map((o) => o.thing)].filter((t) => t.y[0] < 0.8 && t.y[1] > 0.2);
      const p = expandPath(path, loop, depth);
      for (let t = p.start; t <= p.end + 1e-6; t += 0.05) {
        const s = pathAt(p, t, at[0], at[1], depth);
        const g = scenePoint(fr, s.x, s.y, s.depth);
        if (g[1] > 0.3) continue;
        for (const th of things) if (th.dist(g[0], g[2]) < 0) hits.push(`${where} through ${th.name}`);
      }
    };
    level.scenes.forEach((sc, si) =>
      sc.events.forEach((e, ei) => {
        if (e.type === 'spawn' && e.path?.length) {
          const a = pack.actors.get(e.actor);
          if (a?.movement?.type === 'fly' || a?.kind === 'projectile') return;
          walk(`${sc.id} #${ei} ${e.actor}`, si, e.path, e.loop, e.at, e.depth, `${si}/${ei}`);
        }
        if (e.type === 'move') {
          const sp = sc.events.find((o) => o.type === 'spawn' && o.tag === e.target);
          const a = sp?.type === 'spawn' ? pack.actors.get(sp.actor) : undefined;
          if (a?.movement?.type === 'fly') return;
          walk(`${sc.id} #${ei} move ${e.target}`, si, e.path, e.loop, sp?.type === 'spawn' ? sp.at : [e.path[0]!.x, e.path[0]!.y], sp?.type === 'spawn' ? sp.depth : 0.5);
        }
      }),
    );
    for (const ar of level.survival?.arenas ?? []) {
      const si = level.scenes.findIndex((s) => s.id === ar.scene);
      ar.points.forEach((pt, pi) => pt.path?.length && !pt.air && walk(`arena ${ar.scene} point ${pi}`, si, pt.path, undefined, pt.at, pt.depth));
    }
    expect([...new Set(hits)]).toEqual([]);
  });
});
