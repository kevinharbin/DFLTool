/**
 * Balances the layout of each level in a pack folder between the two halves (README "Balance score"):
 * moves some one-player spawns and pickups across where a scene leans to one side, and gives each
 * unpaired one a mirrored copy for two players only. Prints what it would change; --write saves it.
 * Usage: pnpm balance-layout packs/hangar-demo [level id ...] [--write] [--no-flip]
 * Survival levels are left out; a level two never play gets no two-player copies. In a world level, nothing
 * is moved or copied to where it would stand in a prop, the set's rock or walls, walk through one, or be
 * hidden where it stands (the editor's scene check and the built-in levels' tests): a copy is nudged
 * sideways until it fits, or left out and said so. (It lives with the app for the scene check, which
 * needs the world the app builds.)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { formatMessages, resolveRules, schemas, validatePack, type Level } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { balanceLayout, BALANCE_TARGETS, hiddenStarts, measureBalance, walkProblems } from '@dfl/engine';
import { checkScene } from '../src/editor/scene-check.ts';
import { buildWorld, type WorldPlan } from '../src/world/build.ts';

// The world builder paints a few canvas textures: a stand-in canvas is enough for its plan.
const ctx: unknown = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
(globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };

const args = process.argv.slice(2);
const [dir, ...only] = args.filter((a) => !a.startsWith('--'));
if (!dir) {
  console.error('Usage: pnpm balance-layout <pack folder> [level id ...] [--write] [--no-flip]');
  process.exit(2);
}
const root = resolve(process.env.INIT_CWD ?? process.cwd(), dir);
const r = validatePack(readPackDir(root));
if (!r.ok || !r.pack) {
  console.error(`${dir}: the pack has errors; fix them first (pnpm check-pack ${dir}).`);
  console.error(formatMessages(r.messages.filter((m) => m.severity === 'error')));
  process.exit(1);
}
const pack = r.pack;
for (const [id, level] of pack.levels) {
  if ((only.length && !only.includes(id)) || level.survival) continue;
  const rules = resolveRules(pack.rules, level);
  if (rules.match) continue;
  const file = join(root, 'levels', `${id}.json`);
  const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const two = (level.modes ?? pack.manifest.modes).includes('split');
  // The one-player score of a scene, as the level stands now (normal difficulty).
  const oneScore = (scene: number) => {
    const lv = schemas.level.parse(json) as Level;
    const p = { ...pack, levels: new Map(pack.levels).set(id, lv) };
    return measureBalance(p, id, 'normal', 1, scene).run.sceneScores.find((x) => x.scene === scene)?.score ?? 100;
  };
  // The one-player score of the whole level, the lowest of the difficulties' scores.
  const oneLevelScore = () => {
    const lv = schemas.level.parse(json) as Level;
    const p = { ...pack, levels: new Map(pack.levels).set(id, lv) };
    return Math.min(...(['easy', 'normal', 'hard'] as const).map((d) => measureBalance(p, id, d, 1).run.score));
  };
  // Whether these events stand where they can: the world's props, set and buildings do not change with the events.
  const plan = level.world ? (buildWorld(level).userData.plan as WorldPlan) : null;
  const placementOk = (scene: number, events: number[]) => {
    if (!level.world) return true;
    const lv = schemas.level.parse(json) as Level;
    const p = { ...pack, levels: new Map(pack.levels).set(id, lv) };
    const bad = new Set([
      ...checkScene(p, lv, scene, plan).filter((m) => m.severity === 'error').map((m) => m.event),
      ...walkProblems(p, lv, scene).map((m) => m.event),
      ...hiddenStarts(p, lv, scene).map((m) => m.event),
    ]);
    return events.every((i) => !bad.has(i));
  };
  const changes = balanceLayout(json, {
    placementOk,
    flip: !args.includes('--no-flip'),
    oneScore,
    oneTarget: BALANCE_TARGETS.oneScene,
    oneLevelScore,
    oneLevelTarget: BALANCE_TARGETS.oneLevel + 3,
    copies: two,
    kindOf: (e) => {
      if (e.type === 'pickup') return 'pickup';
      const k = pack.actors.get(e.actor as string)?.kind;
      return k === 'enemy' || k === 'boss' || k === 'target' ? 'enemy' : k === 'friendly' ? 'friendly' : null;
    },
  });
  console.log(`${id}: ${changes.length ? `${changes.length} change${changes.length === 1 ? '' : 's'}` : 'balanced'}`);
  for (const c of changes) console.log(`  ${c.text}`);
  if (args.includes('--write') && changes.length) writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
}
