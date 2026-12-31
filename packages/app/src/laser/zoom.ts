/**
 * The camera side of zooming (detector zoom): Find corners finds the picture at the camera's widest view,
 * zooms until it fills the view, and finds the corners again at the new zoom, which then stays. Shared
 * by the play page's laser setup and the laser test page.
 */
import { centeredZoom, ZOOM_WORTH, zoomFor, type CornerResult } from '@dfl/detector';

export interface ZoomResult {
  /** The zoom the camera is left at. */
  zoom: number;
  /** The zoom the picture would allow with the phone aimed at its middle (centeredZoom). */
  centered: number;
  /** The corners were not found again at the new zoom, so the camera went back to its widest view. */
  failed?: boolean;
}

type Range = { min: number; max: number; step?: number };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Time for the camera to show a new zoom. */
const SETTLE = 800;

/** The camera's zoom range, or null if it cannot zoom. */
export function zoomRange(t: MediaStreamTrack): Range | null {
  const z = (t.getCapabilities?.() as { zoom?: Range } | undefined)?.zoom;
  return z && z.max > z.min ? z : null;
}

/** Sets the zoom; false if the camera refused. */
export async function setZoom(t: MediaStreamTrack, zoom: number | null | undefined): Promise<boolean> {
  if (!zoom || !zoomRange(t)) return false;
  try {
    await t.applyConstraints({ advanced: [{ zoom } as MediaTrackConstraintSet] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Finds the corners (capture) with the picture filling the camera's view. Returns the corners to use, and
 * the zoom (null if the camera cannot zoom). If the first capture fails, the camera goes back to the zoom
 * it had, since the corners kept from before belong to it.
 */
export async function captureZoomed(t: MediaStreamTrack, capture: () => Promise<CornerResult>): Promise<{ corners: CornerResult; zoom: ZoomResult | null }> {
  const range = zoomRange(t);
  if (!range) return { corners: await capture(), zoom: null };
  const before = (t.getSettings() as { zoom?: number }).zoom ?? range.min;
  if (before !== range.min) {
    await setZoom(t, range.min);
    await sleep(SETTLE);
  }
  const wide = await capture();
  if (!wide.ok || !wide.quad) {
    if (before !== range.min) await setZoom(t, before);
    return { corners: wide, zoom: null };
  }
  const zoom = zoomFor(wide.quad, range.min, range), centered = centeredZoom(wide.quad, range.min, range);
  if (zoom < range.min * ZOOM_WORTH) return { corners: wide, zoom: { zoom: range.min, centered } };
  await setZoom(t, zoom);
  await sleep(SETTLE);
  const near = await capture();
  if (near.ok) return { corners: near, zoom: { zoom, centered } };
  await setZoom(t, range.min);
  await sleep(SETTLE);
  return { corners: wide, zoom: { zoom: range.min, centered, failed: true } };
}

/** One sentence on the zoom, for the setup screens. */
export function describeZoom(z: ZoomResult): string {
  const aim = z.centered >= z.zoom * ZOOM_WORTH ? ` Point the phone at the middle of the TV and find the corners again: the camera could then zoom to ${z.centered.toFixed(1)}x, which makes laser dots bigger.` : '';
  if (z.failed) return `The camera zoomed in but could not find the corners again, so it went back to its widest view.${aim}`;
  return (z.zoom > 1.001 ? `The camera zoomed to ${z.zoom.toFixed(1)}x so the picture fills its view.` : 'The picture already fills as much of the camera view as it can.') + aim;
}
