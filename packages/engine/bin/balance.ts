/**
 * Prints the two-player balance score (spec 6.9) of each level in a pack folder that plays on a split
 * screen, with its warnings and suggestions.
 * Usage: pnpm balance packs/hangar-demo [level id ...] [--json]
 * A pack folder beside packs/core is read with the core items it uses, as the game loads it.
 * Exits 1 when the pack has errors.
 */
import { resolve } from 'node:path';
import { formatMessages, validatePack } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { BALANCE_LABELS, BALANCE_WEIGHTS, balanceReport, hasBalance, type BalanceMetric } from '../src/index.ts';

const args = process.argv.slice(2);
const [dir, ...only] = args.filter((a) => !a.startsWith('--'));
if (!dir) {
  console.error('Usage: pnpm balance <pack folder> [level id ...] [--json]');
  process.exit(2);
}
const r = validatePack(readPackDir(resolve(process.env.INIT_CWD ?? process.cwd(), dir)));
if (!r.ok || !r.pack) {
  console.error(`${dir}: the pack has errors; fix them first (pnpm check-pack ${dir}).`);
  console.error(formatMessages(r.messages.filter((m) => m.severity === 'error')));
  process.exit(1);
}
const pack = r.pack;
const json: unknown[] = [];
for (const [id, level] of pack.levels) {
  if (only.length && !only.includes(id)) continue;
  if (!hasBalance(pack, level)) {
    if (!args.includes('--json')) console.log(`${id}: no balance score (${level.survival ? 'a survival level' : 'not a split-screen level'})`);
    continue;
  }
  const b = balanceReport(pack, id);
  if (args.includes('--json')) {
    json.push({ level: id, ...b });
    continue;
  }
  console.log(`${id}: ${b.score} of 100, ${b.band} (${b.runs.map((x) => `${x.difficulty} ${x.score}`).join(', ')})`);
  const m = b.runs[1]!.metrics;
  for (const k of Object.keys(BALANCE_WEIGHTS) as BalanceMetric[])
    console.log(`  ${BALANCE_LABELS[k].padEnd(24)} left ${String(Math.round(m[k].left)).padStart(5)}  right ${String(Math.round(m[k].right)).padStart(5)}  even ${String(Math.round(m[k].ratio * 100)).padStart(3)}%`);
  for (const w of b.warnings) console.log(`  warning: ${w.text}`);
  for (const s of b.suggestions) console.log(`  try: ${s.text}`);
}
if (args.includes('--json')) console.log(JSON.stringify(json, null, 2));
