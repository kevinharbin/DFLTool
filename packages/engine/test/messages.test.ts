// Message banners: a preset position or a spot of their own, and an optional blink.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { laserTint, validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { bannerFont, Game, messageOn, messageY } from '../src/index.ts';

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

  it('a new message takes the place of one still showing at the same spot', () => {
    const g = new Game(load([
      { t: 0, type: 'message', text: 'First', at: [0.5, 0.11], duration: 9 },
      { t: 0, type: 'message', text: 'Other line', at: [0.5, 0.19], duration: 9 },
      { t: 0, type: 'message', text: 'Middle', duration: 9 },
      { t: 1, type: 'message', text: 'Second', at: [0.5, 0.11], duration: 4 },
      { t: 1, type: 'message', text: 'Middle again', duration: 4 },
    ]), 'arena');
    // The arena holds for 5 s at the start: the second pair comes 1 s after that, while the first still shows.
    for (let i = 0; i < 60 * 6.5; i++) g.update(1 / 60);
    expect(g.messages.map((m) => m.text).sort()).toEqual(['Middle again', 'Other line', 'Second']);
  });

  it('a blink shows for the first half of each cycle', () => {
    expect([0, 0.2, 0.3, 0.45, 0.5, 0.7].map((t) => messageOn(2, t))).toEqual([true, true, false, false, true, true]);
  });
});

describe('message style', () => {
  it('carries font, size and colours into the game, and builds the font from them', () => {
    const g = new Game(load([{ t: 0, type: 'message', text: 'Gold', font: 'serif', bold: false, size: 10, color: '#ffd166', outline: '#202020' }]), 'arena');
    g.update(1 / 60);
    const m = g.messages.find((x) => x.text === 'Gold')!;
    expect([m.color, m.outline]).toEqual(['#ffd166', '#202020']);
    expect(bannerFont(m, 500)).toBe('500 50px Georgia, "Times New Roman", serif');
    expect(bannerFont({}, 1000)).toBe('800 55px system-ui, sans-serif');
  });

  it('warns about text colours the laser detector could take for a dot', () => {
    expect(laserTint('#ff2020')).toBe('red');
    expect(laserTint('#30ff40')).toBe('green');
    expect(laserTint('#ffd166')).toBeNull();
    expect(laserTint('#ffffff')).toBeNull();
  });
});
