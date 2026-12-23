/**
 * The automatic threshold: with the screen still and nobody firing, the detector runs at its lowest
 * threshold for a couple of seconds and notes how bright each frame's strongest spot is. Whatever it sees
 * then is flicker, reflections or camera noise, not a laser, so the threshold goes above it. A laser hit
 * on a TV at a few metres usually rises 140 to 240 (red signal); noise in a bright room can reach 80 to
 * 100 (first TV session, December 2026); a faint hit far away may rise only 40, so with no noise the
 * threshold stays at the floor.
 */

/** The lowest threshold: below this, camera noise alone lights pixels. */
export const NOISE_FLOOR = 18;
/** The highest the automatic threshold goes, so hits (140 and up) still count however noisy the room. */
export const NOISE_CAP = 120;
/** The threshold as a multiple of the loudest noise seen. */
export const NOISE_MARGIN = 1.3;
/** At or above this noise, the setup warns that strikes must be bright. */
export const NOISY = 60;

export interface NoiseResult {
  threshold: number;
  /** The loudest noise counted (0 with none). */
  noise: number;
  /** Frames with a spot, of those seen. */
  spots: number;
  frames: number;
}

/**
 * The threshold for the spot peaks seen while the screen was still (one per frame with a spot). The single
 * loudest is left out once there are a few, in case a shot or a passing glint landed in the window.
 */
export function thresholdFromNoise(peaks: number[], frames: number, floor = NOISE_FLOOR): NoiseResult {
  const p = [...peaks].sort((a, b) => b - a);
  const noise = p.length >= 4 ? p[1]! : (p[0] ?? 0);
  const threshold = Math.min(NOISE_CAP, Math.max(floor, Math.ceil(noise * NOISE_MARGIN)));
  return { threshold, noise, spots: p.length, frames };
}
