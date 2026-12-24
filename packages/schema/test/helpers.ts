import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PackFiles } from '../src/index.ts';
import { readPackDir } from '../src/node.ts';

export const SAMPLE = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));

const fixture = (f: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${f}`, import.meta.url)));
const sampleManifest = JSON.parse(readFileSync(`${SAMPLE}/manifest.json`, 'utf8'));

/**
 * The flat-picture level the tests use (level-1) with a string of its own, put into the Hangar Demo's
 * files: it is in no pack. With it come the core pictures that flat test levels use.
 */
export const FLAT: Record<string, Uint8Array | object> = {
  'levels/level-1.json': fixture('level-1.json'),
  'strings/flat-test.json': fixture('flat-test.json'),
  'manifest.json': { ...sampleManifest, strings: [...sampleManifest.strings, 'flat-test'] },
};

/** A pack folder as the game loads it: with the core items it uses (core false: its own files alone). The sample pack gets FLAT. */
export const readDir = (dir: string, core = true): PackFiles => readPackDir(dir, { core, extra: dir === SAMPLE ? FLAT : {} });

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests poke at arbitrary JSON
type Json = any;

/** A copy of the sample pack with one JSON file changed. */
export function edited(file: string, change: (json: Json) => void, base = readDir(SAMPLE)): PackFiles {
  const files = new Map(base);
  const json = JSON.parse(new TextDecoder().decode(files.get(file)!));
  change(json);
  files.set(file, new TextEncoder().encode(JSON.stringify(json)));
  return files;
}
