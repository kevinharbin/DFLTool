/**
 * Reading packs from disk (Node only: the checker, the art scripts' checks and tests). A pack folder
 * beside a core/ folder (as under packs/) gets the core items it uses merged in, as the game does.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { CORE_ID, withCore } from './core.ts';
import type { PackFiles } from './validate.ts';

/** Every file under the folder, by path inside it. */
export function readFiles(dir: string): PackFiles {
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

/** The core library beside a pack folder, or none. */
export function coreFor(dir: string): PackFiles {
  const core = join(dirname(dir), CORE_ID);
  return basename(dir) !== CORE_ID && existsSync(join(core, 'manifest.json')) ? readFiles(core) : new Map();
}

/**
 * A pack folder as the game loads it: its own files, with the core items it uses (unless core is false).
 * extra: files put in the pack first (JSON values are written out), so what they name comes from core too.
 */
export function readPackDir(dir: string, opts: { core?: boolean; extra?: Record<string, unknown> } = {}): PackFiles {
  const own = readFiles(dir);
  for (const [f, v] of Object.entries(opts.extra ?? {})) own.set(f, v instanceof Uint8Array ? v : new TextEncoder().encode(JSON.stringify(v)));
  return opts.core === false ? own : withCore(own, coreFor(dir));
}
