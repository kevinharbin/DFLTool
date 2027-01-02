#!/usr/bin/env node
// Builds the Basic Training pack's level: packs/basic-training/levels/training.json.
//
//     node packages/art/training-level.mjs
//     pnpm balance-layout packs/basic-training --write    (balances its layout again: README "Balance score")
//
// A loop of shooting bays round a hangar hall. The camera walks the loop and at each station turns to
// face a bay, which teaches one thing: shooting, reloading, head hits, enemies that shoot back, cover,
// don't-shoot boards, pickups and the shotgun, grenades, barrels, drones, a timed drill, and choosing a
// way. Along the way it shows the combo, people walking through, drops and armor, a boss with its health
// bar, and a switch that opens the way on. Everything is placed in meters from its station (r to the right, a ahead) and turned into scene
// positions with the engine's own camera, so it stands on the floor where it is meant to.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sceneOfWorld, stationCam } from '../engine/src/index.ts';

const OUT = fileURLToPath(new URL('../../packs/basic-training/levels/training.json', import.meta.url));
const WORLD = { kit: 'hangar', seed: 3, clutter: false, speed: 6, turn_rate: 120 };
const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;
/**
 * How high each pickup's spot stands, m, so its art rests on the floor: a pickup is drawn centered on its
 * spot and its art fills only part of its cell (measured from the sheets, as for every pack's pickups).
 */
const PICKUP_LIFT = { 'health-pack': 0.2446, shotgun: 0.7497, grenade: 0.7497 };

const props = [];
const scenes = [];

/** A scene at a station; its events go in with the helpers on the object it returns. */
function bay(id, name, at, heading, extra = {}) {
  const st = { at, heading };
  const cam = stationCam({ at, heading, pitch: 0, via: [] }, { speed: WORLD.speed, turn_rate: WORLD.turn_rate, eye: 1.7, fov: 55 });
  const h = (heading * Math.PI) / 180;
  /** World [x, z] of a point r m to the right and a m ahead of the station. */
  const world = (r, a) => [at[0] + Math.cos(h) * r + Math.sin(h) * a, at[1] - Math.sin(h) * r + Math.cos(h) * a];
  /** Scene position of a point r right, a ahead, y m up. */
  const place = (r, a, y = 0) => {
    const [x, z] = world(r, a);
    const q = sceneOfWorld(cam, [x, y, z]);
    if (!q) throw new Error(`${id}: ${r}, ${a} is out of reach`);
    return { x: r3(q.x), y: r4(q.y), depth: r3(q.depth) };
  };
  const events = [];
  const s = { id, name, camera: [{ t: 0, x: 0.5, y: 0.5 }], station: st, ...extra, events };
  scenes.push(s);
  let t = 0;
  const api = {
    st,
    /** Moves the scene's clock on to t (events are written in order). */
    at(time) {
      t = time;
      return api;
    },
    wait(dt) {
      t = r3(t + dt);
      return api;
    },
    /** An instruction: line 0 near the top, line 1 under it; or a big title in the middle. */
    say(text, duration, line = 0) {
      events.push({ t, type: 'message', text, duration, ...(line === 'title' ? { position: 'center', size: 7.5 } : { at: [0.5, line ? 0.19 : 0.11], size: 4.6 }) });
      return api;
    },
    spawn(actor, r, a, more = {}) {
      const { y = 0, path, ...rest } = more;
      const p = place(r, a, y);
      const e = { t, type: 'spawn', actor, at: [p.x, p.y], depth: p.depth, ...rest };
      if (path) e.path = path.map(([pt, pr, pa, o = {}]) => {
        const q = place(pr, pa, y);
        return { t: pt, x: q.x, y: q.y, depth: q.depth, ...o };
      });
      events.push(e);
      return api;
    },
    pickup(pickup, r, a, more = {}) {
      const p = place(r, a, PICKUP_LIFT[pickup]);
      events.push({ t, type: 'pickup', pickup, at: [p.x, p.y], depth: p.depth, ...more });
      return api;
    },
    prop(type, r, a, turn = 0) {
      const [x, z] = world(r, a);
      props.push({ type, at: [r3(x), r3(z)], heading: (heading + turn + 360) % 360 });
      return api;
    },
    /** Waits for the bay to be cleared: long enough to learn, but an idle player cannot stall the level. */
    hold(max = 90) {
      events.push({ t, type: 'hold', until: 'clear', max_hold: max });
      t = r3(t + 0.2);
      return api;
    },
    raw(e) {
      events.push({ t, ...e });
      return api;
    },
    place,
    end() {
      events.push({ t: r3(t + 0.6), type: 'end_scene', goto: 'next' });
    },
  };
  return api;
}

// ---- West side, walking north, bays to the west ----

bay('basics', 'Shooting', [0, 0], 270, { enter: { type: 'fade', time: 1 } })
  .at(0.2).say('Basic training', 2.6, 'title')
  .at(2.8).say('Shoot the plate', 3.5)
  .wait(0.3).spawn('plate', 0, 7).hold()
  .say('Hit the white center for double points', 4)
  .spawn('plate', -2.5, 8).wait(0.6).spawn('plate', 2.5, 9).wait(0.6).spawn('plate', 0, 10).hold()
  .say('Hits in a row build your combo (top right)', 4.5).say('It multiplies your points; a miss starts it over', 4.5, 1)
  .wait(3).end();

const reload = bay('reload', 'Reloading', [0, 18], 270);
reload.at(0.2).say('Your magazine holds 15 rounds', 5).say('When it runs dry, shoot RELOAD (bottom right)', 5, 1).wait(1.5);
// Two rows, the far one's plates between the near one's, so none hides another.
for (const [r, a] of [[-5, 8], [-3, 8], [-1, 8], [1, 8], [3, 8], [5, 8], [-8.25, 11], [-5.5, 11], [-2.75, 11], [2.75, 11], [5.5, 11], [8.25, 11]]) reload.spawn('plate', r, a).wait(0.15);
reload.hold().say('Reload early, between targets, not in a fight', 3.5).wait(1.5).end();

bay('dummies', 'Head hits', [0, 36], 270)
  .at(0.2).say('Dummies take two body hits, or one to the head', 5).say('Head hits score double too', 5, 1)
  .wait(1).spawn('dummy', -3, 10).wait(0.4).spawn('dummy', 0.5, 12).wait(0.4).spawn('dummy', 3.5, 10).hold()
  .say('Now a moving one: lead it a little', 4)
  .wait(0.4).spawn('dummy', -5, 11, { path: [[0, -5, 11], [3.5, 5, 11]], loop: 'bounce' }).hold()
  .say('Good', 1.4, 'title').end();

bay('live', 'Shoot first', [0, 54], 270)
  .at(0.2).say('Live fire', 2, 'title')
  .at(2).say('These ones shoot back. Hear the click?', 5).say("That is its warning: shoot it before it fires", 5, 1)
  .wait(1.5).spawn('grunt', -2, 11).hold()
  .wait(0.3).spawn('grunt', 3, 12).wait(1.2).spawn('grunt', -4, 9).hold()
  .say('Not every shot hits you, but take no chances', 3.5).wait(1).end();

// ---- North side, walking east, bays to the north ----

bay('cover', 'Cover', [8, 72], 0, { station: { at: [8, 72], heading: 0, via: [[0, 66], [2, 72]] } })
  .prop('crate', -3, 9.5).prop('crate', 3, 9.5, 20).prop('crate', 0, 13)
  .at(0.2).say('They duck behind cover', 5).say('Wait for them to stand up, then shoot', 5, 1)
  .wait(1).spawn('grunt', -6, 10.6, { path: [[0, -6, 10.6], [2.5, -3, 10.6, { dwell: 3, crouch: true }]] })
  .wait(1.5).spawn('grunt', 6, 10.6, { path: [[0, 6, 10.6], [2.5, 3, 10.6, { dwell: 4, crouch: true }]] }).hold()
  .spawn('grunt', 0, 14.2, { path: [[0, 0, 14.2, { dwell: 2.5, crouch: true }], [1.5, 1.5, 14.6]] }).hold()
  .say('Good', 1.4, 'title').end();

bay('no-shoot', "Don't shoot", [26, 72], 0)
  .at(0.2).say("Don't shoot the white boards", 5).say('Each one costs points and health', 5, 1)
  .wait(1).spawn('plate', -4, 9).spawn('no-shoot', -2, 9.5).spawn('plate', 0, 10).spawn('no-shoot', 2, 9.5).spawn('plate', 4, 9).hold()
  .say('Closer together now: take your time', 4)
  .wait(0.4).spawn('no-shoot', -1.4, 8).spawn('plate', -0.6, 8.4).spawn('plate', 1.4, 9).spawn('no-shoot', 2.2, 9.3).hold()
  .say('People walk through too: let them pass', 4.5).say('Shoot when your shot is clear', 4.5, 1)
  // A worker crosses in front of two dummies, then goes out of the side. The dummies stand out at the
  // sides, clear of the boards left from before (they stay for the bay).
  .wait(0.6).spawn('dummy', -5.2, 12).spawn('dummy', 5.2, 12)
  .spawn('worker', -6.5, 9.5, { path: [[0, -6.5, 9.5], [5, 6.5, 9.5]], escape: 5.5 }).hold()
  .say('Good', 1.4, 'title').end();

// ---- East side, walking south, bays to the east ----

bay('pickups', 'Pickups', [44, 58], 90, { station: { at: [44, 58], heading: 90, via: [[38, 72], [44, 66]] } })
  .at(0.2).say('Shoot pickups to collect them', 5).say('Health tops you up; the shotgun spreads its shot', 5, 1)
  .wait(0.6).pickup('health-pack', -2.5, 7, { lifetime: 30 }).pickup('shotgun', 2.5, 7, { lifetime: 30, count: 12, time: 30 })
  // Two players: each half gets both, the copies nearer the middle so they do not cover the other half's.
  .pickup('shotgun', -1.6, 7, { lifetime: 30, count: 12, time: 30, players: 2 }).pickup('health-pack', 1.6, 7, { lifetime: 30, players: 2 })
  .wait(4.5).say('Take the shotgun to this group', 4.5).say('It lasts 12 rounds or 30 seconds', 4.5, 1)
  .spawn('plate', -1.2, 10).spawn('plate', 0, 10).spawn('plate', 1.2, 10).spawn('plate', -0.6, 11.5).spawn('plate', 0.6, 11.5).hold()
  .say('Some leave a pickup when they fall', 4.5).say('Pickups blink, then vanish: be quick', 4.5, 1)
  .wait(0.6).spawn('dummy', 0, 10, { drop: 'armor' })
  // Until the armor is taken (or gone).
  .raw({ type: 'hold', until: 'clear', max_hold: 90, linger: 12 }).wait(0.2)
  .say('Armor takes hits before your health', 4).say('Its bar is under your health bar', 4, 1)
  .wait(3).end();

bay('grenades', 'Grenades', [44, 40], 90)
  .prop('crate', -1.3, 10).prop('crate', 0, 10).prop('crate', 1.3, 10)
  .at(0.2).say('Shoot the grenade to pick it up', 5)
  .wait(0.5).pickup('grenade', -4, 7, { lifetime: 40, count: 3 }).pickup('grenade', 4, 7, { lifetime: 40, count: 3, players: 2 })
  // Until it is taken (or gone): the lesson needs one in hand before anything comes.
  .raw({ type: 'hold', until: 'clear', max_hold: 45, linger: 40 }).wait(0.2)
  .say('To throw it, shoot the grenade button (bottom left)', 7).say('then shoot where it should land', 7, 1)
  // They walk in and duck behind the crates, so the player sees where they went.
  .wait(1.5)
  .spawn('dummy', -4.5, 11.3, { path: [[0, -4.5, 11.3], [1.8, -1.2, 11.3, { dwell: 45, crouch: true }]] })
  .spawn('dummy', 0.6, 13.5, { path: [[0, 0.6, 13.5], [1.2, 0, 11.6, { dwell: 45, crouch: true }]] })
  .spawn('dummy', 4.5, 11.3, { path: [[0, 4.5, 11.3], [1.8, 1.2, 11.3, { dwell: 45, crouch: true }]] })
  .wait(2.2).say('They duck behind the crates', 6).say('A grenade goes over cover and gets them all', 6, 1)
  .hold(60).say('Good', 1.4, 'title').end();

bay('barrels', 'Barrels', [44, 22], 90)
  .at(0.2).say('Shoot the barrel', 4).say('Its blast takes out everything near it', 4, 1)
  // The barrel comes after the figures round it are up: a blast does not reach one still appearing.
  .wait(1).spawn('dummy', -1.1, 11.2).spawn('dummy', 1.1, 11.4).wait(1).spawn('barrel', 0, 11).hold()
  .say('Now live ones', 3)
  .wait(0.5).spawn('grunt', -0.9, 12.3).wait(0.4).spawn('grunt', 1.5, 12.5).wait(1).spawn('barrel', 0.3, 12).hold()
  .say('Good', 1.4, 'title').end();

bay('drones', 'Drones', [44, 4], 90)
  .at(0.2).say('Drones fire bolts at you', 5).say('Shoot the bolts down, then the drone', 5, 1)
  .wait(1.2).spawn('drone', 0, 13, { y: 4 }).hold()
  .wait(0.3).spawn('drone', -3, 12, { y: 3.5 }).wait(1.5).spawn('drone', 3, 14, { y: 4.5 }).hold()
  .say('A big one: its health bar is at the top', 5).say('Keep hitting it; its sensor takes double', 5, 1)
  // The training gunship (this pack's own, gentler than core's): stops left, middle and right to shoot.
  .wait(1).spawn('gunship', 0, 16, { y: 3.6, loop: 'bounce', fire_while_moving: true, path: [[0, 0, 16, { dwell: 3.6 }], [2.5, -3.5, 16, { dwell: 3.6 }], [6, 3.5, 16, { dwell: 3.6 }]] })
  // Its drop: held until it is taken (or gone).
  .raw({ type: 'hold', until: 'clear', max_hold: 90, linger: 10 }).wait(0.2)
  .say('Bosses often leave something behind', 3)
  .wait(1).say('Shoot the switch to open the way on', 8).say('Switches can open hidden ways too', 8, 1)
  .raw({ type: 'trigger', id: 'bay-switch', sprite: { sheet: 'switch-sheet', animation: 'idle' }, at: [0.5, 0.5], depth: 0.5, height: 0.1, goto: 'drill', now: true, points: 100 })
  .wait(20).say('The way opens anyway after a while', 3);
{
  // The switch on the bay's right, at chest height; the scene goes on by itself after 20 s.
  const s = scenes[scenes.length - 1];
  const sw = s.events.find((e) => e.type === 'trigger');
  const st = s.station;
  const cam = stationCam({ at: st.at, heading: st.heading, pitch: 0, via: [] }, { speed: WORLD.speed, turn_rate: WORLD.turn_rate, eye: 1.7, fov: 55 });
  const h = (st.heading * Math.PI) / 180;
  const [r, a, y] = [3.2, 9, 1.4];
  const q = sceneOfWorld(cam, [st.at[0] + Math.cos(h) * r + Math.sin(h) * a, y, st.at[1] - Math.sin(h) * r + Math.cos(h) * a]);
  Object.assign(sw, { at: [r3(q.x), r4(q.y)], depth: r3(q.depth) });
  s.events.push({ t: r3(sw.t + 20.6), type: 'end_scene', goto: 'next' });
}

// ---- South side, walking west, bays to the south ----

bay('drill', 'Final drill', [30, -14], 180, { station: { at: [30, -14], heading: 180, via: [[44, -6], [38, -14]] }, timer: { time: 40, goto: 'choose' } })
  .prop('crate', -3, 9).prop('crate', 6, 13.5, 30)
  .at(0.2).say('Final drill', 2.2, 'title')
  .at(2.4).say('Clear the bay before the time runs out', 4.5)
  .wait(0.5).spawn('grunt', -5, 9.8, { path: [[0, -5, 9.8], [2, -3, 9.8, { dwell: 2.5, crouch: true }]] })
  .spawn('plate', -0.6, 7.5).spawn('no-shoot', -2.2, 8.5)
  .wait(1).spawn('grunt', 1.6, 12.5).spawn('grunt', 3.6, 12.7).wait(1).spawn('barrel', 2.6, 12.2)
  .wait(1.5).spawn('drone', 0, 15, { y: 4 }).pickup('health-pack', -5, 7, { lifetime: 20 }).pickup('health-pack', 5, 7, { lifetime: 20, players: 2 })
  .hold(60).say('Well done', 2, 'title').wait(1.5).end();

bay('choose', 'Choose', [12, -14], 180)
  .at(0.2).say('Shoot a sign to choose your way', 8).say('Left: train again. Right: finish', 8, 1)
  .wait(0.6);
{
  const s = scenes[scenes.length - 1];
  const st = s.station;
  const cam = stationCam({ at: st.at, heading: st.heading, pitch: 0, via: [] }, { speed: WORLD.speed, turn_rate: WORLD.turn_rate, eye: 1.7, fov: 55 });
  const h = (st.heading * Math.PI) / 180;
  const sign = (r, a) => {
    const q = sceneOfWorld(cam, [st.at[0] + Math.cos(h) * r + Math.sin(h) * a, 1.6, st.at[1] - Math.sin(h) * r + Math.cos(h) * a]);
    return { at: [r3(q.x), r4(q.y)], depth: r3(q.depth) };
  };
  s.events.push({
    t: 0.8,
    type: 'choice',
    id: 'training-end',
    targets: [
      { id: 'again', ...sign(-2.5, 9), sprite: { sheet: 'signs-sheet', animation: 'left' }, goto: 'basics' },
      { id: 'finish', ...sign(2.5, 9), sprite: { sheet: 'signs-sheet', animation: 'right' }, goto: 'end' },
    ],
    timeout: 20,
    default: 'finish',
  });
}
// Round again from the last bay: back past the corner to the first station.
scenes[0].station.arrive_from = { choose: { via: [[0, -14]] } };

const level = {
  schema: 1,
  id: 'training',
  name: 'Basic Training',
  modes: ['one', 'color', 'split'],
  // A careful first run: most shots hit, nothing hurt by a board.
  par_score: 15000,
  par_time: 420,
  about: {
    author: 'DFLTool',
    description: 'A walk round the training hangar, a bay for each skill: shooting and the combo, reloading, head hits, enemies that shoot back, cover, don\'t-shoot boards and people walking through, pickups, drops and armor, grenades, barrels, drones, a boss and a switch, then a timed drill.',
  },
  world: { ...WORLD, props },
  scenes,
};
writeFileSync(OUT, JSON.stringify(level, null, 2) + '\n');
console.log(`Wrote ${OUT}: ${scenes.length} scenes, ${props.length} props`);
