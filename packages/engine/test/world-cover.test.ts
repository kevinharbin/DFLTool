// World levels: every enemy on the ground can be shot where it first stands. Some of its body shows past the
// props, seen from the scene's station, so a player is never left with an enemy no shot can reach.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { propCoverAt, spriteBox3, stationCam } from '../src/index.ts';

function demo(): Pack {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const files = new Map<string, Uint8Array>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else files.set(relative(dir, p).split(sep).join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  return validatePack(files).pack!;
}

/** Enemies whose body (the middle of the box, from the chest up) is behind props at every sampled point. */
export function hiddenSpawns(pack: Pack, levelId: string): string[] {
  const level = pack.levels.get(levelId)!;
  const w = level.world!;
  const out: string[] = [];
  for (const s of level.scenes) {
    const cam = stationCam(s.station!, w);
    for (const e of s.events) {
      if (e.type !== 'spawn') continue;
      const def = pack.actors.get(e.actor)!;
      if (def.kind !== 'enemy' || def.movement?.type === 'fly') continue;
      const sheet = pack.sheets.get(def.sprite.sheet)!;
      // Where it starts, and each place on its path where it stops.
      const spots: [number, number, number][] = [[e.at[0], e.at[1], e.depth]];
      for (const p of e.path ?? []) if (p.dwell) spots.push([p.x, p.y, p.depth ?? e.depth]);
      for (const [x, y, depth] of spots) {
        const b = spriteBox3(cam, cam, sheet, x, y, depth, def.sprite.height, def.sprite.anchor);
        let open = false;
        for (const fy of [0.15, 0.3, 0.45, 0.6]) for (const fx of [0.35, 0.5, 0.65]) if (propCoverAt(cam, w.props, b.left + b.w * fx, b.top + b.h * fy) > b.dist) open = true;
        if (!open) out.push(`${s.id} t=${e.t} ${e.actor} at ${x.toFixed(2)},${depth.toFixed(2)}`);
      }
    }
  }
  return out;
}

describe('world levels: enemies in the open', () => {
  const pack = demo();
  for (const id of ['canyon-run', 'hangar-turns', 'city-blocks', 'training'])
    it(`${id}: no enemy starts fully behind a prop`, () => {
      expect(hiddenSpawns(pack, id)).toEqual([]);
    });
});
