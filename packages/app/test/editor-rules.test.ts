// The Rules dialog's files: weapons, the grenade and particle effects put into the pack's own files.
import { readFileSync } from 'node:fs';
import { schemas } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { effectProblems, newEffect, newWeapon, rulesProblems, weaponProblems, withEntry, withGrenade, withoutEntry, withSounds } from '../src/editor/rules-form.ts';

const core = (f: string) => JSON.parse(readFileSync(new URL(`../../../packs/core/${f}`, import.meta.url), 'utf8'));

describe('the Rules dialog', () => {
  it('puts a new weapon and a copy of a core one in the pack’s weapons.json', () => {
    const shotgun = { ...core('weapons.json').weapons.find((w: { id: string }) => w.id === 'shotgun'), pellets: 9 };
    let f = withEntry(null, 'weapon', 'shotgun', shotgun);
    f = withEntry(f, 'weapon', 'zapper', { ...newWeapon('zapper'), blast: { radius: 0.1, damage: 2, effect: undefined } });
    expect(schemas.weapons.safeParse(f).success).toBe(true);
    expect((f.weapons as { id: string }[]).map((w) => w.id)).toEqual(['shotgun', 'zapper']);
    // Empty parts are left out.
    expect((f.weapons as { blast: object }[])[1]!.blast).toEqual({ radius: 0.1, damage: 2 });
    // Replaced in place, and taken out.
    f = withEntry(f, 'weapon', 'shotgun', { ...shotgun, pellets: 4 });
    expect((f.weapons as { pellets?: number }[])[0]!.pellets).toBe(4);
    expect((withoutEntry(f, 'weapon', 'shotgun').weapons as { id: string }[]).map((w) => w.id)).toEqual(['zapper']);
  });

  it('gives the pack a grenade, and takes it away', () => {
    const g = core('weapons.json').grenade;
    const f = withGrenade(null, g);
    expect(schemas.weapons.safeParse(f).success).toBe(true);
    expect('grenade' in withGrenade(f, null)).toBe(false);
  });

  it('puts particle effects in assets/particles.json', () => {
    let f = withEntry(null, 'effect', 'glitter', newEffect('assets/images/spark.png'));
    f = withEntry(f, 'effect', 'spark', { ...core('assets/particles.json').presets.spark, count: 12 });
    expect(schemas.particles.safeParse(f).success).toBe(true);
    expect(Object.keys(f.presets as object)).toEqual(['glitter', 'spark']);
    expect(Object.keys(withoutEntry(f, 'effect', 'glitter').presets as object)).toEqual(['spark']);
  });

  it('says what is wrong', () => {
    expect(weaponProblems({ name: '' })).toHaveLength(2);
    expect(weaponProblems(newWeapon('x'))).toEqual([]);
    expect(effectProblems({ count: 0, lifetime: 0 })).toHaveLength(3);
    expect(rulesProblems({ combo_steps: [{ at: 5, mult: 2 }], player: { magazine: 40 } })).toHaveLength(2);
  });

  it('sets a sound’s volume and other takes in assets/audio.json, keeping the songs', () => {
    const a = { schema: 1, id: 'audio', sfx: { old: { file: 'assets/audio/old.ogg' } }, music: { theme: { file: 'assets/music/t.ogg' } } };
    const f = withSounds(a, { pistol: { file: 'assets/audio/p.ogg', volume: 0.5, variations: ['assets/audio/p2.ogg'] }, old: null, full: { file: 'assets/audio/f.ogg', volume: 1, variations: [] } });
    expect(schemas.audio.safeParse(f).success).toBe(true);
    expect(f.sfx).toEqual({ pistol: { file: 'assets/audio/p.ogg', volume: 0.5, variations: ['assets/audio/p2.ogg'] }, full: { file: 'assets/audio/f.ogg' } });
    expect(f.music).toEqual(a.music);
  });
});
