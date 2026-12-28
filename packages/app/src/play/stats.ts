/**
 * Stats kept on the device: a record of each level finished, and what is shown from them (totals, a
 * line per level with its best, the latest runs, and whether a run is a new best). Records go in
 * localStorage, newest last, capped so the store stays small. Play-tests from the editor are not kept.
 */

/** One finished level. */
export interface Run {
  /** When it was finished (ms since 1970). */
  at: number;
  pack: string;
  packName: string;
  level: string;
  levelName: string;
  difficulty: string;
  /** Final score with bonuses (0 on a match stage, which is ranked by its mark instead). */
  total: number;
  /** Rank letter, or the stage's mark as text (hit factor, final time). */
  rank: string;
  shots: number;
  hits: number;
  kills: number;
  /** Mean seconds from an enemy appearing to its kill, when there were any. */
  reaction: number | null;
  damageTaken: boolean;
  restarts: number;
  /** What ranks runs of this level: the total, or a match stage's hit factor or final time. */
  mark: number;
  /** True where a lower mark is better (a final time). */
  lowerWins?: boolean;
  /** Set on a two-player run: each player's run is kept, with whose it is (0 for player 1). */
  players?: 2;
  player?: number;
}

/** Whose seat a run was played from: '' for one player, else the two-player seat. Bests are kept per seat. */
export const seat = (r: Run) => (r.players === 2 ? `2p${r.player ?? 0}` : '');
/** One-player runs only: what the level picker's bests and the pack cards show. */
export const solo = (runs: Run[]) => runs.filter((r) => !r.players);

/** The parts of localStorage used here. */
export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const STATS_KEY = 'dfl-stats';
/** Runs kept: the oldest go first. */
export const MAX_RUNS = 1000;

export function loadRuns(store: Store): Run[] {
  try {
    const v = JSON.parse(store.getItem(STATS_KEY) ?? '[]');
    return Array.isArray(v) ? (v as Run[]) : [];
  } catch {
    return [];
  }
}

/** Adds a run; returns all runs, its own last. Where storage fails (full, private window) it is kept for this visit only. */
export function addRun(store: Store, run: Run): Run[] {
  const runs = [...loadRuns(store), run].slice(-MAX_RUNS);
  try {
    store.setItem(STATS_KEY, JSON.stringify(runs));
  } catch {
    /* not kept */
  }
  return runs;
}

export function clearRuns(store: Store) {
  try {
    store.removeItem(STATS_KEY);
  } catch {
    /* nothing to clear */
  }
}

/** Runs of the same level, pack and difficulty. */
const sameLevel = (a: Run, b: Run) => a.pack === b.pack && a.level === b.level && a.difficulty === b.difficulty && seat(a) === seat(b);
const better = (a: Run, b: Run) => (a.lowerWins ? a.mark < b.mark : a.mark > b.mark);

/** The best run of a group, the earlier one winning a tie. */
export function bestOf(runs: Run[]): Run | null {
  let best: Run | null = null;
  for (const r of runs) if (!best || better(r, best)) best = r;
  return best;
}

/** The best run of this run's level before it, and whether this run beats it (the first run of a level is not a new best). */
export function versusBest(runs: Run[], run: Run) {
  const before = bestOf(runs.filter((r) => r !== run && r.at <= run.at && sameLevel(r, run)));
  return { before, newBest: !!before && better(run, before) };
}

export interface Totals {
  plays: number;
  shots: number;
  hits: number;
  /** hits / shots, or null with no shots. */
  accuracy: number | null;
  kills: number;
  /** Mean time to kill over the runs that have one, weighted by their kills. */
  reaction: number | null;
  flawless: number;
}

export function totals(runs: Run[]): Totals {
  const shots = runs.reduce((n, r) => n + r.shots, 0);
  const hits = runs.reduce((n, r) => n + r.hits, 0);
  const timed = runs.filter((r) => r.reaction !== null && r.kills > 0);
  const k = timed.reduce((n, r) => n + r.kills, 0);
  return {
    plays: runs.length,
    shots,
    hits,
    accuracy: shots ? hits / shots : null,
    kills: runs.reduce((n, r) => n + r.kills, 0),
    reaction: k ? timed.reduce((n, r) => n + r.reaction! * r.kills, 0) / k : null,
    flawless: runs.filter((r) => !r.damageTaken).length,
  };
}

export interface LevelLine {
  pack: string;
  packName: string;
  level: string;
  levelName: string;
  difficulty: string;
  plays: number;
  best: Run;
  last: Run;
  /** Accuracy over all its runs, and over its latest (up to) five. */
  accuracy: number | null;
  recentAccuracy: number | null;
}

const acc = (rs: Run[]) => {
  const s = rs.reduce((n, r) => n + r.shots, 0);
  return s ? rs.reduce((n, r) => n + r.hits, 0) / s : null;
};

/** A line per level, pack and difficulty played, the most recently played first. */
export function byLevel(runs: Run[]): LevelLine[] {
  const groups = new Map<string, Run[]>();
  for (const r of runs) {
    const k = JSON.stringify([r.pack, r.level, r.difficulty, seat(r)]);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()]
    .map((rs) => {
      const last = rs[rs.length - 1]!;
      return { pack: last.pack, packName: last.packName, level: last.level, levelName: last.levelName, difficulty: last.difficulty, plays: rs.length, best: bestOf(rs)!, last, accuracy: acc(rs), recentAccuracy: acc(rs.slice(-5)) };
    })
    .sort((a, b) => b.last.at - a.last.at);
}
