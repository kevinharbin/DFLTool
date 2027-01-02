// The pack as a whole, without the DOM: a new pack's files, and campaigns (strings/*.json) kept in step
// with the pack's levels as levels are added, renamed and deleted. The dialogs are in pack-ui.ts.
import { ENGINE_VERSION, toId } from '@dfl/schema';
import type { PackFiles } from '../packio.ts';
import { readJson } from './assets.ts';
import { freeId, levelText, newLevel, type Layer } from './model.ts';

const enc = new TextEncoder();
const text = (j: unknown) => enc.encode(JSON.stringify(j, null, 2) + '\n');

export const PLAY_MODES = [
  ['one', 'one player'],
  ['color', 'two players, red and green lasers'],
  ['split', 'two players, split screen'],
] as const;
export type PlayMode = (typeof PLAY_MODES)[number][0];

export type NewPack = { name: string; id: string; author: string; description?: string; modes: PlayMode[]; background: Layer[] };

/** A new pack's files: its manifest, one campaign, and a first level of one scene in that campaign. */
export function newPackFiles(p: NewPack): PackFiles {
  const level = newLevel('level-1', 'Level 1', p.background);
  const manifest: Record<string, unknown> = {
    schema: 1,
    id: p.id,
    name: p.name,
    version: '0.1.0',
    author: p.author,
    ...(p.description ? { description: p.description } : {}),
    engine_min: ENGINE_VERSION,
    modes: p.modes.length ? p.modes : ['one'],
    strings: ['main'],
    assets: [],
  };
  const campaign: Campaign = { schema: 1, id: 'main', name: p.name, start: 'n1', nodes: [{ id: 'n1', level: level.id, end: true }] };
  return new Map([
    ['manifest.json', text(manifest)],
    ['strings/main.json', text(campaign)],
    [`levels/${level.id}.json`, enc.encode(levelText(level))],
  ]);
}

/** What is wrong with a new pack's settings, in words; empty when it can be made. */
export function newPackProblems(p: NewPack): string[] {
  const out: string[] = [];
  if (!p.name.trim()) out.push('Give the pack a name.');
  if (p.name.trim().length > 60) out.push('The name can be up to 60 characters.');
  if (!/^[a-z0-9_-]{1,48}$/.test(p.id)) out.push('The id needs 1 to 48 lowercase letters, digits, hyphens or underscores.');
  if (!p.author.trim()) out.push('Say who made it.');
  if ((p.description ?? '').length > 500) out.push('The description can be up to 500 characters.');
  if (!p.modes.length) out.push('Pick at least one way to play.');
  return out;
}

export const packIdFrom = (name: string) => toId(name.trim().toLowerCase()).replace(/_+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'my-pack';

// ---------- Campaigns ----------

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a condition is kept as the file has it
export type Cond = any;
export type Link = { to: string; when?: Cond; label?: string };
export type CNode = { id: string; level: string; next?: Link[]; end?: boolean };
export type Campaign = { schema: 1; id: string; name: string; start: string; nodes: CNode[] } & Record<string, unknown>;

export const campaignPath = (id: string) => `strings/${id}.json`;
/** The campaigns the manifest lists, with their files (null when a file is missing or broken). */
export function campaigns(files: PackFiles): { id: string; c: Campaign | null }[] {
  const ids: string[] = readJson(files, 'manifest.json')?.strings ?? [];
  return ids.map((id) => ({ id, c: readJson(files, campaignPath(id)) as Campaign | null }));
}

export function newCampaign(id: string, name: string, level: string): Campaign {
  return { schema: 1, id, name, start: 'n1', nodes: [{ id: 'n1', level, end: true }] };
}

/**
 * Adds a level at the campaign's end: a node for it, reached from every node that ended the campaign
 * and had no way on. Nothing changes when the campaign already plays the level.
 */
export function appendLevel(c: Campaign, level: string): boolean {
  if (c.nodes.some((n) => n.level === level)) return false;
  const id = freeId(c.nodes.map((n) => n.id), `n${c.nodes.length + 1}`);
  const last = c.nodes.filter((n) => n.end && !n.next?.length);
  for (const n of last.length ? last : c.nodes.slice(-1)) {
    delete n.end;
    n.next = [...(n.next ?? []), { to: id }];
  }
  c.nodes.push({ id, level, end: true });
  if (!c.start) c.start = id;
  return true;
}

/**
 * Whether a campaign is a plain run of levels: it starts at its first step, each step goes on to the next
 * with no condition, and the last ends it. Its list order is then its play order.
 */
export function isChain(c: Campaign): boolean {
  if (c.start !== c.nodes[0]?.id) return false;
  return c.nodes.every((n, i) => {
    const next = c.nodes[i + 1];
    if (!next) return !n.next?.length;
    return n.next?.length === 1 && n.next[0]!.to === next.id && !n.next[0]!.when && !n.end;
  });
}

/** Links a plain run of levels in its list order: each step to the next, the last ending it. */
export function relinkChain(c: Campaign) {
  c.start = c.nodes[0]!.id;
  c.nodes.forEach((n, i) => {
    const next = c.nodes[i + 1];
    const label = n.next?.[0]?.label;
    if (next) {
      n.next = [{ to: next.id, ...(label ? { label } : {}) }];
      delete n.end;
    } else {
      delete n.next;
      n.end = true;
    }
  });
}

/** A level's new id in every node that plays it. */
export function renameLevel(c: Campaign, from: string, to: string): boolean {
  let hit = false;
  for (const n of c.nodes)
    if (n.level === from) {
      n.level = to;
      hit = true;
    }
  return hit;
}

/**
 * Takes a level out: its nodes go, and a link to one goes on to where that node led (its first link),
 * or, if it led nowhere, the node linking to it ends the campaign there. Returns false when nothing
 * would be left: a campaign needs a level.
 */
export function removeLevel(c: Campaign, level: string): boolean {
  const gone = c.nodes.filter((n) => n.level === level);
  if (!gone.length) return true;
  if (gone.length === c.nodes.length) return false;
  const goneIds = new Set(gone.map((n) => n.id));
  // Where a link to a removed node leads instead: on through removed nodes, to the first that stays.
  const onward = (id: string, seen = new Set<string>()): string | null => {
    if (!goneIds.has(id)) return id;
    if (seen.has(id)) return null;
    seen.add(id);
    const n = gone.find((x) => x.id === id)!;
    return n.next?.length ? onward(n.next[0]!.to, seen) : null;
  };
  c.nodes = c.nodes.filter((n) => !goneIds.has(n.id));
  for (const n of c.nodes) {
    if (!n.next) continue;
    const next: Link[] = [];
    for (const l of n.next) {
      const to = onward(l.to);
      if (to && to !== n.id && !next.some((x) => x.to === to && JSON.stringify(x.when) === JSON.stringify(l.when))) next.push({ ...l, to });
    }
    if (next.length) n.next = next;
    else {
      delete n.next;
      n.end = true;
    }
  }
  c.start = onward(c.start) ?? c.nodes[0]!.id;
  return true;
}

/**
 * The game takes a step's first way on whose condition holds, so ways with a condition go first and one
 * without (otherwise) last; each keeps its order among its own kind.
 */
export function orderLinks(c: Campaign) {
  for (const n of c.nodes) if (n.next && n.next.length > 1) n.next = [...n.next.filter((l) => l.when), ...n.next.filter((l) => !l.when)];
}

/** A campaign node's condition, as the dialog edits it; combined ones (all, any) are kept but not edited. */
export type SimpleCond = { kind: 'always' } | { kind: 'score'; n: number } | { kind: 'health'; n: number } | { kind: 'flag'; flag: string } | { kind: 'choice'; id: string; target: string } | { kind: 'combined' };
export function readCond(w: Cond): SimpleCond {
  if (!w) return { kind: 'always' };
  if (typeof w.score_at_least === 'number') return { kind: 'score', n: w.score_at_least };
  if (typeof w.health_at_least === 'number') return { kind: 'health', n: w.health_at_least };
  if (typeof w.flag === 'string') return { kind: 'flag', flag: w.flag };
  if (w.choice) return { kind: 'choice', id: w.choice.id ?? '', target: w.choice.target ?? '' };
  return { kind: 'combined' };
}
export function writeCond(s: SimpleCond, was?: Cond): Cond | undefined {
  switch (s.kind) {
    case 'always':
      return undefined;
    case 'score':
      return { score_at_least: Math.max(0, Math.round(s.n)) };
    case 'health':
      return { health_at_least: Math.min(100, Math.max(0, s.n)) };
    case 'flag':
      return { flag: s.flag };
    case 'choice':
      return { choice: { id: s.id, target: s.target } };
    case 'combined':
      return was;
  }
}

/** The flags a level's events set, and its named choices with their targets, for campaign conditions. */
export function levelFlags(files: PackFiles, levels: string[]): { flags: string[]; choices: { id: string; targets: string[] }[] } {
  const flags = new Set<string>();
  const choices = new Map<string, Set<string>>();
  for (const id of levels) {
    const l = readJson(files, `levels/${id}.json`);
    for (const s of l?.scenes ?? []) {
      for (const e of s.events ?? []) {
        if (typeof e.sets_flag === 'string') flags.add(e.sets_flag);
        for (const t of e.targets ?? []) if (typeof t.sets_flag === 'string') flags.add(t.sets_flag);
        if (e.type === 'choice' && typeof e.id === 'string') {
          const set = choices.get(e.id) ?? new Set<string>();
          for (const t of e.targets ?? []) if (typeof t.id === 'string') set.add(t.id);
          choices.set(e.id, set);
        }
      }
    }
  }
  return { flags: [...flags].sort(), choices: [...choices].map(([id, t]) => ({ id, targets: [...t] })) };
}
