/**
 * The pack validator (spec 6.11.10): checks each file against its schema, then the pack as a whole:
 * references between files, licenses, scene timing, campaign graphs and size limits. Errors block
 * loading; warnings do not. Works on an in-memory map of files so it runs in the browser, the
 * command-line checker and tests alike.
 */
import type { z } from 'zod';
import { glbJson, imageSize, looksLike, sniff } from './media.ts';
import { resolveRules } from './rules.ts';
import { flyerStop } from './flyer.ts';
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MEDIA_EXTENSIONS,
  MUSIC_EXTENSIONS,
  schemas,
  strictSchemas,
  type Actor,
  type Audio,
  type Campaign,
  type Condition,
  type FileKind,
  type Level,
  type Manifest,
  type Particles,
  type Pickups,
  type Rules,
  type Sheet,
  type Weapons,
} from './schemas.ts';

/** The engine version packs are checked against (manifest engine_min). */
export const ENGINE_VERSION = '0.1.0';

export type Severity = 'error' | 'warning';
export interface PackMessage {
  severity: Severity;
  /** Path of the file in the pack, or "(pack)" for the pack as a whole. */
  file: string;
  /** JSON pointer into the file, such as /scenes/0/events/3/actor; empty for the whole file. */
  path: string;
  code: string;
  text: string;
}

/** Pack files by path relative to the pack folder, with forward slashes. */
export type PackFiles = Map<string, Uint8Array>;

export interface Pack {
  manifest: Manifest;
  rules: Rules | null;
  weapons: Weapons | null;
  pickups: Pickups | null;
  audio: Audio | null;
  particles: Particles | null;
  sheets: Map<string, Sheet>;
  actors: Map<string, Actor>;
  levels: Map<string, Level>;
  strings: Map<string, Campaign>;
  /** All files, including images and audio, by path. */
  files: PackFiles;
}

export interface PackResult {
  ok: boolean;
  /** The loaded pack, when there are no errors. */
  pack: Pack | null;
  messages: PackMessage[];
}

const MB = 1024 * 1024;
/** Spec 6.11.9: [warn, error]. */
export const LIMITS = {
  packBytes: [50 * MB, 200 * MB],
  imageBytes: [4 * MB, 16 * MB],
  imagePixels: 4096,
  audioBytes: [1 * MB, 5 * MB],
  musicBytes: [256 * 1024, 1 * MB],
  modelBytes: [4 * MB, 16 * MB],
  jsonBytes: [1 * MB, 5 * MB],
  eventsPerScene: [1000, 2000],
  scenesPerLevel: [30, 50],
  levelsPerPack: [60, 100],
  nodesPerString: [100, 200],
} as const;

const PACK = '(pack)';
const ext = (f: string) => f.slice(f.lastIndexOf('.') + 1).toLowerCase();
const isImage = (f: string) => (IMAGE_EXTENSIONS as readonly string[]).includes(ext(f));
const isAudio = (f: string) => (AUDIO_EXTENSIONS as readonly string[]).includes(ext(f));
const isMedia = (f: string) => (MEDIA_EXTENSIONS as readonly string[]).includes(ext(f));
const isMusic = (f: string) => (MUSIC_EXTENSIONS as readonly string[]).includes(ext(f));
const baseName = (f: string) => f.slice(f.lastIndexOf('/') + 1).replace(/\.json$/, '');
const ptr = (path: readonly PropertyKey[]) => path.map((p) => '/' + String(p).replace(/~/g, '~0').replace(/\//g, '~1')).join('');

/** Where each kind of JSON file lives (spec 6.10 pack layout). */
function kindOf(f: string): FileKind | null {
  if (f === 'manifest.json') return 'manifest';
  if (f === 'rules.json') return 'rules';
  if (f === 'weapons.json') return 'weapons';
  if (f === 'pickups.json') return 'pickups';
  if (f === 'assets/audio.json') return 'audio';
  if (f === 'assets/particles.json') return 'particles';
  if (/^assets\/sheets\/[^/]+\.json$/.test(f)) return 'sheet';
  if (/^actors\/[^/]+\.json$/.test(f)) return 'actor';
  if (/^levels\/[^/]+\.json$/.test(f)) return 'level';
  if (/^strings\/[^/]+\.json$/.test(f)) return 'string';
  return null;
}

/** A zip of the pack folder often has the folder inside it; look through one level of it. */
export function packRoot(files: PackFiles): PackFiles {
  if (files.has('manifest.json')) return files;
  const tops = [...files.keys()].filter((f) => /^[^/]+\/manifest\.json$/.test(f));
  if (tops.length !== 1) return files;
  const pre = tops[0]!.slice(0, -'manifest.json'.length);
  return new Map([...files].filter(([f]) => f.startsWith(pre)).map(([f, b]) => [f.slice(pre.length), b]));
}

function describeIssue(i: z.core.$ZodIssue): { code: string; text: string } {
  const field = i.path.length ? String(i.path[i.path.length - 1]) : 'the file';
  const name = typeof i.path[i.path.length - 1] === 'number' ? `item ${field}` : field;
  switch (i.code) {
    case 'invalid_type':
      if (/received undefined/.test(i.message)) return { code: 'schema/missing', text: `${name} is required` };
      return { code: 'schema/type', text: `${name} should be ${i.expected === 'array' ? 'a list' : i.expected === 'object' ? 'an object' : `a ${i.expected}`}` };
    case 'too_small': {
      const m = Number(i.minimum);
      if (i.origin === 'array') return { code: 'schema/too-few', text: `${name} needs at least ${m} ${m === 1 ? 'entry' : 'entries'}` };
      if (i.origin === 'string') return { code: 'schema/too-short', text: m <= 1 ? `${name} must not be empty` : `${name} needs at least ${m} characters` };
      return { code: 'schema/too-small', text: `${name} must be ${i.inclusive ? 'at least' : 'more than'} ${m}` };
    }
    case 'too_big': {
      const m = Number(i.maximum);
      if (i.origin === 'array') return { code: 'schema/too-many', text: `${name} allows at most ${m} entries` };
      if (i.origin === 'string') return { code: 'schema/too-long', text: `${name} allows at most ${m} characters` };
      return { code: 'schema/too-big', text: `${name} must be ${i.inclusive ? 'at most' : 'less than'} ${m}` };
    }
    case 'invalid_value':
      return { code: 'schema/value', text: i.values.length === 1 ? `${name} must be ${JSON.stringify(i.values[0])}` : `${name} must be one of ${i.values.map((v) => String(v)).join(', ')}` };
    case 'invalid_union':
      if (i.discriminator) return { code: 'schema/value', text: `${i.discriminator} must be one of ${('options' in i ? i.options ?? [] : []).map(String).join(', ')}` };
      return { code: 'schema/union', text: `${name} does not match any allowed form` };
    case 'invalid_format':
      return { code: 'schema/format', text: `${name} ${i.message}` };
    case 'invalid_key':
      return { code: 'schema/key', text: `a key in ${name} is not valid` };
    case 'custom':
      return { code: 'schema/rule', text: i.message };
    default:
      return { code: `schema/${i.code}`, text: `${name}: ${i.message}` };
  }
}

/** Shortest edit distance, for "did you mean" hints. */
function closest(id: string, known: Iterable<string>): string | null {
  let best: string | null = null, bd = Infinity;
  for (const k of known) {
    const d = editDistance(id, k);
    if (d < bd) { bd = d; best = k; }
  }
  return best !== null && bd <= Math.max(2, id.length / 3) ? best : null;
}
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
}

function versionAtLeast(have: string, need: string): boolean {
  const p = (v: string) => v.split('-')[0]!.split('.').map(Number);
  const [a, b] = [p(have), p(need)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return true;
}

/** The core library's folder under packs/, and its id in the pack index. */
export const CORE_ID = 'core';

/** models false: the pack's 3D models were left out (the play page fetches them only when it draws them), so are not checked. */
export function validatePack(input: PackFiles, opts: { models?: boolean } = {}): PackResult {
  const files = packRoot(input);
  // The core library checked on its own: never played, and never downloaded whole (a pack's size counts the
  // core items it uses), so it needs no string of levels and has no pack size limit.
  const library = (() => {
    try {
      return JSON.parse(new TextDecoder().decode(files.get('manifest.json'))).id === CORE_ID;
    } catch {
      return false;
    }
  })();
  const messages: PackMessage[] = [];
  const say = (severity: Severity, file: string, path: string, code: string, text: string) => messages.push({ severity, file, path, code, text });
  const err = (file: string, path: string, code: string, text: string) => say('error', file, path, code, text);
  const warn = (file: string, path: string, code: string, text: string) => say('warning', file, path, code, text);

  // Sizes and file types.
  let total = 0;
  for (const [f, b] of files) {
    total += b.length;
    if (f.split('/').some((s) => s.startsWith('.'))) continue;
    const x = ext(f);
    const lim = x === 'json' ? LIMITS.jsonBytes : isImage(f) ? LIMITS.imageBytes : isAudio(f) ? LIMITS.audioBytes : isMusic(f) ? LIMITS.musicBytes : x === 'glb' ? LIMITS.modelBytes : null;
    if (!lim) {
      // Licence texts that third-party assets require to travel with them.
      if (/^(LICENSE|LICENCE|COPYING|NOTICE)[^/]*\.(txt|md)$/i.test(f)) continue;
      warn(f, '', 'file/ignored', `files ending in .${x} are not used by packs and are ignored`);
      continue;
    }
    if (b.length > lim[1]) err(f, '', 'limit/file-size', `file is ${(b.length / MB).toFixed(1)} MB; the limit is ${lim[1] / MB} MB`);
    else if (b.length > lim[0]) warn(f, '', 'limit/file-size', `file is ${(b.length / MB).toFixed(1)} MB; keep it under ${lim[0] / MB} MB`);
    if (isMedia(f)) {
      if (!looksLike(x, b)) {
        // Say what it is instead, so a wrong download (an error page, a re-encoded image) is easy to spot.
        const s = sniff(b);
        const want = isImage(f) ? 'image' : isMusic(f) ? 'music' : 'audio';
        const first = [...b.subarray(0, 8)].map((v) => v.toString(16).padStart(2, '0')).join(' ');
        if (s && s.kind === want && s.format !== 'avif' && s.format !== 'gif') warn(f, '', 'media/format-mismatch', `the file is ${s.format} data with a .${x} name; browsers still show it, but rename it or convert it`);
        else err(f, '', 'media/format', `the file does not look like a .${x} file: ${s ? `it looks like ${s.format}` : `it starts with bytes ${first || '(empty file)'}`} (${b.length} bytes)`);
      } else if (isImage(f)) {
        const s = imageSize(b);
        if (!s) warn(f, '', 'media/size-unknown', 'could not read the image size');
        else if (s.w > LIMITS.imagePixels || s.h > LIMITS.imagePixels) warn(f, '', 'limit/image-pixels', `image is ${s.w} x ${s.h}; keep each side to ${LIMITS.imagePixels} pixels or less`);
      }
    }
  }
  // No size limit for the library itself.
  if (!library) {
    if (total > LIMITS.packBytes[1]) err(PACK, '', 'limit/pack-size', `pack is ${(total / MB).toFixed(0)} MB; the limit is ${LIMITS.packBytes[1] / MB} MB`);
    else if (total > LIMITS.packBytes[0]) warn(PACK, '', 'limit/pack-size', `pack is ${(total / MB).toFixed(0)} MB; hosted packs aim for ${LIMITS.packBytes[0] / MB} MB or less`);
  }

  // Parse and check each JSON file against its schema.
  const parsed = new Map<string, { kind: FileKind; data: unknown }>();
  /** Ids of files that exist but failed their schema; references to them are not reported again. */
  const broken = new Set<string>();
  const decoder = new TextDecoder();
  for (const [f, b] of files) {
    if (ext(f) !== 'json' || f.split('/').some((s) => s.startsWith('.'))) continue;
    const kind = kindOf(f);
    if (!kind) {
      warn(f, '', 'file/unknown-json', 'this JSON file is not in a place the pack layout uses (manifest.json, rules.json, weapons.json, pickups.json, actors/, levels/, strings/, assets/audio.json, assets/particles.json, assets/sheets/), so it is ignored');
      continue;
    }
    let json: unknown;
    try {
      json = JSON.parse(decoder.decode(b));
    } catch (e) {
      err(f, '', 'json/parse', `not valid JSON: ${(e as Error).message}`);
      continue;
    }
    const strict = strictSchemas[kind].safeParse(json);
    if (!strict.success) {
      for (const i of strict.error.issues) {
        if (i.code !== 'unrecognized_keys') continue;
        for (const k of i.keys) warn(f, ptr([...i.path, k]), 'schema/unknown-field', `unknown field "${k}" is ignored`);
      }
    }
    const loose = schemas[kind].safeParse(json);
    if (!loose.success) {
      const jid = (json as { id?: unknown } | null)?.id;
      if (typeof jid === 'string') broken.add(`${kind}:${jid}`);
      for (const i of loose.error.issues) {
        const d = describeIssue(i);
        err(f, ptr(i.path), d.code, d.text);
      }
      continue;
    }
    parsed.set(f, { kind, data: loose.data });
  }

  const byKind = <T>(k: FileKind) => [...parsed].filter(([, v]) => v.kind === k).map(([f, v]) => [f, v.data as T] as const);
  const single = <T>(k: FileKind) => (byKind<T>(k)[0]?.[1] ?? null);
  const manifestFile = 'manifest.json';
  const manifest = single<Manifest>('manifest');
  if (!files.has(manifestFile)) err(PACK, '', 'pack/no-manifest', 'the pack has no manifest.json at its top level');

  // Objects with ids, unique within their kind.
  const table = <T extends { id: string }>(k: FileKind, label: string) => {
    const m = new Map<string, { file: string; v: T }>();
    for (const [f, v] of byKind<T>(k)) {
      if (m.has(v.id)) err(f, '/id', 'id/duplicate', `${label} id "${v.id}" is also used by ${m.get(v.id)!.file}`);
      else m.set(v.id, { file: f, v });
      if (baseName(f) !== v.id) warn(f, '/id', 'id/file-name', `id "${v.id}" differs from the file name; name the file ${v.id}.json so it is easy to find`);
    }
    return m;
  };
  const sheets = table<Sheet>('sheet', 'sprite sheet');
  const actors = table<Actor>('actor', 'actor');
  const levels = table<Level>('level', 'level');
  const strings = table<Campaign>('string', 'string');
  const audio = single<Audio>('audio');
  const particles = single<Particles>('particles');
  const pickupsFile = single<Pickups>('pickups');
  const weaponsFile = single<Weapons>('weapons');
  const listTable = <T extends { id: string }>(list: T[] | undefined, file: string, key: string, label: string) => {
    const m = new Map<string, T>();
    (list ?? []).forEach((v, i) => {
      if (m.has(v.id)) err(file, `/${key}/${i}/id`, 'id/duplicate', `${label} id "${v.id}" is used twice`);
      m.set(v.id, v);
    });
    return m;
  };
  const pickups = listTable(pickupsFile?.pickups, 'pickups.json', 'pickups', 'pickup');
  const weapons = listTable(weaponsFile?.weapons, 'weapons.json', 'weapons', 'weapon');
  const sfx = new Set(Object.keys(audio?.sfx ?? {}));
  const effects = new Set(Object.keys(particles?.presets ?? {}));

  // Reference helpers.
  const need = (file: string, path: string, label: string, id: string | undefined, known: { has(k: string): boolean; keys(): Iterable<string> }, where: string, kind?: FileKind) => {
    if (id === undefined || known.has(id) || (kind && broken.has(`${kind}:${id}`))) return;
    const hint = closest(id, known.keys());
    err(file, path, 'ref/missing', `no ${label} with id "${id}"${hint ? `; did you mean "${hint}"?` : ''} (${where})`);
  };
  const needSheet = (file: string, path: string, id: string | undefined) => need(file, path, 'sprite sheet', id, sheets, 'assets/sheets/', 'sheet');
  const needSfx = (file: string, path: string, id: string | undefined) => need(file, path, 'sound effect', id, sfx, 'assets/audio.json');
  const needEffect = (file: string, path: string, id: string | undefined) => need(file, path, 'particle effect', id, effects, 'assets/particles.json');
  const needAnim = (file: string, path: string, sheetId: string, anim: string | undefined) => {
    const s = sheets.get(sheetId)?.v;
    if (!s || anim === undefined || anim in s.animations) return;
    const hint = closest(anim, Object.keys(s.animations));
    err(file, path, 'ref/animation', `sprite sheet "${sheetId}" has no animation "${anim}"${hint ? `; did you mean "${hint}"?` : ''}`);
  };
  const needFile = (file: string, path: string, f: string | undefined, want: 'image' | 'audio' | 'music') => {
    if (f === undefined) return;
    if (!files.has(f)) {
      err(file, path, 'file/missing', `file ${f} is not in the pack`);
      return;
    }
    if (want === 'image' && !isImage(f)) err(file, path, 'file/type', `${f} should be an image (png, webp or jpg)`);
    if (want === 'audio' && !isAudio(f)) err(file, path, 'file/type', `${f} should be audio (ogg, mp3 or wav)`);
    if (want === 'music' && !isMusic(f)) err(file, path, 'file/type', `${f} should be a MIDI file (.mid)`);
  };

  /** A 3D model: a glTF binary with a clip for each of the animations it is drawn with. */
  const needModel = (file: string, path: string, model: string, anims: string[]) => {
    if (opts.models === false) return;
    const bytes = files.get(model);
    if (!bytes) return err(file, path, 'file/missing', `file ${model} is not in the pack`);
    if (ext(model) !== 'glb') return err(file, path, 'file/type', `${model} should be a glTF binary (.glb)`);
    const g = glbJson(bytes);
    if (!g) return err(file, path, 'model/bad', `${model} is not a glTF binary file`);
    const clips = new Set((g.animations ?? []).map((c) => c.name));
    const want = [...new Set(anims)].filter((n) => !clips.has(n));
    if (want.length) warn(file, path, 'model/no-clip', `${model} has no clip for ${want.map((n) => `"${n}"`).join(', ')}`);
  };

  // Manifest: licenses and entry strings.
  if (manifest) {
    const listed = new Map<string, number>();
    manifest.assets.forEach((a, i) => {
      if (listed.has(a.file)) warn(manifestFile, `/assets/${i}/file`, 'asset/duplicate', `${a.file} is listed twice`);
      listed.set(a.file, i);
      if (!files.has(a.file)) warn(manifestFile, `/assets/${i}/file`, 'asset/missing-file', `${a.file} is listed but not in the pack`);
      if (a.license === 'custom' && !a.attribution) warn(manifestFile, `/assets/${i}/attribution`, 'asset/custom-license', `${a.file} has a custom license; add attribution text that states the terms`);
    });
    for (const f of files.keys()) {
      if (isMedia(f) && !f.split('/').some((s) => s.startsWith('.')) && !listed.has(f)) err(f, '', 'asset/no-license', 'this file has no entry in the manifest assets list; add its license, author and origin');
    }
    // The core library's strings list only fills the manifest's required field.
    if (!library) manifest.strings.forEach((s, i) => need(manifestFile, `/strings/${i}`, 'string', s, strings, 'strings/', 'string'));
    needFile(manifestFile, '/preview', manifest.preview, 'image');
    if (!versionAtLeast(ENGINE_VERSION, manifest.engine_min)) warn(manifestFile, '/engine_min', 'pack/engine', `the pack needs engine ${manifest.engine_min}; this engine is ${ENGINE_VERSION}`);
    for (const [, { file, v }] of strings) if (!manifest.strings.includes(v.id)) warn(file, '/id', 'string/not-listed', `string "${v.id}" is not in the manifest strings list, so players cannot start it`);
    checkStatusBar(manifest);
  }

  /** The status bar's panels, colours and face (manifest status_bar). */
  function checkStatusBar(m: Manifest) {
    const sb = m.status_bar;
    if (!sb) return;
    if (m.hud !== 'status_bar') warn(manifestFile, '/status_bar', 'hud/unused', 'status_bar is set, but hud is not status_bar, so the bar is not shown');
    if (sb.panels) {
      const seen = new Set<string>();
      const total = sb.panels.reduce((n, p) => n + p.width, 0);
      sb.panels.forEach((p, i) => {
        if (seen.has(p.type)) err(manifestFile, `/status_bar/panels/${i}/type`, 'hud/panel-twice', `the bar has two ${p.type} panels`);
        seen.add(p.type);
        if ((p.type === 'ammo' || p.type === 'grenade') && p.width / total < BUTTON_SHARE)
          warn(manifestFile, `/status_bar/panels/${i}/width`, 'hud/small-button', `the ${p.type} panel is a button and is ${Math.round((100 * p.width) / total)}% of the bar; make it at least ${100 * BUTTON_SHARE}% so it is easy to hit`);
      });
      if (m.hud === 'status_bar' && !seen.has('ammo')) warn(manifestFile, '/status_bar/panels', 'hud/no-reload', 'the bar has no ammo panel, which is the reload button: players can only reload with the R key');
      if (m.hud === 'status_bar' && weaponsFile?.grenade && !seen.has('grenade')) warn(manifestFile, '/status_bar/panels', 'hud/no-grenade', 'the pack has grenades, but the bar has no grenade panel to arm them with');
    }
    for (const [k, c] of Object.entries(sb.colors ?? {})) {
      const tint = c && laserTint(c);
      if (tint) warn(manifestFile, `/status_bar/colors/${k}`, 'hud/laser-color', `${c} is a strong ${tint}: the laser detector looks for ${tint} light and may take the bar for a shot`);
    }
    if (sb.face) {
      needSheet(manifestFile, '/status_bar/face/sheet', sb.face.sheet);
      const sh = sheets.get(sb.face.sheet)?.v;
      if (sh && !('healthy' in sh.animations)) err(manifestFile, '/status_bar/face/sheet', 'hud/face-healthy', `sprite sheet "${sh.id}" needs a healthy animation to be a face (and may have hurt, low, pain, grin and dead)`);
    }
  }

  // Sprite sheets: frame numbers and image size.
  for (const [, { file, v: s }] of sheets) {
    needFile(file, '/image', s.image, 'image');
    const frames = s.grid ? s.grid.cols * s.grid.rows : s.frames!.length;
    for (const [name, a] of Object.entries(s.animations)) {
      a.frames.forEach((n, i) => {
        if (n >= frames) err(file, `/animations/${name}/frames/${i}`, 'sheet/frame-range', `frame ${n} does not exist; the sheet has frames 0 to ${frames - 1}`);
      });
    }
    const bytes = files.get(s.image);
    const size = bytes && isImage(s.image) ? imageSize(bytes) : null;
    if (size) {
      if (s.grid && (s.grid.cols * s.grid.frame_w > size.w || s.grid.rows * s.grid.frame_h > size.h)) {
        err(file, '/grid', 'sheet/grid-size', `the grid needs ${s.grid.cols * s.grid.frame_w} x ${s.grid.rows * s.grid.frame_h} pixels; ${s.image} is ${size.w} x ${size.h}`);
      }
      s.frames?.forEach((r, i) => {
        if (r.x + r.w > size.w || r.y + r.h > size.h) err(file, `/frames/${i}`, 'sheet/frame-outside', `frame ${i} reaches past the ${size.w} x ${size.h} image`);
      });
    }
  }

  // Audio and particles.
  for (const [k, s] of Object.entries(audio?.sfx ?? {})) {
    needFile('assets/audio.json', `/sfx/${k}/file`, s.file, 'audio');
    s.variations?.forEach((f, i) => needFile('assets/audio.json', `/sfx/${k}/variations/${i}`, f, 'audio'));
  }
  for (const [k, s] of Object.entries(audio?.music ?? {})) needFile('assets/audio.json', `/music/${k}/file`, s.file, 'music');
  for (const [k, p] of Object.entries(particles?.presets ?? {})) {
    needFile('assets/particles.json', `/presets/${k}/image`, p.image, 'image');
    needSheet('assets/particles.json', `/presets/${k}/sheet`, p.sheet);
  }

  // Actors.
  for (const [, { file, v: a }] of actors) {
    needSheet(file, '/sprite/sheet', a.sprite.sheet);
    for (const [state, anim] of Object.entries(a.animations)) {
      if (Array.isArray(anim)) anim.forEach((n, i) => needAnim(file, `/animations/${state}/${i}`, a.sprite.sheet, n));
      else needAnim(file, `/animations/${state}`, a.sprite.sheet, anim);
    }
    if (a.model !== undefined) needModel(file, '/model', a.model, Object.values(a.animations).flat());
    for (const [k, s] of Object.entries(a.sounds ?? {})) needSfx(file, `/sounds/${k}`, s);
    for (const [k, e] of Object.entries(a.effects ?? {})) needEffect(file, `/effects/${k}`, e);
    needEffect(file, '/explode/effect', a.explode?.effect);
    needSfx(file, '/explode/sfx', a.explode?.sfx);
    if (a.kind === 'object' && a.attack) warn(file, '/attack', 'actor/object-attack', 'objects do not attack; the attack is ignored');
    if (a.attack) {
      needSfx(file, '/attack/telegraph_sfx', a.attack.telegraph_sfx);
      const p = a.attack.projectile;
      if (p) {
        need(file, '/attack/projectile/actor', 'actor', p.actor, actors, 'actors/', 'actor');
        const pa = actors.get(p.actor)?.v;
        if (pa && pa.kind !== 'projectile') err(file, '/attack/projectile/actor', 'actor/projectile-kind', `actor "${p.actor}" is fired as a projectile but its kind is ${pa.kind}`);
        if (a.attack.type === 'telegraph') warn(file, '/attack/projectile', 'actor/unused-projectile', 'the projectile block is ignored for a telegraph attack');
      }
    }
    a.drops?.forEach((d, i) => need(file, `/drops/${i}/pickup`, 'pickup', d.pickup, pickups, 'pickups.json'));
    if (a.drops?.length && a.kind === 'friendly') warn(file, '/drops', 'actor/unused-drops', `a ${a.kind} never dies as a kill, so its drops never fall`);
    if (a.kind === 'friendly' && a.attack) warn(file, '/attack', 'actor/friendly-attack', 'friendly actors do not attack; the attack is ignored');
  }

  // Weapons and pickups.
  if (weaponsFile) {
    weaponsFile.weapons.forEach((w, i) => {
      needFile('weapons.json', `/weapons/${i}/icon`, w.icon, 'image');
      needSfx('weapons.json', `/weapons/${i}/fire_sfx`, w.fire_sfx);
      needEffect('weapons.json', `/weapons/${i}/hit_effect`, w.hit_effect);
    });
    const g = weaponsFile.grenade;
    if (g) {
      needSfx('weapons.json', '/grenade/arm_sfx', g.arm_sfx);
      needSfx('weapons.json', '/grenade/explode_sfx', g.explode_sfx);
      needEffect('weapons.json', '/grenade/effect', g.effect);
    }
  }
  pickupsFile?.pickups.forEach((p, i) => {
    const at = `/pickups/${i}`;
    need('pickups.json', `${at}/weapon`, 'weapon', p.weapon, weapons, 'weapons.json');
    if (p.sprite) {
      needSheet('pickups.json', `${at}/sprite/sheet`, p.sprite.sheet);
      if (p.model) needModel('pickups.json', `${at}/model`, p.model, [p.sprite.animation]);
      needAnim('pickups.json', `${at}/sprite/animation`, p.sprite.sheet, p.sprite.animation);
    } else warn('pickups.json', at, 'pickup/no-sprite', `pickup "${p.id}" has no sprite, so players cannot see it`);
    needSfx('pickups.json', `${at}/collect_sfx`, p.collect_sfx);
    needEffect('pickups.json', `${at}/effect`, p.effect);
    if (p.type !== 'weapon' && p.weapon) warn('pickups.json', `${at}/weapon`, 'pickup/unused-weapon', `weapon is ignored for a ${p.type} pickup`);
    if (p.type !== 'weapon' && p.value === undefined) warn('pickups.json', `${at}/value`, 'pickup/no-value', `a ${p.type} pickup without a value gives nothing`);
  });
  const grenadePickup = pickupsFile?.pickups.findIndex((p) => p.type === 'grenade') ?? -1;
  if (grenadePickup >= 0 && !weaponsFile?.grenade) err('pickups.json', `/pickups/${grenadePickup}`, 'pickup/no-grenade', 'a grenade pickup needs a grenade block in weapons.json');

  // Levels.
  const flagsSet = new Set<string>();
  const choicesByLevel = new Map<string, Map<string, Set<string>>>();
  if (levels.size > LIMITS.levelsPerPack[1]) err(PACK, '', 'limit/levels', `the pack has ${levels.size} levels; the limit is ${LIMITS.levelsPerPack[1]}`);
  else if (levels.size > LIMITS.levelsPerPack[0]) warn(PACK, '', 'limit/levels', `the pack has ${levels.size} levels; keep it to ${LIMITS.levelsPerPack[0]} or fewer`);
  for (const [, { file, v: lv }] of levels) {
    // Two players can play it: its modes take split and it is not a match stage (spec 6.7.1).
    const lvRules = resolveRules(single<Rules>('rules'), lv);
    const twoPlayers = (lv.modes ?? manifest?.modes ?? []).includes('split') && !lvRules.match;
    if (manifest && lv.modes) {
      lv.modes.forEach((m, i) => {
        if (!manifest.modes.includes(m)) warn(file, `/modes/${i}`, 'level/mode', `mode ${m} is not in the manifest modes, so it is never offered`);
      });
    }
    if (lv.scenes.length > LIMITS.scenesPerLevel[1]) err(file, '/scenes', 'limit/scenes', `${lv.scenes.length} scenes; the limit is ${LIMITS.scenesPerLevel[1]}`);
    else if (lv.scenes.length > LIMITS.scenesPerLevel[0]) warn(file, '/scenes', 'limit/scenes', `${lv.scenes.length} scenes; keep it to ${LIMITS.scenesPerLevel[0]} or fewer`);
    need(file, '/music', 'song', lv.music, new Map(Object.entries(audio?.music ?? {})), 'assets/audio.json music');
    if (lv.loadout) {
      need(file, '/loadout/weapon', 'weapon', lv.loadout.weapon, weapons, 'weapons.json');
      if ((lv.loadout.weapon_rounds !== undefined || lv.loadout.weapon_time !== undefined) && !lv.loadout.weapon) warn(file, '/loadout', 'loadout/no-weapon', 'weapon_rounds and weapon_time need a weapon in the loadout');
      if (lv.loadout.grenades && !weaponsFile?.grenade) err(file, '/loadout/grenades', 'loadout/no-grenade', 'grenades in the loadout need a grenade block in weapons.json');
    }
    const sceneIds = new Map<string, number>();
    lv.scenes.forEach((s, si) => {
      if (sceneIds.has(s.id)) err(file, `/scenes/${si}/id`, 'id/duplicate', `scene id "${s.id}" is used twice in this level`);
      sceneIds.set(s.id, si);
    });
    const checkpoints = new Set<string>();
    const choices = new Map<string, Set<string>>();
    choicesByLevel.set(lv.id, choices);
    const edges: number[][] = lv.scenes.map(() => []);
    // The scenes each scene sends play to by a goto (not by running on into the next).
    const sent: Set<number>[] = lv.scenes.map(() => new Set());

    lv.scenes.forEach((s, si) => {
      const at = `/scenes/${si}`;
      s.background.forEach((l, i) => needFile(file, `${at}/background/${i}/image`, l.image, 'image'));
      if (lv.world) {
        if (!s.station) err(file, `${at}/station`, 'world/no-station', 'every scene in a world level needs a station: where the camera stands in the world');
      } else {
        if (!s.background.length) err(file, `${at}/background`, 'scene/no-background', 'a scene needs at least one background layer (or the level needs a world)');
        if (s.station) warn(file, `${at}/station`, 'world/unused-station', 'station is for world levels; it is ignored without a world');
      }
      s.camera.forEach((k, i) => {
        if (i > 0 && k.t <= s.camera[i - 1]!.t) err(file, `${at}/camera/${i}/t`, 'camera/order', `camera key times must increase; ${k.t} comes after ${s.camera[i - 1]!.t}`);
      });
      if (s.camera[0]!.t !== 0) warn(file, `${at}/camera/0/t`, 'camera/start', 'the first camera key should be at t 0');
      s.barriers.forEach((b, bi) => {
        needSheet(file, `${at}/barriers/${bi}/sprite/sheet`, b.sprite.sheet);
        needAnim(file, `${at}/barriers/${bi}/sprite/animation`, b.sprite.sheet, b.sprite.animation);
      });
      const n = s.events.length;
      if (n > LIMITS.eventsPerScene[1]) err(file, `${at}/events`, 'limit/events', `${n} events; the limit is ${LIMITS.eventsPerScene[1]}`);
      else if (n > LIMITS.eventsPerScene[0]) warn(file, `${at}/events`, 'limit/events', `${n} events; keep it to ${LIMITS.eventsPerScene[0]} or fewer`);

      const tags = new Map<string, number>();
      let ends = false;
      const target = (g: string, p: string) => {
        if (g === 'next') { if (si + 1 < lv.scenes.length) edges[si]!.push(si + 1); return; }
        if (g === 'end') return;
        const j = sceneIds.get(g);
        if (j === undefined) {
          const hint = closest(g, sceneIds.keys());
          err(file, p, 'ref/scene', `no scene "${g}" in this level${hint ? `; did you mean "${hint}"?` : ''} (use a scene id, next or end)`);
        } else {
          edges[si]!.push(j);
          sent[si]!.add(j);
        }
      };
      s.events.forEach((e, ei) => {
        const ep = `${at}/events/${ei}`;
        if (s.duration !== undefined && e.t > s.duration) err(file, `${ep}/t`, 'event/after-end', `the event at t ${e.t} comes after the scene ends at ${s.duration}`);
        if (ei > 0 && e.t < s.events[ei - 1]!.t) warn(file, `${ep}/t`, 'event/order', `events should be in time order; t ${e.t} comes after ${s.events[ei - 1]!.t}`);
        if (e.players === 2 && !twoPlayers) warn(file, `${ep}/players`, 'event/players-mode', `players 2: this level never plays with two players (its modes leave out split, or it is a match stage), so this event never happens`);
        const pathOk = (path: { t: number; dwell?: number | undefined; crouch?: boolean | undefined }[], p: string) =>
          path.forEach((pt, i) => {
            if (i > 0 && pt.t < path[i - 1]!.t) err(file, `${p}/${i}/t`, 'path/backwards', `path time ${pt.t} goes back from ${path[i - 1]!.t}`);
            if (pt.crouch && !pt.dwell) warn(file, `${p}/${i}/crouch`, 'path/crouch-no-dwell', 'crouch only shows while stopped; give this point a dwell');
          });
        switch (e.type) {
          case 'spawn':
            need(file, `${ep}/actor`, 'actor', e.actor, actors, 'actors/', 'actor');
            if (e.drop) need(file, `${ep}/drop`, 'pickup', e.drop, pickups, 'pickups.json');
            if (e.path) pathOk(e.path, `${ep}/path`);
            {
              // A flyer that shoots stops at each point of its path long enough to shoot, and goes back and forth.
              const fa = actors.get(e.actor)?.v;
              const stop = e.path && e.path.length > 1 ? flyerStop(fa, fa && sheets.get(fa.sprite.sheet)?.v, lvRules) : null;
              if (stop !== null && e.path) {
                const short = e.path.findIndex((pt) => (pt.dwell ?? 0) < stop);
                if (short >= 0)
                  warn(file, `${ep}/path/${short}/dwell`, 'path/flyer-stop', `${e.actor} shoots only while stopped, so each point of its path needs a dwell of at least ${stop} s (time for its next shot at every difficulty); ${e.path.filter((pt) => (pt.dwell ?? 0) < stop).length} of its ${e.path.length} points have less`);
                if (e.loop !== 'bounce') warn(file, `${ep}/loop`, 'path/flyer-bounce', `${e.actor} flies a path with stops to shoot from: give it loop bounce, so it goes back and forth between them`);
              }
            }
            if (e.placed) {
              const kind = actors.get(e.actor)?.v.kind;
              if (!lv.world || !s.station) warn(file, `${ep}/placed`, 'spawn/placed-flat', 'placed is for 3D world levels; here it appears at its time as usual');
              else if (kind === 'projectile') err(file, `${ep}/placed`, 'spawn/placed-kind', `a projectile cannot be placed in the world; ${e.actor} is fired by an attack`);
            }
            if (e.tag) {
              if (tags.has(e.tag)) err(file, `${ep}/tag`, 'id/duplicate', `tag "${e.tag}" is used twice in this scene`);
              tags.set(e.tag, e.t);
            }
            break;
          case 'move': {
            pathOk(e.path, `${ep}/path`);
            const born = tags.get(e.target);
            if (born === undefined || born > e.t) err(file, `${ep}/target`, 'ref/tag', `no spawn tagged "${e.target}" earlier in this scene`);
            break;
          }
          case 'pickup': {
            need(file, `${ep}/pickup`, 'pickup', e.pickup, pickups, 'pickups.json');
            const pt = pickupsFile?.pickups.find((p) => p.id === e.pickup)?.type;
            if (pt && e.count !== undefined && pt !== 'grenade' && pt !== 'weapon') warn(file, `${ep}/count`, 'pickup/unused-count', `count is for grenade and weapon pickups; it is ignored for a ${pt} pickup`);
            if (pt && e.time !== undefined && pt !== 'weapon') warn(file, `${ep}/time`, 'pickup/unused-time', `time is for weapon pickups; it is ignored for a ${pt} pickup`);
            // Two players each need their own: a pickup for every game wants a two-player copy on the other half, one
            // for one player only (it sits across the middle) wants one on each half.
            if (twoPlayers && e.players !== 2) {
              const copies = s.events.filter((x) => x.type === 'pickup' && x.players === 2 && x.pickup === e.pickup && Math.abs(x.t - e.t) <= 0.5).length;
              const want = e.players === 1 ? 2 : 1;
              if (copies < want)
                warn(file, `${ep}/players`, 'pickup/no-two-player',
                  e.players === 1
                    ? `${e.pickup} is for one player only, and has ${copies} of the 2 two-player copies it needs (players 2, the same pickup within 0.5 s), one squarely on each half`
                    : `${e.pickup} has no two-player copy: with two players only the half it is on can take it. Add the same pickup for two players only (players 2) on the other half; or, if it sits across the middle, set it to one player only and add a two-player one on each half`);
            }
            break;
          }
          case 'checkpoint':
            if (checkpoints.has(e.id)) err(file, `${ep}/id`, 'id/duplicate', `checkpoint id "${e.id}" is used twice in this level`);
            checkpoints.add(e.id);
            break;
          case 'choice': {
            const ids = new Set<string>();
            e.targets.forEach((tg, ti) => {
              const tp = `${ep}/targets/${ti}`;
              if (ids.has(tg.id)) err(file, `${tp}/id`, 'id/duplicate', `target id "${tg.id}" is used twice in this choice`);
              ids.add(tg.id);
              needSheet(file, `${tp}/sprite/sheet`, tg.sprite.sheet);
              needAnim(file, `${tp}/sprite/animation`, tg.sprite.sheet, tg.sprite.animation);
              target(tg.goto, `${tp}/goto`);
              if (tg.sets_flag) flagsSet.add(tg.sets_flag);
            });
            if (e.default !== undefined && !ids.has(e.default)) err(file, `${ep}/default`, 'ref/choice-target', `default "${e.default}" is not one of this choice's targets`);
            if (e.timeout !== undefined && e.default === undefined) err(file, `${ep}/default`, 'choice/no-default', 'a choice with a timeout needs a default target');
            if (e.id) {
              if (choices.has(e.id)) err(file, `${ep}/id`, 'id/duplicate', `choice id "${e.id}" is used twice in this level`);
              choices.set(e.id, ids);
            }
            break;
          }
          case 'hold': {
            if (e.until === 'time' && e.time === undefined) err(file, `${ep}/time`, 'hold/no-time', 'a hold until time needs time');
            if (e.until === 'time' && e.linger !== undefined) warn(file, `${ep}/linger`, 'hold/linger-time', 'linger only applies to a hold until clear: it waits for pickups once the enemies are cleared');
            if (e.until === 'clear' && e.max_hold === undefined) {
              const foes = s.events.some((x) => x.type === 'spawn' && x.t <= e.t && ['enemy', 'boss', 'target'].includes(actors.get(x.actor)?.v.kind ?? ''));
              if (!foes) err(file, ep, 'hold/never-clears', 'this hold waits for the scene to clear, but no enemies spawn before it, and it has no max_hold');
              else warn(file, `${ep}/max_hold`, 'hold/no-max', 'without max_hold, an idle player can stall the level here');
            }
            break;
          }
          case 'sound':
            needSfx(file, `${ep}/sfx`, e.sfx);
            break;
          case 'effect':
            needEffect(file, `${ep}/particle`, e.particle);
            break;
          case 'end_scene':
            ends = true;
            target(e.goto, `${ep}/goto`);
            break;
          case 'message':
            for (const k of ['color', 'outline'] as const) {
              const tint = laserTint(e[k]);
              if (tint) warn(file, `${ep}/${k}`, 'message/laser-color', `${e[k]} is a strong ${tint}: the laser detector looks for ${tint} light and may take the text for a shot`);
            }
            break;
          case 'trigger':
            needSheet(file, `${ep}/sprite/sheet`, e.sprite.sheet);
            needAnim(file, `${ep}/sprite/animation`, e.sprite.sheet, e.sprite.animation);
            if (e.goto !== undefined) target(e.goto, `${ep}/goto`);
            else if (e.now) err(file, `${ep}/now`, 'trigger/now-no-goto', 'now needs a goto to go to');
            if (e.sets_flag) flagsSet.add(e.sets_flag);
            if (e.sfx) needSfx(file, `${ep}/sfx`, e.sfx);
            if (e.effect) needEffect(file, `${ep}/effect`, e.effect);
            if (e.goto === undefined && !e.sets_flag && !e.points) warn(file, ep, 'trigger/does-nothing', 'this trigger has no goto, sets_flag or points, so shooting it does nothing');
            break;
        }
      });
      if (s.timer?.goto !== undefined) target(s.timer.goto, `${at}/timer/goto`);
      if (s.enter?.type === 'move' && si > 0) {
        // A move glides the camera over the same background; with a different one it crossfades instead.
        const same = (a: typeof s.background, b: typeof s.background) => a.length === b.length && a.every((l, i) => l.image === b[i]!.image);
        if (!lv.scenes.some((o, oi) => oi !== si && same(o.background, s.background)))
          warn(file, `${at}/enter/type`, 'enter/move-new-background', 'a move glides over the same background, and no other scene has this one; it will crossfade instead');
      }
      if (!ends && si + 1 < lv.scenes.length) edges[si]!.push(si + 1);
    });
    if (lv.world) worldWays(err, warn, file, lv.scenes, edges, sent);
    if (lv.world) {
      const w = lv.world;
      for (const [k, f] of Object.entries(w.textures ?? {})) if (f) needFile(file, `/world/textures/${k}`, f, 'image');
      if (w.kit !== 'base' && w.floors?.length) warn(file, '/world/floors', 'world/floors-unused', `floors are drawn by the base kit; the ${w.kit} kit ignores them`);
      if (w.kit !== 'base' && w.textures && Object.keys(w.textures).length) warn(file, '/world/textures', 'world/textures-unused', `textures are for the base kit; the ${w.kit} kit ignores them`);
    }
    if (lv.survival) {
      const sv = lv.survival, sp = '/survival';
      sv.arenas.forEach((a, ai) => {
        if (!sceneIds.has(a.scene)) err(file, `${sp}/arenas/${ai}/scene`, 'ref/scene', `no scene "${a.scene}" in this level`);
        if (!a.points.some((p) => !p.air)) err(file, `${sp}/arenas/${ai}/points`, 'survival/no-ground', 'an arena needs points on the ground, not only in the air');
      });
      const kinds = (list: string[], path: string, want: string[], what: string) =>
        list.forEach((a, k) => {
          need(file, `${path}/${k}`, 'actor', a, actors, 'actors/', 'actor');
          const kind = actors.get(a)?.v.kind;
          if (kind && !want.includes(kind)) err(file, `${path}/${k}`, 'survival/kind', `"${a}" is a ${kind}; ${what}`);
        });
      kinds(sv.enemies.map((e) => e.actor), `${sp}/enemies`, ['enemy'], 'the enemies must be enemies');
      kinds(sv.friendlies, `${sp}/friendlies`, ['friendly'], 'these must be friendly');
      kinds(sv.objects, `${sp}/objects`, ['object'], 'these must be objects');
      kinds(sv.bosses, `${sp}/bosses`, ['boss', 'enemy'], 'a boss must be a boss or an enemy');
      if (sv.supply) need(file, `${sp}/supply`, 'pickup', sv.supply, pickups, 'pickups.json');
      if (!sv.enemies.some((e) => e.from_wave === 1)) err(file, `${sp}/enemies`, 'survival/first-wave', 'no enemy can come in the first wave: give one from_wave 1');
    }
    if (lv.quota !== undefined) {
      const n = lv.scenes.reduce((k, s) => k + s.events.filter((e) => e.type === 'spawn' && actors.get(e.actor)?.v.kind === 'target').length, 0);
      if (lv.quota > n) err(file, '/quota', 'level/quota-too-high', `the quota is ${lv.quota}, but only ${n} targets spawn in this level`);
    }
    // Every scene reachable from the first.
    const seen = new Set([0]);
    const stack = [0];
    while (stack.length) for (const j of edges[stack.pop()!]!) if (!seen.has(j)) { seen.add(j); stack.push(j); }
    lv.scenes.forEach((s, si) => {
      if (!seen.has(si)) warn(file, `/scenes/${si}`, 'scene/unreachable', `scene "${s.id}" can never be reached: no scene leads to it`);
    });
  }

  // Strings (campaigns).
  const usedLevels = new Set<string>();
  for (const [, { file, v: st }] of strings) {
    if (st.nodes.length > LIMITS.nodesPerString[1]) err(file, '/nodes', 'limit/nodes', `${st.nodes.length} nodes; the limit is ${LIMITS.nodesPerString[1]}`);
    else if (st.nodes.length > LIMITS.nodesPerString[0]) warn(file, '/nodes', 'limit/nodes', `${st.nodes.length} nodes; keep it to ${LIMITS.nodesPerString[0]} or fewer`);
    const nodes = new Map<string, number>();
    st.nodes.forEach((n, i) => {
      if (nodes.has(n.id)) err(file, `/nodes/${i}/id`, 'id/duplicate', `node id "${n.id}" is used twice`);
      nodes.set(n.id, i);
    });
    need(file, '/start', 'node', st.start, nodes, 'this string');
    const checkCond = (c: Condition, p: string, level: string) => {
      if ('flag' in c && !flagsSet.has(c.flag)) warn(file, `${p}/flag`, 'flag/never-set', `no choice target sets flag "${c.flag}", so this condition is never true`);
      if ('choice' in c) {
        const ch = choicesByLevel.get(level);
        const targets = ch?.get(c.choice.id);
        if (ch && !targets) err(file, `${p}/choice/id`, 'ref/choice', `level "${level}" has no choice with id "${c.choice.id}"`);
        else if (targets && !targets.has(c.choice.target)) err(file, `${p}/choice/target`, 'ref/choice-target', `choice "${c.choice.id}" has no target "${c.choice.target}"`);
      }
      if ('all' in c) c.all.forEach((x, i) => checkCond(x, `${p}/all/${i}`, level));
      if ('any' in c) c.any.forEach((x, i) => checkCond(x, `${p}/any/${i}`, level));
    };
    st.nodes.forEach((n, i) => {
      const np = `/nodes/${i}`;
      usedLevels.add(n.level);
      need(file, `${np}/level`, 'level', n.level, levels, 'levels/', 'level');
      n.next.forEach((l, li) => {
        need(file, `${np}/next/${li}/to`, 'node', l.to, nodes, 'this string');
        if (l.when) checkCond(l.when, `${np}/next/${li}/when`, n.level);
        if (!l.when && li < n.next.length - 1) warn(file, `${np}/next/${li}`, 'string/default-not-last', 'a link with no condition is always taken, so the links after it are never used; put it last');
      });
      if (n.end && n.next.length) warn(file, `${np}/next`, 'string/end-links', 'this is an end node, so its next links are ignored');
      if (!n.end && !n.next.length) err(file, np, 'string/dead-end', `node "${n.id}" has no next links and is not marked end: true`);
      else if (!n.end && n.next.every((l) => l.when)) warn(file, `${np}/next`, 'string/no-default', `node "${n.id}" has no link without a condition; if none is true the campaign ends here`);
    });
    // Reachable from start, and every reachable node can still reach an end.
    const reach = new Set<string>();
    const todo = nodes.has(st.start) ? [st.start] : [];
    while (todo.length) {
      const id = todo.pop()!;
      if (reach.has(id)) continue;
      reach.add(id);
      const n = st.nodes[nodes.get(id)!]!;
      if (!n.end) for (const l of n.next) if (nodes.has(l.to)) todo.push(l.to);
    }
    const finishes = new Set(st.nodes.filter((n) => n.end).map((n) => n.id));
    for (let changed = true; changed; ) {
      changed = false;
      for (const n of st.nodes) if (!finishes.has(n.id) && n.next.some((l) => finishes.has(l.to))) { finishes.add(n.id); changed = true; }
    }
    st.nodes.forEach((n, i) => {
      if (!reach.has(n.id)) warn(file, `/nodes/${i}`, 'string/unreachable', `node "${n.id}" can never be reached from the start`);
      else if (!finishes.has(n.id) && (n.end || n.next.length)) err(file, `/nodes/${i}`, 'string/no-exit', `from node "${n.id}" the campaign can never reach an end node, so it loops forever`);
    });
  }
  for (const [, { file, v }] of levels) if (!usedLevels.has(v.id)) warn(file, '/id', 'level/unused', `level "${v.id}" is in no string, so players cannot reach it`);

  const ok = !messages.some((m) => m.severity === 'error');
  const pack: Pack | null =
    ok && manifest
      ? {
          manifest,
          rules: single<Rules>('rules'),
          weapons: weaponsFile,
          pickups: pickupsFile,
          audio,
          particles,
          sheets: new Map([...sheets].map(([k, x]) => [k, x.v])),
          actors: new Map([...actors].map(([k, x]) => [k, x.v])),
          levels: new Map([...levels].map(([k, x]) => [k, x.v])),
          strings: new Map([...strings].map(([k, x]) => [k, x.v])),
          files,
        }
      : null;
  return { ok: ok && !!manifest, pack, messages };
}

/** Messages as text, grouped by file, errors first, for the checker and the pack test mode. */
/** The world level's ways between stations: arrive_from keys, via points no way uses, branches that run into each other, ways over other stations. */
type Say = (file: string, path: string, code: string, text: string) => void;
function worldWays(
  err: Say,
  warn: Say,
  file: string,
  scenes: readonly { id: string; events: readonly { type: string }[]; station?: { at: [number, number]; via: [number, number][]; arrive_from?: Record<string, { via: [number, number][] }> | undefined } | undefined }[],
  edges: number[][],
  sent: Set<number>[],
) {
  const ids = new Map(scenes.map((s, i) => [s.id, i]));
  const leadsTo = (from: number, to: number) => edges[from]?.includes(to) ?? false;
  scenes.forEach((s, si) => {
    const at = `/scenes/${si}/station`, st = s.station;
    if (!st) return;
    for (const key of Object.keys(st.arrive_from ?? {})) {
      const j = ids.get(key);
      if (j === undefined) {
        const hint = closest(key, ids.keys());
        err(file, `${at}/arrive_from/${key}`, 'ref/scene', `no scene "${key}" in this level${hint ? `; did you mean "${hint}"?` : ''}`);
      } else if (!leadsTo(j, si)) warn(file, `${at}/arrive_from/${key}`, 'world/arrive-from-unused', `scene "${key}" never leads here, so this way is never travelled`);
    }
    if (st.via.length && si > 0 && !leadsTo(si - 1, si))
      warn(file, `${at}/via`, 'world/via-unused', `via is the way here from the scene before in the list ("${scenes[si - 1]!.id}"), which never leads here; put it under arrive_from for the scene that does`);
    // A branch that runs on into the next scene, when a fork sends play to both: it was meant to end with a goto.
    const next = si + 1;
    if (next < scenes.length && leadsTo(si, next) && !sent[si]!.has(next) && sent.some((t, fi) => fi !== si && t.has(si) && t.has(next)))
      warn(file, `/scenes/${si}`, 'world/branch-runs-on', `scene "${s.id}" and "${scenes[next]!.id}" are both branches of one fork, but "${s.id}" has no end_scene, so it runs on into "${scenes[next]!.id}" too; end it with an end_scene goto where the branch rejoins`);
  });
  // A way passing over another scene's station: the camera would drive through where that scene stands.
  scenes.forEach((s, from) => {
    const a = s.station;
    if (!a) return;
    for (const to of new Set(edges[from])) {
      const b = scenes[to]?.station;
      if (!b) continue;
      const via = b.arrive_from?.[s.id]?.via ?? (to === from + 1 ? b.via : []);
      const pts = [a.at, ...via, b.at];
      scenes.forEach((o, oi) => {
        if (oi === from || oi === to || !o.station) return;
        const q = o.station.at;
        if (Math.hypot(q[0] - a.at[0], q[1] - a.at[1]) < 0.5 || Math.hypot(q[0] - b.at[0], q[1] - b.at[1]) < 0.5) return;
        for (let k = 1; k < pts.length; k++) {
          if (segDist(q, pts[k - 1]!, pts[k]!) < 3) {
            warn(file, `/scenes/${to}/station`, 'world/way-over-station', `the way from "${s.id}" to "${scenes[to]!.id}" passes over the station of "${o.id}"; add via points around it`);
            return;
          }
        }
      });
    }
  });
}

function segDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}

export function formatMessages(messages: PackMessage[]): string {
  const byFile = new Map<string, PackMessage[]>();
  for (const m of messages) byFile.set(m.file, [...(byFile.get(m.file) ?? []), m]);
  const out: string[] = [];
  for (const f of [...byFile.keys()].sort((a, b) => (a === PACK ? -1 : b === PACK ? 1 : a.localeCompare(b)))) {
    out.push(f);
    const ms = byFile.get(f)!.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
    for (const m of ms) out.push(`  ${m.severity === 'error' ? 'error  ' : 'warning'} ${m.path || '/'}  ${m.text}  [${m.code}]`);
  }
  return out.join('\n');
}

/** A status bar button's least share of the bar's width. */
export const BUTTON_SHARE = 0.1;

/** Whether a colour is a strong red or green, the colours of laser dots the detector looks for. */
export function laserTint(hex: string): 'red' | 'green' | null {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (r > 150 && r > 1.6 * Math.max(g, b)) return 'red';
  if (g > 150 && g > 1.6 * Math.max(r, b)) return 'green';
  return null;
}
