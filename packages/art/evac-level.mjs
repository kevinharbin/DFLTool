#!/usr/bin/env node
// Builds Evacuation, the Hangar Demo pack's short don't-shoot level: packs/hangar-demo/levels/evacuation.json.
//
//     node packages/art/evac-level.mjs
//     pnpm balance-layout packs/hangar-demo evacuation --write    (balances its layout again: README "Balance score")
//
// The hangar crew are getting out while grunts move in among them. Workers (yellow vest, white hard
// hat) and technicians (blue-gray shirt, ID card) walk with their hands up, cower behind crates and
// pop out of the same places the grunts do: shooting one costs points and health. Everything is placed
// in meters from its station (r to the right, a ahead) and turned into scene positions with the
// engine's own camera, as in training-level.mjs.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sceneOfWorld, stationCam } from '../engine/src/index.ts';

const OUT = fileURLToPath(new URL('../../packs/hangar-demo/levels/evacuation.json', import.meta.url));
// Every Hangar Demo view: 2 m up, looking down 6 degrees.
const WORLD = { kit: 'hangar', seed: 7, clutter: false, speed: 4.5, turn_rate: 80, eye: 2 };
const PITCH = 6;
const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;

const props = [];
const scenes = [];

function bay(id, name, at, heading, extra = {}) {
  const { via, ...rest } = extra;
  const st = { at, heading, pitch: PITCH, ...(via ? { via } : {}) };
  extra = rest;
  const cam = stationCam({ at, heading, pitch: PITCH, via: [] }, { speed: WORLD.speed, turn_rate: WORLD.turn_rate, eye: WORLD.eye, fov: 55 });
  const h = (heading * Math.PI) / 180;
  const world = (r, a) => [at[0] + Math.cos(h) * r + Math.sin(h) * a, at[1] - Math.sin(h) * r + Math.cos(h) * a];
  const place = (r, a, y = 0) => {
    const [x, z] = world(r, a);
    const q = sceneOfWorld(cam, [x, y, z]);
    if (!q) throw new Error(`${id}: ${r}, ${a} is out of reach`);
    if (q.depth < 0 || q.depth > 1) throw new Error(`${id}: ${r}, ${a} is at depth ${q.depth}`);
    return { x: r3(q.x), y: r4(q.y), depth: r3(q.depth) };
  };
  const events = [];
  scenes.push({ id, name, camera: [{ t: 0, x: 0.5, y: 0.5 }], station: st, ...extra, events });
  let t = 0;
  const api = {
    at(time) {
      t = time;
      return api;
    },
    wait(dt) {
      t = r3(t + dt);
      return api;
    },
    say(text, duration, line = 0) {
      events.push({ t, type: 'message', text, duration, ...(line === 'title' ? { position: 'center', size: 7.5 } : { at: [0.5, line ? 0.19 : 0.11], size: 4.6 }) });
      return api;
    },
    /** path: [t, r, a, extra] points, from where it appears. */
    spawn(actor, r, a, more = {}) {
      const { path, ...rest } = more;
      const p = place(r, a);
      const e = { t, type: 'spawn', actor, at: [p.x, p.y], depth: p.depth, ...rest };
      if (path) e.path = path.map(([pt, pr, pa, o = {}]) => {
        const q = place(pr, pa);
        return { t: pt, x: q.x, y: q.y, depth: q.depth, ...o };
      });
      events.push(e);
      return api;
    },
    pickup(pickup, r, a, more = {}) {
      const p = place(r, a, 1.0);
      events.push({ t, type: 'pickup', pickup, at: [p.x, p.y], depth: p.depth, ...more });
      return api;
    },
    prop(type, r, a, turn = 0) {
      const [x, z] = world(r, a);
      props.push({ type, at: [r3(x), r3(z)], heading: (heading + turn + 360) % 360 });
      return api;
    },
    hold(max = 40) {
      events.push({ t, type: 'hold', until: 'clear', max_hold: max });
      t = r3(t + 0.2);
      return api;
    },
    end(after = 0.8) {
      events.push({ t: r3(t + after), type: 'end_scene', goto: 'next' });
    },
  };
  return api;
}

/** A person crossing from r0 to r1 at a meters ahead, at walking pace (1.4 m/s), then leaving. */
const cross = (r0, r1, a, speed = 1.4) => ({ path: [[0, r0, a], [r3(Math.abs(r1 - r0) / speed), r1, a]], escape: r3(Math.abs(r1 - r0) / speed + 0.3) });

// 1. The crew walk out past the camera; the first grunts come in behind them.
bay('muster', 'Muster', [0, 0], 0, { enter: { type: 'fade', time: 1 } })
  .prop('crate', -4, 12).prop('crate', 4.5, 13, 20).prop('container', -9, 18, 90)
  .at(0.2).say('Evacuation', 2.4, 'title')
  .at(2.6).say("Get the crew out. Don't shoot them", 4.5).say('Yellow vests, hard hats, ID cards: hands up', 4.5, 1)
  .wait(0.4).spawn('worker', -2.5, 14, { path: [[0, -2.5, 14], [5, -2.5, 7.5]], escape: 5.2 })
  .wait(0.8).spawn('tech', 2.5, 15, { path: [[0, 2.5, 15], [5.5, 1.5, 7]], escape: 5.6 })
  .wait(2.5).spawn('grunt', 4.5, 14).wait(0.6).spawn('grunt', -4, 13.2)
  .wait(0.6).spawn('worker', -6, 16, cross(-6, 6, 16)).hold()
  .say('Good: the crew are clear', 1.8).end(2);

// 2. Grunts duck behind crates while two workers cross between them.
bay('cross', 'Crossing', [0, 0], 90)
  .prop('crate', -3, 11).prop('crate', 3, 12, 15).prop('barrel', 6, 13)
  .at(0.4).spawn('grunt', -5, 11.5, { path: [[0, -5, 11.5], [1.5, -3.3, 12.1, { dwell: 3, crouch: true }]], loop: 'bounce' })
  .wait(0.5).spawn('worker', -7, 9, cross(-7, 7, 9, 1.6))
  .wait(0.8).spawn('grunt', 5, 12.5, { path: [[0, 5, 12.5], [1.5, 3.3, 12.6, { dwell: 3, crouch: true }]], loop: 'bounce' })
  .wait(1.2).spawn('tech', 7, 10, cross(7, -7, 10, 1.5))
  .wait(1.5).spawn('grunt', 0, 16).hold().end();

// 3. Doors: grunts and crew step out from behind the same two containers, one at a time. Look before you shoot.
const doors = bay('doors', 'Doorways', [0, 0], 270)
  .prop('container', -4, 14).prop('container', 4, 14)
  .at(0.3).say('Look before you shoot', 2.4);
doors.wait(2.4);
// Each comes out from behind a container on the side toward the middle.
for (const [who, c] of [['grunt', -4], ['worker', 4], ['grunt', 4], ['tech', -4], ['worker', -4], ['grunt', -4], ['tech', 4], ['grunt', 4], ['grunt', -4]]) {
  // Hidden behind the far end of the container (it runs away from the camera, 11 to 17 m), out beside it.
  const hid = c, out = c - Math.sign(c) * (who === 'grunt' ? 2 : 3.1), a = 18;
  // Grunts step out and stay; the crew step out, stop and go back in.
  if (who === 'grunt') doors.spawn(who, hid, a, { path: [[0, hid, a], [0.8, out, a]] });
  else doors.spawn(who, hid, a, { path: [[0, hid, a], [0.8, out, a, { dwell: 1.6 }], [1.6, hid, a]], escape: 3 });
  doors.wait(1.6);
}
// In the middle, so either player could take it: one player only, and one on each half for two.
doors.hold().pickup('health-pack', 0, 9, { lifetime: 12, players: 1 }).pickup('health-pack', -4.2, 9, { lifetime: 12, players: 2 }).pickup('health-pack', 4.2, 9, { lifetime: 12, players: 2 }).end(2.5);

// 4. Cowering crew behind crates, grunts standing over them.
bay('cover', 'Pinned down', [0, -4], 180)
  .prop('crate', -2.5, 10).prop('crate', 2.5, 10.5, 10).prop('crate', 0, 14, 30)
  .at(0.3).say('Crew pinned down: hit the grunts, not the crew', 3)
  .spawn('worker', -2.6, 10.8, { path: [[0, -2.6, 10.8, { dwell: 60, crouch: true }]] })
  .spawn('tech', 2.4, 11.3, { path: [[0, 2.4, 11.3, { dwell: 60, crouch: true }]] })
  .wait(1.2).spawn('grunt', -1.4, 12).wait(0.5).spawn('grunt', 1.2, 12.8).wait(0.8).spawn('grunt', 0.2, 15.5)
  .wait(1).spawn('grunt', -5, 13, { path: [[0, -5, 13], [2, -3.6, 12.2]] }).hold().say('Crew, go!', 1.6).end(1.8);

// 5. Out the big door: the last of the crew run for it while the grunts come through them.
bay('exit', 'Hangar door', [0, 22], 0, { via: [[4, -4.5], [4, 5], [1.5, 12]] })
  .prop('container', -6, 16, 90).prop('crate', 5, 12)
  .at(0.3).spawn('worker', -1, 15, { path: [[0, -1, 15], [5, -1.5, 7.5]], escape: 5.2 })
  .wait(0.4).spawn('tech', 1, 16, { path: [[0, 1, 16], [5.5, 1.5, 8]], escape: 5.6 })
  .wait(0.6).spawn('grunt', 0, 19, { path: [[0, 0, 19], [4, 0, 13, { dwell: 3 }]] })
  .wait(0.6).spawn('worker', 3, 17, { path: [[0, 3, 17], [5, 2.5, 9]], escape: 5.2 })
  .wait(1.2).spawn('grunt', -3, 18).spawn('grunt', 4, 17.5)
  .wait(1.5).spawn('tech', -5, 14, cross(-5, 5, 14, 1.8)).spawn('grunt', 5.5, 15, { path: [[0, 5.5, 15], [3, 3, 15]] })
  .hold().say('Everyone out', 2.2, 'title').end(2.5);

const level = {
  schema: 1,
  id: 'evacuation',
  name: 'Evacuation',
  modes: ['one', 'color', 'split'],
  par_time: 120,
  about: {
    author: 'DFLTool',
    description: "Get the hangar crew out while grunts move in among them. Workers in yellow vests and technicians with ID cards walk with their hands up, hide behind crates and come out of the same doors as the grunts: shooting one costs points and health.",
  },
  world: { ...WORLD, props },
  scenes,
};
writeFileSync(OUT, JSON.stringify(level, null, 2) + '\n');
console.log(`Wrote ${OUT}: ${scenes.length} scenes, ${props.length} props`);
