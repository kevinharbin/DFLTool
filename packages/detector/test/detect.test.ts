import { describe, expect, it } from 'vitest';
import { MAX_LIT_FRAMES, SpotDetector } from '../src/index.ts';
import { frame, GREEN, RED } from './frames.ts';

const W = 160, H = 90;
const ALL = { quad: [[0, 0], [1, 0], [1, 1], [0, 1]] as const };

function primed(params = {}) {
  const d = new SpotDetector(W, H, { ...ALL, ...params });
  expect(d.process(frame(W, H)).spot).toBeNull(); // first frame becomes the background
  return d;
}

describe('SpotDetector', () => {
  it('finds a red dot at its centre', () => {
    const r = primed().process(frame(W, H, 40, [{ x: 0.3, y: 0.6, r: 3, rgb: RED }]));
    expect(r.flash).toBe(false);
    expect(r.spot).not.toBeNull();
    expect(r.spot!.x).toBeCloseTo(0.3, 2);
    expect(r.spot!.y).toBeCloseTo(0.6, 2);
    expect(r.spot!.color).toBe('red');
    expect(r.spot!.area).toBeGreaterThan(20);
  });

  it('reports nothing on an unchanged frame', () => {
    expect(primed().process(frame(W, H)).spot).toBeNull();
  });

  it('picks the strongest of two dots', () => {
    const r = primed().process(frame(W, H, 40, [{ x: 0.2, y: 0.2, r: 2, rgb: RED }, { x: 0.7, y: 0.7, r: 4, rgb: RED }]));
    expect(r.spot!.x).toBeCloseTo(0.7, 2);
  });

  it('treats a large bright change as a flash, not a strike', () => {
    const r = primed().process(frame(W, H, 40, [], { x0: 10, y0: 10, x1: 120, y1: 70, v: 230 }));
    expect(r.flash).toBe(true);
    expect(r.spot).toBeNull();
  });

  it('applies the color filter', () => {
    const f = frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: GREEN }]);
    expect(primed({ color: 'red' }).process(f).spot).toBeNull();
    expect(primed({ color: 'green' }).process(f).spot?.color).toBe('green');
  });

  it('rejects spots outside the area limits', () => {
    const f = frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: RED }]);
    expect(primed({ minArea: 100 }).process(f).spot).toBeNull();
    expect(primed({ maxArea: 10 }).process(f).spot).toBeNull();
  });

  it('rejects a long thin streak', () => {
    const r = primed().process(frame(W, H, 40, [], { x0: 20, y0: 40, x1: 60, y1: 42, v: 230 }));
    expect(r.spot).toBeNull();
  });

  it('ignores spots outside the screen quad', () => {
    const d = primed({ quad: [[0.5, 0], [1, 0], [1, 1], [0.5, 1]] });
    expect(d.process(frame(W, H, 40, [{ x: 0.25, y: 0.5, r: 3, rgb: RED }])).spot).toBeNull();
  });

  it('starts over after reset', () => {
    const d = primed();
    d.reset();
    expect(d.process(frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: RED }])).spot).toBeNull();
  });

  it('returns a lit-pixel sample in debug mode', () => {
    const r = primed().process(frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: RED }]), { debug: true });
    expect(r.litSample?.length).toBe(r.litPixels * 2);
  });

  it('takes a spot that stays lit into the background', () => {
    const d = primed();
    const stuck = frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: RED }]);
    for (let i = 0; i < MAX_LIT_FRAMES; i++) expect(d.process(stuck).spot).not.toBeNull();
    expect(d.process(stuck).spot).toBeNull();
    expect(d.process(stuck).spot).toBeNull();
  });

  it('takes a flash frame as the new background', () => {
    const d = primed();
    const bright = frame(W, H, 40, [], { x0: 10, y0: 10, x1: 120, y1: 70, v: 230 });
    expect(d.process(bright).flash).toBe(true);
    const r = d.process(bright);
    expect(r.flash).toBe(false);
    expect(r.litPixels).toBe(0);
  });

  describe('red signal', () => {
    const red = { signal: 'red' as const, threshold: 18 };
    it('finds a faint red spot that luminance misses', () => {
      const faint = frame(W, H, 140, [{ x: 0.4, y: 0.3, r: 2, rgb: [185, 142, 140] }]);
      const g = (p = {}) => { const d = new SpotDetector(W, H, { ...ALL, ...p }); d.process(frame(W, H, 140)); return d; };
      expect(g({ threshold: 18 }).process(faint).spot).toBeNull();
      const s = g(red).process(faint).spot;
      expect(s?.x).toBeCloseTo(0.4, 2);
      expect(s?.color).toBe('red');
    });
    it('ignores white content appearing', () => {
      const d = primed(red);
      expect(d.process(frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 4, rgb: [250, 250, 250] }])).spot).toBeNull();
    });
    it('ignores a green spot', () => {
      expect(primed(red).process(frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: GREEN }])).spot).toBeNull();
    });
    it('re-learns the background when the signal changes', () => {
      const d = primed();
      d.setParams({ signal: 'red' });
      expect(d.process(frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: RED }])).spot).toBeNull();
    });
  });

  it('rejects frames of the wrong size', () => {
    expect(() => primed().process(new Uint8ClampedArray(10))).toThrow();
  });
});

describe('ShootOFF options', () => {
  const primedOn = (bg: number, params = {}) => {
    const d = new SpotDetector(W, H, { ...ALL, threshold: 30, signal: 'red', ...params });
    d.process(frame(W, H, bg));
    return d;
  };

  it('white: counts a dot that lifts every channel, which the red signal cancels', () => {
    const white: [number, number, number] = [250, 250, 250];
    const f = frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: white }]);
    expect(primedOn(40).process(f).spot).toBeNull();
    const s = primedOn(40, { signal: 'white' }).process(f).spot;
    expect(s?.x).toBeCloseTo(0.5, 2);
  });

  it('headroom: on a bright background, a smaller rise counts', () => {
    // Background 200; the dot lifts red by 20, under the threshold of 30.
    const f = frame(W, H, 200, [{ x: 0.5, y: 0.5, r: 3, rgb: [220, 200, 200] }]);
    expect(primedOn(200).process(f).spot).toBeNull();
    expect(primedOn(200, { headroom: 128 }).process(f).spot).not.toBeNull();
    // On a dark background the threshold stays whole.
    const dark = frame(W, H, 40, [{ x: 0.5, y: 0.5, r: 3, rgb: [60, 40, 40] }]);
    expect(primedOn(40, { headroom: 128 }).process(dark).spot).toBeNull();
  });

  it('motion: while many pixels keep changing, a weak dot no longer counts', () => {
    const d = primedOn(40, { motion: 1, signal: 'luma' });
    // A busy scene: a block of 20 x 10 pixels (above MOTION_REF of the screen) flickers every frame.
    for (let k = 0; k < 20; k++) d.process(frame(W, H, 40, [], { x0: 0, y0: 0, x1: 20, y1: 10, v: k % 2 ? 40 : 90 }));
    // The dot lifts luminance by 50: over the threshold of 30, under the raised one of 60.
    const weak = frame(W, H, 40, [{ x: 0.6, y: 0.6, r: 3, rgb: [90, 90, 90] }]);
    expect(d.process(weak).spot).toBeNull();
    expect(primedOn(40, { signal: 'luma' }).process(weak).spot).not.toBeNull();
  });
});
