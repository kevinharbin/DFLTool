// The status bar HUD: where the picture goes with the bar under it, the panels a pack chooses, which are
// buttons, and what the face shows.
import { describe, expect, it } from 'vitest';
import { BAR, barButton, barLayout, barPicture, faceWants, panelPoint } from '../src/play/statusbar.ts';

type Hud = Parameters<typeof barButton>[2];
const hud = (over: Record<string, unknown> = {}) => ({ shotsOnly: false, grenadeMax: 3, health: 100, healthMax: 100, showHealth: true, ...over }) as unknown as Hud;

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

  it('by default: grenade on the left, ammo on the right, edge to edge', () => {
    const L = barLayout();
    expect(L.map((p) => p.type)).toEqual(['grenade', 'health', 'arms', 'face', 'armor', 'ammo']);
    expect(L[0]!.a).toBe(0);
    expect(L.at(-1)!.b).toBe(1);
    for (let i = 1; i < L.length; i++) expect(L[i]!.a).toBeCloseTo(L[i - 1]!.b);
    expect(L.map((p) => p.label)).toEqual(['GRENADE', 'HEALTH', 'ARMS', '', 'ARMOR', 'AMMO']);
  });

  it('the ammo panel reloads, the grenade panel arms; the rest and the picture are not buttons', () => {
    const y = 1 + BAR / 2;
    expect(barButton(0.95, y, hud())).toBe('reload');
    expect(barButton(0.05, y, hud())).toBe('grenade');
    expect(barButton(0.3, y, hud())).toBe('bar');
    expect(barButton(0.05, 0.95, hud())).toBe(null);
    expect(barButton(0.05, 1 + BAR + 0.01, hud())).toBe(null);
    expect(barButton(0.05, y, hud({ grenadeMax: 0 }))).toBe('bar');
    expect(barButton(0.95, y, hud({ shotsOnly: true }))).toBe('bar');
  });

  it("a pack's own panels: order, widths scaled to fill, labels", () => {
    const L = barLayout({ panels: [{ type: 'ammo', width: 1 }, { type: 'score', width: 2, label: 'Pts' }, { type: 'grenade', width: 1, label: '' }] });
    expect(L.map((p) => [p.type, p.a, p.b, p.label])).toEqual([
      ['ammo', 0, 0.25, 'AMMO'],
      ['score', 0.25, 0.75, 'PTS'],
      ['grenade', 0.75, 1, ''],
    ]);
    const y = 1 + BAR / 2;
    expect(barButton(0.1, y, hud(), L)).toBe('reload');
    expect(barButton(0.9, y, hud(), L)).toBe('grenade');
    expect(panelPoint(L, 'ammo')).toEqual([0.125, y]);
    expect(panelPoint(L, 'face')).toBe(null);
  });

  it('the face: by health, pain when hit, grin after a pickup, dead when down', () => {
    const o = { hurt: 0, grin: false, down: false };
    expect(faceWants(hud(), o)).toEqual(['healthy']);
    expect(faceWants(hud({ health: 50 }), o)).toEqual(['hurt', 'healthy']);
    expect(faceWants(hud({ health: 20 }), o)).toEqual(['low', 'hurt', 'healthy']);
    expect(faceWants(hud(), { ...o, hurt: 1 })[0]).toBe('pain');
    expect(faceWants(hud({ health: 50 }), { ...o, grin: true })).toEqual(['grin', 'hurt', 'healthy']);
    expect(faceWants(hud(), { ...o, down: true })[0]).toBe('dead');
  });
});
