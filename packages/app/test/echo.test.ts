import { describe, expect, it } from 'vitest';
import { EchoGuard } from '../src/laser/echo.ts';

describe('echoes of a shot', () => {
  it('a much weaker strike at the same place just after a shot is its echo', () => {
    const g = new EchoGuard();
    g.shot(0.1602, 0.3443, 162, 1000);
    expect(g.isEcho(0.1642, 0.3451, 50, 1137)).toBe(true);
    g.shot(0.1645, 0.349, 221, 1420);
    expect(g.isEcho(0.1652, 0.3537, 60, 1626)).toBe(true);
  });

  // Follow-up drill, 2026-12-30: real follow-up shots, weak on the target's old bright hit flash, were dropped.
  it('a follow-up shot at a third of the first or more counts', () => {
    const g = new EchoGuard();
    g.shot(0.501, 0.497, 182, 49270);
    expect(g.isEcho(0.492, 0.509, 92, 49585)).toBe(false);
    g.shot(0.494, 0.48, 169, 50222);
    expect(g.isEcho(0.497, 0.486, 71, 50438)).toBe(false);
  });

  it('a second shot about as strong, one elsewhere, or one later, is not', () => {
    const g = new EchoGuard();
    g.shot(0.5, 0.5, 169, 0);
    expect(g.isEcho(0.5, 0.51, 129, 270)).toBe(false); // a double tap
    expect(g.isEcho(0.7, 0.5, 60, 200)).toBe(false); // elsewhere
    expect(g.isEcho(0.5, 0.5, 60, 450)).toBe(false); // too late
  });
});
