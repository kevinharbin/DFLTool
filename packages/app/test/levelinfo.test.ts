// The level picker's info panel: facts from the level JSON and the player's best run.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { clock, levelCount, levelFacts, levelRecord, packLine } from '../src/play/levelinfo.ts';
import type { Run } from '../src/play/stats.ts';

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
  const r = validatePack(files);
  if (!r.pack) throw new Error(`pack ${id} does not load`);
  return r.pack;
}

let at = 1000;
const run = (o: Partial<Run> = {}): Run => ({
  at: at++, pack: 'p', packName: 'Pack', level: 'l1', levelName: 'One', difficulty: 'normal',
  total: 1000, rank: 'B', shots: 10, hits: 8, kills: 6, reaction: 0.8, damageTaken: false, restarts: 0, mark: 1000, ...o,
});

describe('level info', () => {
  it('lists scenes, targets, magazine and reload from the level and pack rules', () => {
    const pack = load('relay-station');
    const [level] = [...pack.levels.values()];
    const f = levelFacts(pack, level!);
    expect(f[0]).toBe(`${level!.scenes.length} scenes`);
    expect(f[1]).toMatch(/^\d+ targets?$/);
    expect(f).toContain('8-round magazine');
    expect(f).toContain('0.7 s reload');
  });

  it("uses the level's own magazine and reload time over the pack's", () => {
    const pack = load('relay-station');
    const level = { ...[...pack.levels.values()][0]!, rules: { player: { magazine: 5, reload_time: 1.2 } }, par_time: 150, quota: 12 };
    const f = levelFacts(pack, level);
    expect(f).toEqual(expect.arrayContaining(['5-round magazine', '1.2 s reload', 'par 2:30', 'kill 12 to pass']));
  });

  it('finds the best run of the level at that difficulty, with plays and the latest', () => {
    const runs = [run({ mark: 500 }), run({ mark: 900 }), run({ mark: 700 }), run({ difficulty: 'hard', mark: 5000 }), run({ level: 'l2', mark: 9000 })];
    const r = levelRecord(runs, 'p', 'l1', 'normal')!;
    expect(r.best.mark).toBe(900);
    expect(r.plays).toBe(3);
    expect(r.last.mark).toBe(700);
    expect(levelRecord(runs, 'p', 'l1', 'easy')).toBeNull();
  });

  it('writes times as minutes and seconds', () => {
    expect(clock(150)).toBe('2:30');
    expect(clock(59)).toBe('0:59');
  });

  it("gives a pack card one line: its levels and the best of the pack's runs", () => {
    const mark = (r: Run) => `${r.total} (${r.rank})`;
    expect(levelCount(['manifest.json', 'levels/a.json', 'levels/b.json', 'levels/x/c.json'])).toBe(2);
    expect(packLine(2, [], 'p', mark)).toBe('2 levels · Not played yet');
    expect(packLine(1, [run({ total: 900, rank: 'B' }), run({ level: 'l2', total: 1200, rank: 'A' }), run({ pack: 'q', total: 9000 })], 'p', mark)).toBe('1 level · Best 1200 (A)');
    expect(packLine(null, [], null, mark)).toBe('');
  });
});
