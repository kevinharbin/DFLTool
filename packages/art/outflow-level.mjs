#!/usr/bin/env node
// Builds Outflow, the Relay Station pack's second level: packs/relay-station/levels/outflow.json.
//
//     node packages/art/outflow-level.mjs
//     pnpm balance-layout packs/relay-station outflow --write    (balances its layout again: README "Balance score")
//
// The processing deck of Relay Station Kestrel, one floor above the first level's lift. A lift lobby,
// a pump hall along a coolant channel, a coolant pool crossed on pipe bridges to a pump island, a control
// gallery with a crew locker, a service corridor with a hidden switch to a side passage, the valve room
// (three valve controls on a timer), the drained tank, and a freight lift going down. A hidden hatch control
// in the tank opens a maintenance tunnel (secret) to the Breacher and the sump below, where the sump hulk
// waits, and back up to the tank for the crawler.
//
// Everything is placed in meters in the world, and turned into scene positions with the engine's own
// camera from each scene's station, so it stands on the floor where it is meant to.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sceneOfWorld, stationCam } from '../engine/src/index.ts';

const OUT = fileURLToPath(new URL('../../packs/relay-station/levels/outflow.json', import.meta.url));
const WORLD = { kit: 'base', seed: 11, clutter: false, speed: 12, turn_rate: 300 };
const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;
const AMBER = '#ffd060';

// ---------- The map (meters; x east, z north; heading 0 looks north) ----------

/**
 * The route's outline, one closed wall: the lift nook and lobby; the pump hall up its east side; the
 * coolant pool room; the control gallery (x -34..-17) through a short door west; the service corridor
 * (x -24..-20) south to the valve room (x -30..-12, z 6..24); the drained tank (x -36..-10, z -20..4)
 * with alcoves and the freight lift's nook in its south wall; back up the valve room's east side into the
 * side passage (z 28.5..32, joining the corridor), and the pump hall's and lobby's west walls home.
 * The tank's east alcove goes on south as the maintenance tunnel (x -14..-11, then east along z -33..-30)
 * into the sump (x -6..12, z -42..-24); a service passage (x -6..-3) leads from the sump back up into the
 * tank's east side.
 */
const walls = [
  {
    pts: [
      [-2, 0], [-2, -2.8], [2, -2.8], [2, 0],
      [6, 0], [6, 12], [4, 12], [4, 40],
      [8, 40], [8, 60], [-16, 60], [-16, 52], [-17, 52],
      [-17, 58], [-34, 58], [-34, 40], [-24, 40], [-24, 24],
      [-30, 24], [-30, 6], [-25, 6], [-25, 4], [-36, 4], [-36, -20],
      [-32, -20], [-32, -23], [-29, -23], [-29, -20],
      [-20, -20], [-20, -24.2], [-16, -24.2], [-16, -20],
      [-14, -20], [-14, -33], [-6, -33], [-6, -42], [12, -42], [12, -24], [-3, -24], [-3, -6], [-10, -6],
      [-10, 4], [-22, 4], [-22, 6], [-12, 6], [-12, 32],
      [-20, 32], [-20, 40], [-17, 40], [-17, 48], [-16, 48], [-16, 40],
      [-10, 40], [-10, 12], [-6, 12], [-6, 0],
    ],
    closed: true,
  },
  // Between the tank, the maintenance tunnel, the sump and the service passage back up (x -6..-3, then west
  // along z -9..-6 into the tank's east wall).
  { pts: [[-6, -30], [-11, -30], [-11, -20], [-10, -20], [-10, -9], [-6, -9]], closed: true },
  // Between the side passage and the valve room: the passage runs east along z 28.5..32, then down x -15..-12.
  { pts: [[-20, 24], [-20, 28.5], [-15, 28.5], [-15, 24]], closed: true },
  // The lobby's north wall west of its door (x -0.5..4) into the pump hall.
  { pts: [[-6, 11.7], [-0.5, 11.7], [-0.5, 12.3], [-6, 12.3]], closed: true },
];

const floors = [
  // Pump hall: the coolant channel along its west side, x -8..-4, with a ledge beyond it.
  { type: 'sludge', pts: [[-8, 13], [-4, 13], [-4, 38], [-8, 38]] },
  // The coolant pool, round the pump island (x -4..4, z 47..53).
  { type: 'sludge', pts: [[-14, 42], [6, 42], [6, 47], [-14, 47]] },
  { type: 'sludge', pts: [[-14, 47], [-4, 47], [-4, 53], [-14, 53]] },
  { type: 'sludge', pts: [[4, 47], [6, 47], [6, 53], [4, 53]] },
  { type: 'sludge', pts: [[-14, 53], [6, 53], [6, 58], [-14, 58]] },
  // The pipe bridges: from the hall to the island, and from the island west to the gallery door.
  { type: 'catwalk', pts: [[-1.2, 41], [1.2, 41], [1.2, 47.2], [-1.2, 47.2]] },
  { type: 'catwalk', pts: [[-17, 48.8], [-3.8, 48.8], [-3.8, 51.2], [-17, 51.2]] },
  // Crew carpet in the control gallery.
  { type: 'carpet', pts: [[-33, 41], [-17, 41], [-17, 57], [-33, 57]] },
  // The sump: a moat of sludge across it, crossed on a catwalk to the hulk's ledge beyond.
  { type: 'sludge', pts: [[0, -41], [5, -41], [5, -25], [0, -25]] },
  { type: 'catwalk', pts: [[-6, -32.4], [5.5, -32.4], [5.5, -30.6], [-6, -30.6]] },
];

const props = [
  // Lobby: the lift we came up in, pillars to hide behind, a console.
  { type: 'elevator', at: [0, -1.4], heading: 0, arrive: true },
  { type: 'pillar', at: [-3.2, 6.2], scale: 0.8 },
  { type: 'pillar', at: [3.2, 7.2], scale: 0.8 },
  { type: 'console', at: [-4.6, 11.3], heading: 180 },
  { type: 'crate', at: [5, 1.2], heading: 15 },
  // Pump hall: pump housings along the east side, crates on the walkway.
  { type: 'mainframe', at: [3.3, 20], heading: 270 },
  { type: 'mainframe', at: [3.3, 28], heading: 270 },
  { type: 'crate', at: [-2.6, 33], heading: 20 },
  { type: 'crate', at: [3.2, 34.4] },
  // Pump island: consoles, and pump housings on the far bank for the gunners.
  { type: 'console', at: [0, 51.6], heading: 180 },
  { type: 'console', at: [2.6, 50.4], heading: 240 },
  { type: 'mainframe', at: [-7, 59.2], heading: 180 },
  { type: 'mainframe', at: [4, 59.2], heading: 180 },
  // Control gallery: two banks of mainframes, and the crew locker against the west wall.
  { type: 'mainframe', at: [-25, 44.5], heading: 90 },
  { type: 'mainframe', at: [-25, 55.5], heading: 90 },
  { type: 'mainframe', at: [-30, 46.2], heading: 90 },
  { type: 'mainframe', at: [-30, 53.8], heading: 90 },
  { type: 'mainframe', at: [-33.3, 50], heading: 90 },
  { type: 'console', at: [-19, 57.2], heading: 180 },
  // Service corridor: a crate by the gallery door.
  { type: 'crate', at: [-23.3, 30.6], heading: 10 },
  // Side passage: crates.
  { type: 'crate', at: [-16, 31.2], heading: 30 },
  // Valve room: pumps along its walls.
  { type: 'mainframe', at: [-29.3, 20], heading: 90 },
  { type: 'mainframe', at: [-12.7, 18], heading: 270 },
  { type: 'console', at: [-21, 6.8], heading: 0 },
  // Drained tank: crate rows between the lanes, and the freight lift.
  { type: 'crate', at: [-23.5, -6] },
  { type: 'crate', at: [-23.5, -11], heading: 20 },
  { type: 'crate', at: [-23.5, -14.5] },
  { type: 'crate', at: [-32, -9], heading: 10 },
  { type: 'crate', at: [-14, -12], heading: 340 },
  { type: 'elevator', at: [-18, -22.4], heading: 0, going: 'down' },
  // Maintenance tunnel and sump: a crate at the bend, pumps along the sump's walls.
  { type: 'crate', at: [-13.2, -32], heading: 15 },
  { type: 'mainframe', at: [-4, -41.3], heading: 0 },
  { type: 'mainframe', at: [6, -24.7], heading: 180 },
  { type: 'console', at: [1, -24.8], heading: 180 },
];

// ---------- Scenes ----------

const scenes = [];
const camOf = (st) => stationCam({ at: st.at, heading: st.heading, pitch: st.pitch ?? 0, via: [] }, { speed: WORLD.speed, turn_rate: WORLD.turn_rate, eye: 1.7, fov: 55 });

/** A scene at a station; its events go in with the helpers on the object it returns. */
function scene(id, name, station, extra = {}) {
  const cam = camOf(station);
  /** Scene position of the world point x, z, y m up. */
  const place = (x, z, y = 0) => {
    const q = sceneOfWorld(cam, [x, y, z]);
    if (!q) throw new Error(`${id}: ${x}, ${z} is out of reach`);
    return { x: r3(q.x), y: r4(q.y), depth: r3(q.depth) };
  };
  const events = [];
  const s = { id, name, camera: [{ t: 0, x: 0.5, y: 0.5 }], station, ...extra, events };
  scenes.push(s);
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
    say(text, duration = 3, position = 'top') {
      events.push({ t, type: 'message', text, duration, position, color: AMBER });
      return api;
    },
    /** An actor at world x, z; its path is [time, x, z, extra] points. */
    spawn(actor, x, z, more = {}) {
      const { y = 0, path, ...rest } = more;
      const p = place(x, z, y);
      const e = { t, type: 'spawn', actor, at: [p.x, p.y], depth: p.depth, ...rest };
      if (path) e.path = path.map(([pt, px, pz, o = {}]) => {
        const q = place(px, pz, y);
        return { t: pt, x: q.x, y: q.y, depth: q.depth, ...o };
      });
      events.push(e);
      return api;
    },
    pickup(pickup, x, z, more = {}) {
      const { y = 0.9, ...rest } = more;
      const p = place(x, z, y);
      events.push({ t, type: 'pickup', pickup, at: [p.x, p.y], depth: p.depth, ...rest });
      return api;
    },
    /** A switch on a wall at x, z (y m up), shot to go somewhere. */
    trigger(tid, x, z, y, more) {
      const p = place(x, z, y);
      events.push({ t, type: 'trigger', id: tid, sprite: { sheet: 'switch-sheet', animation: 'idle' }, at: [p.x, p.y], depth: p.depth, height: 0.09, sfx: 'switch', ...more });
      return api;
    },
    hold(max = 25, more = {}) {
      events.push({ t, type: 'hold', until: 'clear', max_hold: max, ...more });
      t = r3(t + 0.1);
      return api;
    },
    end(goto) {
      events.push({ t: r3(t + 0.1), type: 'end_scene', ...(goto ? { goto } : {}) });
      // In time order, as the level file keeps them (stable: events at one time keep their order).
      events.sort((a, b) => a.t - b.t);
      return s;
    },
    raw(e) {
      events.push({ t, ...e });
      return api;
    },
  };
  return api;
}

// 0. Inside the lift that came up from the relay: its doors shut and its up arrow lit, then they open.
scene('lift', 'Lift', { at: [0, -2.3], heading: 0 }, { enter: { type: 'fade', time: 1 }, duration: 3.2 })
  .at(0.3).say('Outflow', 2.6, 'center');

// 1. Lift lobby: out of the lift into a silent deck. Two troopers step out from behind the pillars.
scene('lobby', 'Lift lobby', { at: [0, 1.4], heading: 0 })
  .at(0.3).say('Kestrel processing deck', 3)
  .at(1.6).spawn('trooper', -4.4, 8.4, { path: [[0, -4.4, 8.4], [1.2, -2.2, 8.4]] })
  .wait(1.6).spawn('trooper', 4.3, 9.6, { path: [[0, 4.3, 9.6], [1.2, 2.2, 9.6]] })
  .wait(0.6).hold(25)
  .wait(0.3).say('The relay was a cover', 3)
  .end();

// 2. Pump hall: the coolant channel on the left. Wisps throw from the ledge beyond it while troopers
// come down the walkway.
scene('pump-hall', 'Pump hall', { at: [1, 14.5], heading: 0, via: [[2, 11]] })
  .at(0.2).say('Kestrel pumped the outflow up from the deep shaft', 3.5)
  .at(1).spawn('wisp', -9, 30)
  .wait(0.8).spawn('trooper', 0, 36, { path: [[0, 0, 36], [3, 0, 26, { dwell: 6 }]] })
  .wait(1.2).spawn('wisp', -9, 27)
  .wait(0.6).spawn('trooper', 2, 37, { path: [[0, 2, 37], [3, 1.6, 29, { dwell: 6 }]] })
  .wait(1.4).spawn('trooper', -1.6, 35.5, { path: [[0, -1.6, 35.5], [2.5, -1.2, 27]] })
  .wait(0.5).pickup('medkit', -2, 24, { lifetime: 12 })
  .hold(30)
  .wait(0.2).say('Three days ago the pumps brought up something alive', 3.5)
  .end();

// 3. Pipe bridges: over the coolant pool to the pump island. The shotgun lies on the island; the first
// gunners step out on the far bank, by the pump housings.
scene('bridges', 'Pipe bridges', { at: [0, 41.2], heading: 0, via: [[1, 38]] })
  .at(0.3).pickup('shotgun', -0.8, 50.6, { lifetime: 14 })
  .wait(1.4).spawn('gunner', -12.8, 59.1, { path: [[0, -12.8, 59.1], [1.2, -9.6, 59.1]] })
  .wait(1.6).spawn('trooper', -7.6, 50, { path: [[0, -7.6, 50], [2, -4.4, 50]] })
  .wait(1.2).spawn('gunner', 7.4, 58.9, { path: [[0, 7.4, 58.9], [0.8, 6, 58.9]] })
  .wait(0.4).hold(30)
  .end();

// 4. Control gallery: gunners ambush from behind the mainframe banks. Once the room is clear, the crew
// locker's lock can be shot for the armour inside.
scene('gallery', 'Control gallery', { at: [-16.6, 50], heading: 270, via: [[0, 50], [-12, 50]] })
  .at(0.6).spawn('gunner', -25.4, 46.4, { path: [[0, -25.4, 46.4], [0.9, -24.4, 48]] })
  .wait(1.3).spawn('trooper', -28, 56.5, { path: [[0, -28, 56.5], [2, -25.5, 52.5]] })
  .wait(1.2).spawn('gunner', -30.4, 51.8, { path: [[0, -30.4, 51.8], [1, -29, 50.4]] })
  .wait(1.2).spawn('wisp', -31.5, 56.5)
  .wait(0.3).hold(30)
  .say('Crew locker: shoot the lock', 3)
  .trigger('locker-lock', -32.4, 50, 1.25, { goto: 'locker', now: true, points: 200, lifetime: 6 })
  .wait(6.2)
  .end('corridor');

// 5. The crew locker: its armour, for as long as it takes to collect.
scene('locker', 'Crew locker', { at: [-24, 50], heading: 270 })
  .at(0.2).pickup('armor', -32.2, 50.4, { lifetime: 12, y: 0.8 })
  .wait(0.2).hold(12, { linger: 10 })
  .end('corridor');

// 6. Service corridor down to the valve room. A switch by the side passage's mouth takes you down it.
scene('corridor', 'Service corridor', { at: [-22, 40.4], heading: 180, via: [[-22, 50]] })
  .at(0.5).spawn('trooper', -22.4, 26, { path: [[0, -22.4, 26], [3, -21.9, 31.8, { dwell: 6 }]] })
  .wait(0.9).spawn('trooper', -21.2, 25, { path: [[0, -21.2, 25], [3.4, -20.9, 29.2, { dwell: 6 }]] })
  .wait(0.6).trigger('side-switch', -20.1, 33.4, 1.3, { goto: 'passage', now: true, points: 500 })
  .wait(0.3).hold(25)
  .wait(3)
  .end('valves');

// 7. The side passage (secret): a medkit, grenades, and the first brute.
scene('passage', 'Side passage', { at: [-23.6, 30.2], heading: 90, via: [[-22, 33]] })
  .at(0.2).say('Side passage', 2)
  .at(0.4).pickup('medkit', -16.2, 29.4, { lifetime: 14 }).pickup('grenade', -15.8, 31.1, { lifetime: 14, count: 2 })
  .wait(1.4).spawn('brute', -13.6, 30.2, { path: [[0, -13.6, 30.2], [3.4, -16.4, 30.2, { dwell: 8 }]] })
  .wait(0.4).hold(25)
  .end('passage-end');

// 8. Out of the passage into the valve room's corner.
scene('passage-end', 'Passage end', { at: [-13.5, 25.5], heading: 180, via: [[-13.5, 30.2]] })
  .at(0.4).spawn('trooper', -16.5, 15, { path: [[0, -16.5, 15], [2, -14.5, 18]] })
  .wait(0.4).hold(20)
  .end('valves');

// 9. Valve room: shut the three valve controls before the outflow surges, while husks rush in.
scene('valves', 'Valve room', { at: [-21, 23.5], heading: 180, arrive_from: { corridor: { via: [[-20.5, 34], [-20.5, 26]] }, 'passage-end': { via: [[-14, 21.5]] } } }, { timer: { time: 30, goto: 'surge' } })
  .at(0.2).say('Shut the three valve controls', 3).wait(0.4).say('before the outflow surges', 2.6, 'center')
  .at(0.6).spawn('valve', -29.8, 10, { y: 1.15 }).spawn('valve', -17, 6.2, { y: 1.15 }).spawn('valve', -12.2, 11, { y: 1.15 })
  .at(2).spawn('trooper', -27.5, 8, { path: [[0, -27.5, 8], [2.4, -24, 13]] })
  .wait(1.6).spawn('trooper', -14, 8, { path: [[0, -14, 8], [2.4, -18, 13.5]] })
  .wait(2).spawn('gunner', -23.5, 5.2, { path: [[0, -23.5, 5.2], [1, -23.5, 8]] })
  .wait(3).spawn('trooper', -28, 16, { path: [[0, -28, 16], [2, -25, 16]] })
  .wait(0.2).hold(40)
  .say('Valves shut', 2.4)
  .wait(2.4)
  .end('tank');

// 10. Too slow: the outflow surges and pushes more of them up before the cut-off shuts the valves.
scene('surge', 'Surge', { at: [-21, 23.5], heading: 180 })
  .at(0.1).say('Outflow surge!', 2.4, 'center')
  .at(0.5).spawn('wisp', -27, 8).spawn('wisp', -15, 8)
  .wait(1.2).spawn('brute', -23.5, 4.5, { path: [[0, -23.5, 4.5], [3.5, -21.5, 14.5, { dwell: 8 }]] })
  .wait(1.5).spawn('trooper', -28, 12, { path: [[0, -28, 12], [2, -25, 13]] }).spawn('trooper', -14, 12, { path: [[0, -14, 12], [2, -17, 13]] })
  .wait(0.3).hold(35)
  .say('Emergency cut-off: valves shut', 2.6)
  .wait(2.6)
  .end('tank');

// 11. The drained tank: what was climbing the pipes. Brutes charge down the lanes past barrels while
// wisps throw from the alcoves.
scene('tank', 'Drained tank', { at: [-23.5, 2.2], heading: 180, via: [[-23.5, 8]] })
  .at(0.2).say('The tank is drained. Something was climbing the pipes', 3.5)
  .at(0.8).spawn('barrel', -28.6, -9, { placed: true }).spawn('barrel', -18.6, -13, { placed: true })
  .at(1.6).spawn('wisp', -30.5, -21.5)
  .wait(0.8).spawn('brute', -28.6, -18, { path: [[0, -28.6, -18], [5, -28.4, -4.3, { dwell: 8 }]] })
  .wait(1.4).spawn('wisp', -12.5, -21.5)
  .wait(2.2).spawn('brute', -18.6, -18.5, { path: [[0, -18.6, -18.5], [5, -18.8, -4.3, { dwell: 8 }]] })
  .wait(2).spawn('trooper', -32, -16, { path: [[0, -32, -16], [2.5, -30, -8]] })
  .wait(0.5).pickup('medkit', -21, -5, { lifetime: 12 })
  .wait(1.5).spawn('barrel', -28.6, -14).spawn('brute', -28.6, -18.5, { path: [[0, -28.6, -18.5], [5.5, -28.6, -4.3, { dwell: 8 }]] })
  // The secret: a hatch control on the east wall, by the alcove, shot to take the maintenance tunnel.
  .at(3).trigger('sump-hatch', -10.1, -15, 1.3, { goto: 'sump-tunnel', now: true, points: 500 })
  .at(10.5).hold(40)
  .end('crawler');

// 12. The maintenance tunnel (secret): down the alcove past the tank. The Breacher lies at the bend, and
// troopers come round it from the sump side.
scene('sump-tunnel', 'Maintenance tunnel', { at: [-12.5, -21.6], heading: 180, via: [[-12, -4], [-12, -17]] })
  .at(0.2).say('Maintenance tunnel', 2.4)
  .at(0.4).pickup('breacher', -12.4, -29.5, { lifetime: 16, y: 0.5 })
  .wait(1.4).spawn('trooper', -8.5, -31.8, { path: [[0, -8.5, -31.8], [1.6, -11.8, -31.6], [3, -12.6, -28.2, { dwell: 6 }]] })
  .wait(1.6).spawn('trooper', -8.5, -31.2, { path: [[0, -8.5, -31.2], [1.6, -11.6, -31], [2.8, -12, -29.4]] })
  .wait(0.4).hold(25, { linger: 8 })
  .end('sump');

// 13. The sump (secret): the hulk paces its ledge past the sludge, under fire from the wisps in the corners.
// Its hide shrugs off bullets: its mouth, or the Breacher's bursts.
scene('sump', 'The sump', { at: [-5, -31.5], heading: 90, via: [[-12.5, -31.5]] })
  .at(0.2).say('The sump', 2.4, 'center')
  .at(1).spawn('hulk', 8.5, -36, { path: [[0, 8.5, -36], [4, 8.5, -28, { dwell: 3 }], [8, 8.5, -36, { dwell: 3 }]], loop: 'cycle' })
  .wait(1.4).say('Its hide stops bullets: hit its mouth, or burst it', 3.4)
  .wait(3.5).spawn('wisp', 10.5, -40.5)
  .wait(5).pickup('medkit', 1.8, -28.5, { lifetime: 12 })
  .wait(4).spawn('wisp', 10.5, -25.5)
  .wait(6).pickup('grenade', 1.8, -35, { lifetime: 12 })
  .wait(4).spawn('wisp', 10.5, -40.5)
  .wait(0.5).hold(90)
  .say('Back up to the tank', 2.6)
  .wait(1)
  .end('crawler');

// 14. The crawler: what was climbing the pipes climbs out of the shaft at the back of the tank. It
// walks the back wall, stopping to fire; its bar shows its health. Wisps join it from the alcoves.
// From the sump, back up the service passage into the tank; from the tank, it is where we stand.
scene('crawler', 'Shaft crawler', { at: [-23.5, 2.2], heading: 180, via: [[-4.5, -31.5], [-4.5, -7.5], [-12, -7.5], [-19, -1]] })
  .at(0.3).say('It came up the pipes', 2.6, 'center')
  .at(1.2).spawn('crawler', -18.6, -18.5, {
    path: [[0, -18.6, -18.5], [3, -18.6, -10, { dwell: 3 }], [6, -18.6, -17], [9, -28.6, -17], [12, -28.6, -10, { dwell: 3 }], [15, -28.6, -17], [18, -18.6, -17]],
    loop: 'cycle',
  })
  .wait(6).spawn('wisp', -30.5, -21.5)
  .wait(4).pickup('medkit', -21, -5.5, { lifetime: 12 })
  .wait(4).spawn('wisp', -12.5, -21.5)
  .wait(6).spawn('wisp', -30.5, -21.5)
  .wait(0.5).hold(90)
  .say('Get to the freight lift', 3)
  .wait(1)
  .end();

// 15. The freight lift: in, the doors shut, going down.
scene('freight-lift', 'Freight lift', { at: [-18, -23.3], heading: 0, pitch: 6, via: [[-18, -14]], speed: 22 }, { duration: 4.4 })
  // The doors shut, the lift's down arrow lights, and the level ends.
  .at(1.8).say('Going down', 2.6, 'center');

const level = {
  schema: 1,
  id: 'outflow',
  name: 'Outflow',
  about: {
    author: 'DFLTool',
    description: "One floor up from the relay: Kestrel's processing deck, where the pumps brought up the outflow from the deep shaft. Fight across the coolant to the valve room, shut the outflow, and get out on the freight lift. Somewhere in the tank, a hatch leads down to the sump.",
    credits: 'Sprites and sounds from Freedoom (https://freedoom.github.io), BSD-3-Clause, by contributors to the Freedoom project; recoloured. Licence text in LICENSE-freedoom.txt.',
  },
  modes: ['one'],
  par_time: 210,
  music: 'flood-the-city',
  loadout: { grenades: 1 },
  world: {
    ...WORLD,
    textures: {
      wall: 'assets/images/tex-wall.png',
      floor: 'assets/images/tex-floor.png',
      carpet: 'assets/images/tex-carpet.png',
      sludge: 'assets/images/tex-sludge.png',
      catwalk: 'assets/images/tex-catwalk.png',
      ceiling: 'assets/images/tex-ceiling.png',
    },
    walls,
    floors,
    // Moving lights: a slow glow over the sludge of the pump hall and the processing deck, and failing
    // lights down the side passage.
    lights: [
      { effect: 'glow', pts: [[-10, 13], [4, 13], [4, 40], [-10, 40]] },
      { effect: 'glow', pts: [[-16, 41], [8, 41], [8, 60], [-16, 60]] },
      { effect: 'flicker', pts: [[-26, 5], [-10, 5], [-10, 40], [-26, 40]] },
      // Failing lights down the maintenance tunnel, and a slow glow over the sump.
      { effect: 'flicker', pts: [[-14.5, -33.5], [-10.5, -33.5], [-10.5, -20.5], [-14.5, -20.5]] },
      { effect: 'flicker', pts: [[-6, -24], [-3, -24], [-3, -6], [-6, -6]] },
      { effect: 'glow', pts: [[-6, -42], [12, -42], [12, -24], [-6, -24]] },
    ],
    props,
  },
  scenes,
};
writeFileSync(OUT, JSON.stringify(level, null, 2) + '\n');
console.log(`wrote ${OUT}: ${scenes.length} scenes`);
