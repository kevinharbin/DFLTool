// Zooming a phone camera so the picture fills its view (laser/zoom.ts), against a simulated track and a
// simulated corner capture that sees the picture where the zoom puts it.
import { describe, expect, it, vi } from 'vitest';
import { zoomQuad, type CornerResult, type Quad } from '@dfl/detector';
import { captureZoomed, describeZoom } from '../src/laser/zoom.ts';

vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });

/** A small picture in the middle of the view at zoom 1. */
const centered: Quad = [[0.35, 0.3], [0.65, 0.3], [0.65, 0.7], [0.35, 0.7]];

function camera(opts: { zoom?: number; at1: Quad; failAbove?: number; canZoom?: boolean }) {
  const s = { zoom: opts.zoom ?? 1 };
  const t = {
    getCapabilities: () => (opts.canZoom === false ? {} : { zoom: { min: 1, max: 10, step: 0.1 } }),
    getSettings: () => ({ ...s }),
    applyConstraints: async (c: { advanced: { zoom: number }[] }) => void (s.zoom = c.advanced[0]!.zoom),
  };
  const capture = async (): Promise<CornerResult> =>
    opts.failAbove && s.zoom > opts.failAbove
      ? ({ ok: false, reason: 'lost' } as CornerResult)
      : ({ ok: true, quad: zoomQuad(opts.at1, 1, s.zoom), coverage: 0.5, residualPx: 1 } as CornerResult);
  return { t: t as unknown as MediaStreamTrack, s, capture };
}

describe('captureZoomed', () => {
  it('zooms until the picture fills the view and finds the corners again there', async () => {
    const c = camera({ at1: centered });
    const r = await captureZoomed(c.t, c.capture);
    expect(c.s.zoom).toBe(2.3);
    expect(r.zoom).toEqual({ zoom: 2.3, centered: 2.3 });
    expect(r.corners.quad![0]![0]).toBeCloseTo(0.5 - 0.15 * 2.3);
    expect(describeZoom(r.zoom!)).toContain('2.3x');
  });

  it('starts from the widest view, whatever zoom was kept', async () => {
    const c = camera({ at1: centered, zoom: 4 });
    const r = await captureZoomed(c.t, c.capture);
    expect(r.zoom!.zoom).toBe(2.3);
  });

  it('stays wide when the picture is off to one side, and says to aim at the middle', async () => {
    const off: Quad = [[0.6, 0.3], [0.9, 0.3], [0.9, 0.7], [0.6, 0.7]];
    const c = camera({ at1: off });
    const r = await captureZoomed(c.t, c.capture);
    expect(c.s.zoom).toBe(1); // 1.1x is not worth it (ZOOM_WORTH)
    expect(r.zoom!.centered).toBe(2.3);
    expect(describeZoom(r.zoom!)).toContain('middle of the TV');
  });

  it('goes back to the widest view if the corners are lost when zoomed', async () => {
    const c = camera({ at1: centered, failAbove: 1.5 });
    const r = await captureZoomed(c.t, c.capture);
    expect(c.s.zoom).toBe(1);
    expect(r.zoom!.failed).toBe(true);
    expect(r.corners.ok).toBe(true);
  });

  it('puts the kept zoom back when no corners are found', async () => {
    const c = camera({ at1: centered, zoom: 2, failAbove: 0.5 });
    const r = await captureZoomed(c.t, c.capture);
    expect(r.corners.ok).toBe(false);
    expect(c.s.zoom).toBe(2);
  });

  it('leaves a camera that cannot zoom alone', async () => {
    const c = camera({ at1: centered, canZoom: false });
    const r = await captureZoomed(c.t, c.capture);
    expect(r.zoom).toBeNull();
    expect(r.corners.ok).toBe(true);
  });
});
