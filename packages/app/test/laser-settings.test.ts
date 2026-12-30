import { describe, expect, it } from 'vitest';
import { DEFAULT_LASER, keptSettings, pressesMenu } from '../src/laser/input.ts';

describe('kept laser settings', () => {
  it('the largest spot is 200 px: a projector hit with its glow passes 60', () => {
    expect(DEFAULT_LASER.maxArea).toBe(200);
  });
  it('a kept 60 (the old default, which has no setting) moves to the new default; the rest stays', () => {
    expect(keptSettings({ ...DEFAULT_LASER, maxArea: 60, threshold: 52 })).toEqual({ ...DEFAULT_LASER, threshold: 52 });
    expect(keptSettings({ ...DEFAULT_LASER, maxArea: 120 }).maxArea).toBe(120);
  });
});

describe('menu presses', () => {
  it('need a pulse well over the threshold: the faint false strikes of a play log do not press, its menu shots do', () => {
    // Play log of 2026-12-30 at threshold 18: false strikes peaked at 19 to 22, real shots at 35 and up.
    for (const p of [19, 20, 22]) expect(pressesMenu(p, 18)).toBe(false);
    for (const p of [35, 74, 200]) expect(pressesMenu(p, 18)).toBe(true);
  });
});
