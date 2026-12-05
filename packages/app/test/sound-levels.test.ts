// Every sound the engine asks for by name has a level, so none plays at the raw, unlevelled volume.
import type { Outgoing } from '@dfl/engine';
import { describe, expect, it } from 'vitest';
import { SYNTH_LEVEL_DB } from '../src/play/foley.ts';

type ToneName = Extract<Outgoing, { type: 'tone' }>['name'];
// Listed in full so a new tone name fails to compile here until it is added.
const TONES: Record<ToneName, true> = { shot: true, empty: true, reload: true, reloaded: true, hurt: true, collect: true, arm: true, disarm: true, toss: true, explode: true, whiz: true, beep: true };

describe('built-in sound levels', () => {
  it('cover every tone the engine plays, and only those', () => {
    expect(Object.keys(SYNTH_LEVEL_DB).sort()).toEqual(Object.keys(TONES).sort());
  });
});
