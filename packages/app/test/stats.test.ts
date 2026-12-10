// Stats kept on the device: storing runs, totals, a line per level, and new bests.
import { describe, expect, it } from 'vitest';
import { addRun, byLevel, clearRuns, loadRuns, MAX_RUNS, totals, versusBest, type Run, type Store } from '../src/play/stats.ts';

const mem = (): Store & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
let clock = 1000;
const run = (o: Partial<Run> = {}): Run => ({
  at: clock++, pack: 'p', packName: 'Pack', level: 'l1', levelName: 'One', difficulty: 'normal',
  total: 1000, rank: 'B', shots: 10, hits: 8, kills: 6, reaction: 0.8, damageTaken: false, restarts: 0, mark: 1000, ...o,
});

describe('stats', () => {
  it('keeps runs in the store, newest last, and clears them', () => {
    const s = mem();
    addRun(s, run({ total: 1 }));
    addRun(s, run({ total: 2 }));
    expect(loadRuns(s).map((r) => r.total)).toEqual([1, 2]);
    clearRuns(s);
    expect(loadRuns(s)).toEqual([]);
  });

  it('reads a broken store as empty, and keeps the run for this visit when storage fails', () => {
    const s = mem();
    s.data.set('dfl-stats', '{nope');
    expect(loadRuns(s)).toEqual([]);
    const full: Store = { ...s, setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(addRun(full, run())).toHaveLength(1);
  });

  it('drops the oldest past the cap', () => {
    const s = mem();
    s.data.set('dfl-stats', JSON.stringify(Array.from({ length: MAX_RUNS }, (_, i) => run({ total: i }))));
    const all = addRun(s, run({ total: -1 }));
    expect(all).toHaveLength(MAX_RUNS);
    expect(all[0]!.total).toBe(1);
    expect(all.at(-1)!.total).toBe(-1);
  });

  it('totals accuracy over all shots and time to kill weighted by kills', () => {
    const t = totals([run({ shots: 10, hits: 5, kills: 1, reaction: 2 }), run({ shots: 30, hits: 27, kills: 3, reaction: 1, damageTaken: true }), run({ shots: 0, hits: 0, kills: 0, reaction: null })]);
    expect(t).toMatchObject({ plays: 3, shots: 40, hits: 32, accuracy: 0.8, kills: 4, flawless: 2 });
    expect(t.reaction).toBeCloseTo(1.25);
    expect(totals([]).accuracy).toBeNull();
  });

  it('a line per level and difficulty, most recent first, with its best and recent accuracy', () => {
    const runs = [run({ mark: 500, shots: 10, hits: 2 }), run({ level: 'l2' }), run({ mark: 900 }), run({ difficulty: 'hard', mark: 50 })];
    const lines = byLevel(runs);
    expect(lines.map((l) => [l.level, l.difficulty, l.plays])).toEqual([['l1', 'hard', 1], ['l1', 'normal', 2], ['l2', 'normal', 1]]);
    expect(lines[1]!.best.mark).toBe(900);
    expect(lines[1]!.accuracy).toBeCloseTo(10 / 20);
  });

  it('a new best beats the earlier best of the same level and difficulty; the first run is not one', () => {
    const a = run({ mark: 800 });
    expect(versusBest([a], a).newBest).toBe(false);
    const b = run({ mark: 700 });
    expect(versusBest([a, b], b)).toMatchObject({ before: a, newBest: false });
    const c = run({ mark: 900 });
    expect(versusBest([a, b, c], c)).toMatchObject({ before: a, newBest: true });
    const other = run({ mark: 9999, difficulty: 'hard' });
    expect(versusBest([a, b, c, other], other).newBest).toBe(false);
  });

  it('a lower mark wins where the stage says so (a final time), and a tie is not a new best', () => {
    const a = run({ mark: 20, lowerWins: true });
    const b = run({ mark: 18, lowerWins: true });
    const c = run({ mark: 18, lowerWins: true });
    expect(versusBest([a, b], b).newBest).toBe(true);
    expect(versusBest([a, b, c], c)).toMatchObject({ before: b, newBest: false });
  });
});
