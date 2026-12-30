import { describe, expect, it } from 'vitest';
import { EchoGuard } from '../src/laser/echo.ts';

describe('echoes of a shot', () => {
  // Canyon Run play log, 2026-12-30: shot, then the camera seeing the game's hit effect there.
  it('a weaker strike at the same place just after a shot is its echo', () => {
    const g = new EchoGuard();
    g.shot(0.1602, 0.3443, 162, 1000);
    expect(g.isEcho(0.1642, 0.3451, 72, 1137)).toBe(true);
    g.shot(0.1645, 0.349, 221, 1420); // the next real shot: as strong
    expect(g.isEcho(0.1652, 0.3537, 83, 1626)).toBe(true);
  });

  it('a second shot about as strong, one elsewhere, or one later, is not', () => {
    const g = new EchoGuard();
    g.shot(0.5, 0.5, 169, 0);
    expect(g.isEcho(0.5, 0.51, 129, 270)).toBe(false); // a double tap
    expect(g.isEcho(0.7, 0.5, 60, 200)).toBe(false); // elsewhere
    expect(g.isEcho(0.5, 0.5, 60, 450)).toBe(false); // too late
  });
});
