// The status bar HUD: where the picture goes with the bar under it, and which panels are buttons.
import { describe, expect, it } from 'vitest';
import { BAR, barButton, barPicture, PANELS } from '../src/play/statusbar.ts';

const hud = (over: Record<string, unknown> = {}) => ({ shotsOnly: false, grenadeMax: 3, ...over }) as unknown as Parameters<typeof barButton>[2];

describe('status bar', () => {
  it('fits the picture and the bar in the window, picture 16:9', () => {
    for (const [W, H] of [[1920, 1080], [1280, 800], [800, 1200], [3000, 1000]] as const) {
      const P = barPicture(W, H);
      expect(P.w / P.h).toBeCloseTo(16 / 9);
      expect(P.x).toBeGreaterThanOrEqual(-1e-9);
      expect(P.y).toBeGreaterThanOrEqual(-1e-9);
      expect(P.x + P.w).toBeLessThanOrEqual(W + 1e-9);
      expect(P.y + P.h * (1 + BAR)).toBeLessThanOrEqual(H + 1e-9);
      // It fills the window one way or the other.
      expect(Math.max(P.w / W, (P.h * (1 + BAR)) / H)).toBeCloseTo(1);
    }
  });

  it('the ammo panel reloads, the grenade panel arms; the rest and the picture are not buttons', () => {
    const y = 1 + BAR / 2;
    expect(barButton(0.95, y, hud())).toBe('reload');
    expect(barButton(0.05, y, hud())).toBe('grenade');
    expect(barButton((PANELS.health[0] + PANELS.health[1]) / 2, y, hud())).toBe('bar');
    expect(barButton(0.05, 0.95, hud())).toBe(null);
    expect(barButton(0.05, 1 + BAR + 0.01, hud())).toBe(null);
    expect(barButton(0.05, y, hud({ grenadeMax: 0 }))).toBe('bar');
    expect(barButton(0.95, y, hud({ shotsOnly: true }))).toBe('bar');
  });

  it('the panels run edge to edge without gaps', () => {
    const p = Object.values(PANELS);
    expect(p[0]![0]).toBe(0);
    expect(p.at(-1)![1]).toBe(1);
    for (let i = 1; i < p.length; i++) expect(p[i]![0]).toBe(p[i - 1]![1]);
  });
});
