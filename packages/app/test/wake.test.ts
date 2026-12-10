// The screen wake lock: taken while the page is visible, taken again when it shows, never asked for twice.
import { describe, expect, it } from 'vitest';
import { keepAwake, type Sentinel, type WakeHost } from '../src/play/wake.ts';

class FakeLock implements Sentinel {
  released = false;
  private fns: (() => void)[] = [];
  addEventListener(_t: 'release', fn: () => void) {
    this.fns.push(fn);
  }
  release() {
    this.released = true;
    for (const f of this.fns) f();
  }
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function host(opts: { refuse?: number; noApi?: boolean } = {}) {
  let visible = true;
  let refuse = opts.refuse ?? 0;
  const locks: FakeLock[] = [];
  const shown: (() => void)[] = [];
  const input: (() => void)[] = [];
  const h: WakeHost = {
    wakeLock: opts.noApi
      ? undefined
      : {
          request: async () => {
            if (refuse > 0) {
              refuse--;
              throw new Error('NotAllowedError');
            }
            const l = new FakeLock();
            locks.push(l);
            return l;
          },
        },
    visible: () => visible,
    onVisible: (fn) => shown.push(fn),
    onFirstInput: (fn) => input.push(fn),
  };
  return {
    h,
    locks,
    hide() {
      visible = false;
      for (const l of locks) if (!l.released) l.release();
    },
    show() {
      visible = true;
      for (const f of shown) f();
    },
    tap: () => input.forEach((f) => f()),
  };
}

describe('screen wake lock', () => {
  it('is taken when the page opens', async () => {
    const t = host();
    const w = keepAwake(t.h);
    await tick();
    expect(w.held()).toBe(true);
    expect(t.locks).toHaveLength(1);
  });

  it('is taken again when the page shows after being hidden', async () => {
    const t = host();
    const w = keepAwake(t.h);
    await tick();
    t.hide();
    expect(w.held()).toBe(false);
    t.show();
    await tick();
    expect(w.held()).toBe(true);
    expect(t.locks).toHaveLength(2);
  });

  it('is not asked for again while one is held', async () => {
    const t = host();
    keepAwake(t.h);
    await tick();
    t.show();
    t.tap();
    await tick();
    expect(t.locks).toHaveLength(1);
  });

  it('tries again on the first tap when the first request is refused', async () => {
    const t = host({ refuse: 1 });
    const w = keepAwake(t.h);
    await tick();
    expect(w.held()).toBe(false);
    t.tap();
    await tick();
    expect(w.held()).toBe(true);
  });

  it('does nothing where the browser has no wake lock', async () => {
    const t = host({ noApi: true });
    const w = keepAwake(t.h);
    t.tap();
    await tick();
    expect(w.held()).toBe(false);
  });
});
