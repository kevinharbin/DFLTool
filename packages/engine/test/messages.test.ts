// Message banners: a preset position or a spot of their own, and an optional blink.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, messageOn, messageY } from '../src/index.ts';

function load(events: unknown[]) {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const files = new Map<string, Uint8Array>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else files.set(relative(dir, p).split(sep).join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  const level = { schema: 1, id: 'arena', name: 'Arena', scenes: [{ id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [...events, { t: 0, type: 'hold', until: 'time', time: 5 }] }] };
  files.set('levels/arena.json', new TextEncoder().encode(JSON.stringify(level)));
  const r = validatePack(files);
  expect(r.messages.filter((m) => m.severity === 'error')).toEqual([]);
  return r.pack!;
}

describe('messages', () => {
  it('carry their own spot and blink rate into the game', () => {
    const g = new Game(load([{ t: 0, type: 'message', text: 'Go left', at: [0.2, 0.3], blink: 2, duration: 3 }]), 'arena');
    g.update(1 / 60);
    const m = g.messages.find((x) => x.text === 'Go left')!;
    expect(m.at).toEqual([0.2, 0.3]);
    expect(m.blink).toBe(2);
  });

  it('without a spot or blink keep the preset position and stay on', () => {
    const g = new Game(load([{ t: 0, type: 'message', text: 'Hold', position: 'top' }]), 'arena');
    g.update(1 / 60);
    const m = g.messages.find((x) => x.text === 'Hold')!;
    expect(m.at).toBeUndefined();
    expect(messageY(m.position)).toBe(0.14);
    expect(messageOn(m.blink, 0.3)).toBe(true);
  });

  it('a blink shows for the first half of each cycle', () => {
    expect([0, 0.2, 0.3, 0.45, 0.5, 0.7].map((t) => messageOn(2, t))).toEqual([true, true, false, false, true, true]);
  });
});
