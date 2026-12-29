#!/usr/bin/env node
// Builds the survival levels, and a campaign string for each so they show on the level picker:
//   packs/hangar-demo/levels/last-stand.json   Last Stand: the middle of the hangar, three ways to face
//   packs/relay-station/levels/holdout.json    Holdout: a square control room on the relay station
//   packs/hangar-demo/levels/swarm.json         Swarm: the aliens, in the canyon where their pod came down
//
//     node packages/art/survival-levels.mjs
//
// A survival level's scenes are its arenas: where the camera stands and what is around it. The waves
// themselves are made by the engine as you play (packages/engine/src/survival.ts) from the level's
// survival list: which enemies, crew, barrels, bosses and supplies, and the points in each arena where
// they come on. Points are placed in meters from the station (r to the right, a ahead) and turned into
// scene positions with the engine's own camera; some walk in from behind cover, some are in the air.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sceneOfWorld, stationCam } from '../engine/src/index.ts';

const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;
const packs = (p) => fileURLToPath(new URL(`../../packs/${p}`, import.meta.url));
const write = (p, obj) => {
  writeFileSync(packs(p), JSON.stringify(obj, null, 2) + '\n');
  console.log(`Wrote packs/${p}`);
};

/** An arena: a station and helpers to place props and points in front of it. */
function arena(world, props, id, name, at, heading, extra = {}) {
  // The world's eye height, and the pack's station pitch (the Hangar Demo looks down 6 degrees from 2 m).
  const pitch = world.eye === 2 ? -6 : 0;
  const cam = stationCam({ at, heading, pitch, via: [] }, { speed: world.speed, turn_rate: world.turn_rate, eye: world.eye ?? 1.7, fov: 55 });
  const h = (heading * Math.PI) / 180;
  const w = (r, a) => [at[0] + Math.cos(h) * r + Math.sin(h) * a, at[1] - Math.sin(h) * r + Math.cos(h) * a];
  /** Scene position of a point; edge lets it be just off the side of the picture (where a walk-in starts). */
  const place = (r, a, y = 0, edge = false) => {
    const [x, z] = w(r, a);
    const q = sceneOfWorld(cam, [x, y, z]);
    const m = edge ? -0.12 : 0.02;
    if (!q || q.depth < 0 || q.depth > 1 || q.x < m || q.x > 1 - m) throw new Error(`${id}: ${r}, ${a} is off the picture (${q && `${q.x}, ${q.depth}`})`);
    return { x: r3(q.x), y: r4(q.y), depth: r3(q.depth) };
  };
  const points = [];
  const api = {
    scene: { id, name, camera: [{ t: 0, x: 0.5, y: 0.5 }], station: { at, heading, ...(pitch ? { pitch } : {}) }, ...extra, events: [] },
    points,
    prop(type, r, a, turn = 0, more = {}) {
      const [x, z] = w(r, a);
      props.push({ type, at: [r3(x), r3(z)], heading: (heading + turn + 360) % 360, ...more });
      return api;
    },
    /** A point on the ground; from: [r, a] to walk in from (behind cover), at about 1.6 m/s. */
    ground(r, a, from) {
      const p = place(r, a);
      if (!from) points.push({ at: [p.x, p.y], depth: p.depth });
      else {
        const q = place(from[0], from[1], 0, true);
        const secs = r3(Math.hypot(from[0] - r, from[1] - a) / 1.6);
        points.push({ at: [q.x, q.y], depth: q.depth, path: [{ t: 0, x: q.x, y: q.y, depth: q.depth }, { t: secs, x: p.x, y: p.y, depth: p.depth }] });
      }
      return api;
    },
    air(r, a, y) {
      const p = place(r, a, y);
      points.push({ at: [p.x, p.y], depth: p.depth, air: true });
      return api;
    },
  };
  return api;
}

// ---------- Last Stand (Hangar Demo) ----------
{
  const world = { kit: 'hangar', seed: 9, clutter: false, speed: 4, turn_rate: 90, eye: 2 };
  const props = [];
  const north = arena(world, props, 'north', 'Hangar doors', [0, 0], 0, { enter: { type: 'fade', time: 1 } })
    .prop('container', -6.5, 15).prop('container', 6.5, 16).prop('crate', -2, 10, 15).prop('crate', 2.6, 11.5).prop('barrel', 0.6, 17)
    .ground(-4.4, 13.5, [-6.5, 17.4]).ground(4.2, 14, [6.5, 18.4]).ground(-2.6, 11).ground(1.5, 13).ground(0, 17.5)
    .ground(-8.5, 12, [-11, 12]).ground(8.5, 12.5, [11, 12.5]).ground(-1, 15.5, [-3.5, 15.5])
    .air(-4, 13, 3.6).air(3, 12, 4.2).air(0, 16, 5);
  const east = arena(world, props, 'east', 'Loading bay', [0, 0], 120)
    .prop('container', -4, 13, 90).prop('crate', 3, 10).prop('crate', 3.6, 11.2, 30).prop('container', 7, 16, 0)
    .ground(-4, 11, [-7.4, 11]).ground(-0.5, 12, [-0.5, 14.6]).ground(2.2, 12.5).ground(5, 13.5, [7, 13.5]).ground(1, 16.5).ground(-6, 15).ground(4.6, 9.5, [8, 9.5])
    .air(-2, 11, 3.8).air(2.5, 13, 4.5);
  const west = arena(world, props, 'west', 'Workshop', [0, 0], 240)
    .prop('crate', -3, 9.5).prop('crate', -3.6, 10.7, 25).prop('container', 3.5, 14, 90).prop('barrel', -5.5, 13).prop('barrel', -6.1, 13.6)
    .ground(-3.2, 12, [-3.2, 14.5]).ground(0, 11).ground(3.4, 11.8, [3.4, 15.6]).ground(-6.5, 10.5, [-9.5, 10.5]).ground(6.2, 12, [9, 12]).ground(-1.5, 16).ground(1.8, 15.5)
    .air(0, 12, 4).air(-3.5, 14, 4.6);
  const arenas = [north, east, west];
  write('hangar-demo/levels/last-stand.json', {
    schema: 1,
    id: 'last-stand',
    name: 'Last Stand',
    modes: ['one', 'color', 'split'],
    about: {
      author: 'DFLTool',
      description: 'Survival in the middle of the hangar: wave after wave, stronger each time and never the same twice. Rushes, riflemen, drone raids, crew to keep out of it, barrels and pincers, and a gunship every fifth wave. Health every third wave. How long can you last?',
    },
    world: { ...world, props },
    survival: {
      arenas: arenas.map((a) => ({ scene: a.scene.id, points: a.points })),
      arena_waves: 3,
      enemies: [
        { actor: 'grunt', weight: 4, cost: 1 },
        { actor: 'drone', weight: 1.5, cost: 1.5, from_wave: 2 },
        { actor: 'rifleman', weight: 2, cost: 2, from_wave: 3 },
      ],
      friendlies: ['worker', 'tech'],
      objects: ['barrel'],
      bosses: ['gunship'],
      supply: 'health-pack',
      supply_every: 3,
      strength: 3,
      growth: 1.2,
    },
    scenes: arenas.map((a) => a.scene),
  });
  write('hangar-demo/strings/hangar-survival.json', { schema: 1, id: 'hangar-survival', name: 'Survival', start: 's1', nodes: [{ id: 's1', level: 'last-stand', end: true }] });
}

// ---------- Holdout (Relay Station) ----------
{
  const relay = JSON.parse(readFileSync(packs('relay-station/levels/relay-station.json'), 'utf8'));
  const world = { kit: 'base', seed: 5, clutter: false, speed: 6, turn_rate: 120 };
  const props = [];
  // A square control room, 34 m a side, with the station in the middle; the walls take the station's textures.
  const walls = [{ pts: [[-17, -17], [17, -17], [17, 17], [-17, 17]], closed: true }];
  const north = arena(world, props, 'north', 'Reactor wall', [0, 0], 0, { enter: { type: 'fade', time: 1 } })
    .prop('mainframe', -6, 15.8, 180).prop('mainframe', 6, 15.8, 180).prop('pillar', -4, 9, 0, { scale: 0.8 }).prop('pillar', 4.5, 10, 0, { scale: 0.8 }).prop('console', 0, 12, 180)
    .ground(-4, 11, [-4, 7.4]).ground(4.5, 12, [4.5, 8.6]).ground(-1.6, 13.5).ground(1.6, 14).ground(-8, 13, [-11, 13]).ground(8, 12.5, [11, 12.5]).ground(0, 15.5);
  const east = arena(world, props, 'east', 'Pump bay', [0, 0], 120)
    .prop('crate', -3, 10).prop('crate', -3.6, 11.2, 20).prop('container', 4.5, 13, 0).prop('pillar', 0, 14, 0, { scale: 0.8 })
    .ground(-3.3, 12.6, [-3.3, 14.8]).ground(1.6, 11).ground(4.6, 9.5, [7.5, 9.5]).ground(-6.5, 11, [-9.5, 11]).ground(0.6, 15.6).ground(-1.2, 13.4).ground(6.5, 15);
  const west = arena(world, props, 'west', 'Lift lobby', [0, 0], 240)
    .prop('console', -4, 11, 180).prop('console', 4, 11, 180).prop('pillar', 0, 13, 0, { scale: 0.8 }).prop('crate', -7, 14).prop('crate', 7, 14.5, 20)
    .ground(-4, 13, [-4, 9.4]).ground(4, 13.4, [4, 9.4]).ground(-1.6, 14.6, [1.6, 14.6]).ground(-7, 12, [-7, 15.6]).ground(7, 12.5, [7, 16]).ground(0, 10.6).ground(2.2, 16);
  const arenas = [north, east, west];
  write('relay-station/levels/holdout.json', {
    schema: 1,
    id: 'holdout',
    name: 'Holdout',
    modes: ['one'],
    music: relay.music,
    about: {
      author: 'DFLTool',
      description: 'Survival in the relay station\'s control room: hold it against wave after wave, stronger each time and different every run. Troopers, gunners, wisps and brutes, barrels, and a hulk or a crawler every fifth wave. A medkit every third.',
      credits: relay.about?.credits,
    },
    world: { ...world, props, walls, textures: relay.world.textures, lights: [{ effect: 'flicker', pts: [[-17, 5], [17, 5], [17, 17], [-17, 17]] }] },
    survival: {
      arenas: arenas.map((a) => ({ scene: a.scene.id, points: a.points })),
      arena_waves: 3,
      enemies: [
        { actor: 'trooper', weight: 4, cost: 1 },
        { actor: 'gunner', weight: 2, cost: 1.6, from_wave: 2 },
        { actor: 'wisp', weight: 1.5, cost: 1.6, from_wave: 3 },
        { actor: 'brute', weight: 1, cost: 3.5, from_wave: 4 },
      ],
      objects: ['barrel'],
      bosses: ['hulk', 'crawler'],
      boss_every: 5,
      supply: 'medkit',
      supply_every: 3,
      strength: 3,
      growth: 1.3,
    },
    scenes: arenas.map((a) => a.scene),
  });
  write('relay-station/strings/relay-survival.json', { schema: 1, id: 'relay-survival', name: 'Survival', start: 's1', nodes: [{ id: 's1', level: 'holdout', end: true }] });
}

// ---------- Swarm (Hangar Demo): the aliens ----------
{
  const world = { kit: 'canyon', seed: 13, clutter: false, speed: 6, turn_rate: 90, eye: 2 };
  const props = [];
  // Down the canyon toward the crashed pod, back up it past the crystals, and on at the hive mounds.
  const pod = arena(world, props, 'pod', 'The pod', [0, 0], 0, { enter: { type: 'fade', time: 1 } })
    .prop('pod', 1.5, 17, 40, { scale: 1.2 }).prop('crystal', -4.5, 11).prop('rock', 4.2, 10).prop('crystal', 5.5, 15, 60, { scale: 0.8 })
    .ground(-3.4, 12, [-6, 12]).ground(3.4, 12.5, [6, 12.5]).ground(-1.2, 10).ground(1.6, 13.5).ground(-2.2, 15.5).ground(0, 18.5)
    .ground(-5, 14, [-5, 17]).ground(4.8, 17, [6.4, 19])
    .air(-3, 12, 3.4).air(2.5, 11, 4).air(0, 16, 4.6);
  const crystals = arena(world, props, 'crystals', 'Crystal field', [0, 0], 180)
    .prop('crystal', -3.5, 10, 20, { scale: 1.2 }).prop('crystal', 3.8, 12, 100).prop('crystal', -1, 16, 200, { scale: 0.9 }).prop('rock', 5.5, 16)
    .ground(-2, 11, [-5.6, 11]).ground(2.2, 10.5, [5.8, 10.5]).ground(0.5, 13).ground(-4.6, 14).ground(3.2, 15.5).ground(-0.6, 18)
    .ground(1.5, 16.5, [1.5, 19.5])
    .air(-2.5, 13, 3.8).air(3, 12, 4.4);
  const hive = arena(world, props, 'hive', 'The hive', [0, 30], 0)
    .prop('hive', -5, 16, 0, { scale: 1.3 }).prop('hive', 5.4, 18, 90, { scale: 1.4 }).prop('crystal', -2.5, 11).prop('crystal', 3, 10.5, 50, { scale: 0.8 })
    .ground(-2.6, 14, [-4.4, 17]).ground(2.8, 15, [4.4, 19]).ground(0, 12).ground(-0.8, 17).ground(1.4, 19.5).ground(-5.2, 11.5, [-6.4, 13])
    .ground(5.2, 12.5, [6.4, 14.5])
    .air(-2, 12, 3.6).air(2, 13.5, 4.4).air(0, 18, 5);
  const arenas = [pod, crystals, hive];
  write('hangar-demo/levels/swarm.json', {
    schema: 1,
    id: 'swarm',
    name: 'Swarm',
    modes: ['one', 'color', 'split'],
    about: {
      author: 'DFLTool',
      description: 'Survival against the aliens, in the canyon where their pod came down: skitters rushing in, stalkers spitting, drifters overhead, spore pods to burst among them, and the Hive Mother every fifth wave. A stalker sometimes drops their Lancer. Health every third wave.',
    },
    world: { ...world, props },
    survival: {
      arenas: arenas.map((a) => ({ scene: a.scene.id, points: a.points })),
      arena_waves: 3,
      enemies: [
        { actor: 'skitter', weight: 5, cost: 0.8 },
        { actor: 'stalker', weight: 2.5, cost: 1.6, from_wave: 2 },
        { actor: 'drifter', weight: 1.5, cost: 1.4, from_wave: 3 },
      ],
      objects: ['spore-pod'],
      bosses: ['hive-mother'],
      boss_every: 5,
      supply: 'health-pack',
      supply_every: 3,
      strength: 3,
      growth: 1.25,
    },
    scenes: arenas.map((a) => a.scene),
  });
  write('hangar-demo/strings/alien-survival.json', { schema: 1, id: 'alien-survival', name: 'Swarm', start: 's1', nodes: [{ id: 's1', level: 'swarm', end: true }] });
}

// The packs list their strings in their manifests.
for (const [p, sid] of [['hangar-demo', 'hangar-survival'], ['relay-station', 'relay-survival'], ['hangar-demo', 'alien-survival']]) {
  const m = JSON.parse(readFileSync(packs(`${p}/manifest.json`), 'utf8'));
  if (!m.strings.includes(sid)) {
    m.strings.push(sid);
    write(`${p}/manifest.json`, m);
  }
}
