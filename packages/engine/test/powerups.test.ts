// Enemy accuracy (less on the move), shooting while moving, weapons from pickups and the loadout, and
// grenades: armed on the grenade button, thrown where the next shot lands.
import { FLAT } from '../../schema/test/helpers.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { ARM_GUARD, Game, GRENADE_FUSE, GRENADE_SPOT, RELOAD_SPOT, type Outgoing, type Sprite } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

function loadSample(extra: Record<string, unknown> = {}): Pack {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const r = validatePack(readPackDir(dir, { extra: { ...FLAT, ...extra } }));
  if (!r.pack) throw new Error(JSON.stringify(r.messages));
  return r.pack;
}
const DT = 1 / 60;

/** A one-scene test level in the hangar with the given events. */
function arena(events: unknown[], more: Record<string, unknown> = {}) {
  return {
    'levels/arena.json': {
      schema: 1,
      id: 'arena',
      name: 'Arena',
      ...more,
      scenes: [{ id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [...events, { t: 0.5, type: 'hold', until: 'clear', max_hold: 60 }] }],
    },
  };
}
const grunt = (at: [number, number], extra: Record<string, unknown> = {}) => ({ t: 0, type: 'spawn', actor: 'grunt', at, ...extra });

function run(g: Game, seconds: number): Outgoing[] {
  const out: Outgoing[] = [];
  for (let i = 0; i < seconds * 60 && g.phase === 'playing'; i++) {
    g.update(DT);
    out.push(...g.drain());
  }
  return out;
}
const damage = (o: Outgoing[]) => o.filter((x) => x.type === 'damage').length;
const nearMisses = (o: Outgoing[]) => o.filter((x) => x.type === 'near_miss').length;
const enemies = (g: Game) => g.sprites().filter((s) => s.kind === 'enemy' && !s.animation.startsWith('die'));
/** The middle of a sprite's body zone. */
const body = (s: Sprite): [number, number] => [s.box.left + 0.5 * s.box.w, s.box.top + 0.6 * s.box.h];

describe('enemy accuracy', () => {
  // The grunt: accuracy 0.8, and half that on the move.
  const still = loadSample(arena([grunt([0.5, 0.65])]));
  const walking = loadSample(arena([grunt([0.2, 0.65], { path: [{ t: 0, x: 0.2, y: 0.65 }, { t: 40, x: 0.8, y: 0.65 }] })]));

  it('a standing enemy hits when the roll is under its accuracy and misses over it', () => {
    let g = new Game(still, 'arena', { random: () => 0.7 });
    let o = run(g, 3);
    expect([damage(o), nearMisses(o)]).toEqual([1, 0]);
    g = new Game(still, 'arena', { random: () => 0.9 });
    o = run(g, 3);
    expect([damage(o), nearMisses(o)]).toEqual([0, 1]);
    expect(o.some((x) => x.type === 'tone' && x.name === 'whiz')).toBe(true);
    expect(g.health).toBe(g.rules.player.health);
  });

  it('moving lowers the chance: the same roll that hits from a stop misses on the move', () => {
    const o = run(new Game(walking, 'arena', { random: () => 0.5 }), 3);
    expect([damage(o), nearMisses(o)]).toEqual([0, 1]); // 0.5 is over 0.8 x 0.5
    const hit = run(new Game(walking, 'arena', { random: () => 0.3 }), 3);
    expect(damage(hit)).toBe(1);
  });

  it('a drone bolt can fly past', () => {
    const p = loadSample(arena([{ t: 0, type: 'spawn', actor: 'drone', at: [0.5, 0.3], depth: 0.4 }]));
    const o = run(new Game(p, 'arena', { random: () => 0.99 }), 6);
    expect(damage(o)).toBe(0);
    expect(nearMisses(o)).toBeGreaterThan(0);
  });
});

describe('shooting while moving', () => {
  const path = [{ t: 0, x: 0.2, y: 0.65 }, { t: 6, x: 0.8, y: 0.65, dwell: 3 }];
  it('an enemy with stops on its path holds fire on the way unless fire_while_moving is set', () => {
    const held = loadSample(arena([grunt([0.2, 0.65], { path })]));
    expect(damage(run(new Game(held, 'arena', { random: () => 0 }), 5))).toBe(0);
    const firing = loadSample(arena([grunt([0.2, 0.65], { path, fire_while_moving: true })]));
    expect(damage(run(new Game(firing, 'arena', { random: () => 0 }), 5))).toBe(1);
  });
});

describe('weapons', () => {
  const p = loadSample(arena([grunt([0.5, 0.65]), { t: 0, type: 'pickup', pickup: 'shotgun', at: [0.2, 0.4], lifetime: 30 }]));
  const pickup = (g: Game) => g.sprites().find((s) => s.kind === 'pickup')!;
  const center = (s: Sprite): [number, number] => [s.box.left + s.box.w / 2, s.box.top + s.box.h / 2];

  it('a shotgun pickup arms the shotgun; its spread hits what the pistol would miss', () => {
    const g = new Game(p, 'arena', { random: () => 0 });
    run(g, 1);
    const s = enemies(g)[0]!;
    // Just outside the body zone (0.2 to 0.8 of the box across).
    const off: [number, number] = [s.box.left + 0.2 * s.box.w - 0.006, s.box.top + 0.6 * s.box.h];
    expect(g.strike(...off)).toBe('miss');
    expect(g.strike(...center(pickup(g)))).toBe('pickup');
    expect(g.hud().weapon).toEqual(expect.objectContaining({ name: 'Shotgun', rounds: 8 }));
    const hits = g.hits;
    expect(['hit', 'kill']).toContain(g.strike(...off));
    expect(g.hits).toBe(hits + 1); // six pellets, one shot, one hit for accuracy
    expect(g.hud().weapon!.rounds).toBe(7);
  });

  it('runs out after its rounds, or its time', () => {
    const g = new Game(p, 'arena', { random: () => 0 });
    run(g, 1);
    g.strike(...center(pickup(g)));
    for (let i = 0; i < 7; i++) {
      g.strike(0.5, 0.1);
      run(g, 0.1);
      if (g.ammo === 0) {
        g.strike(0.9, 0.9);
        run(g, 1);
      }
    }
    expect(g.weapon).not.toBeNull();
    g.strike(0.5, 0.1);
    expect(g.weapon).toBeNull();

    const t = new Game(p, 'arena', { random: () => 0 });
    run(t, 1);
    t.strike(...center(pickup(t)));
    run(t, 21);
    expect(t.weapon).toBeNull();
  });

  it('shooting a weapon pickup with the last round of a weapon keeps the new one', () => {
    // The shotgun from the loadout with one round left; its last shot takes another shotgun pickup.
    const q = loadSample(arena([grunt([0.5, 0.65]), { t: 0, type: 'pickup', pickup: 'shotgun', at: [0.2, 0.4], lifetime: 30 }], { loadout: { weapon: 'shotgun', weapon_rounds: 1 } }));
    const g = new Game(q, 'arena', { random: () => 0 });
    run(g, 1);
    expect(g.hud().weapon?.rounds).toBe(1);
    expect(g.strike(...center(pickup(g)))).toBe('pickup');
    expect(g.hud().weapon).toEqual(expect.objectContaining({ name: 'Shotgun', rounds: 8 }));
  });

  it('a loadout weapon is in hand from the start', () => {
    const q = loadSample(arena([grunt([0.5, 0.65])], { loadout: { weapon: 'shotgun' } }));
    expect(new Game(q, 'arena').hud().weapon?.name).toBe('Shotgun');
  });
});

describe('launcher', () => {
  // A weapon whose rounds burst where they land.
  const weapons = JSON.parse(readFileSync(fileURLToPath(new URL('../../../packs/core/weapons.json', import.meta.url)), 'utf8'));
  weapons.weapons.push({ id: 'launcher', name: 'Launcher', duration_rounds: 4, blast: { radius: 0.12, damage: 3 } });
  const p = loadSample({ 'weapons.json': weapons, ...arena([grunt([0.45, 0.65]), grunt([0.55, 0.65]), { t: 0, type: 'pickup', pickup: 'shotgun', at: [0.15, 0.4], lifetime: 30 }], { loadout: { weapon: 'launcher' } }) });

  it('a round that misses still bursts where it lands, a moment later, taking everything near', () => {
    const g = new Game(p, 'arena', { random: () => 0.99 });
    run(g, 1);
    const [a, b] = enemies(g).map(body);
    expect(g.strike((a![0] + b![0]) / 2, a![1] - 0.02)).toBe('miss');
    expect(g.kills).toBe(0);
    const o = run(g, 0.2);
    expect(o.some((x) => x.type === 'blast')).toBe(true);
    expect(g.kills).toBe(2);
    expect(g.hud().weapon!.rounds).toBe(3);
  });

  it('a round that lands on a pickup takes it, with no burst', () => {
    const g = new Game(p, 'arena', { random: () => 0.99 });
    run(g, 1);
    const pu = g.sprites().find((s) => s.kind === 'pickup')!;
    expect(g.strike(pu.box.left + pu.box.w / 2, pu.box.top + pu.box.h / 2)).toBe('pickup');
    expect(run(g, 0.3).some((x) => x.type === 'blast')).toBe(false);
  });
});

describe('grenades', () => {
  const two = loadSample(arena([grunt([0.45, 0.65]), grunt([0.55, 0.65]), { t: 0, type: 'pickup', pickup: 'grenade', at: [0.15, 0.4], lifetime: 30 }], { loadout: { grenades: 1 } }));
  const spot = (): [number, number] => [GRENADE_SPOT.left + GRENADE_SPOT.w / 2, GRENADE_SPOT.top + GRENADE_SPOT.h / 2];

  it('arm on the grenade button, throw where the next shot lands; the blast takes everything near', () => {
    const g = new Game(two, 'arena', { random: () => 0.99 });
    run(g, 1);
    expect(g.hud().grenades).toBe(1);
    expect(g.strike(...spot())).toBe('arm');
    expect(g.hud().grenadeArmed).toBe(true);
    const [a, b] = enemies(g).map(body);
    const ammo = g.ammo;
    expect(g.strike((a![0] + b![0]) / 2, a![1])).toBe('grenade');
    expect([g.ammo, g.grenades, g.grenadeArmed]).toEqual([ammo, 0, false]); // thrown, not fired
    expect(g.kills).toBe(0);
    const o = run(g, GRENADE_FUSE + 0.05);
    expect(o.some((x) => x.type === 'blast')).toBe(true);
    expect(g.kills).toBe(2);
    expect(g.combo).toBe(1); // one step for the throw
    // None left: the button does nothing.
    expect(g.strike(...spot())).toBe('ignored');
  });

  it('a barrier in front of an enemy shields it from the blast', () => {
    const lv = arena([grunt([0.45, 0.65], { depth: 0.6 }), grunt([0.56, 0.65], { depth: 0.6 })], { loadout: { grenades: 1 } });
    // A concrete block in front of the right one, covering its middle.
    (lv['levels/arena.json'].scenes[0] as Record<string, unknown>).barriers = [{ sprite: { sheet: 'barriers-sheet', animation: 'concrete' }, at: [0.65, 0.66], depth: 0.4, height: 0.2 }];
    const g = new Game(loadSample(lv), 'arena', { random: () => 0.99 });
    run(g, 1);
    expect(g.strike(...spot())).toBe('arm');
    const [a] = enemies(g).sort((p, q) => p.box.left - q.box.left).map(body);
    expect(g.strike(a![0] + 0.02, a![1])).toBe('grenade');
    run(g, GRENADE_FUSE + 0.05);
    expect(g.kills).toBe(1);
  });

  it('a grenade still on its fuse when the scene ends goes off in that scene, not the next', () => {
    const bg = [{ image: 'assets/images/hangar-far.png' }], cam = [{ t: 0, x: 0.5, y: 0.5 }];
    const lv = {
      'levels/arena.json': {
        schema: 1, id: 'arena', name: 'Arena', loadout: { grenades: 1 },
        scenes: [
          { id: 'a', background: bg, camera: cam, events: [grunt([0.5, 0.65]), { t: 1.2, type: 'end_scene' }] },
          // The next scene has a grunt in the same spot on the picture, which the old grenade must not touch.
          { id: 'b', background: bg, camera: cam, events: [grunt([0.5, 0.65], { escape: 30 }), { t: 0.5, type: 'hold', until: 'clear', max_hold: 30 }] },
        ],
      },
    };
    const g = new Game(loadSample(lv), 'arena', { random: () => 0.99 });
    run(g, 1);
    expect(g.strike(...spot())).toBe('arm');
    const [a] = enemies(g).map(body);
    expect(g.strike(a![0], a![1])).toBe('grenade');
    // The scene ends 0.2 s later, before the fuse: the grenade goes off then, on the grunt it was thrown at.
    const o = run(g, 0.3);
    expect(o.filter((x) => x.type === 'blast')).toHaveLength(1);
    expect(g.kills).toBe(1);
    const after = run(g, 2);
    expect(after.some((x) => x.type === 'blast')).toBe(false);
    expect(g.kills).toBe(1);
    expect(enemies(g)).toHaveLength(1);
  });

  it('a second tap on the button disarms; a grenade pickup adds one', () => {
    const g = new Game(two, 'arena', { random: () => 0.99 });
    run(g, 1);
    g.strike(...spot());
    // A second strike on the button just after arming is the same shot seen twice (ARM_GUARD): still armed.
    expect(g.strike(...spot())).toBe('ignored');
    expect(g.grenadeArmed).toBe(true);
    run(g, ARM_GUARD + 0.05);
    g.strike(...spot());
    expect([g.grenadeArmed, g.grenades]).toEqual([false, 1]);
    const pu = g.sprites().find((s) => s.kind === 'pickup')!;
    expect(g.strike(pu.box.left + pu.box.w / 2, pu.box.top + pu.box.h / 2)).toBe('pickup');
    expect(g.grenades).toBe(2);
  });

  it('no button without grenades in the pack', () => {
    // The pack's level that uses pickups is swapped for an empty one.
    const empty = (id: string) => ({ schema: 1, id, name: 'x', scenes: [{ id: 's', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [] }] });
    const p = loadSample({ ...arena([grunt([0.5, 0.65])]), 'weapons.json': { schema: 1, id: 'weapons', weapons: [] }, 'pickups.json': { schema: 1, id: 'pickups', pickups: [] }, 'levels/level-1.json': empty('level-1'), 'levels/evacuation.json': empty('evacuation'), 'levels/last-stand.json': empty('last-stand') });
    const g = new Game(p, 'arena');
    expect(g.hud().grenadeMax).toBe(0);
    expect(g.strike(...spot())).toBe('miss');
  });
});

describe('buttons on a status bar (spots: bar)', () => {
  const two = loadSample(arena([grunt([0.45, 0.65]), grunt([0.55, 0.65])], { loadout: { grenades: 1 } }));
  const corner = (b: typeof GRENADE_SPOT): [number, number] => [b.left + b.w / 2, b.top + b.h / 2];

  it('the picture corners are plain shots; press() reloads and arms', () => {
    const g = new Game(two, 'arena', { random: () => 0.99, spots: 'bar' });
    run(g, 1);
    const ammo = g.ammo;
    expect(g.strike(...corner(GRENADE_SPOT))).toBe('miss');
    expect(g.strike(...corner(RELOAD_SPOT))).toBe('miss');
    expect([g.ammo, g.grenadeArmed, g.reloading]).toEqual([ammo - 2, false, false]);
    expect(g.press('grenade', 0.1, 1.08)).toBe('arm');
    expect(g.grenadeArmed).toBe(true);
    run(g, ARM_GUARD + 0.05);
    expect(g.press('grenade', 0.1, 1.08)).toBe('arm');
    expect(g.grenadeArmed).toBe(false);
    g.drain();
    expect(g.press('reload', 0.93, 1.08)).toBe('reload');
    expect(g.reloading).toBe(true);
    expect(g.drain().some((x) => x.type === 'marker' && x.y > 1)).toBe(true);
  });

  it('press() does nothing when there is nothing to do', () => {
    const g = new Game(two, 'arena', { spots: 'bar' });
    run(g, 1);
    expect(g.press('reload', 0.93, 1.08)).toBe('ignored'); // full
    g.grenades = 0;
    expect(g.press('grenade', 0.1, 1.08)).toBe('ignored');
  });
});

describe('crouching and difficulty', () => {
  // The grunt: accuracy 0.8. Crouched x1.2 (0.96); easy x0.75 (0.6), hard x1.2 (0.96).
  const crouched = loadSample(arena([grunt([0.5, 0.65], { path: [{ t: 0, x: 0.5, y: 0.65, dwell: 20, crouch: true }] })]));
  const standing = loadSample(arena([grunt([0.5, 0.65])]));

  it('an enemy shooting from a crouch is steadier than one standing', () => {
    expect(damage(run(new Game(standing, 'arena', { random: () => 0.9 }), 3))).toBe(0);
    expect(damage(run(new Game(crouched, 'arena', { random: () => 0.9 }), 3))).toBe(1);
  });

  it('difficulty scales enemy accuracy', () => {
    const at = (difficulty: 'easy' | 'normal' | 'hard', roll: number) => damage(run(new Game(standing, 'arena', { difficulty, random: () => roll }), 3));
    expect([at('normal', 0.9), at('hard', 0.9)]).toEqual([0, 1]);
    expect([at('normal', 0.7), at('easy', 0.7)]).toEqual([1, 0]);
  });

  it('an actor can override it per difficulty', () => {
    const p = loadSample({ ...arena([grunt([0.5, 0.65])]), 'actors/grunt.json': { ...JSON.parse(readFileSync(fileURLToPath(new URL('../../../packs/core/actors/grunt.json', import.meta.url)), 'utf8')), difficulty: { normal: { accuracy_mult: 0.5 } } } });
    expect(damage(run(new Game(p, 'arena', { random: () => 0.5 }), 3))).toBe(0); // 0.8 x 0.5 = 0.4
  });
});

describe('settings on each power-up', () => {
  const center = (s: Sprite): [number, number] => [s.box.left + s.box.w / 2, s.box.top + s.box.h / 2];
  const take = (g: Game, id: string) => g.strike(...center(g.sprites().find((s) => s.kind === 'pickup' && s.id === id)!));

  it('a weapon pickup with its own count and timer', () => {
    const p = loadSample(arena([grunt([0.5, 0.65]), { t: 0, type: 'pickup', pickup: 'shotgun', at: [0.2, 0.4], lifetime: 30, count: 3, time: 0 }]));
    const g = new Game(p, 'arena', { random: () => 0.99 });
    run(g, 1);
    expect(take(g, 'shotgun')).toBe('pickup');
    expect(g.hud().weapon).toEqual(expect.objectContaining({ rounds: 3, left: 1 }));
    run(g, 25); // no time limit
    expect(g.weapon).not.toBeNull();
    for (let i = 0; i < 3; i++) g.strike(0.5, 0.1);
    expect(g.weapon).toBeNull();
  });

  it('a grenade pickup that gives two', () => {
    const p = loadSample(arena([grunt([0.5, 0.65]), { t: 0, type: 'pickup', pickup: 'grenade', at: [0.2, 0.4], lifetime: 30, count: 2 }]));
    const g = new Game(p, 'arena', { random: () => 0.99 });
    run(g, 1);
    take(g, 'grenade');
    expect(g.grenades).toBe(2);
  });

  it('a loadout weapon with its own limits', () => {
    const p = loadSample(arena([grunt([0.5, 0.65])], { loadout: { weapon: 'shotgun', weapon_rounds: 0, weapon_time: 5 } }));
    const g = new Game(p, 'arena', { random: () => 0.99 });
    expect(g.hud().weapon).toEqual(expect.objectContaining({ rounds: null }));
    run(g, 4);
    for (let i = 0; i < 9; i++) g.strike(0.5, 0.1);
    expect(g.weapon).not.toBeNull(); // past its 8 rounds: no round limit here
    run(g, 1.1);
    expect(g.weapon).toBeNull();
  });
});

describe('explosive barrels', () => {
  const barrel = (at: [number, number], extra: Record<string, unknown> = {}) => ({ t: 0, type: 'spawn', actor: 'barrel', at, ...extra });
  const barrels = (g: Game) => g.sprites().filter((s) => s.kind === 'object');
  /** The middle of the drum. */
  const drum = (s: Sprite): [number, number] => [s.box.left + 0.5 * s.box.w, s.box.top + 0.755 * s.box.h];

  it('a shot barrel blows up a moment later, killing the enemies next to it and setting off the barrel beside it', () => {
    // Two barrels side by side, a grunt by each; one grunt far off.
    const p = loadSample(arena([barrel([0.4, 0.65]), barrel([0.5, 0.65]), grunt([0.35, 0.65]), grunt([0.57, 0.65]), grunt([0.92, 0.65])]));
    const g = new Game(p, 'arena', { random: () => 0.99 });
    run(g, 0.6);
    const [b0] = barrels(g);
    const score = g.score;
    expect(g.strike(...drum(b0!))).toBe('kill');
    expect(g.kills).toBe(0); // a barrel is not a kill
    expect(g.score).toBeGreaterThan(score);
    const o = run(g, 1);
    // Two blasts: the one shot, then the one beside it, set off.
    expect(o.filter((x) => x.type === 'blast').length).toBe(2);
    expect(g.kills).toBe(2);
    expect(enemies(g).length).toBe(1);
    expect(o.some((x) => x.type === 'points' && x.label === 'blast')).toBe(true);
    expect(g.health).toBe(g.rules.player.health); // the player is not hurt
  });

  it('a barrel far from the blast, or much nearer the camera, is left standing', () => {
    // A grunt far off keeps the scene going.
    const p = loadSample(arena([barrel([0.3, 0.65]), barrel([0.8, 0.65]), barrel([0.33, 0.9], { depth: 0.15 }), grunt([0.95, 0.65])]));
    const g = new Game(p, 'arena', { random: () => 0.99 });
    run(g, 0.6);
    const [b0] = barrels(g).sort((a, b) => a.box.left - b.box.left);
    expect(g.strike(...drum(b0!))).toBe('kill');
    const o = run(g, 1);
    expect(o.filter((x) => x.type === 'blast').length).toBe(1);
    expect(barrels(g).filter((s) => !s.animation.startsWith('die')).length).toBe(2);
  });

  it('a grenade sets one off; barrels never attack, escape or hold up a scene', () => {
    const p = loadSample(arena([barrel([0.5, 0.65], { escape: 1 })], { loadout: { grenades: 1 } }));
    const g = new Game(p, 'arena', { random: () => 0.99 });
    const o = run(g, 4);
    // The hold until clear does not wait for it, nor does the scene's end: the level is over with it standing.
    expect(g.phase).toBe('complete');
    expect(damage(o) + nearMisses(o)).toBe(0);
    const g2 = new Game(loadSample(arena([barrel([0.5, 0.65]), grunt([0.05, 0.65])], { loadout: { grenades: 1 } })), 'arena', { random: () => 0.99 });
    run(g2, 0.3);
    const [b] = barrels(g2);
    g2.strike(GRENADE_SPOT.left + GRENADE_SPOT.w / 2, GRENADE_SPOT.top + GRENADE_SPOT.h / 2);
    g2.strike(...drum(b!));
    const o2 = run(g2, GRENADE_FUSE + 0.5);
    expect(o2.filter((x) => x.type === 'blast').length).toBe(2);
  });
});

describe('hold linger: time for pickups left once clear', () => {
  /** A grunt and a health pack, a hold until clear (with its linger), then a second scene. */
  const level = (hold: Record<string, unknown>, pickup = true) =>
    loadSample({
      'levels/arena.json': {
        schema: 1,
        id: 'arena',
        name: 'Arena',
        scenes: [
          { id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [grunt([0.5, 0.65]), ...(pickup ? [{ t: 0, type: 'pickup', pickup: 'health-pack', at: [0.2, 0.5], lifetime: 30 }] : []), { t: 0.5, type: 'hold', until: 'clear', max_hold: 60, ...hold }] },
          { id: 'b', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'hold', until: 'time', time: 30 }] },
        ],
      },
    });
  /** Plays until the grunt is down, then on for some seconds: the scene it is in then. */
  const clearThen = (g: Game, seconds: number) => {
    run(g, 1);
    while (enemies(g).length) {
      g.strike(...body(enemies(g)[0]!));
      run(g, 0.1);
    }
    run(g, seconds);
    return g.scene.id;
  };
  const pack = () => g0.sprites().find((s) => s.kind === 'pickup');
  let g0: Game;

  it('without linger, the scene goes on at once, pickups or not', () => {
    g0 = new Game(level({}), 'arena', { random: () => 0.99 });
    expect(clearThen(g0, 1)).toBe('b');
  });

  it('with linger, it waits while a pickup is left, and goes on once it is taken', () => {
    g0 = new Game(level({ linger: 4 }), 'arena', { random: () => 0.99 });
    expect(clearThen(g0, 2)).toBe('a');
    expect(g0.hud().holding).toBe(true);
    const p = pack()!;
    expect(g0.strike(p.box.left + p.box.w / 2, p.box.top + p.box.h / 2)).toBe('pickup');
    run(g0, 0.5);
    expect(g0.scene.id).toBe('b');
  });

  it('goes on after the linger when the pickup is left where it is', () => {
    g0 = new Game(level({ linger: 4 }), 'arena', { random: () => 0.99 });
    expect(clearThen(g0, 3.5)).toBe('a');
    run(g0, 1);
    expect(g0.scene.id).toBe('b');
  });

  it('does not wait when no pickup is left', () => {
    g0 = new Game(level({ linger: 4 }, false), 'arena', { random: () => 0.99 });
    expect(clearThen(g0, 0.5)).toBe('b');
  });

  it('the pack check warns about a linger on a hold until time', () => {
    const files = readPackDir(fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url)), { extra: FLAT });
    const lvl = JSON.parse(new TextDecoder().decode(files.get('levels/level-1.json')));
    lvl.scenes[0].events.push({ t: 0.1, type: 'hold', until: 'time', time: 2, linger: 3 });
    files.set('levels/level-1.json', new TextEncoder().encode(JSON.stringify(lvl)));
    expect(validatePack(files).messages).toContainEqual(expect.objectContaining({ code: 'hold/linger-time', severity: 'warning' }));
  });
});

describe('armor', () => {
  // Light (25), armor (50) and heavy (100, holding up to 100) from core; the rules' cap is 50.
  const kinds = (...ids: string[]) => loadSample(arena(ids.map((id, i) => ({ t: 0, type: 'pickup', pickup: id, at: [0.15 + 0.2 * i, 0.4], lifetime: 30 }))));
  const take = (g: Game, id: string) => {
    const s = g.sprites().find((x) => x.kind === 'pickup' && x.id === id)!;
    expect(g.strike(s.box.left + s.box.w / 2, s.box.top + s.box.h / 2)).toBe('pickup');
    run(g, 0.1);
  };

  it('light and plain armor add up to the rules’ cap', () => {
    const g = new Game(kinds('armor-light', 'armor', 'armor-light'), 'arena', { random: () => 0.99 });
    run(g, 0.1);
    take(g, 'armor-light');
    expect(g.armor).toBe(25);
    take(g, 'armor');
    expect(g.armor).toBe(50);
  });

  it('heavy armor holds 100, and lighter armor after it never takes any away', () => {
    const g = new Game(kinds('armor-heavy', 'armor-light'), 'arena', { random: () => 0.99 });
    run(g, 0.1);
    take(g, 'armor-heavy');
    expect(g.armor).toBe(100);
    take(g, 'armor-light');
    expect(g.armor).toBe(100);
  });
});

describe('lag compensation', () => {
  // A grunt walking across: 0.6 of the picture in 6 s (0.1 a second).
  const p = loadSample(arena([grunt([0.2, 0.65], { path: [{ t: 0, x: 0.2, y: 0.65 }, { t: 6, x: 0.8, y: 0.65 }] })]));
  const where = (g: Game) => body(enemies(g)[0]!);

  it('judges a strike against the picture `ago` seconds back', () => {
    const g = new Game(p, 'arena', { random: () => 0.99 });
    g.keepPast = 0.5;
    run(g, 1);
    const then = where(g);
    run(g, 0.3);
    // Where it was 0.3 s ago is behind it now: a miss now, the body then.
    expect(g.peek(...then)).toBe('miss');
    expect(g.peek(...then, 0.3)).toMatch(/^grunt:/);
    expect(g.strike(...then, 0, 0.3)).toBe('hit');
  });

  it('keeps nothing when it is off, and then judges as now', () => {
    const g = new Game(p, 'arena', { random: () => 0.99 });
    run(g, 1);
    const then = where(g);
    run(g, 0.3);
    expect(g.peek(...then, 0.3)).toBe('miss');
    expect(g.strike(...then, 0, 0.3)).toBe('miss');
  });

  it('cannot hit what is gone since', () => {
    const g = new Game(p, 'arena', { random: () => 0.99 });
    g.keepPast = 0.5;
    run(g, 1);
    const then = where(g);
    run(g, 0.2);
    while (g.hud().score === 0 || enemies(g).length) if (g.strike(...where(g)) === 'kill' || g.hud().ammo === 0) break;
    expect(enemies(g).length).toBe(0);
    expect(g.peek(...then, 0.2)).toBe('miss');
  });
});
