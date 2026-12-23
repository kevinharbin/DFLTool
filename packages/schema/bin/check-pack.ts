/**
 * Checks a pack folder and prints the validator's messages grouped by file.
 * Usage: pnpm check-pack packs/hangar-demo [--json]
 * A pack folder beside packs/core is checked with the core items it uses, as the game loads it.
 * Exits 1 when there are errors.
 */
import { resolve } from 'node:path';
import { formatMessages, validatePack } from '../src/index.ts';
import { readPackDir } from '../src/node.ts';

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
