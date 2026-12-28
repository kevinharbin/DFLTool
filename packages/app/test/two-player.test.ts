// Two players on one screen: player 2's gun profile, and two-player runs kept apart from one-player bests.
import { describe, expect, it } from 'vitest';
import { playerGun } from '../src/laser/guns.ts';
import { byLevel, solo, versusBest, type Run } from '../src/play/stats.ts';

let at = 1000;
const run = (o: Partial<Run> = {}): Run => ({
  at: at++, pack: 'p', packName: 'Pack', level: 'l1', levelName: 'One', difficulty: 'normal',
  total: 1000, rank: 'B', shots: 10, hits: 8, kills: 6, reaction: 0.8, damageTaken: false, restarts: 0, mark: 1000, ...o,
});

describe('player 2 gun', () => {
  it('player 1 has the current gun; player 2 another, made the first time it is needed', () => {
    const s = { guns: [{ id: 'a', name: 'Glock', zero: null }], current: 'a' } as Parameters<typeof playerGun>[0];
    expect(playerGun(s, 0).id).toBe('a');
    const two = playerGun(s, 1);
    expect(two.id).not.toBe('a');
    expect(two.name).toBe("Player 2's gun");
    expect(s.guns).toHaveLength(2);
    // The same one next time, not another new one.
    expect(playerGun(s, 1).id).toBe(two.id);
    expect(s.guns).toHaveLength(2);
  });

  it("player 2 never shares player 1's gun: picking it for player 1 moves player 2 to another", () => {
    const s = { guns: [{ id: 'a', name: 'A', zero: null }, { id: 'b', name: 'B', zero: null }], current: 'a', second: 'b' } as Parameters<typeof playerGun>[0];
    expect(playerGun(s, 1).id).toBe('b');
    s.current = 'b';
    expect(playerGun(s, 1).id).toBe('a');
  });
});

describe('two-player runs in the stats', () => {
  it('are kept per seat, apart from one-player bests', () => {
    const one = run({ mark: 5000, total: 5000 });
    const p1 = run({ mark: 9000, total: 9000, players: 2, player: 0 });
    const p2 = run({ mark: 3000, total: 3000, players: 2, player: 1 });
    const again = run({ mark: 6000, total: 6000 });
    const runs = [one, p1, p2, again];
    // A one-player run is set against one-player runs only.
    expect(versusBest(runs, again)).toEqual({ before: one, newBest: true });
    // A two-player run against the same seat only: player 2's first run has nothing before it.
    expect(versusBest(runs, p2).before).toBeNull();
    expect(solo(runs)).toEqual([one, again]);
    // The stats page has a line per seat, the most recently played first.
    expect(byLevel(runs).map((l) => [l.plays, l.best.mark])).toEqual([[2, 6000], [1, 3000], [1, 9000]]);
  });
});
