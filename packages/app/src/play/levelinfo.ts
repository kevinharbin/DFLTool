/**
 * The level picker's info panel: a line of facts about the lit level, from its JSON (scenes, what there
 * is to shoot, magazine and reload, par time, quota), and the player's best run of it from the stats.
 */
import { forPlayers, resolveRules, type Level, type Pack } from '@dfl/schema';
import { bestOf, type Run } from './stats.ts';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** Facts about a level, each a short phrase, in the order shown; what there is to shoot as a game with this many players has it. */
export function levelFacts(pack: Pack, level: Level, players = 1): string[] {
  let targets = 0, friendlies = 0, boss = false;
  for (const s of level.scenes) {
    for (const e of s.events) {
      if (e.type !== 'spawn' || !forPlayers(e, players)) continue;
      const kind = pack.actors.get(e.actor)?.kind;
      if (kind === 'friendly') friendlies++;
      else if (kind === 'enemy' || kind === 'boss' || kind === 'target') targets++;
      if (kind === 'boss') boss = true;
    }
  }
  const r = resolveRules(pack.rules, level).player;
  const out = [plural(level.scenes.length, 'scene'), plural(targets, 'target')];
  if (friendlies) out.push(`${friendlies} not to shoot`);
  if (boss) out.push('a boss');
  out.push(`${r.magazine}-round magazine`, `${r.reload_time} s reload`);
  if (level.par_time) out.push(`par ${clock(level.par_time)}`);
  if (level.quota) out.push(`kill ${level.quota} to pass`);
  return out;
}

/** The player's runs of one level at one difficulty: the best, how many, and the latest. */
export function levelRecord(runs: Run[], pack: string, level: string, difficulty: string) {
  const rs = runs.filter((r) => r.pack === pack && r.level === level && r.difficulty === difficulty);
  return rs.length ? { best: bestOf(rs)!, plays: rs.length, last: rs[rs.length - 1]! } : null;
}

/** Level files in a pack's file list (levels/*.json). */
export const levelCount = (files: Iterable<string>) => [...files].filter((f) => /^levels\/[^/]+\.json$/.test(f)).length;

/** The pack card's one line: how many levels, and the best score of any of its runs (or none yet). */
export function packLine(levels: number | null, runs: Run[], packId: string | null, mark: (r: Run) => string): string {
  const parts: string[] = [];
  if (levels) parts.push(plural(levels, 'level'));
  if (packId) {
    const rs = runs.filter((r) => r.pack === packId);
    const scored = rs.filter((r) => r.total > 0);
    const best = scored.length ? scored.reduce((a, b) => (b.total > a.total ? b : a)) : rs[0];
    parts.push(best ? `Best ${mark(best)}` : 'Not played yet');
  }
  return parts.join(' · ');
}
