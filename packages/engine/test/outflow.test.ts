// Outflow, the Relay Station pack's second level: the campaign goes on to it, and a player gets through
// it by the main route, by the locker and side passage, and by the surge when the valves are left too long.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, type Sprite } from '../src/index.ts';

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

const mid = (s: Sprite): [number, number] => [s.box.left + s.box.w / 2, s.box.top + s.box.h / 2];

/**
 * Plays the level with full health, shooting what is there: pickups first, then enemies, embers, barrels
 * and valves. Triggers only when asked; valves not at all when told to leave them.
 */
function play(opts: { triggers?: boolean; valves?: boolean } = {}) {
  const r = load();
  const g = new Game(r.pack!, 'outflow', { random: () => 0.5 });
  const seen: string[] = [];
  const bars: { scene: string; name: string; left: number }[] = [];
  // The weapon in hand by the end of each scene.
  const weapons = new Map<string, string>();
  let shotTriggers = 0, armor = 0;
  for (let i = 0; i < 60 * 600 && g.phase === 'playing'; i++) {
    g.health = g.rules.player.health;
    armor = Math.max(armor, g.armor);
    if (seen[seen.length - 1] !== g.scene.id) seen.push(g.scene.id);
    const w = g.hud().weapon;
    if (w) weapons.set(g.scene.id, w.name);
    const bar = g.hud().boss;
    if (bar) bars.push({ scene: g.scene.id, ...bar });
    if (i % 6 === 0) {
      const all = g.sprites().filter((s) => !s.animation.startsWith('die') && s.alpha > 0.5);
      const trigger = opts.triggers ? all.find((s) => s.kind === 'trigger') : undefined;
      const pickup = all.find((s) => s.kind === 'pickup');
      const live = all.filter((s) => s.kind === 'enemy' || s.kind === 'boss' || s.kind === 'projectile' || s.kind === 'object' || (s.kind === 'target' && opts.valves !== false));
      const t = trigger ?? pickup ?? live[(i / 6) % Math.max(1, live.length) | 0];
      if (g.ammo === 0) g.press('reload', 0.95, 0.95);
      else if (t && g.strike(...mid(t)) === 'trigger') shotTriggers++;
    }
    g.update(1 / 60);
    g.drain();
  }
  return { g, seen, shotTriggers, armor, bars, weapons };
}

describe('outflow', () => {
  it('the pack checks clean, and its campaign goes on from the relay to Outflow', () => {
    const r = load();
    expect(r.messages).toEqual([]);
    expect(r.pack!.strings.get('relay-campaign')!.nodes.map((n) => n.level)).toEqual(['relay-station', 'outflow']);
  });

  it('the main route: lobby to the freight lift, the valves shut in time', () => {
    const { g, seen } = play();
    expect(g.phase).toBe('complete');
    expect(seen).toEqual(['lift', 'lobby', 'pump-hall', 'bridges', 'gallery', 'corridor', 'valves', 'tank', 'crawler', 'freight-lift']);
  });

  it('shooting the locker lock and the hidden switches takes the locker, the side passage and the sump', () => {
    const { g, seen, shotTriggers, armor } = play({ triggers: true });
    expect(g.phase).toBe('complete');
    expect(shotTriggers).toBe(3);
    expect(seen).toEqual(['lift', 'lobby', 'pump-hall', 'bridges', 'gallery', 'locker', 'corridor', 'passage', 'passage-end', 'valves', 'tank', 'sump-tunnel', 'sump', 'crawler', 'freight-lift']);
    expect(armor).toBe(50);
  });

  it('the secret sump: the Breacher from the tunnel, and the hulk, a boss whose bar falls to empty, before the crawler', () => {
    const { bars, weapons } = play({ triggers: true });
    expect(weapons.get('sump-tunnel')).toBe('Breacher');
    const hulk = bars.filter((b) => b.scene === 'sump');
    expect(hulk[0]).toMatchObject({ name: 'Sump hulk', left: 1 });
    expect(hulk[hulk.length - 1]!.left).toBe(0);
    expect(bars.some((b) => b.scene === 'crawler' && b.name === 'Shaft crawler')).toBe(true);
  });

  it('leaving the valves until the timer runs out brings the surge, then the tank', () => {
    const { g, seen } = play({ valves: false });
    expect(g.phase).toBe('complete');
    expect(seen).toEqual(['lift', 'lobby', 'pump-hall', 'bridges', 'gallery', 'corridor', 'valves', 'surge', 'tank', 'crawler', 'freight-lift']);
  });

  it("the crawler is a boss: its bar shows its name and falls as it is hit, to empty, until it is killed", () => {
    const { bars, g } = play();
    expect(g.phase).toBe('complete');
    expect(new Set(bars.map((b) => b.scene))).toEqual(new Set(['crawler']));
    expect(bars[0]).toMatchObject({ name: 'Shaft crawler', left: 1 });
    for (let i = 1; i < bars.length; i++) expect(bars[i]!.left).toBeLessThanOrEqual(bars[i - 1]!.left);
    expect(bars[bars.length - 1]!.left).toBe(0);
  });
});
