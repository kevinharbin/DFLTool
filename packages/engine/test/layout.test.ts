// The layout tool (README "Balance score"): pairs, two-player copies, splits in the middle, moves across
// for one player, nudges out of the way, and a second run that changes nothing.
import { describe, expect, it } from 'vitest';
import { balanceLayout, type LayoutOptions } from '../src/index.ts';

type J = Record<string, unknown>;
const kindOf: LayoutOptions['kindOf'] = (e) => (e.type === 'pickup' ? 'pickup' : e.actor === 'pal' ? 'friendly' : e.type === 'spawn' ? 'enemy' : null);
const spawn = (t: number, x: number, extra: J = {}): J => ({ t, type: 'spawn', actor: 'grunt', at: [x, 0.6], depth: 0.5, ...extra });
const level = (...scenes: J[][]): J => ({ id: 'x', scenes: scenes.map((events, i) => ({ id: `s${i}`, events })) });
const evs = (l: J, s = 0) => (l.scenes as J[])[s]!.events as J[];
const xs = (l: J, s = 0) => evs(l, s).map((e) => (e.at as number[])[0]);

describe('balanceLayout', () => {
  it('leaves a mirrored pair alone', () => {
    const l = level([spawn(1, 0.2), spawn(1.1, 0.8)]);
    expect(balanceLayout(l, { kindOf })).toEqual([]);
  });

  it('gives an unpaired event a mirrored copy for two players only, right after it, its path mirrored too', () => {
    const l = level([spawn(1, 0.2, { tag: 'a', path: [{ t: 1, x: 0.3, y: 0.6 }] }), spawn(3, 0.8, { players: 1 })]);
    const ch = balanceLayout(l, { kindOf, flip: false });
    expect(ch.map((c) => c.kind)).toEqual(['copy']);
    const e = evs(l);
    expect(e).toHaveLength(3);
    expect(e[1]).toMatchObject({ players: 2, at: [0.8, 0.6], tag: 'a-2p', path: [{ t: 1, x: 0.7, y: 0.6 }] });
    // A one-player event gets no copy.
    expect(e[2]!.players).toBe(1);
  });

  it('splits one in the middle: one player only, and a two-player one squarely on each half', () => {
    const l = level([spawn(1, 0.52, { actor: 'pal' })]);
    balanceLayout(l, { kindOf, flip: false });
    expect(evs(l).map((e) => e.players)).toEqual([1, 2, 2]);
    const [, a, b] = xs(l);
    expect(a).toBeCloseTo(0.375);
    expect(b).toBeCloseTo(0.625);
  });

  it('does not pair across a hold: the later one comes only once it ends', () => {
    const l = level([spawn(1, 0.2), { t: 1, type: 'hold' }, spawn(1, 0.8)]);
    const ch = balanceLayout(l, { kindOf, flip: false });
    expect(ch.filter((c) => c.kind === 'copy')).toHaveLength(2);
  });

  it('for one player, evens a scene that leans by count when it has no score to go by', () => {
    const l = level([spawn(1, 0.2), spawn(3, 0.25), spawn(5, 0.15), spawn(7, 0.3)]);
    balanceLayout(l, { kindOf, copies: false });
    expect(xs(l).filter((x) => x > 0.5)).toHaveLength(2);
  });

  it('with a score, moves the one that raises it most, and stops at the target', () => {
    const l = level([spawn(1, 0.2), spawn(3, 0.25), spawn(5, 0.3)]);
    // A made-up score: 100 less 20 for each event more on one half than the other; the third counts double.
    const score = () => {
      const e = evs(l);
      const w = (i: number) => (i === 2 ? 2 : 1);
      const d = e.reduce((s, x, i) => s + ((x.at as number[])[0]! < 0.5 ? w(i) : -w(i)), 0);
      return 100 - 20 * Math.abs(d);
    };
    const ch = balanceLayout(l, { kindOf, copies: false, oneScore: score, oneTarget: 90 });
    expect(ch).toHaveLength(1);
    expect(xs(l)[2]).toBeCloseTo(0.7);
  });

  it('moves nothing onto another one about the same time', () => {
    // Grunts on the left, pals on the right, each just where the other's mirror image would be.
    const pal = (t: number, x: number) => spawn(t, x, { actor: 'pal' });
    const l = level([spawn(1, 0.2), pal(1, 0.8), spawn(3, 0.25), pal(3, 0.75), spawn(5, 0.2), pal(5, 0.8), spawn(7, 0.25), pal(7, 0.75)]);
    balanceLayout(l, { kindOf, copies: false });
    // Whatever moved stands clear of the rest about the same time (a little to one side, if need be).
    const e = evs(l);
    for (const a of e) for (const b of e) if (a !== b && Math.abs((a.t as number) - (b.t as number)) < 4) expect(Math.abs((a.at as number[])[0]! - (b.at as number[])[0]!)).toBeGreaterThanOrEqual(0.08);
    // Without the pals, the grunts are evened.
    const g = level([spawn(1, 0.2), spawn(3, 0.25), spawn(5, 0.2), spawn(7, 0.25)]);
    balanceLayout(g, { kindOf, copies: false });
    expect(xs(g).filter((x) => x > 0.5)).toHaveLength(2);
  });

  it('nudges a copy where it cannot stand, keeps it on its half, and leaves it out where nothing fits', () => {
    // Nothing may stand from 0.75 to 0.85 (a prop, say).
    const blocked = (x: number) => x > 0.75 && x < 0.85;
    const l = level([spawn(1, 0.2)], [spawn(1, 0.2)]);
    const placementOk = (s: number, ids: number[]) => ids.every((i) => !blocked((evs(l, s)[i]!.at as number[])[0]!) && (s === 0 || (evs(l, s)[i]!.at as number[])[0]! < 0.5));
    const ch = balanceLayout(l, { kindOf, flip: false, placementOk });
    const copy = (evs(l, 0)[1]!.at as number[])[0]!;
    expect(copy).toBeGreaterThan(0.5);
    expect(blocked(copy)).toBe(false);
    // Scene 2 has no room on the right at all: its copy is left out, and said so.
    expect(evs(l, 1)).toHaveLength(1);
    expect(ch.some((c) => c.scene === 1 && /NO ROOM/.test(c.text))).toBe(true);
  });

  it('a second run changes nothing', () => {
    const l = level(
      [spawn(1, 0.2), spawn(2, 0.5), spawn(3, 0.3, { tag: 'b' }), spawn(4, 0.7), spawn(6, 0.15), spawn(8, 0.1)],
      [spawn(1, 0.53, { actor: 'pal' }), { t: 1, type: 'pickup', pickup: 'health', at: [0.6, 0.5] }],
    );
    const blocked = (x: number) => x > 0.78 && x < 0.84;
    const placementOk = (s: number, ids: number[]) => ids.every((i) => !blocked((evs(l, s)[i]!.at as number[])[0]!));
    balanceLayout(l, { kindOf, placementOk });
    const once = JSON.stringify(l);
    expect(balanceLayout(l, { kindOf, placementOk })).toEqual([]);
    expect(JSON.stringify(l)).toBe(once);
  });
});
