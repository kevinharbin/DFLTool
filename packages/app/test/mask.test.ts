import { describe, expect, it } from 'vitest';
import { KEEP_MS, seenEnough } from '../src/laser/mask.ts';

describe('the content mask', () => {
  it('knows nothing until it has seen most of KEEP_MS: a level just shown is all busy', () => {
    expect(seenEnough([], 1000)).toBe(false);
    // Canyon Run, 2026-12-30: the barrel's strike came about 0.4 s after the press that started the level.
    expect(seenEnough([{ at: 0 }, { at: 33 }], 300)).toBe(false);
    expect(seenEnough([{ at: 0 }], KEEP_MS)).toBe(true);
  });
});
