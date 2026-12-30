import { describe, expect, it } from 'vitest';
import { seenEnough } from '../src/laser/mask.ts';

describe('the content mask', () => {
  it('knows nothing until it has seen most of 0.8 s: a level just shown is all busy', () => {
    expect(seenEnough([], 1000)).toBe(false);
    // Canyon Run, 2026-12-30: the barrel's strike came about 0.4 s into the level.
    expect(seenEnough([{ at: 0 }, { at: 33 }], 400)).toBe(false);
    expect(seenEnough([{ at: 0 }], 790)).toBe(true);
  });
});
