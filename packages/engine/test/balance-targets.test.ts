// Our levels are made to the balance targets (README "Balance score"): with two players, each level at
// least 99 and each scene at least 95; one player's layout at least 85. Survival levels and match stages
// have no fixed layout to score.
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolveRules, validatePack, type Pack } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { describe, expect, it } from 'vitest';
import { BALANCE_TARGETS, balanceReport, hasBalance } from '../src/index.ts';

const PACKS = fileURLToPath(new URL('../../../packs', import.meta.url));
const levels: [string, Pack, boolean][] = [];
for (const dir of readdirSync(PACKS).filter((d) => d !== 'core' && existsSync(`${PACKS}/${d}/manifest.json`))) {
  const pack = validatePack(readPackDir(`${PACKS}/${dir}`)).pack!;
  for (const [id, level] of pack.levels) if (!level.survival && !resolveRules(pack.rules, level).match) levels.push([`${dir}/${id}`, pack, hasBalance(pack, level)]);
}

describe('balance targets', () => {
  it.each(levels.filter(([, , two]) => two))('%s: two players, the level and every scene', (name, pack) => {
    const r = balanceReport(pack, name.split('/')[1]!);
    expect(r.score).toBeGreaterThanOrEqual(BALANCE_TARGETS.level);
    expect(r.scenes.filter((s) => s.score < BALANCE_TARGETS.scene)).toEqual([]);
  });

  it.each(levels)('%s: one player\'s layout', (name, pack) => {
    expect(balanceReport(pack, name.split('/')[1]!, 1).score).toBeGreaterThanOrEqual(BALANCE_TARGETS.oneLevel);
  });
});
