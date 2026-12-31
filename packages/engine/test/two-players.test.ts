// Two players in one game (spec 6.7.1, 6.7.2): each with their own magazine, health, score and spots;
// enemies hurt the player whose half they are in; a player at zero waits for the other to clear the wave.
import { FLAT } from '../../schema/test/helpers.ts';
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { Game, RELOAD_SPOT, spotsFor, type Outgoing, type Sprite } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

function load(name: string, extra: Record<string, unknown> = {}): Pack {
  const dir = fileURLToPath(new URL(`../../../packs/${name}`, import.meta.url));
  const files = readPackDir(dir, { extra: name === 'hangar-demo' ? FLAT : {} });
  for (const [f, v] of Object.entries(extra)) files.set(f, new TextEncoder().encode(JSON.stringify(v)));
  const r = validatePack(files);
  if (!r.pack) throw new Error(JSON.stringify(r.messages));
  return r.pack;
}

/** A hangar scene with these events, a hold until clear, then 20 s more before it ends. */
function arena(events: unknown[]) {
  return load('hangar-demo', {
    'levels/arena.json': {
      schema: 1,
      id: 'arena',
      name: 'Arena',
      scenes: [{ id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [...events, { t: 0.5, type: 'hold', until: 'clear', max_hold: 60 }, { t: 20, type: 'end_scene' }] }],
    },
  });
}
const grunt = (x: number, t = 0) => ({ t, type: 'spawn', actor: 'grunt', at: [x, 0.65] });

function run(g: Game, seconds: number): Outgoing[] {
  const out: Outgoing[] = [];
  for (let i = 0; i < seconds * 60 && g.phase === 'playing'; i++) {
    g.update(1 / 60);
    out.push(...g.drain());
  }
  return out;
}
const live = (g: Game) => g.sprites().filter((s) => s.kind === 'enemy' && !s.animation.startsWith('die'));
const body = (s: Sprite): [number, number] => [s.box.left + 0.5 * s.box.w, s.box.top + 0.6 * s.box.h];
const nearest = (g: Game, x: number) => live(g).sort((a, b) => Math.abs(body(a)[0] - x) - Math.abs(body(b)[0] - x))[0]!;

describe('two players', () => {
  it('one player is the default, and the one-player fields are player 1', () => {
    const g = new Game(arena([grunt(0.5)]), 'arena');
    expect(g.players).toHaveLength(1);
    g.health = 42;
    expect(g.players[0]!.health).toBe(42);
    expect(g.hud()).toMatchObject({ player: 0, players: 1, down: false, health: 42 });
  });

  it('each has their own magazine and score; a kill counts for who made it', () => {
    const g = new Game(arena([grunt(0.3), grunt(0.7)]), 'arena', { players: 2, random: () => 0.99 });
    run(g, 0.6);
    const [p1, p2] = g.players;
    // Player 2 kills the left one (strikes go wherever the shot lands; attribution is the app's job).
    expect(g.strike(...body(nearest(g, 0.3)), 1)).toBe('hit');
    expect(g.strike(...body(nearest(g, 0.3)), 1)).toBe('kill');
    expect(g.strike(0.5, 0.1, 0)).toBe('miss');
    expect([p1!.ammo, p2!.ammo]).toEqual([g.magazine - 1, g.magazine - 2]);
    expect([p1!.kills, p2!.kills]).toEqual([0, 1]);
    expect(p1!.score).toBe(0);
    expect(p2!.score).toBeGreaterThan(0);
    expect(g.hud(1)).toMatchObject({ player: 1, players: 2, score: p2!.score, ammo: p2!.ammo });
    const markers = g.drain().filter((o) => o.type === 'marker').map((o) => (o as { player: number }).player);
    expect(markers).toEqual([1, 1, 0]);
  });

  it('each has their own reload spot: player 1 bottom left, player 2 bottom right', () => {
    const g = new Game(arena([grunt(0.5)]), 'arena', { players: 2 });
    run(g, 0.6);
    g.strike(0.5, 0.1, 0);
    g.strike(0.5, 0.1, 1);
    const s1 = spotsFor(0, 2).reload, s2 = spotsFor(1, 2).reload;
    expect(s1.left).toBeLessThan(0.1);
    expect(s2.left + s2.w).toBeGreaterThan(0.9);
    const mid = (b: typeof s1): [number, number] => [b.left + b.w / 2, b.top + b.h / 2];
    // Player 2 shooting player 1's spot is just a shot at the picture.
    expect(g.strike(...mid(s1), 1)).not.toBe('reload');
    expect(g.strike(...mid(s1), 0)).toBe('reload');
    expect(g.strike(...mid(s2), 1)).toBe('reload');
    expect(spotsFor(0, 1).reload).toBe(RELOAD_SPOT);
  });

  it('an enemy hurts the player whose half it is in', () => {
    const left = new Game(arena([grunt(0.25)]), 'arena', { players: 2, random: () => 0.1 });
    const o = run(left, 3);
    expect(o.filter((x) => x.type === 'damage').map((x) => (x as { player: number }).player)).toEqual([0]);
    expect(left.players.map((p) => p.health)).toEqual([90, 100]);
    const right = new Game(arena([grunt(0.75)]), 'arena', { players: 2, random: () => 0.1 });
    run(right, 3);
    expect(right.players.map((p) => p.health)).toEqual([100, 90]);
  });

  it('a player at zero waits; the other takes every attack, and clearing the wave brings them back', () => {
    // Two grunts on the left, the second a little later.
    const g = new Game(arena([grunt(0.2), grunt(0.3, 0.3)]), 'arena', { players: 2, random: () => 0.1 });
    g.players[0]!.health = 5;
    let o = run(g, 1.95);
    expect(g.phase).toBe('playing');
    expect(g.players[0]!.down).toBe(true);
    expect(o.some((x) => x.type === 'down' && x.player === 0)).toBe(true);
    expect(g.hud(0).down).toBe(true);
    // Down: their shots and buttons do nothing.
    expect(g.strike(...body(nearest(g, 0.2)), 0)).toBe('ignored');
    expect(g.press('reload', 0.05, 0.95, 0)).toBe('ignored');
    // The second grunt, on player 1's side, hits player 2.
    run(g, 0.5);
    expect(g.players[1]!.health).toBe(90);
    // Player 2 clears the wave: player 1 is back with full health.
    for (let k = 0; k < 8 && live(g).length; k++) g.strike(...body(live(g)[0]!), 1);
    expect(live(g)).toHaveLength(0);
    o = run(g, 0.2);
    expect(o.some((x) => x.type === 'back' && x.player === 0)).toBe(true);
    expect(g.players[0]).toMatchObject({ down: false, health: 100, ammo: g.magazine });
  });

  it('a new scene brings a downed player back', () => {
    // Scene a: a grunt on player 1's side, and the scene moves on after 3 seconds whatever happens.
    const pack = load('hangar-demo', {
      'levels/two.json': {
        schema: 1,
        id: 'two',
        name: 'Two',
        scenes: [
          { id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [grunt(0.2), { t: 3, type: 'end_scene' }] },
          { id: 'b', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0, type: 'hold', until: 'time', time: 5 }] },
        ],
      },
    });
    const g = new Game(pack, 'two', { players: 2, random: () => 0.1 });
    g.players[0]!.health = 5;
    run(g, 2.5);
    expect([g.sceneIndex, g.players[0]!.down]).toEqual([0, true]);
    const o = run(g, 1);
    expect(g.sceneIndex).toBe(1);
    expect(o.some((x) => x.type === 'back' && x.player === 0)).toBe(true);
    expect(g.players[0]).toMatchObject({ down: false, health: 100, ammo: g.magazine });
  });

  it('when both are down the level is down, and a restart brings both back', () => {
    const g = new Game(arena([grunt(0.25), grunt(0.75)]), 'arena', { players: 2, random: () => 0.1 });
    for (const p of g.players) p.health = 5;
    run(g, 3);
    expect(g.phase).toBe('down');
    g.restart();
    expect(g.phase).toBe('playing');
    expect(g.players.map((p) => [p.down, p.health])).toEqual([[false, 100], [false, 100]]);
  });

  it('a pickup goes to the player who shoots it', () => {
    const g = new Game(arena([grunt(0.8), { t: 0, type: 'pickup', pickup: 'health-pack', at: [0.4, 0.5] }]), 'arena', { players: 2 });
    run(g, 0.3);
    for (const p of g.players) p.health = 50;
    const pk = g.sprites().find((s) => s.kind === 'pickup')!;
    expect(g.strike(...body(pk), 1)).toBe('pickup');
    expect(g.players.map((p) => p.health)).toEqual([50, 75]);
  });

  it("a grenade's kills are its thrower's", () => {
    const g = new Game(arena([grunt(0.5)]), 'arena', { players: 2, random: () => 0.99 });
    g.players[1]!.grenades = 1;
    run(g, 0.6);
    expect(g.press('grenade', 0.9, 0.95, 1)).toBe('arm');
    expect(g.strike(...body(nearest(g, 0.5)), 1)).toBe('grenade');
    run(g, 1);
    expect(g.players.map((p) => p.kills)).toEqual([0, 1]);
  });

  it('each gets a summary at the end', () => {
    const g = new Game(arena([grunt(0.3), grunt(0.7)]), 'arena', { players: 2, random: () => 0.99 });
    run(g, 0.6);
    for (let k = 0; k < 4 && g.strike(...body(nearest(g, 0.3)), 0) !== 'kill'; k++);
    for (let k = 0; k < 4 && g.strike(...body(nearest(g, 0.7)), 1) !== 'kill'; k++);
    run(g, 25);
    expect(g.phase).toBe('complete');
    expect(g.summaries.map((s) => [s.player, s.kills])).toEqual([[0, 1], [1, 1]]);
    expect(g.summary).toBe(g.summaries[0]);
  });

  it('a match stage is one player only', () => {
    const range = load('range-day');
    expect(() => new Game(range, 'stage-2', { players: 2 })).toThrow('one player');
  });
});
