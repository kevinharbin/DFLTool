import { fileURLToPath } from 'node:url';
import type { PackFiles } from '../src/index.ts';
import { readPackDir } from '../src/node.ts';

export const SAMPLE = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));

/** A pack folder as the game loads it: with the core items it uses (core false: its own files alone). */
export const readDir = (dir: string, core = true): PackFiles => readPackDir(dir, { core });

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
