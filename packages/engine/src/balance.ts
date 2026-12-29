/**
 * The two-player balance score (spec 6.9): how evenly a level splits the work between the two halves of a
 * split screen. The level is played without players (nobody shoots, attacks take no health, waits only a
 * player could end are ended after a while), and every actor is followed: each half owns what has its
 * centre in it (spec 6.7.1). A static estimate for equally skilled players.
 */
import { resolveRules, type Level, type Pack } from '@dfl/schema';
import { Game, type Difficulty } from './game.ts';

/** Simulated time step, s. */
const STEP = 1 / 10;
/** A wait that only a player could end (a hold to clear, a choice, a scene waiting to be cleared) is ended after this long, s. */
export const BALANCE_WAIT = 5;
/** The longest a level is followed, s. */
const LIMIT = 30 * 60;
/** Seconds a shot takes, aiming included, for the feasibility check. */
const SHOT_TIME = 0.4;
/** Seconds added to each half's longest wait before comparing them, so that short waits count as even. */
const IDLE_EASE = 3;

export type BalanceMetric = 'threat' | 'points' | 'damage' | 'peak' | 'ammo' | 'idle' | 'spread';

/** Starting weights (spec 6.9, to be tuned in play-tests): they add up to 100. */
export const BALANCE_WEIGHTS: Record<BalanceMetric, number> = { threat: 20, points: 20, damage: 20, peak: 15, ammo: 10, idle: 10, spread: 5 };

export const BALANCE_LABELS: Record<BalanceMetric, string> = {
  threat: 'Threat time',
  points: 'Potential points',
  damage: 'Damage potential',
  peak: 'Peak load',
  ammo: 'Ammo and reloads',
  idle: 'Idle gaps',
  spread: 'Pickups and friendlies',
};

/** What a metric is for each half, and the ratio (smaller over larger, 1 when even). */
export interface MetricResult {
  left: number;
  right: number;
  ratio: number;
}

export interface BalanceHalf {
  /** Rounds needed to clear its enemies (one per point of health). */
  rounds: number;
  reloads: number;
  /** Seconds spent reloading. */
  reloadTime: number;
}

/** A scene that ends on its own (a duration or timer), and how long each half needs to clear its enemies in it. */
export interface BalanceFeasibility {
  scene: number;
  /** Seconds it lasted. */
  length: number;
  /** Seconds each half needs: a shot per round and its reloads. */
  need: [number, number];
  rounds: [number, number];
}

export interface BalanceWarning {
  text: string;
  scene?: number;
}

export interface BalanceSuggestion {
  text: string;
  scene: number;
  /** The event the suggestion is about, by index in its scene. */
  event?: number;
}

export interface DifficultyBalance {
  difficulty: Difficulty;
  /** 0 to 100. */
  score: number;
  metrics: Record<BalanceMetric, MetricResult>;
  halves: [BalanceHalf, BalanceHalf];
  /** Scenes that end on their own whatever the players do, with what each half needs. */
  feasibility: BalanceFeasibility[];
  /** Live enemies in each half, averaged over each second of the level. */
  timeline: { left: number[]; right: number[] };
  /** Seconds the run took (simulated). */
  seconds: number;
  /** Scene index at each second of the timeline. */
  scenes: number[];
}

export interface BalanceReport {
  /** The lowest score of the difficulties. */
  score: number;
  band: 'balanced' | 'slight skew' | 'unbalanced';
  /** Each difficulty: easy, normal and hard. */
  runs: DifficultyBalance[];
  warnings: BalanceWarning[];
  suggestions: BalanceSuggestion[];
}

export function balanceBand(score: number): BalanceReport['band'] {
  return score >= 85 ? 'balanced' : score >= 70 ? 'slight skew' : 'unbalanced';
}

/** Smaller over larger; 1 when both are 0. */
function ratio(a: number, b: number): number {
  const hi = Math.max(a, b);
  return hi <= 0 ? 1 : Math.min(a, b) / hi;
}

/**
 * Whether the level has a balance score: it plays on a split screen (its modes allow it and it is not a match
 * stage) and is not a survival level (made fresh each run).
 */
export function hasBalance(pack: Pack, level: Level): boolean {
  if (level.survival) return false;
  if (!(level.modes ?? pack.manifest.modes).includes('split')) return false;
  return !resolveRules(pack.rules, level).match;
}

interface Track {
  kind: string;
  id: string;
  points: number;
  rounds: number;
  /** Seconds in each half. */
  time: [number, number];
  /** Seconds in each half, by scene. */
  bySceneTime: Map<number, [number, number]>;
  src: { scene: number; event: number } | null;
  appeared: number;
  scene: number;
  half: 0 | 1;
  /** At some moment in the scene it appeared in, its box was across the middle, so either player could shoot it. */
  across: boolean;
}

/** Plays the level once at a difficulty, without players, and measures each half. */
export function measureBalance(pack: Pack, levelId: string, difficulty: Difficulty): { run: DifficultyBalance; tracks: Track[]; sceneDamage: Map<number, [number, number]> } {
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const g = new Game(pack, levelId, { players: 2, difficulty, unhurt: true, random });
  const tracks = new Map<number, Track>();
  const damage: [number, number] = [0, 0];
  const sceneDamage = new Map<number, [number, number]>();
  const peak: [number, number] = [0, 0];
  const gap: [number, number] = [0, 0];
  const since: [number | null, number | null] = [null, null];
  const timeline = { left: [] as number[], right: [] as number[] };
  const scenes: number[] = [];
  let bucket: [number, number] = [0, 0], bucketSteps = 0;
  let firstEnemy: number | null = null;
  let stallSince: number | null = null, stallScene = -1;
  // Each visit to a scene: when it started, and whether a wait was ended for it (then players had all the time they needed).
  const visits: { scene: number; start: number; end: number; waited: boolean }[] = [{ scene: g.sceneIndex, start: 0, end: 0, waited: false }];
  const friendlyPoints = g.rules.score.friendlies_saved;

  let t = 0;
  for (; t < LIMIT && g.phase === 'playing'; t += STEP) {
    g.update(STEP);
    if (g.sceneIndex !== visits[visits.length - 1]!.scene) visits.push({ scene: g.sceneIndex, start: t, end: t, waited: false });
    visits[visits.length - 1]!.end = t;
    for (const e of g.drain()) {
      if (e.type !== 'damage') continue;
      const h = e.player === 1 ? 1 : 0;
      damage[h] += e.amount;
      const sd = sceneDamage.get(g.sceneIndex) ?? [0, 0];
      sd[h] += e.amount;
      sceneDamage.set(g.sceneIndex, sd);
    }
    const live: [number, number] = [0, 0];
    for (const s of g.places()) {
      const cx = s.box.left + s.box.w / 2, cy = s.box.top + s.box.h / 2;
      if (cx < 0 || cx > 1 || cy < 0 || cy > 1) continue;
      const half: 0 | 1 = cx < 0.5 ? 0 : 1;
      const enemy = s.kind === 'enemy' || s.kind === 'boss' || s.kind === 'target';
      if (!enemy && s.kind !== 'friendly' && s.kind !== 'pickup') continue;
      let tr = tracks.get(s.uid);
      if (!tr) {
        const def = s.kind === 'pickup' ? pack.pickups?.pickups.find((p) => p.id === s.id) : pack.actors.get(s.id);
        tr = {
          kind: s.kind,
          id: s.id,
          points: s.kind === 'friendly' ? friendlyPoints : (def?.points ?? 0),
          rounds: enemy ? (s.healthMax ?? 1) : 0,
          time: [0, 0],
          bySceneTime: new Map(),
          src: s.src ?? null,
          appeared: t,
          across: false,
          scene: g.sceneIndex,
          half,
        };
        tracks.set(s.uid, tr);
      }
      tr.time[half] += STEP;
      if (g.sceneIndex === tr.scene && s.box.left < 0.5 && s.box.left + s.box.w > 0.5) tr.across = true;
      const st = tr.bySceneTime.get(g.sceneIndex) ?? [0, 0];
      st[half] += STEP;
      tr.bySceneTime.set(g.sceneIndex, st);
      if (enemy) live[half]++;
    }
    for (const h of [0, 1] as const) {
      peak[h] = Math.max(peak[h], live[h]);
      if (live[h]) {
        firstEnemy ??= t;
        since[h] = null;
      } else if (firstEnemy !== null) {
        since[h] ??= t;
        gap[h] = Math.max(gap[h], t - since[h]!);
      }
      bucket[h] += live[h];
    }
    if (++bucketSteps * STEP >= 1 - 1e-9) {
      timeline.left.push(bucket[0] / bucketSteps);
      timeline.right.push(bucket[1] / bucketSteps);
      scenes.push(g.sceneIndex);
      bucket = [0, 0];
      bucketSteps = 0;
    }
    // Nobody shoots: a wait only a player could end goes on for a while, then is ended.
    const w = g.stall();
    if (!w || g.sceneIndex !== stallScene) stallSince = w ? t : null;
    else if (stallSince !== null && t - stallSince >= BALANCE_WAIT) {
      g.skipWait();
      visits[visits.length - 1]!.waited = true;
      stallSince = null;
    }
    stallScene = g.sceneIndex;
  }

  const all = [...tracks.values()];
  for (const tr of all) tr.half = tr.time[1] > tr.time[0] ? 1 : 0;
  const enemies = all.filter((x) => x.rounds > 0);
    const threat: [number, number] = [0, 1].map((h) => enemies.reduce((a, x) => a + x.time[h]!, 0)) as [number, number];
  // Shared by the time spent in each half: one that crosses the divider counts for both.
  const share = (x: Track, h: number) => x.time[h]! / Math.max(1e-9, x.time[0] + x.time[1]);
  const points: [number, number] = [0, 1].map((h) => all.reduce((a, x) => a + x.points * (x.kind === 'pickup' ? Number(x.half === h) : share(x, h)), 0)) as [number, number];
  const rounds: [number, number] = [0, 1].map((h) => enemies.reduce((a, x) => a + x.rounds * share(x, h), 0)) as [number, number];
  const spread: [number, number] = [0, 1].map((h) => all.reduce((a, x) => a + (x.kind === 'pickup' ? Number(x.half === h) : x.kind === 'friendly' ? share(x, h) : 0), 0)) as [number, number];
  const metric = (v: [number, number]): MetricResult => ({ left: v[0], right: v[1], ratio: ratio(v[0], v[1]) });
  const metrics: Record<BalanceMetric, MetricResult> = {
    threat: metric(threat),
    points: metric(points),
    damage: metric(damage),
    peak: metric(peak),
    ammo: metric(rounds),
    // A wait of a second or two is no wait: each half's longest has IDLE_EASE added before they are compared.
    idle: { ...metric(gap), ratio: ratio(gap[0] + IDLE_EASE, gap[1] + IDLE_EASE) },
    spread: metric(spread),
  };
  const score = Math.round((Object.keys(BALANCE_WEIGHTS) as BalanceMetric[]).reduce((a, k) => a + BALANCE_WEIGHTS[k] * metrics[k].ratio, 0));

  const { magazine, reload_time } = g.rules.player;
  const halves = ([0, 1] as const).map((h): BalanceHalf => {
    const reloads = Math.max(0, Math.ceil(rounds[h] / magazine) - 1);
    return { rounds: rounds[h], reloads, reloadTime: reloads * reload_time };
  }) as [BalanceHalf, BalanceHalf];
  const feasibility: BalanceFeasibility[] = [];
  for (const v of visits) {
    if (v.waited || visits.filter((w) => w.scene === v.scene).length > 1) continue;
    const r = ([0, 1] as const).map((h) => enemies.filter((x) => x.scene === v.scene && x.half === h).reduce((a, x) => a + x.rounds, 0)) as [number, number];
    const need = r.map((n) => n * SHOT_TIME + Math.max(0, Math.ceil(n / magazine) - 1) * reload_time) as [number, number];
    if (r[0] + r[1] > 0) feasibility.push({ scene: v.scene, length: v.end - v.start, need, rounds: r });
  }

  return { run: { difficulty, score, metrics, halves, feasibility, timeline, seconds: t, scenes }, tracks: all, sceneDamage };
}

const SIDE = ['left', 'right'] as const;
const pct = (a: number, b: number) => Math.round((100 * a) / Math.max(1e-9, a + b));

/** The balance score of a level of the pack (spec 6.9): each difficulty, with warnings and suggestions from the normal run. */
export function balanceReport(pack: Pack, levelId: string): BalanceReport {
  const level = pack.levels.get(levelId)!;
  if (level.survival) throw new Error('A survival level is made fresh each run: it has no fixed balance to score');
  const all = (['easy', 'normal', 'hard'] as const).map((d) => measureBalance(pack, levelId, d));
  const runs = all.map((x) => x.run);
  const score = Math.min(...runs.map((r) => r.score));
  const normal = { ...runs[1]!, tracks: all[1]!.tracks, sceneDamage: all[1]!.sceneDamage };
  const warnings: BalanceWarning[] = [];
  const suggestions: BalanceSuggestion[] = [];
  const m = normal.metrics;
  const heavy = (r: MetricResult) => (r.left >= r.right ? 0 : 1);

  const say = (k: BalanceMetric, what: string) => {
    const r = m[k];
    if (r.ratio >= 0.7 || r.left + r.right <= 0) return;
    const h = heavy(r);
    warnings.push({ text: `The ${SIDE[h]} half ${what} (${pct(h ? r.right : r.left, h ? r.left : r.right)}%).` });
  };
  say('threat', 'has the enemies longest');
  say('points', 'has most of the points');
  say('damage', 'takes most of the damage');
  say('ammo', 'needs most of the rounds');
  if (m.peak.ratio < 0.7) warnings.push({ text: `At its busiest the left half has ${m.peak.left} enemies at once and the right half ${m.peak.right}.` });
  if (m.idle.ratio < 0.5 && Math.max(m.idle.left, m.idle.right) >= 10) {
    const h = heavy(m.idle);
    warnings.push({ text: `The ${SIDE[h]} half waits up to ${Math.round(h ? m.idle.right : m.idle.left)} s with nothing to shoot; the other half's longest wait is ${Math.round(h ? m.idle.left : m.idle.right)} s.` });
  }
  if (m.spread.ratio < 0.5 && m.spread.left + m.spread.right >= 2) {
    const h = heavy(m.spread);
    warnings.push({ text: `Pickups and friendlies: ${Math.round(h ? m.spread.right : m.spread.left)} on the ${SIDE[h]} half, ${Math.round(h ? m.spread.left : m.spread.right)} on the other.` });
  }
  for (const f of normal.feasibility)
    f.need.forEach((n, h) => {
      if (n > f.length) warnings.push({ scene: f.scene, text: `Scene ${f.scene + 1} (${level.scenes[f.scene]!.id}): the ${SIDE[h]} half needs about ${Math.round(n)} s to clear its ${f.rounds[h]} rounds, but the scene ends after ${Math.round(f.length)} s.` });
    });

  // By scene: damage and threat, with a spawn to mirror where a scene leans to one side.
  level.scenes.forEach((sc, si) => {
    const d = normal.sceneDamage.get(si) ?? [0, 0];
    const hurt = d[0] + d[1] >= 20 && ratio(d[0], d[1]) < 0.6 ? (d[0] >= d[1] ? 0 : 1) : null;
    const hurtText = hurt === null ? '' : `the ${SIDE[hurt]} half takes ${pct(d[hurt]!, d[1 - hurt]!)}% of the damage`;
    const inScene = normal.tracks.filter((x) => x.rounds > 0).map((x) => ({ x, t: x.bySceneTime.get(si) })).filter((q): q is { x: Track; t: [number, number] } => !!q.t);
    const tot: [number, number] = [inScene.reduce((a, q) => a + q.t[0], 0), inScene.reduce((a, q) => a + q.t[1], 0)];
    const lean = tot[0] + tot[1] >= 5 && ratio(tot[0], tot[1]) < 0.6;
    const h = tot[0] >= tot[1] ? 0 : 1;
    const parts = [lean ? `${pct(tot[h], tot[1 - h])}% of the enemy time is on the ${SIDE[h]} half` : '', hurtText].filter(Boolean);
    if (parts.length) warnings.push({ scene: si, text: `Scene ${si + 1} (${sc.id}): ${parts.join(', and ')}.` });
    if (!lean) return;
    // The spawn whose time, moved to the other half, evens the scene best.
    const bySrc = new Map<number, { id: string; time: number }>();
    for (const q of inScene) {
      if (!q.x.src || q.x.src.scene !== si) continue;
      const e = bySrc.get(q.x.src.event) ?? { id: q.x.id, time: 0 };
      e.time += q.t[h] - q.t[1 - h];
      bySrc.set(q.x.src.event, e);
    }
    // Either a two-player copy of it on the other half (players 2), or the spawn itself moved there.
    let best: { event: number; id: string; after: number } | null = null;
    for (const [event, e] of bySrc) {
      if (e.time <= 0) continue;
      const after = Math.max(ratio(tot[h], tot[1 - h] + e.time), ratio(tot[h] - e.time, tot[1 - h] + e.time));
      if (!best || after > best.after) best = { event, id: e.id, after };
    }
    if (best && best.after > ratio(tot[0], tot[1]) + 0.1) {
      const ev = sc.events[best.event];
      const x = ev && 'at' in ev && ev.at ? ev.at[0] : null;
      suggestions.push({
        scene: si,
        event: best.event,
        text: `Scene ${si + 1}: add a two-player copy of event ${best.event + 1} (${best.id}${x !== null ? ` at x ${x.toFixed(2)}` : ''}) on the ${SIDE[1 - h]} half${x !== null ? ` (x ${(1 - x).toFixed(2)}, its path mirrored)` : ''} with Players set to 2 only, or move it toward the middle.`,
      });
    }
  });
  const picks = [0, 1].map((h) => normal.tracks.filter((x) => x.kind === 'pickup' && x.half === h).length);
  if (ratio(picks[0]!, picks[1]!) < 0.5 && picks[0]! + picks[1]! >= 1) {
    const h = picks[0]! >= picks[1]! ? 0 : 1;
    const pick = normal.tracks.find((x) => x.kind === 'pickup' && x.half === h);
    suggestions.push({ scene: pick?.scene ?? 0, text: `Add a pickup to the ${SIDE[1 - h]} half${pick ? `, or move the ${pick.id} pickup in scene ${pick.scene + 1} there` : ''}.` });
  }
  // A pickup across the middle can be taken by either player: one player only, and one squarely on each half for two.
  const across = new Set<string>();
  for (const tr of normal.tracks) {
    if (tr.kind !== 'pickup' || !tr.across || !tr.src) continue;
    const key = `${tr.src.scene}/${tr.src.event}`;
    const ev = level.scenes[tr.src.scene]?.events[tr.src.event];
    if (across.has(key) || !ev || ev.players === 1) continue;
    across.add(key);
    warnings.push({ scene: tr.src.scene, text: `Scene ${tr.src.scene + 1}: the ${tr.id} pickup (event ${tr.src.event + 1}) sits across the middle, so either player can take it.` });
    suggestions.push({
      scene: tr.src.scene,
      event: tr.src.event,
      text: `Scene ${tr.src.scene + 1}: set the ${tr.id} pickup (event ${tr.src.event + 1}) to 1 player only and add a two-player one squarely on each half.`,
    });
  }

  return { score, band: balanceBand(score), runs, warnings, suggestions };
}
