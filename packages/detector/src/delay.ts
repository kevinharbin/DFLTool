/**
 * Screen-to-game delay (spec NFR-1, test E7): how long from the game drawing a change on the screen to the
 * game hearing that the camera saw it. The screen switches between black and white; for each switch, the
 * time from the animation frame that drew it to the first camera frame whose brightness crossed halfway.
 *
 * That one number is the whole loop a shot goes through: the browser putting the frame on screen, the TV's
 * own display lag, the camera's exposure and frame, and the detector. It is how far behind the game a shot
 * lands: a target the player aimed at was where it was drawn that long before the strike reached the game.
 */

export interface DelayIO {
  /** Puts black or white on the whole screen. */
  show(phase: 'dark' | 'white'): void;
  /** Resolves with the animation frame time (performance.now ms) of the frame that draws what show() set. */
  painted(): Promise<number>;
  /** Calls back with each camera frame's mean brightness (0 to 255) and when it reached the page; returns a stop. */
  frames(on: (mean: number, at: number) => void): () => void;
  wait(ms: number): Promise<void>;
}

export interface DelayResult {
  ok: boolean;
  /** Median, fastest and slowest delay, ms, over the switches that were seen. */
  ms?: number;
  min?: number;
  max?: number;
  /** Switches timed, of those tried. */
  seen: number;
  tried: number;
  /** Mean brightness the camera saw on black and on white. */
  dark?: number;
  white?: number;
  reason?: string;
}

/** Switches timed (half to white, half to black). */
export const DELAY_SWITCHES = 8;
/** Time for the screen and camera to settle before a switch, ms. */
const SETTLE_MS = 600;
/** A switch not seen in this long is left out, ms. */
const GIVE_UP_MS = 1500;
/** The least difference between black and white (mean brightness) to time switches on. */
export const DELAY_MIN_CONTRAST = 12;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

/** opts: fewer switches or a shorter settle, for tests. */
export async function measureDelay(io: DelayIO, opts: { switches?: number; settleMs?: number } = {}): Promise<DelayResult> {
  const switches = opts.switches ?? DELAY_SWITCHES, settle = opts.settleMs ?? SETTLE_MS;
  let last: { mean: number; at: number } | null = null;
  let watch: ((mean: number, at: number) => void) | null = null;
  const stop = io.frames((mean, at) => {
    last = { mean, at };
    watch?.(mean, at);
  });
  /** The mean brightness over the next ms, after settling. */
  const level = async (phase: 'dark' | 'white') => {
    io.show(phase);
    await io.wait(settle);
    const got: number[] = [];
    watch = (m) => got.push(m);
    await io.wait(Math.min(300, settle));
    watch = null;
    return got.length ? median(got) : null;
  };
  try {
    const dark = await level('dark');
    const white = await level('white');
    if (dark === null || white === null || !last) return { ok: false, seen: 0, tried: 0, reason: 'No camera frames arrived.' };
    if (white - dark < DELAY_MIN_CONTRAST) return { ok: false, seen: 0, tried: 0, dark, white, reason: 'The camera barely sees the screen change from black to white. Find the corners first, and check the camera faces the screen.' };
    const mid = (dark + white) / 2;
    const times: number[] = [];
    let now: 'dark' | 'white' = 'white';
    for (let k = 0; k < switches; k++) {
      const to: 'dark' | 'white' = now === 'white' ? 'dark' : 'white';
      await io.wait(settle);
      const crossed = (m: number) => (to === 'white' ? m > mid : m < mid);
      let t0 = Infinity;
      const seen = new Promise<number | null>((res) => {
        const timer = setTimeout(() => res(null), GIVE_UP_MS);
        watch = (m, at) => {
          if (at >= t0 && crossed(m)) {
            clearTimeout(timer);
            res(at);
          }
        };
      });
      io.show(to);
      t0 = await io.painted();
      const t1 = await seen;
      watch = null;
      now = to;
      if (t1 !== null) times.push(t1 - t0);
    }
    if (!times.length) return { ok: false, seen: 0, tried: switches, dark, white, reason: 'No switch was seen in time.' };
    return { ok: true, ms: median(times), min: Math.min(...times), max: Math.max(...times), seen: times.length, tried: switches, dark, white };
  } finally {
    watch = null;
    stop();
  }
}
