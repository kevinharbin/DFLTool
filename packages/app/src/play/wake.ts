/**
 * Keeps the screen on while the play page is open. Play is aimed with a laser, so nobody touches the
 * phone or TV for minutes at a time and the screen would dim and lock in the middle of a level. A
 * screen wake lock stops that. The browser drops the lock whenever the page is hidden, so it is taken
 * again when the page shows. Where the browser has no wake lock, or refuses one, the page works as
 * before. Some browsers only grant one after a tap or click, so it is tried again on the first.
 */

/** The parts of a wake lock sentinel used here. */
export interface Sentinel {
  readonly released: boolean;
  addEventListener(type: 'release', fn: () => void): void;
}
/** Where a lock comes from (`navigator.wakeLock`) and the page it is for. */
export interface WakeHost {
  wakeLock?: { request(type: 'screen'): Promise<Sentinel> };
  visible(): boolean;
  onVisible(fn: () => void): void;
  onFirstInput(fn: () => void): void;
}

/** Holds a screen wake lock while the page is visible. `held()` says whether one is held now. */
export function keepAwake(host: WakeHost) {
  let lock: Sentinel | null = null;
  let asking = false;
  const take = async () => {
    if (!host.wakeLock || asking || (lock && !lock.released) || !host.visible()) return;
    asking = true;
    try {
      const l = await host.wakeLock.request('screen');
      lock = l;
      l.addEventListener('release', () => {
        if (lock === l) lock = null;
      });
    } catch {
      /* refused (hidden, battery saver, no user gesture yet): tried again later */
    } finally {
      asking = false;
    }
  };
  host.onVisible(() => void take());
  host.onFirstInput(() => void take());
  void take();
  return { held: () => !!lock && !lock.released, take };
}

/** The page's own host: `navigator.wakeLock`, the document's visibility, and its first tap or key. */
export function pageHost(): WakeHost {
  return {
    wakeLock: (navigator as Navigator & { wakeLock?: WakeHost['wakeLock'] }).wakeLock,
    visible: () => document.visibilityState === 'visible',
    onVisible: (fn) => document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && fn()),
    onFirstInput: (fn) => {
      addEventListener('pointerdown', fn, { capture: true, once: true });
      addEventListener('keydown', fn, { capture: true, once: true });
    },
  };
}
