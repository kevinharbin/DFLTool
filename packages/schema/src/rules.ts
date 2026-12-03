/** Rule defaults from spec 6.11.6 and the merge of engine defaults, pack rules.json and a level's overrides. */
import type { Level, Rules } from './schemas.ts';

export const DEFAULT_RULES = {
  player: { health: 100, armor_max: 50, magazine: 10, reload_time: 0.6 },
  score: {
    speed_bonus_factor: 0.5,
    projectile_points: 50,
    grenade_kill_factor: 0.75,
    pickup_points: 100,
    friendly_penalty: 500,
    accuracy_bonus: 5000,
    accuracy_power: 2,
    clear_time_bonus: 1000,
    flawless_bonus: 2000,
    health_bonus_per_point: 10,
    friendlies_saved: 250,
    restart_bonus_cut: 0.25,
  },
  combo_steps: [
    { at: 0, mult: 1 },
    { at: 5, mult: 1.5 },
    { at: 10, mult: 2 },
    { at: 20, mult: 3 },
    { at: 40, mult: 4 },
  ],
  ranks: { S: 1.0, A: 0.8, B: 0.6, C: 0.4 },
  difficulty: {
    easy: { timer_mult: 1.25, damage_mult: 0.75, score_mult: 0.75, accuracy_mult: 0.75 },
    normal: { timer_mult: 1, damage_mult: 1, score_mult: 1, accuracy_mult: 1 },
    hard: { timer_mult: 0.8, damage_mult: 1.25, score_mult: 1.5, accuracy_mult: 1.2 },
  },
  /** Practical match scoring; off unless the pack or level sets it. */
  match: null as MatchRules | null,
};

export type MatchRules = NonNullable<Rules['match']>;
export type ResolvedRules = typeof DEFAULT_RULES;
type RulesPart = Omit<Rules, 'schema' | 'id' | '$schema'>;

function merge<T>(base: T, over: unknown): T {
  if (over === undefined) return base;
  if (Array.isArray(base) || Array.isArray(over) || typeof base !== 'object' || base === null || typeof over !== 'object' || over === null) return over as T;
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(over)) out[k] = merge(out[k], v);
  return out as T;
}

/**
 * Rules for a level: engine defaults, then the pack's rules.json, then the level's rules block. When the
 * pack sets no magazine size, the gun profile's (if given) is used instead of the engine default.
 */
export function resolveRules(pack?: RulesPart | null, level?: Level['rules'] | Level | null, gunMagazine?: number): ResolvedRules {
  const lv = level && 'scenes' in level ? level.rules : level;
  let r = merge(DEFAULT_RULES, pick(pack));
  r = merge(r, pick(lv));
  if (pack?.player?.magazine === undefined && (lv as RulesPart | undefined)?.player?.magazine === undefined && gunMagazine) {
    r = { ...r, player: { ...r.player, magazine: gunMagazine } };
  }
  return r;
}

function pick(r?: RulesPart | null) {
  if (!r) return undefined;
  const { player, score, combo_steps, ranks, difficulty, match } = r;
  return { player, score, combo_steps, ranks, difficulty, match };
}
