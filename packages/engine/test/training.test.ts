// The Hangar Demo's Basic Training: loads clean, and a player who does what each bay says gets through it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, type Sprite } from '../src/index.ts';

function load() {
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
  return validatePack(files);
}

/** Where to aim at a sprite: a plate's middle, a body's chest. */
const aim = (s: Sprite): [number, number] => [s.box.left + s.box.w / 2, s.box.top + s.box.h * (s.sheet === 'practice-sheet' ? 0.325 : 0.5)];
const inside = (s: Sprite, [x, y]: [number, number]) => x >= s.box.left && x <= s.box.left + s.box.w && y >= s.box.top && y <= s.box.top + s.box.h;

describe('basic training', () => {
  const r = load();

  it('validates with no errors or warnings, and has its own campaign', () => {
    expect(r.messages).toEqual([]);
    expect(r.pack!.strings.get('training')!.nodes.map((n) => n.level)).toEqual(['training']);
  });

  it('a player who follows each bay gets through it: reloads, pickups, grenades over cover, a barrel, the finish sign', () => {
    const g = new Game(r.pack!, 'training', { random: () => 0.5 });
    const seen: string[] = [];
    const got: Record<string, number> = {};
    let thrown = 0;
    /** Seconds in each bay, and shots in it. */
    const secs: Record<string, number> = {}, shots: Record<string, number> = {};
    for (let i = 0; i < 60 * 900 && g.phase === 'playing'; i++) {
      g.health = g.rules.player.health;
      if (seen[seen.length - 1] !== g.scene.id) seen.push(g.scene.id);
      secs[g.scene.id] = (secs[g.scene.id] ?? 0) + 1 / 60;
      if (i % 6 === 0) {
        const all = g.sprites().filter((s) => !s.animation.includes('fall') && !s.animation.startsWith('die') && s.alpha > 0.5);
        const boards = all.filter((s) => s.kind === 'friendly');
        const count = (res: string) => {
          got[res] = (got[res] ?? 0) + 1;
          if (res !== 'reload' && res !== 'ignored') shots[g.scene.id] = (shots[g.scene.id] ?? 0) + 1;
        };
        const pickup = all.find((s) => s.kind === 'pickup');
        const sign = all.find((s) => s.kind === 'choice' && s.id === 'finish');
        const scene = g.scene.id;
        // The bay's lesson, done the way it says.
        let live = all.filter((s) => s.kind === 'enemy' || s.kind === 'target' || s.kind === 'projectile' || (s.kind === 'object' && scene === 'barrels'));
        // Barrels: only the barrel is shot (waiting for it to come), and its blast does the rest.
        if (scene === 'barrels') live = live.filter((s) => s.kind === 'object');
        if (g.ammo === 0) count(g.press('reload', 0.95, 0.95));
        else if (sign) count(g.strike(...aim(sign)));
        else if (pickup) count(g.strike(pickup.box.left + pickup.box.w / 2, pickup.box.top + pickup.box.h / 2));
        else if (scene === 'grenades') {
          // Grenades only: the dummies crouch behind crates.
          const d = live.filter((s) => s.kind === 'target');
          if (d.length && g.grenades > 0 && !g.hud().grenadeArmed) g.press('grenade', 0.05, 0.95);
          else if (d.length && g.hud().grenadeArmed && g.strike(d[1 % d.length]!.box.left + d[1 % d.length]!.box.w / 2, d[0]!.box.top + d[0]!.box.h * 0.6) === 'grenade') thrown++;
        } else {
          // Never through a don't-shoot board.
          const t = live.map(aim).filter((p) => !boards.some((b) => inside(b, p)))[(i / 6) % Math.max(1, live.length) | 0];
          if (t) count(g.strike(...t));
        }
      }
      g.update(1 / 60);
      g.drain();
    }
    expect(g.phase).toBe('complete');
    expect(seen).toEqual(['basics', 'reload', 'dummies', 'live', 'cover', 'no-shoot', 'pickups', 'grenades', 'barrels', 'drones', 'drill', 'choose']);
    expect(got.reload).toBeGreaterThan(0);
    expect(got.friendly).toBeUndefined();
    expect(got.pickup).toBeGreaterThanOrEqual(4);
    expect(thrown).toBeGreaterThan(0);
    expect(thrown).toBeLessThanOrEqual(3);
    expect(got.choice).toBe(1);
    // The grenades cleared their bay well before the crouching dummies would stand up (45 s), and one shot
    // at each barrel cleared its bay.
    expect(secs.grenades).toBeLessThan(25);
    expect(shots.barrels).toBe(2);
  });
});
