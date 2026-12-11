// The editor's scene check: enemies and pickups a player cannot shoot.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack, type Level, type Pack } from '@dfl/schema';
import { stationCam, sceneOfWorld } from '@dfl/engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWorld, type WorldPlan } from '../src/world/build.ts';
import { checkScene } from '../src/editor/scene-check.ts';

beforeAll(() => {
  const ctx: unknown = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
});

function load(id: string): Pack {
  const dir = fileURLToPath(new URL(`../../../packs/${id}`, import.meta.url));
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
const planOf = (l: Level) => buildWorld(l).userData.plan as WorldPlan;

describe('scene check', () => {
  for (const [pack, ids] of [['hangar-demo', ['canyon-run', 'hangar-turns', 'city-blocks']], ['basic-training', ['training']], ['relay-station', ['relay-station', 'outflow']]] as const)
    for (const id of ids)
      it(`${pack} ${id}: no errors in any scene`, () => {
        const p = load(pack), level = p.levels.get(id)!, plan = planOf(level);
        const errors = level.scenes.flatMap((s, i) => checkScene(p, level, i, plan).filter((m) => m.severity === 'error').map((m) => `${s.id}: ${m.text}`));
        expect(errors).toEqual([]);
      });

  // The first wreck of Canyon Run, and a grunt put where it can be found.
  const p = load('hangar-demo');
  const base = p.levels.get('canyon-run')!;
  /** Canyon Run's first scene with a wreck put broadside 12 m ahead of its station. */
  const withWreck = (): Level => {
    const level = structuredClone(base);
    const st = level.scenes[0]!.station!.at;
    level.world!.props.push({ type: 'wreck', at: [st[0], st[1] + 12], heading: 90, scale: 1 } as never);
    return level;
  };
  const gruntAt = (level: Level, wx: number, wz: number) => {
    const s = level.scenes[0]!, cam = stationCam(s.station!, level.world!);
    const g = sceneOfWorld(cam, [wx, 0, wz])!;
    s.events.push({ t: 0.1, type: 'spawn', actor: 'grunt', at: [g.x, g.y], depth: g.depth } as never);
    return checkScene(p, level, 0, planOf(level)).filter((m) => m.event === s.events.length - 1).map((m) => m.text);
  };

  it('finds an enemy standing inside a prop', () => {
    const level = withWreck(), st = level.scenes[0]!.station!.at;
    expect(gruntAt(level, st[0], st[1] + 12)).toContainEqual(expect.stringContaining('appears inside a wreck'));
  });

  it('finds an enemy hidden behind a prop the whole time', () => {
    const level = withWreck(), st = level.scenes[0]!.station!.at;
    expect(gruntAt(level, st[0], st[1] + 16)).toContainEqual(expect.stringContaining('can never be shot'));
  });

  it('a grunt in the open has no problems', () => {
    const level = structuredClone(base), st = level.scenes[0]!.station!.at;
    expect(gruntAt(level, st[0] - 1, st[1] + 11)).toEqual([]);
  });

  // Walks in from the side to behind a container put broadside 12 m ahead, and stops there.
  const walker = (loop?: 'cycle' | 'bounce') => {
    const level = structuredClone(base), s = level.scenes[0]!, st = s.station!.at, cam = stationCam(s.station!, level.world!);
    level.world!.props.push({ type: 'container', at: [st[0], st[1] + 12], heading: 90, scale: 1 } as never);
    const a = sceneOfWorld(cam, [st[0] + 4.5, 0, st[1] + 16])!, b = sceneOfWorld(cam, [st[0], 0, st[1] + 16])!;
    const path = [{ t: 0, x: a.x, y: a.y, depth: a.depth }, { t: 2, x: b.x, y: b.y, depth: b.depth, dwell: 2 }];
    s.events.push({ t: 0.1, type: 'spawn', actor: 'grunt', at: [a.x, a.y], depth: a.depth, path, ...(loop ? { loop } : {}) } as never);
    return checkScene(p, level, 0, planOf(level)).filter((m) => m.event === s.events.length - 1).map((m) => m.text);
  };

  it('an enemy that stops for good behind a prop is hidden where it stands', () => {
    expect(walker()).toContainEqual(expect.stringContaining('hidden behind props where it stands'));
  });

  it('an enemy on a cycling or bouncing path comes back out: hidden where it stops is fine', () => {
    expect(walker('cycle')).toEqual([]);
    expect(walker('bounce')).toEqual([]);
  });
});
