// The pickup form's entry: made new, merged into an existing one, and put in the pack's pickups.json.
import { readFileSync } from 'node:fs';
import { schemas } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { pickupEntry, pickupProblems, withPickup, type PickupSpec } from '../src/editor/pickup-form.ts';

const spec: PickupSpec = { id: 'medkit', type: 'health', value: 30, sprite: { sheet: 'medkit-sheet', animation: 'idle' }, height: 0.08, lifetime: 8, points: 100 };
const anims = (s: string) => (s === 'medkit-sheet' ? ['idle'] : undefined);

describe('the pickup form', () => {
  it('makes a new entry the schema takes, with defaults left out', () => {
    const e = pickupEntry({ ...spec, collect_sfx: 'pickup' });
    expect(e).toEqual({ id: 'medkit', type: 'health', value: 30, sprite: { sheet: 'medkit-sheet', animation: 'idle' }, lifetime: 8, collect_sfx: 'pickup' });
    expect(schemas.pickups.safeParse(withPickup(null, e)).success).toBe(true);
    // A weapon pickup has a weapon and no value.
    expect(pickupEntry({ ...spec, type: 'weapon', weapon: 'shotgun' })).toMatchObject({ type: 'weapon', weapon: 'shotgun' });
    expect('value' in pickupEntry({ ...spec, type: 'weapon', weapon: 'shotgun' })).toBe(false);
  });

  it('edits an existing entry and keeps what the form does not show', () => {
    const core = JSON.parse(readFileSync(new URL('../../../packs/core/pickups.json', import.meta.url), 'utf8'));
    const base = core.pickups.find((p: { id: string }) => p.id === 'health-pack');
    const withMore = { ...base, effect: 'sparkle', later_field: 1 };
    const e = pickupEntry({ ...spec, id: 'health-pack', value: 40, sprite: base.sprite, lifetime: base.lifetime, model: base.model, collect_sfx: base.collect_sfx, effect: 'sparkle' }, withMore);
    expect(e).toEqual({ ...withMore, value: 40 });
    // The effect is the form's to change.
    expect('effect' in pickupEntry({ ...spec, id: 'health-pack', sprite: base.sprite }, withMore)).toBe(false);
  });

  it('puts the entry in place of one of the same id, or adds it', () => {
    const file = { schema: 1, id: 'pickups', pickups: [{ id: 'a' }, { id: 'medkit', old: true }] };
    expect(withPickup(file, { id: 'medkit' }).pickups).toEqual([{ id: 'a' }, { id: 'medkit' }]);
    expect(withPickup(file, { id: 'b' }).pickups).toHaveLength(3);
    expect(file.pickups).toHaveLength(2);
  });

  it('says what is missing', () => {
    expect(pickupProblems(spec, anims)).toEqual([]);
    expect(pickupProblems({ ...spec, type: 'weapon', value: undefined, sprite: { sheet: 'medkit-sheet', animation: 'spin' } }, anims)).toEqual(['A weapon pickup needs a weapon.', 'The sheet has no animation spin.']);
    expect(pickupProblems({ ...spec, value: undefined, sprite: { sheet: 'x', animation: 'idle' } }, anims)).toEqual(['Say how much health it gives.', 'Pick its sprite sheet.']);
  });
});
