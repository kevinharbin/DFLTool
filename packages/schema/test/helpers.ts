import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PackFiles } from '../src/index.ts';

export const SAMPLE = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));

export function readDir(dir: string): PackFiles {
  const files: PackFiles = new Map();
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.set(relative(dir, p).split(sep).join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  return files;
}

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
