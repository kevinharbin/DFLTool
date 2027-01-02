// The Basic Training pack: loads clean, and a player who does what each bay says gets through it, and meets
// every lesson on the way: reloading, pickups, a drop and armor, grenades over cover, a barrel, a boss, a switch.
import { fileURLToPath } from 'node:url';
import { validatePack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, type Sprite } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

function load() {
  const dir = fileURLToPath(new URL('../../../packs/basic-training', import.meta.url));
  const files = readPackDir(dir);
  return validatePack(files);
}

/** Where to aim at a sprite: a plate's middle, a body's chest, a barrel's drum (low in its cell, which leaves room for the blast). */
const aim = (s: Sprite): [number, number] => [s.box.left + s.box.w / 2, s.box.top + s.box.h * (s.sheet === 'practice-sheet' ? 0.325 : s.kind === 'object' ? 0.72 : 0.5)];

describe('basic training', () => {
  const r = load();

  it('validates with no errors or warnings, as a pack of its own', () => {
    expect(r.messages).toEqual([]);
    expect(r.pack!.strings.get('training-campaign')!.nodes.map((n) => n.level)).toEqual(['training']);
  });

  it('a player who follows each bay gets through it: reloads, pickups, armor, grenades over cover, a barrel, a boss, a switch, the finish sign', () => {
    const g = new Game(r.pack!, 'training', { random: () => 0.5 });
    const seen: string[] = [];
    const got: Record<string, number> = {};
    let thrown = 0, sawBoss = false, bossDrop = 0;
    let armorHeld = 0;
    /** Seconds in each bay, and shots in it. */
    const secs: Record<string, number> = {}, shots: Record<string, number> = {};
    for (let i = 0; i < 60 * 900 && g.phase === 'playing'; i++) {
      g.health = g.rules.player.health;
      if (seen[seen.length - 1] !== g.scene.id) seen.push(g.scene.id);
      secs[g.scene.id] = (secs[g.scene.id] ?? 0) + 1 / 60;
      if (i % 6 === 0) {
        const all = g.sprites().filter((s) => !s.animation.includes('fall') && !s.animation.startsWith('die') && s.alpha > 0.5);
        const count = (res: string) => {
          got[res] = (got[res] ?? 0) + 1;
          // A grenade left armed from its bay and thrown is not a shot.
          if (res !== 'reload' && res !== 'ignored' && res !== 'grenade') shots[g.scene.id] = (shots[g.scene.id] ?? 0) + 1;
        };
        const pickup = all.find((s) => s.kind === 'pickup');
        const sign = all.find((s) => s.kind === 'choice' && s.id === 'finish');
        const lever = all.find((s) => s.kind === 'trigger');
        const scene = g.scene.id;
        // The bay's lesson, done the way it says.
        let live = all.filter((s) => s.kind === 'enemy' || s.kind === 'boss' || s.kind === 'target' || s.kind === 'projectile' || (s.kind === 'object' && scene === 'barrels'));
        if (live.some((s) => s.kind === 'boss')) sawBoss = true;
        // Barrels: only the barrel is shot (waiting for it to come), and its blast does the rest.
        if (scene === 'barrels') live = live.filter((s) => s.kind === 'object');
        if (g.ammo === 0) count(g.press('reload', 0.95, 0.95));
        else if (sign) count(g.strike(...aim(sign)));
        else if (pickup) {
          if (scene === 'drones') bossDrop = pickup.box.top + pickup.box.h;
          count(g.strike(pickup.box.left + pickup.box.w / 2, pickup.box.top + pickup.box.h / 2));
        } else if (lever && !live.length) count(g.strike(lever.box.left + lever.box.w / 2, lever.box.top + lever.box.h / 2));
        else if (scene === 'grenades') {
          // Grenades only: the dummies crouch behind crates.
          const d = live.filter((s) => s.kind === 'target');
          if (d.length && g.grenades > 0 && !g.hud().grenadeArmed) g.press('grenade', 0.05, 0.95);
          else if (d.length && g.hud().grenadeArmed && g.strike(d[1 % d.length]!.box.left + d[1 % d.length]!.box.w / 2, d[0]!.box.top + d[0]!.box.h * 0.6) === 'grenade') thrown++;
        } else {
          // Never where the shot would land on a don't-shoot board or a person walking through.
          const t = live.map(aim).filter((p) => !/^(no-shoot|worker)/.test(g.peek(...p)))[(i / 6) % Math.max(1, live.length) | 0];
          if (t) count(g.strike(...t));
        }
      }
      armorHeld = Math.max(armorHeld, g.armor);
      g.update(1 / 60);
      g.drain();
    }
    expect(g.phase).toBe('complete');
    expect(seen).toEqual(['basics', 'reload', 'dummies', 'live', 'cover', 'no-shoot', 'pickups', 'grenades', 'barrels', 'drones', 'drill', 'choose']);
    expect(got.reload).toBeGreaterThan(0);
    // No board or person was ever hit.
    expect(got.friendly).toBeUndefined();
    expect(got.pickup).toBeGreaterThanOrEqual(4);
    expect(thrown).toBeGreaterThan(0);
    expect(thrown).toBeLessThanOrEqual(3);
    expect(got.choice).toBe(1);
    // The dummy's drop was armor, and it was taken (the shotgun's other pellets may take it in the same shot);
    // the boss came and went, its drop on the floor below it, not in the air; the switch opened the way.
    expect(armorHeld).toBeGreaterThan(0);
    expect(bossDrop).toBeGreaterThan(0.55);
    expect(sawBoss).toBe(true);
    expect(got.trigger).toBe(1);
    expect(secs.drones).toBeLessThan(60);
    // Every bay cleared well inside its hold: none waits out its 90 s for a target that cannot be shot.
    for (const [bay, s] of Object.entries(secs)) expect(s, bay).toBeLessThan(45);
    // The grenades cleared their bay well before the crouching dummies would stand up (45 s), and one shot
    // at each barrel cleared its bay.
    expect(secs.grenades).toBeLessThan(25);
    expect(shots.barrels).toBe(2);
  });
});
