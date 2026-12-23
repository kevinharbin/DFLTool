/**
 * The core library (packs/core): the game's own sprites, models, actors, pickups, weapons, sounds, songs and
 * effects, kept once and usable by every pack, built-in or custom, without copying them in.
 *
 * Core is laid out like a pack (actors/, assets/sheets/, pickups.json, weapons.json, assets/audio.json,
 * assets/particles.json, a manifest whose assets list credits each file), but is never played on its own.
 * withCore() merges into a pack the core items it uses: an actor, sprite sheet, pickup, weapon, sound,
 * song or effect is used when the pack names its id anywhere, and a file when the pack names its path;
 * what those items name in turn is taken too. The pack's own item of the same kind and id, or its own
 * file at the same path, wins, so a pack can still change any of them. The result is an ordinary,
 * self-contained pack for the validator and the engine.
 */
import { packRoot, type PackFiles } from './validate.ts';

/** The core library's folder under packs/, and its id in the pack index. */
export const CORE_ID = 'core';

const dec = new TextDecoder();
const enc = new TextEncoder();

/** The files that hold several items: each item's kind, and where in the file they are. */
const REGISTRIES: Record<string, { kind: string; key: string; list: boolean }[]> = {
  'pickups.json': [{ kind: 'pickup', key: 'pickups', list: true }],
  'weapons.json': [{ kind: 'weapon', key: 'weapons', list: true }],
  'assets/audio.json': [
    { kind: 'sfx', key: 'sfx', list: false },
    { kind: 'music', key: 'music', list: false },
  ],
  'assets/particles.json': [{ kind: 'effect', key: 'presets', list: false }],
};

/** Files with one item each, by folder. */
const FILE_KINDS: [RegExp, string][] = [
  [/^actors\/[^/]+\.json$/, 'actor'],
  [/^assets\/sheets\/[^/]+\.json$/, 'sheet'],
];

const LICENCE = /^(LICENSE|LICENCE|COPYING|NOTICE)[^/]*\.(txt|md)$/i;

type Json = unknown;
interface Item {
  /** kind:id, or file:path. */
  key: string;
  /** What names it: its id, or its path. */
  name: string;
  /** Every string inside it: the ids and paths it uses. */
  uses: string[];
  /** A registry entry: the registry file, the key in it and the entry. */
  entry?: { file: string; key: string; list: boolean; id: string; value: Json };
  /** A file of its own: its path. */
  file?: string;
}

function parse(b: Uint8Array | undefined): Json {
  if (!b) return undefined;
  try {
    return JSON.parse(dec.decode(b));
  } catch {
    return undefined;
  }
}

function strings(v: Json, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
}

const idOf = (v: Json) => (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : null);

/** Each item a set of files holds: whole-file items, registry entries and other files (by path). */
function items(files: PackFiles): Item[] {
  const out: Item[] = [];
  for (const [f, b] of files) {
    if (f === 'manifest.json' || LICENCE.test(f)) continue;
    const reg = REGISTRIES[f];
    if (reg) {
      const j = parse(b) as Record<string, Json> | undefined;
      for (const r of reg) {
        const v = j?.[r.key];
        const entries: [string, Json][] = r.list
          ? (Array.isArray(v) ? v : []).flatMap((e) => (idOf(e) ? [[idOf(e)!, e] as [string, Json]] : []))
          : v && typeof v === 'object' ? Object.entries(v) : [];
        for (const [id, value] of entries) out.push({ key: `${r.kind}:${id}`, name: id, uses: strings(value), entry: { file: f, key: r.key, list: r.list, id, value } });
      }
      continue;
    }
    const kind = FILE_KINDS.find(([re]) => re.test(f))?.[1];
    if (kind) {
      const j = parse(b);
      const id = idOf(j);
      if (id) out.push({ key: `${kind}:${id}`, name: id, uses: strings(j), file: f });
      continue;
    }
    if (f.endsWith('.json')) continue;
    out.push({ key: `file:${f}`, name: f, uses: [], file: f });
  }
  return out;
}

/** Of the core files given, the paths of those the pack uses (all of them with all). */
function resolve(pack: PackFiles, core: PackFiles, all: boolean): { take: Item[]; own: Set<string> } {
  const own = new Set(items(pack).map((i) => i.key));
  const byName = new Map<string, Item[]>();
  const coreItems = items(core).filter((i) => !own.has(i.key) && !(i.file && pack.has(i.file)));
  for (const i of coreItems) byName.set(i.name, [...(byName.get(i.name) ?? []), i]);
  if (all) return { take: coreItems, own };
  const taken = new Set<Item>();
  const queue: string[] = [];
  for (const [f, b] of pack) if (f.endsWith('.json')) queue.push(...strings(parse(b)));
  const seen = new Set<string>();
  while (queue.length) {
    const s = queue.pop()!;
    if (seen.has(s)) continue;
    seen.add(s);
    for (const i of byName.get(s) ?? []) {
      if (taken.has(i)) continue;
      taken.add(i);
      queue.push(...i.uses);
    }
  }
  return { take: coreItems.filter((i) => taken.has(i)), own };
}

/**
 * The core files a pack needs: those to fetch before withCore(). coreJson holds core's JSON files (the
 * ones that say what uses what); corePaths lists every file core has.
 */
export function coreNeeds(pack: PackFiles, coreJson: PackFiles, corePaths: Iterable<string>): string[] {
  const listing: PackFiles = new Map(coreJson);
  for (const p of corePaths) if (!listing.has(p)) listing.set(p, new Uint8Array());
  const { take } = resolve(packRoot(pack), listing, false);
  const need = new Set<string>();
  for (const i of take) {
    if (i.file) need.add(i.file);
    if (i.entry) need.add(i.entry.file);
  }
  if (need.size) {
    need.add('manifest.json');
    for (const p of listing.keys()) if (LICENCE.test(p)) need.add(p);
  }
  return [...need].sort();
}

/**
 * The pack with the core items it uses merged in (with all, every core item the pack does not have
 * itself: what the editor offers). The pack's own items and files win. Core's credits for the files
 * taken are added to the manifest's assets, and its licence texts come along.
 */
export function withCore(input: PackFiles, core: PackFiles, opts: { all?: boolean } = {}): PackFiles {
  const pack = packRoot(input);
  if (!core.size) return pack;
  const { take } = resolve(pack, core, !!opts.all);
  if (!take.length) return pack;
  const out: PackFiles = new Map(pack);
  const files = new Set<string>();
  const entries = new Map<string, Item[]>();
  for (const i of take) {
    if (i.file) {
      const b = core.get(i.file);
      // A file core lists but was not fetched stays out: the validator then says it is missing.
      if (b && b.length) {
        out.set(i.file, b);
        files.add(i.file);
      }
    }
    if (i.entry) entries.set(i.entry.file, [...(entries.get(i.entry.file) ?? []), i]);
  }
  // Registry entries go into the pack's file of the same name, made from core's if the pack has none.
  for (const [f, list] of entries) {
    const base = (parse(pack.get(f)) ?? { ...(parse(core.get(f)) as object), ...Object.fromEntries((REGISTRIES[f] ?? []).map((r) => [r.key, r.list ? [] : {}])) }) as Record<string, Json>;
    for (const i of list) {
      const e = i.entry!;
      if (e.list) base[e.key] = [...((base[e.key] as Json[] | undefined) ?? []), e.value];
      else base[e.key] = { ...((base[e.key] as object | undefined) ?? {}), [e.id]: e.value };
    }
    out.set(f, enc.encode(JSON.stringify(base)));
  }
  for (const [f, b] of core) if (LICENCE.test(f) && !out.has(f)) out.set(f, b);
  // Credits: core's manifest entries for the files taken.
  const m = parse(pack.get('manifest.json')) as { assets?: { file: string }[] } | undefined;
  const cm = parse(core.get('manifest.json')) as { assets?: { file: string }[] } | undefined;
  if (m && cm?.assets) {
    const listed = new Set((m.assets ?? []).map((a) => a.file));
    m.assets = [...(m.assets ?? []), ...cm.assets.filter((a) => files.has(a.file) && !listed.has(a.file))];
    out.set('manifest.json', enc.encode(JSON.stringify(m)));
  }
  return out;
}
