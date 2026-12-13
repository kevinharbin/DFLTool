// The Relay Station pack: a world level with a status bar. It loads clean and plays through to the exit switch.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game } from '../src/index.ts';

function load() {
  const dir = fileURLToPath(new URL('../../../packs/relay-station', import.meta.url));
  const files = new Map<string, Uint8Array>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else files.set(relative(dir, p).split(sep).join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  return validatePack(files);
}

describe('relay station', () => {
  const r = load();

  it('validates with no errors or warnings, and asks for the status bar', () => {
    expect(r.messages).toEqual([]);
    expect(r.pack!.manifest.hud).toBe('status_bar');
    expect(r.pack!.levels.get('relay-station')!.about?.author).toBeTruthy();
  });

  it('plays through every station to the exit switch and out the door', () => {
    const g = new Game(r.pack!, 'relay-station', { random: () => 0.5, spots: 'bar' });
    const seen = new Set<string>();
    let switched = false;
    for (let i = 0; i < 60 * 600 && g.phase === 'playing'; i++) {
      g.health = g.rules.player.health;
      seen.add(g.scene.id);
      if (i % 6 === 0) {
        if (g.ammo === 0) g.press('reload', 0.93, 1.08);
        const live = g.sprites().filter((s) => (s.kind === 'enemy' || s.kind === 'projectile' || s.kind === 'trigger') && !s.animation.startsWith('die'));
        const t = live.find((s) => s.kind === 'trigger') ?? live[(i / 6) % Math.max(1, live.length)];
        if (t && g.strike(t.box.left + t.box.w / 2, t.box.top + t.box.h * 0.4) === 'trigger') switched = true;
      }
      g.update(1 / 60);
      g.drain();
    }
    expect(g.phase).toBe('complete');
    expect(switched).toBe(true);
    expect([...seen]).toEqual(['lift', 'atrium', 'west-door', 'coolant-hall', 'catwalk', 'maze', 'maze-mid', 'maze-corner', 'exit-hall', 'exit-out']);
  });
});
