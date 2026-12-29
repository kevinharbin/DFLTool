// The built-in world levels: no camera way and no walking path goes through a prop or a barrel. (The set's
// own rock, walls and scattered dressing are built by the app; the editor's checks cover those.)
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validatePack, type Level, type Pack } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { describe, expect, it } from 'vitest';
import { levelLegs, objectThings, propThings, smoothPath, walkProblems } from '../src/index.ts';

const PACKS = fileURLToPath(new URL('../../../packs', import.meta.url));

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
    const objects = objectThings(pack, level);
    const hits: string[] = [];
    for (const leg of levelLegs(level.scenes)) {
      // The player's body, up to eye height; things standing then, or placed from the start.
      const things = [...propThings(level), ...objects.filter((o) => o.placed || o.scene === leg.from).map((o) => o.thing)].filter((t) => t.y[0] < w.eye);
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
    expect(walkProblems(pack, level).map((p) => p.text)).toEqual([]);
  });
});
