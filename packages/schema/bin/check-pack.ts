/**
 * Checks a pack folder and prints the validator's messages grouped by file.
 * Usage: pnpm check-pack packs/hangar-demo [--json]
 * Exits 1 when there are errors.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { formatMessages, validatePack, type PackFiles } from '../src/index.ts';

export function readPackDir(dir: string): PackFiles {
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

const args = process.argv.slice(2);
const dirs = args.filter((a) => !a.startsWith('--'));
if (!dirs.length) {
  console.error('Usage: pnpm check-pack <pack folder> [--json]');
  process.exit(2);
}
let failed = false;
for (const d of dirs) {
  const r = validatePack(readPackDir(resolve(process.env.INIT_CWD ?? process.cwd(), d)));
  if (args.includes('--json')) console.log(JSON.stringify({ pack: d, ok: r.ok, messages: r.messages }, null, 2));
  else {
    const e = r.messages.filter((m) => m.severity === 'error').length, w = r.messages.length - e;
    console.log(`${d}: ${r.ok ? 'OK' : 'FAILED'}, ${e} error${e === 1 ? '' : 's'}, ${w} warning${w === 1 ? '' : 's'}`);
    if (r.messages.length) console.log(formatMessages(r.messages));
  }
  failed ||= !r.ok;
}
process.exit(failed ? 1 : 0);
