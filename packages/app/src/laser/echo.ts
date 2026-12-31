/**
 * The game's own echo of a shot. About 130 to 200 ms after a shot the game draws its hit effect where the shot
 * landed (a burst, the points, an explosion), and the camera reads that as a second strike at the same place,
 * weaker than the shot (play log and video of 2026-12-30, Canyon Run: echoes rose 34 to 45% of their shot). A
 * strike near a shot just taken, within ECHO_MS and much weaker than it, is that echo; a real second shot is
 * about as strong as the first.
 *
 * Follow-up drill, 2026-12-30: every strike dropped as an echo was a real follow-up shot, 180 to 320 ms after the
 * first and 26 to 59% of it, weak because it landed on the target's bright hit flash. Hits now dim the target and
 * the sparks are grayed (play/main.ts), so the game makes little echo; the ratio is lowered to keep real follow-ups.
 */
export const ECHO_MS = 400;
/** How near, in picture heights (x is scaled to match). */
export const ECHO_R = 0.05;
/** Weaker than this share of the shot's rise. */
export const ECHO_RATIO = 0.35;
const ASPECT = 16 / 9;

export class EchoGuard {
  private shots: { x: number; y: number; peak: number; at: number }[] = [];

  /** Whether a strike (picture shares, its rise, frame time in ms) is an echo of a shot taken just before. */
  isEcho(x: number, y: number, peak: number, at: number): boolean {
    this.shots = this.shots.filter((s) => at - s.at <= ECHO_MS && at >= s.at);
    return this.shots.some((s) => Math.hypot((x - s.x) * ASPECT, y - s.y) <= ECHO_R && peak < ECHO_RATIO * s.peak);
  }

  /** A shot the game took. */
  shot(x: number, y: number, peak: number, at: number) {
    this.shots.push({ x, y, peak, at });
  }

  clear() {
    this.shots = [];
  }
}
