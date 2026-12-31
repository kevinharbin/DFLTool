// Adding a designer's own files to a pack from the editor: pictures, sounds and 3D models, each put in its
// folder and listed in the manifest with its credit (and a sound in assets/audio.json under an id).
import { toId } from '@dfl/schema';
import type { PackFiles } from '../packio.ts';

export type AssetKind = 'image' | 'sound' | 'model';
/** The file types the pack takes, for a file picker. MIDI songs have their own button (a level's music). */
export const ASSET_ACCEPT = '.png,.webp,.jpg,.jpeg,.ogg,.mp3,.wav,.glb';
const KINDS: Record<string, AssetKind> = { png: 'image', webp: 'image', jpg: 'image', jpeg: 'image', ogg: 'sound', mp3: 'sound', wav: 'sound', glb: 'model' };
const FOLDERS: Record<AssetKind, string> = { image: 'assets/images/', sound: 'assets/audio/', model: 'assets/models/' };

/** A place in the pack that Add file can write to: under assets/, in id-like names, ending in a type the pack takes. */
const PATH_RE = new RegExp(`^assets\\/(?:[a-z0-9_-]+\\/)*[a-z0-9_-]+\\.(${Object.keys(KINDS).filter((x) => x !== 'jpeg').join('|')})$`);
export const validAssetPath = (path: string) => PATH_RE.test(path);

const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
export const assetKind = (name: string): AssetKind | null => KINDS[extOf(name)] ?? null;
/** A file's name without its folder and type, as an id: lower case, digits, hyphens and underscores. */
export const baseId = (name: string) => toId(name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '')).replace(/^[_-]+|[_-]+$/g, '') || 'file';

/** Where a file goes in the pack: its folder by type, its name as an id, and .jpeg written .jpg. */
export function assetPath(name: string): string | null {
  const kind = assetKind(name);
  if (!kind) return null;
  const ext = extOf(name) === 'jpeg' ? 'jpg' : extOf(name);
  return `${FOLDERS[kind]}${baseId(name)}.${ext}`;
}

export interface Credit {
  author: string;
  /** An SPDX identifier such as CC0-1.0. */
  license: string;
  origin: 'human' | 'ai' | 'unknown';
  /** Where it is from: a link or a name. */
  source?: string;
  /** A credit line in full, such as Music "Title" by Name. */
  attribution?: string;
}

const dec = new TextDecoder(), enc = new TextEncoder();
/** A pack file's JSON, or null when the file is missing or does not parse (the pack check reports that). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- pack JSON, edited in place
export const readJson = (files: PackFiles, path: string): any => {
  try {
    return files.has(path) ? JSON.parse(dec.decode(files.get(path))) : null;
  } catch {
    return null;
  }
};
const writeJson = (files: PackFiles, path: string, j: unknown) => files.set(path, enc.encode(JSON.stringify(j, null, 2) + '\n'));

/**
 * Puts a file in the pack at `file` (from assetPath), lists it in manifest.json's assets with its credit (in
 * place of an entry for the same file), and gives a sound an id in assets/audio.json. Returns the paths it
 * wrote, to save. A manifest that cannot be read is left alone (the pack check already reports it).
 */
export function addAsset(files: PackFiles, file: string, bytes: Uint8Array, credit: Credit, sfxId?: string): string[] {
  const changed = [file];
  files.set(file, bytes);
  const m = readJson(files, 'manifest.json');
  if (m) {
    const entry: { file: string } & Record<string, string> = { file, license: credit.license, author: credit.author, origin: credit.origin };
    if (credit.attribution) entry.attribution = credit.attribution;
    if (credit.source) entry.source = credit.source;
    const list: { file: string }[] = Array.isArray(m.assets) ? m.assets : (m.assets = []);
    const at = list.findIndex((x) => x.file === file);
    if (at >= 0) list[at] = entry;
    else list.push(entry);
    writeJson(files, 'manifest.json', m);
    changed.push('manifest.json');
  }
  if (sfxId && assetKind(file) === 'sound') {
    const AUDIO = 'assets/audio.json';
    const a = readJson(files, AUDIO) ?? { schema: 1, id: 'audio', sfx: {} };
    a.sfx ??= {};
    a.sfx[sfxId] = { ...(a.sfx[sfxId] ?? {}), file };
    writeJson(files, AUDIO, a);
    changed.push(AUDIO);
  }
  return changed;
}

/**
 * The shares of a picture's visible pixels (RGBA, alpha over half) that are a strong red or a strong green,
 * by the pack check's own rule for colours: the laser detector reads red, and green dots, as shots.
 */
export function tintShare(rgba: Uint8ClampedArray | Uint8Array): { red: number; green: number } {
  let seen = 0, red = 0, green = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue;
    seen++;
    // laserTint's rule, on the numbers (a picture has millions of pixels).
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
    if (r > 150 && r > 1.6 * Math.max(g, b)) red++;
    else if (g > 150 && g > 1.6 * Math.max(r, b)) green++;
  }
  return seen ? { red: red / seen, green: green / seen } : { red: 0, green: 0 };
}
