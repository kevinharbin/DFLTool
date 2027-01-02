// Exports our three.js actors as 3D models (glTF binary, .glb) with their animations, for drawing them live
// in a world level one day instead of their sprite sheets. Each model is the same build and the same poses
// as its sheet: every animation in the pack's sheet file becomes a clip of the same name, a keyframe per
// sheet frame at the sheet's frame rate. A part that shows only in some frames (a muzzle flash) is scaled to
// nothing in the others, since glTF cannot animate visibility. Color changes during a pose (the drone's
// eye heating up) are not in the model; neither are effects painted over a frame in 2D (the balloons' pop); the barrel has its own 3D burst.
//
// The model stands as in the sheet: feet at y 0, facing +z (toward the sheet's camera), in meters. Its
// root's extras (dfl) hold the sheet's view ([left, right, bottom, top], meters), each clip's frame rate and
// which clips loop, so a frame's box on the screen
// can be matched to the model: the sheet frame covers exactly that much of the model.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildGrunt } from './grunt.js';
import { gruntFrames, riflemanFrames } from './grunt-anims.js';
import { buildCivilian } from './civilian.js';
import { civilianFrames } from './civilian-anims.js';
import { buildDrone, droneFrames } from './drone.js';
import { buildGunship, gunshipFrames } from './gunship.js';
import { buildDrifter, buildHiveMother, buildLancer, buildSkitter, buildSporePod, buildStalker, drifterFrames, hiveMotherFrames, lancerFrames, skitterFrames, sporePodFrames, stalkerFrames } from './aliens.js';
import { barrelModelFrames, buildBarrel } from './barrel.js';
import { buildPowerup, powerupFrames } from './powerups.js';
import { bruteFrames, buildBrute, buildWisp, huskFrames, trooperFrames, wispFrames } from './relay3d.js';
import { buildCrawler, buildHulk, crawlerFrames, hulkFrames } from './relaybosses.js';
import { armorFrames, armorHeavyFrames, armorLightFrames, breacherFrames, buildArmor, buildArmorHeavy, buildArmorLight, buildBreacher, buildMedkit, buildRelayBarrel, buildRelayGrenade, buildRelayShotgun, buildValve, medkitFrames, relayBarrelFrames, relayGrenadeFrames, relayShotgunFrames, valveFrames } from './relayitems.js';
import { buildTargets, targetFrames } from './targets.js';
import { BALLOONS, balloonFrames, bottleFrames, buildBalloon, buildBottle, buildCard, buildTin, cardFrames, tinFrames } from './midway.js';
import { birdFrames, buildBird, buildClay, clayFrames } from './birds.js';
import { boardFrames, buildBoard, buildHealthPack, buildPlate, healthPackFrames, plateFrames } from './props3d.js';

const PERSON = [-0.6667, 0.6667, -0.04, 1.96];

/** One of the range targets on its own (the sheet holds them all; a pose shows one). */
function target(i) {
  const t = buildTargets();
  t.object.children.filter((_, k) => k !== i).forEach((c) => t.object.remove(c));
  return t;
}
const TARGET = (i, anims) => ({ build: () => target(i), frames: targetFrames, view: PERSON, anims });
const TIN = [-0.3, 0.3, -0.02, 0.58];
const CARD = [-0.4, 0.4, -0.02, 0.98];
const BIRD = [-0.5, 0.5, -0.5, 0.5];

/**
 * The models: what builds each, its frames (by the sheet's cell numbers), the sheet's view, and, where the
 * model is one of several things in its sheet, which of the sheet's animations are its clips (anims).
 */
export const MODELS = {
  grunt: { build: () => buildGrunt('grunt'), frames: gruntFrames, view: PERSON },
  rifleman: { build: () => buildGrunt('rifleman'), frames: riflemanFrames, view: PERSON },
  worker: { build: () => buildCivilian('worker'), frames: civilianFrames, view: PERSON },
  tech: { build: () => buildCivilian('tech'), frames: civilianFrames, view: PERSON },
  drone: { build: buildDrone, frames: droneFrames, view: [-0.8, 0.8, -0.6, 0.6] },
  gunship: { build: buildGunship, frames: gunshipFrames, view: [-2.2, 2.2, -0.99, 0.99] },
  // The aliens (aliens.js), at their sheets' views. Their spit is a glow, like the drone's bolt: no model.
  skitter: { build: buildSkitter, frames: skitterFrames, view: [-1.4, 1.4, -0.05, 2.05] },
  stalker: { build: buildStalker, frames: stalkerFrames, view: [-0.8667, 0.8667, -0.04, 2.56] },
  drifter: { build: buildDrifter, frames: drifterFrames, view: [-1.1, 1.1, -1.1, 1.1] },
  'spore-pod': { build: buildSporePod, frames: sporePodFrames, view: [-0.8, 0.8, -0.04, 1.96] },
  'hive-mother': { build: buildHiveMother, frames: hiveMotherFrames, view: [-3, 3, -0.1, 4.9] },
  lancer: { build: buildLancer, frames: lancerFrames, view: [-1, 1, -0.29, 0.694], anims: ['lancer'] },
  // The barrel bursts in 3D (barrelModelFrames), where its sheet paints the blast in 2D.
  barrel: { build: buildBarrel, frames: barrelModelFrames, view: [-0.8333, 0.8333, -0.04, 1.96] },
  // Pickups, turning as their sprites do.
  shotgun: { build: () => buildPowerup(0), frames: powerupFrames, view: [-0.5, 0.5, -0.45, 0.55], anims: ['shotgun'] },
  grenade: { build: () => buildPowerup(1), frames: powerupFrames, view: [-0.5, 0.5, -0.45, 0.55], anims: ['grenade'] },
  'health-pack': { build: buildHealthPack, frames: healthPackFrames, view: [-0.25, 0.25, -0.25, 0.25] },
  // Basic Training's targets: practice.py draws their sprites, 2 m cells standing on their bottom edge.
  plate: { build: buildPlate, frames: plateFrames, view: [-1, 1, 0, 2], anims: ['plate', 'plate-hit', 'plate-fall'] },
  board: { build: buildBoard, frames: boardFrames, view: [-1, 1, 0, 2], anims: ['board', 'board-fall'] },
  // Range Day's targets.
  'paper-classic': TARGET(0, ['classic', 'classic-turn', 'classic-show']),
  'paper-defensive': TARGET(1, ['defensive', 'defensive-turn', 'defensive-show']),
  'no-shoot-classic': TARGET(2, ['no-shoot-classic', 'no-shoot-classic-turn', 'no-shoot-classic-show']),
  'no-shoot-defensive': TARGET(3, ['no-shoot-defensive', 'no-shoot-defensive-turn', 'no-shoot-defensive-show']),
  popper: TARGET(4, ['popper', 'popper-fall']),
  // Range Day's own plate: the round steel plate on its stand, which falls back on its hinge.
  'range-plate': TARGET(5, ['plate', 'plate-fall']),
  // The midway: tin ducks and rabbits, the bottle, the pop-up cards and the balloons (the pop is painted on
  // the sprite, not in the model).
  duck: { build: () => buildTin('duck'), frames: tinFrames(), view: TIN },
  'duck-gold': { build: () => buildTin('gold'), frames: tinFrames(), view: TIN },
  rabbit: { build: () => buildTin('rabbit'), frames: tinFrames(), view: TIN },
  bottle: { build: buildBottle, frames: bottleFrames(), view: [-0.12, 0.12, -0.34, 0.3] },
  bandit: { build: () => buildCard('bandit'), frames: cardFrames(), view: CARD },
  pal: { build: () => buildCard('pal'), frames: cardFrames(), view: CARD },
  ...Object.fromEntries(Object.entries(BALLOONS).map(([k, c]) => [`balloon-${k}`, { build: () => buildBalloon(c), frames: balloonFrames(c), view: [-0.2, 0.2, -0.4, 0.2] }])),
  // Marsh Flight: the birds, real and cartoon, and the clay disc.
  ...Object.fromEntries(['slate', 'brown', 'gold'].map((k) => [`bird-${k}`, { build: () => buildBird(k), frames: birdFrames(), view: BIRD }])),
  ...Object.fromEntries(['sky', 'violet', 'sunny'].map((k) => [`toon-bird-${k}`, { build: () => buildBird(k, 'cartoon'), frames: birdFrames(), view: BIRD }])),
  clay: { build: buildClay, frames: clayFrames(), view: [-0.2, 0.2, -0.2, 0.2] },
  // Relay Station's monsters, drawn over their Freedoom sprites' cells: fit says where the figure stands in
  // the cell (its top and its feet, as fractions of the cell height; the anchor across; width over height),
  // and the view is worked out from the model's height in its first pose.
  trooper: { build: () => buildGrunt('husk'), frames: trooperFrames, fit: { top: 0.017, feet: 0.983, x: 0.5085, aspect: 1 } },
  gunner: { build: () => buildGrunt('gunner'), frames: huskFrames, fit: { top: 0.04, feet: 0.983, x: 0.5, aspect: 216 / 236 } },
  brute: { build: buildBrute, frames: bruteFrames, fit: { top: 0.09, feet: 0.97, x: 0.5, aspect: 240 / 268 } },
  wisp: { build: buildWisp, frames: wispFrames, fit: { top: 0.076, feet: 0.985, x: 0.4932, aspect: 292 / 264 } },
  hulk: { build: buildHulk, frames: hulkFrames, fit: { top: 0.1154, feet: 0.9359, x: 0.4952, aspect: 420 / 312 } },
  crawler: { build: buildCrawler, frames: crawlerFrames, fit: { top: 0.055, feet: 0.9908, x: 0.4957, aspect: 460 / 436 } },
  // The valve's panel fills its cell but for a thin margin; the pickups stand in the items sheet's cells.
  valve: { build: buildValve, frames: valveFrames, view: [-0.532, 0.532, -0.532, 0.532] },
  medkit: { build: buildMedkit, frames: medkitFrames, fit: { top: 0.3, feet: 0.9667, x: 0.5, aspect: 244 / 120 }, anims: ['medkit'] },
  armor: { build: buildArmor, frames: armorFrames, fit: { top: 0.0333, feet: 0.9667, x: 0.5, aspect: 244 / 120 }, anims: ['armor'] },
  'armor-light': { build: buildArmorLight, frames: armorLightFrames, fit: { top: 0.3333, feet: 0.9667, x: 0.5, aspect: 244 / 120 }, anims: ['armor-light'] },
  'armor-heavy': { build: buildArmorHeavy, frames: armorHeavyFrames, fit: { top: 0.1333, feet: 0.9667, x: 0.5, aspect: 244 / 120 }, anims: ['armor-heavy'] },
  breacher: { build: buildBreacher, frames: breacherFrames, fit: { top: 0.3, feet: 0.9667, x: 0.52, aspect: 244 / 120 }, anims: ['breacher'] },
  // Relay Station's own shotgun and grenade (core's items sheet), and its barrel (its own sheet), bursting in 3D as core's does.
  'relay-shotgun': { build: buildRelayShotgun, frames: relayShotgunFrames, fit: { top: 0.5333, feet: 0.9667, x: 0.4918, aspect: 244 / 120 }, anims: ['shotgun'] },
  'relay-grenade': { build: buildRelayGrenade, frames: relayGrenadeFrames, fit: { top: 0.1667, feet: 0.9667, x: 0.5, aspect: 244 / 120 }, anims: ['grenade'] },
  'relay-barrel': { build: buildRelayBarrel, frames: relayBarrelFrames, fit: { top: 0.4, feet: 0.9818, x: 0.4918, aspect: 244 / 220 } },
};

/** A model's sheet view from its fit: the cell that puts its first pose where its sprite's figure stands. */
function fitView(root, fit) {
  root.updateMatrixWorld(true);
  const h = new THREE.Box3().setFromObject(root).max.y;
  const H = h / (fit.feet - fit.top), W = H * fit.aspect;
  return [-fit.x * W, (1 - fit.x) * W, -(1 - fit.feet) * H, fit.feet * H].map((v) => Math.round(v * 1e4) / 1e4);
}

/** Each node's transform and visibility now. */
function capture(nodes) {
  return nodes.map((o) => ({ p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale.toArray(), v: o.visible }));
}
const same = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-5);

/**
 * The glTF binary of a model, as base64. animations: the sheet file's animations ({ name: { frames, fps,
 * loop } }); frames index the model's poses as the sheet's cells do.
 */
export async function exportModel(name, all) {
  const m = MODELS[name];
  const animations = m.anims ? Object.fromEntries(m.anims.map((k) => [k, all[k]])) : all;
  const model = m.build();
  const root = model.object;
  // Every node a unique name, so the clips can find it.
  const nodes = [];
  const used = new Set();
  root.traverse((o) => {
    let n = (o.name || o.type).replace(/[^\w-]/g, '_');
    if (used.has(n)) {
      let k = 2;
      while (used.has(`${n}_${k}`)) k++;
      n = `${n}_${k}`;
    }
    used.add(n);
    o.name = n;
    nodes.push(o);
  });

  // Every pose of every animation, then which nodes move at all.
  const runs = {};
  for (const [anim, a] of Object.entries(animations)) {
    runs[anim] = a.frames.map((f) => {
      model.pose(m.frames[f] ?? {});
      return capture(nodes);
    });
  }
  const first = Object.values(runs)[0][0];
  const moves = nodes.map((_, i) => {
    const r = { p: false, q: false, s: false, v: false };
    for (const run of Object.values(runs))
      for (const c of run) {
        r.p ||= !same(c[i].p, first[i].p);
        r.q ||= !same(c[i].q, first[i].q);
        r.s ||= !same(c[i].s, first[i].s);
        r.v ||= c[i].v !== first[i].v;
      }
    return r;
  });

  // A model fitted to its sprite's cells: its view from its height in the first cell.
  if (m.fit) {
    model.pose(m.frames[0] ?? {});
    m.view = fitView(root, m.fit);
  }
  // The model at rest in its first pose, with everything visible (hidden parts are scaled to nothing instead).
  model.pose(m.frames[Object.values(animations)[0].frames[0]] ?? {});
  nodes.forEach((o, i) => {
    if (moves[i].v) {
      if (!o.visible) o.scale.setScalar(0);
      o.visible = true;
    }
  });

  const clips = Object.entries(runs).map(([anim, run]) => {
    const a = animations[anim];
    const loop = !!a.loop;
    const steps = loop ? [...run, run[0]] : run;
    const times = steps.map((_, k) => k / a.fps);
    const tracks = [];
    nodes.forEach((o, i) => {
      const mv = moves[i];
      if (mv.p) tracks.push(new THREE.VectorKeyframeTrack(`${o.name}.position`, times, steps.flatMap((c) => c[i].p)));
      if (mv.q) tracks.push(new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, steps.flatMap((c) => c[i].q)));
      if (mv.s || mv.v) {
        const t = new THREE.VectorKeyframeTrack(`${o.name}.scale`, times, steps.flatMap((c) => (c[i].v ? c[i].s : [0, 0, 0])));
        // Showing and hiding is a jump, not a fade.
        if (mv.v) t.setInterpolation(THREE.InterpolateDiscrete);
        tracks.push(t);
      }
    });
    return new THREE.AnimationClip(anim, times[times.length - 1] + (loop ? 0 : 1 / a.fps), tracks);
  });

  root.name = name;
  root.userData = { dfl: { view: m.view, fps: Object.fromEntries(Object.entries(animations).map(([k, a]) => [k, a.fps])), loop: Object.keys(animations).filter((k) => animations[k].loop) } };
  const glb = await new GLTFExporter().parseAsync(root, { binary: true, animations: clips, onlyVisible: false });
  const bytes = new Uint8Array(glb);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
