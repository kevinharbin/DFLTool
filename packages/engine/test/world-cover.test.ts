// World levels: every enemy on the ground can be shot where it first stands. Some of its body shows past the
// props, seen from the scene's station, so a player is never left with an enemy no shot can reach.
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { hiddenStarts } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

function demo(): Pack {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const files = readPackDir(dir);
  return validatePack(files).pack!;
}

describe('world levels: enemies in the open', () => {
  const pack = demo();
  for (const id of ['canyon-run', 'hangar-turns', 'city-blocks'])
    it(`${id}: no enemy starts fully behind a prop`, () => {
      expect(hiddenStarts(pack, pack.levels.get(id)!).map((p) => p.text)).toEqual([]);
    });
});
