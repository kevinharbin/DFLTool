import { FLAT } from '../../schema/test/helpers.ts';
import { fileURLToPath } from 'node:url';
import { validatePack, type Pack } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { expandPath, Game, moveAnimation, moveDirection, nextNode, pathAt, RELOAD_SPOT, zonesFor, type Sprite } from '../src/index.ts';
import { readPackDir } from '@dfl/schema/node';

function loadSample(extra: Record<string, unknown> = {}): Pack {
  const dir = fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url));
  const files = readPackDir(dir, { extra: FLAT });
  for (const [f, v] of Object.entries(extra)) files.set(f, new TextEncoder().encode(JSON.stringify(v)));
  const r = validatePack(files);
  if (!r.pack) throw new Error('sample pack does not load');
  return r.pack;
}
const pack = loadSample();
const DT = 1 / 60;

/** Screen point of a sprite's first zone (the weak point on both enemies). */
function aim(s: Sprite, zone = 0): [number, number] {
  const def = pack.actors.get(s.id);
  const z = (def ? zonesFor(def, s) : undefined)?.[zone];
  if (!z?.box) return [s.box.left + s.box.w / 2, s.box.top + s.box.h / 2];
  return [s.box.left + z.box[0] * s.box.w, s.box.top + z.box[1] * s.box.h];
}
const shootable = (g: Game) => g.sprites().filter((s) => s.alpha === 1 && s.kind !== "choice" && s.kind !== "barrier" && !s.crouched && (s.kind !== "enemy" || s.animation !== "spawn") && !s.animation.startsWith("die"));

/** Plays until the level ends: shoots one target every `every` frames, reloads when empty. */
function play(g: Game, every = 6, maxSeconds = 120) {
  for (let f = 0; f < maxSeconds * 60 && g.phase === 'playing'; f++) {
    g.update(DT);
    if (f % every) continue;
    if (g.ammo === 0) {
      if (!g.reloading) g.strike(RELOAD_SPOT.left + 0.05, RELOAD_SPOT.top + 0.05);
      continue;
    }
    const t = shootable(g).find((s) => s.kind === 'projectile') ?? shootable(g).find((s) => s.kind === 'enemy') ?? shootable(g)[0];
    if (t) g.strike(...aim(t));
  }
}

describe('hit zones by pose', () => {
  it("uses an actor's pose_zones while that animation plays, crouch_zones while crouched, and zones otherwise", () => {
    for (const id of ['grunt', 'rifleman']) {
      const def = pack.actors.get(id)!;
      const head = (animation: string, crouched = false) => zonesFor(def, { animation, crouched })[0]!.box![0];
      // Side on, the head is toward the way it walks.
      expect(head('walk-left')).toBeLessThan(0.4);
      expect(head('walk-right')).toBeGreaterThan(0.6);
      expect(head('walk-toward')).toBe(0.5);
      expect(zonesFor(def, { animation: 'walk-left', crouched: true })).toBe(def.crouch_zones);
    }
  });
});

describe('playing the Hangar level', () => {
  it('a sharp shooter clears it without damage and gets bonuses and a rank', () => {
    const g = new Game(pack, 'level-1');
    play(g);
    expect(g.phase).toBe('complete');
    const s = g.summary!;
    expect(s.kills).toBe(17); // 10 grunts, 2 riflemen, 5 drones
    expect(s.damageTaken).toBe(false);
    expect(s.accuracy).toBe(1);
    expect(s.bonuses.map((b) => b.name)).toEqual(expect.arrayContaining(['Accuracy 100%', 'Flawless', 'Health 100']));
    expect(s.total).toBeGreaterThan(s.score);
    expect(s.parEstimated).toBe(true);
    expect(['S', 'A']).toContain(s.rank);
  });

  it('an idle player takes telegraphed hits and bolts, then restarts at the checkpoint with its score', () => {
    // Random numbers all 0: every enemy shot hits (0 is under any accuracy).
    const g = new Game(pack, 'level-1', { random: () => 0 });
    const damage: number[] = [];
    for (let f = 0; f < 60 * 60 && g.phase === 'playing'; f++) {
      g.update(DT);
      for (const o of g.drain()) if (o.type === 'damage') damage.push(o.amount);
    }
    expect(damage).toContain(10); // grunt
    expect(damage).toContain(8); // bolt
    expect(g.phase).toBe('down');
    // Down in the dock (the hangar's drone shoots only from its stops): back to the dock's start, which is a
    // checkpoint like every scene's start (later than the hangar's own checkpoint event).
    expect(g.scene.id).toBe('dock');
    g.restart();
    expect([g.phase, g.health, g.restarts, g.scene.id, g.sceneClock]).toEqual(['playing', 100, 1, 'dock', 0]);
    play(g);
    expect(g.phase).toBe('complete');
    expect(g.summary!.restarts).toBe(1);
  });

  it('scores a weak-point kill with the speed bonus, and a body hit needs two shots (spec 6.5.1)', () => {
    const g = new Game(pack, 'level-1');
    while (!shootable(g).some((s) => s.kind === 'enemy')) g.update(DT);
    g.drain();
    const grunt = shootable(g).find((s) => s.kind === 'enemy')!;
    expect(g.strike(...aim(grunt))).toBe('kill'); // head: damage x2 kills a 2-health grunt
    const pts = g.drain().find((o) => o.type === 'points');
    // Killed a frame after it became shootable: 100 x 2 (head) + 100 x 0.5 x (1 - 0.017/1.5) = 249, combo x1.
    expect(pts).toMatchObject({ points: 249, label: 'head, fast' });

    while (shootable(g).filter((s) => s.kind === 'enemy').length < 1) g.update(DT);
    const next = shootable(g).find((s) => s.kind === 'enemy')!;
    expect(g.strike(...aim(next, 1))).toBe('hit');
    expect(g.strike(...aim(next, 1))).toBe('kill');
    expect(g.combo).toBe(3);
  });

  it('starts at a chosen scene for play-testing, and plays on to the end', () => {
    const g = new Game(pack, 'level-1', { startScene: 1 });
    expect(g.scene.id).toBe('dock');
    play(g);
    expect(g.phase).toBe('complete');
    expect(g.summary!.kills).toBe(14); // from the dock on: 8 grunts, 2 riflemen and 4 drones
  });

  it('shows the animation for the way an actor moves along its path', () => {
    const g = new Game(pack, 'level-1');
    // The first drone appears at 5 s, stops 4.1 s to shoot, then flies from x 0.1 to 0.9 (6 s).
    const seen = new Set<string>();
    for (let f = 0; f < 9.5 * 60; f++) g.update(DT);
    for (let f = 0; f < 5 * 60; f++) {
      g.update(DT);
      for (const s of g.sprites()) if (s.id === 'drone') seen.add(s.animation);
    }
    expect(seen).toContain('fly-right');
    expect(seen).not.toContain('idle');
  });

  it('walks a grunt to cover, crouches it there, and stands it up to shoot', () => {
    const g = new Game(pack, 'level-1');
    const byUid = new Map<number, Set<string>>();
    let crouchedOnce = false;
    for (let f = 0; f < 9 * 60; f++) {
      g.update(DT);
      for (const s of g.sprites()) {
        if (s.id !== 'grunt') continue;
        if (!byUid.has(s.uid)) byUid.set(s.uid, new Set());
        byUid.get(s.uid)!.add(s.animation);
        if (s.crouched) crouchedOnce = true;
      }
    }
    const [still, walker] = [...byUid.values()];
    // The first grunt has no path and stands still; the second walks in from the right and ducks behind the crates.
    expect([...still!].some((a) => a.startsWith('walk'))).toBe(false);
    expect(walker).toContain('walk-left');
    expect(walker).toContain('crouch');
    expect(walker).toContain('attack');
    expect(crouchedOnce).toBe(true);
  });

  it('stops shots at a barrier in front of an actor', () => {
    const g = new Game(pack, 'level-1');
    for (let f = 0; f < 2.8 * 60; f++) g.update(DT);
    const grunt = g.sprites().find((s) => s.id === 'grunt')!;
    const wall = g.sprites().find((s) => s.kind === 'barrier' && s.box.left < grunt.box.left + grunt.box.w / 2 && s.box.left + s.box.w > grunt.box.left + grunt.box.w / 2)!;
    expect(wall).toBeDefined();
    // Its legs are behind the concrete barrier; its head is above it.
    const x = grunt.box.left + grunt.box.w / 2;
    expect(g.strike(x, wall.box.top + wall.box.h * 0.5)).toBe('cover');
    expect(g.strike(...aim(grunt))).not.toBe('cover');
  });

  it('stops at a dwell, crouches there, and loops', () => {
    const path = [{ t: 0, x: 0, y: 0 }, { t: 1, x: 1, y: 0, dwell: 2, crouch: true }, { t: 2, x: 1, y: 1 }];
    const once = expandPath(path);
    expect(pathAt(once, 0.5, 0, 0, 0.5).x).toBeCloseTo(0.5);
    expect(pathAt(once, 2, 0, 0, 0.5)).toMatchObject({ x: 1, y: 0, dwelling: true, crouch: true });
    // The last point comes the dwell later: at 4 s, not 2 s.
    expect(pathAt(once, 3.5, 0, 0, 0.5).y).toBeCloseTo(0.5);
    expect(pathAt(once, 9, 0, 0, 0.5)).toMatchObject({ x: 1, y: 1, dwelling: false });
    // Cycle: back to the first point (an average leg, 1 s), then round again.
    const cyc = expandPath(path, 'cycle');
    expect(cyc.end).toBe(5);
    expect(pathAt(cyc, 4.5, 0, 0, 0.5).x).toBeCloseTo(0.5);
    expect(pathAt(cyc, 5.5, 0, 0, 0.5).x).toBeCloseTo(0.5);
    expect(pathAt(cyc, 7, 0, 0, 0.5).dwelling).toBe(true);
    // Bounce: back along the path from the end.
    const bnc = expandPath(path, 'bounce');
    expect(pathAt(bnc, 4.5, 0, 0, 0.5).y).toBeCloseTo(0.5);
    expect(pathAt(bnc, 6, 0, 0, 0.5).dwelling).toBe(true);
    expect(pathAt(bnc, 8, 0, 0, 0.5).x).toBeCloseTo(0);
  });

  it('reads a movement direction, falling back to the plain move animation', () => {
    expect(moveDirection(-0.1, 0, 0, 1)).toBe('left');
    expect(moveDirection(0.02, 0.05, -0.3, 1)).toBe('toward');
    expect(moveDirection(0, -0.05, 0.3, 1)).toBe('away');
    expect(moveDirection(0.001, 0, 0, 1)).toBeNull();
    expect(moveAnimation({ move: 'walk', move_left: 'walk-l' }, 'left')).toBe('walk-l');
    expect(moveAnimation({ move: 'walk' }, 'away')).toBe('walk');
    expect(moveAnimation({}, 'away')).toBeUndefined();
    expect(moveAnimation({ move: 'walk' }, null)).toBeUndefined();
  });

  it('picks a death animation at random from the list', () => {
    const seen = new Set<string>();
    for (const r of [0, 0.3, 0.6, 0.9]) {
      const g = new Game(pack, 'level-1', { random: () => r });
      while (!shootable(g).some((s) => s.kind === 'enemy')) g.update(DT);
      g.strike(...aim(shootable(g).find((s) => s.kind === 'enemy')!));
      seen.add(g.sprites().find((s) => s.animation.startsWith('die'))!.animation);
    }
    expect([...seen].sort()).toEqual(['die', 'die-back', 'die-crumple', 'die-forward']);
  });

  it('counts ammo, needs the reload spot, and ignores shots on an empty magazine', () => {
    const g = new Game(pack, 'level-1');
    g.update(DT);
    const mag = g.magazine;
    expect(mag).toBe(15);
    for (let i = 0; i < mag; i++) expect(g.strike(0.5, 0.1)).toBe('miss');
    expect(g.strike(0.5, 0.1)).toBe('empty');
    expect([g.shots, g.ammo]).toEqual([mag, 0]);
    expect(g.strike(RELOAD_SPOT.left + 0.01, RELOAD_SPOT.top + 0.01)).toBe('reload');
    expect(g.strike(0.5, 0.1)).toBe('ignored');
    for (let i = 0; i < 40; i++) g.update(DT);
    expect(g.ammo).toBe(mag);
    expect(g.strike(RELOAD_SPOT.left + 0.01, RELOAD_SPOT.top + 0.01)).toBe('ignored'); // already full
  });

  it('holds the camera until the scene is clear', () => {
    const g = new Game(pack, 'level-1');
    for (let f = 0; f < 15 * 60; f++) g.update(DT);
    expect(g.hud().holding).toBe(true);
    expect(g.sceneClock).toBe(12);
  });
});

describe('campaigns', () => {
  it('follows link conditions', () => {
    const c = {
      schema: 1 as const, id: 'c', name: 'c', start: 'a',
      nodes: [
        { id: 'a', level: 'l', end: false, next: [{ to: 'b', when: { all: [{ score_at_least: 1000 }, { choice: { id: 'door', target: 'left' } }] } }, { to: 'c' }] },
        { id: 'b', level: 'l', end: true, next: [] },
        { id: 'c', level: 'l', end: true, next: [] },
      ],
    };
    const o = { score: 1500, healthPct: 50, flags: new Set<string>(), choices: new Map([['door', 'left']]) };
    expect(nextNode(c, 'a', o)?.id).toBe('b');
    expect(nextNode(c, 'a', { ...o, score: 10 })?.id).toBe('c');
    expect(nextNode(c, 'b', o)).toBeNull();
  });
});

describe('rails, triggers and scene timers', () => {
  const bg = [{ image: 'assets/images/hangar-far.png' }];
  const crates = { sheet: 'barriers-sheet', animation: 'crates' };
  const rails = loadSample({
    'levels/rails.json': {
      schema: 1,
      id: 'rails',
      name: 'Rails',
      scenes: [
        { id: 's1', background: bg, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0.5, type: 'trigger', id: 'switch', sprite: crates, at: [0.5, 0.5], height: 0.2, goto: 's3' }, { t: 3, type: 'end_scene' }] },
        {
          id: 's2',
          background: bg,
          enter: { type: 'move', time: 1 },
          camera: [{ t: 0, x: 0.7, y: 0.5, zoom: 1.2 }],
          timer: { time: 2, goto: 's3' },
          events: [{ t: 0.5, type: 'spawn', actor: 'grunt', at: [0.5, 0.65] }, { t: 1, type: 'hold' }],
        },
        { id: 's3', background: [{ image: 'assets/images/dock-far.png' }], enter: { type: 'fade', time: 0.5 }, camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [{ t: 0.5, type: 'end_scene', goto: 'end' }] },
      ],
    },
  });
  const run = (g: Game, s: number) => {
    for (let f = 0; f < s * 60; f++) g.update(DT);
  };

  it('glides to the next vantage point, then a timer moves on before the scene is clear', () => {
    const g = new Game(rails, 'rails');
    run(g, 3.05);
    expect(g.scene.id).toBe('s2');
    expect(g.transition()?.kind).toBe('move');
    run(g, 0.5);
    // Halfway along the rails between the two views, and nothing in the new scene yet.
    expect(g.view().x).toBeGreaterThan(0.55);
    expect(g.view().x).toBeLessThan(0.65);
    expect(g.sprites().filter((s) => s.kind === 'enemy')).toHaveLength(0);
    expect(g.strike(0.5, 0.5)).toBe('ignored');
    run(g, 0.6);
    expect(g.transition()).toBeNull();
    expect(g.view()).toMatchObject({ x: 0.7, zoom: 1.2 });
    run(g, 1);
    expect(g.sprites().some((s) => s.id === 'grunt')).toBe(true);
    expect(g.hud().timeLeft).toBeGreaterThan(0);
    // The grunt is still up and the hold is on, but the 2 s timer takes the level on to s3, fading over.
    run(g, 1.1);
    expect(g.scene.id).toBe('s3');
    expect(g.transition()?.kind).toBe('fade');
  });

  it('goes where a shot trigger says when the scene ends', () => {
    const g = new Game(rails, 'rails');
    run(g, 1);
    const sw = g.sprites().find((s) => s.kind === 'trigger')!;
    expect(g.strike(sw.box.left + sw.box.w / 2, sw.box.top + sw.box.h / 2)).toBe('trigger');
    expect(g.sprites().some((s) => s.kind === 'trigger')).toBe(false);
    run(g, 2.1);
    expect(g.scene.id).toBe('s3');
  });
});
