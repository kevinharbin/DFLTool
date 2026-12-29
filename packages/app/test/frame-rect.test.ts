import { describe, expect, it } from 'vitest';
import { copyRect } from '../src/m0/frame-rect.ts';

describe('copyRect: the part of a camera frame the detector reads', () => {
  it("a phone's 16:9 crop of a 4:3 frame: the visible area's offset is added", () => {
    // 1280 x 960 coded, the visible 1280 x 720 starting 120 rows down.
    expect(copyRect({ x: 0, y: 120 }, { x: 100, y: 50, w: 600, h: 400 })).toEqual({ x: 100, y: 170, width: 600, height: 400 });
  });
  it('a frame without an offset, or without a visible rect, reads the region as it is', () => {
    expect(copyRect({ x: 0, y: 0 }, { x: 10, y: 20, w: 30, h: 40 })).toEqual({ x: 10, y: 20, width: 30, height: 40 });
    expect(copyRect(null, { x: 10, y: 20, w: 30, h: 40 })).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });
});
