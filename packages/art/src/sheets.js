// Renders each sheet: every frame drawn by an orthographic camera at twice the cell size, then scaled
// down into its cell for smooth edges. Returns the sheet as a PNG data URL.
import * as THREE from 'three';
import { lights } from './kit.js';
import { buildGrunt } from './grunt.js';
import { gruntFrames, riflemanFrames } from './grunt-anims.js';
import { buildDrone, droneFrames } from './drone.js';
import { buildGunship, gunshipFrames } from './gunship.js';
import { buildDrifter, buildHiveMother, buildLancer, buildSkitter, buildSpit, buildSporePod, buildStalker, drifterFrames, hiveMotherFrames, lancerFrames, skitterFrames, spitFrames, sporePodFrames, stalkerFrames } from './aliens.js';
import { buildCivilian } from './civilian.js';
import { balloonFrames, BALLOONS, bottleFrames, buildBalloon, buildBottle, buildCard, buildCounter, buildTin, cardFrames, midwayAlley, midwayDucks, midwayShelves, midwaySky, paintPop, tinFrames } from './midway.js';
import { civilianFrames } from './civilian-anims.js';
import { boltSheet } from './bolt.js';
import { barrierFrames, buildBarriers } from './barriers.js';
import { buildTargets, targetFrames } from './targets.js';
import { buildProps, buildWalls, propFrames, wallFrames } from './stage.js';
import { bayImage, bayNear } from './bay.js';
import { buildPowerups, powerupFrames } from './powerups.js';
import { barrelFrames, buildBarrel, paintBlast } from './barrel.js';
import { birdFrames, buildBird, buildClay, clayFrames } from './birds.js';
import { toonCorn, toonCornNear, toonLake, toonLakeNear, toonMarsh, toonMarshNear } from './toon-marsh.js';
import { cornfield, cornfieldNear, lakeDusk, lakeDuskNear, marshDawn, marshDawnNear } from './marsh.js';

const SS = 2;
/** Flatter, brighter light for toon materials. */
const TOON_LIGHT = { ambient: 1.3, key: 2.2, rim: 0.6 };

function renderer(w, h) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(w * SS, h * SS, false);
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  return r;
}

/**
 * Draw frames into a sheet. view: [left, right, bottom, top] in meters. outline: a dark line this many pixels
 * wide around each frame's shape. over: paints over a frame in 2D, given its pose.
 */
function sheet({ cols, rows, w, h, view, build, frames, lightOpts, outline = 0, over }) {
  const out = document.createElement('canvas');
  out.width = cols * w;
  out.height = rows * h;
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  const r = renderer(w, h);
  const scene = new THREE.Scene();
  lights(scene, lightOpts);
  const model = build();
  scene.add(model.object);
  const cam = new THREE.OrthographicCamera(view[0], view[1], view[3], view[2], 0.1, 50);
  cam.position.set(0, 0, 10);
  cam.lookAt(0, 0, 0);
  // Keep the projection's vertical range: lookAt from straight ahead leaves it as set.
  for (const [i, p] of Object.entries(frames)) {
    model.pose(p);
    r.render(scene, cam);
    const n = +i;
    const fx = (n % cols) * w, fy = Math.floor(n / cols) * h;
    if (outline) drawOutline(o, r.domElement, fx, fy, w, h, outline);
    o.drawImage(r.domElement, fx, fy, w, h);
    // Painted over the frame in 2D (a blast).
    over?.(o, p, fx, fy, w, h);
  }
  r.dispose();
  return out.toDataURL('image/png');
}

/** A cartoon outline: the frame's shape filled dark, drawn shifted all round, under the frame itself. */
function drawOutline(o, src, fx, fy, w, h, px) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0, w, h);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = '#1c1e2c';
  x.fillRect(0, 0, w, h);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    o.drawImage(c, fx + Math.cos(a) * px, fy + Math.sin(a) * px);
  }
}

export const SHEETS = {
  grunt: () => sheet({ cols: 10, rows: 7, w: 256, h: 384, view: [-0.6667, 0.6667, -0.04, 1.96], build: () => buildGrunt('grunt'), frames: gruntFrames }),
  // The rifleman: the same frames in desert tan, a boonie hat and a long scoped rifle.
  rifleman: () => sheet({ cols: 10, rows: 7, w: 256, h: 384, view: [-0.6667, 0.6667, -0.04, 1.96], build: () => buildGrunt('rifleman'), frames: riflemanFrames }),
  // The civilians (don't-shoot people): the grunt's cells and frame order, hands up, no weapon.
  worker: () => sheet({ cols: 10, rows: 7, w: 256, h: 384, view: [-0.6667, 0.6667, -0.04, 1.96], build: () => buildCivilian('worker'), frames: civilianFrames }),
  tech: () => sheet({ cols: 10, rows: 7, w: 256, h: 384, view: [-0.6667, 0.6667, -0.04, 1.96], build: () => buildCivilian('tech'), frames: civilianFrames }),
  drone: () => sheet({ cols: 8, rows: 6, w: 320, h: 240, view: [-0.8, 0.8, -0.6, 0.6], build: buildDrone, frames: droneFrames }),
  // The gunship boss: the drone's frame order, a wider cell for its wings and fans.
  gunship: () => sheet({ cols: 8, rows: 7, w: 480, h: 216, view: [-2.2, 2.2, -0.99, 0.99], build: buildGunship, frames: gunshipFrames }),
  // The aliens (aliens.js): the grunt's scale, 0.15 of the picture per meter where they stand alone.
  skitter: () => sheet({ cols: 8, rows: 5, w: 320, h: 240, view: [-1.4, 1.4, -0.05, 2.05], build: buildSkitter, frames: skitterFrames }),
  stalker: () => sheet({ cols: 10, rows: 5, w: 256, h: 384, view: [-0.8667, 0.8667, -0.04, 2.56], build: buildStalker, frames: stalkerFrames }),
  drifter: () => sheet({ cols: 8, rows: 6, w: 320, h: 320, view: [-1.1, 1.1, -1.1, 1.1], build: buildDrifter, frames: drifterFrames }),
  'spore-pod': () => sheet({ cols: 6, rows: 2, w: 256, h: 320, view: [-0.8, 0.8, -0.04, 1.96], build: buildSporePod, frames: sporePodFrames }),
  'hive-mother': () => sheet({ cols: 8, rows: 7, w: 384, h: 320, view: [-3, 3, -0.1, 4.9], build: buildHiveMother, frames: hiveMotherFrames }),
  spit: () => sheet({ cols: 4, rows: 2, w: 128, h: 128, view: [-0.5, 0.5, -0.5, 0.5], build: buildSpit, frames: spitFrames }),
  'alien-items': () => sheet({ cols: 1, rows: 1, w: 244, h: 120, view: [-1, 1, -0.29, 0.694], build: buildLancer, frames: lancerFrames }),
  bolt: () => boltSheet(),
  barriers: () => sheet({ cols: 2, rows: 2, w: 512, h: 256, view: [-1.2, 1.2, -0.05, 1.15], build: buildBarriers, frames: barrierFrames }),
  // The barrel at the grunt's scale (2 m tall cells), so it stands as high as a drum next to him.
  barrel: () => sheet({ cols: 4, rows: 2, w: 320, h: 384, view: [-0.8333, 0.8333, -0.04, 1.96], build: buildBarrel, frames: barrelFrames, over: (o, p, fx, fy, w, h) => p.blast !== undefined && paintBlast(o, p.blast, fx, fy, w, h) }),
  powerups: () => sheet({ cols: 8, rows: 2, w: 256, h: 256, view: [-0.5, 0.5, -0.45, 0.55], build: buildPowerups, frames: powerupFrames }),
  // The range-day pack: same scale as the grunt, so a target stands as tall in the game as a person.
  targets: () => sheet({ cols: 8, rows: 6, w: 256, h: 384, view: [-0.6667, 0.6667, -0.04, 1.96], build: buildTargets, frames: targetFrames }),
  walls: () => sheet({ cols: 2, rows: 1, w: 512, h: 512, view: [-1.1, 1.1, -0.03, 2.17], build: buildWalls, frames: wallFrames }),
  props: () => sheet({ cols: 2, rows: 2, w: 512, h: 256, view: [-1.2, 1.2, -0.05, 1.15], build: buildProps, frames: propFrames }),
  // Midway Nights: tin ducks and rabbits, bottles, pop-up cards, balloons, the counter and the booths.
  duck: () => sheet({ cols: 8, rows: 3, w: 256, h: 256, view: [-0.3, 0.3, -0.02, 0.58], build: () => buildTin('duck'), frames: tinFrames() }),
  'duck-gold': () => sheet({ cols: 8, rows: 3, w: 256, h: 256, view: [-0.3, 0.3, -0.02, 0.58], build: () => buildTin('gold'), frames: tinFrames() }),
  rabbit: () => sheet({ cols: 8, rows: 3, w: 256, h: 256, view: [-0.3, 0.3, -0.02, 0.58], build: () => buildTin('rabbit'), frames: tinFrames() }),
  bottle: () => sheet({ cols: 8, rows: 1, w: 128, h: 340, view: [-0.12, 0.12, -0.34, 0.3], build: buildBottle, frames: bottleFrames() }),
  bandit: () => sheet({ cols: 8, rows: 1, w: 256, h: 320, view: [-0.4, 0.4, -0.02, 0.98], build: () => buildCard('bandit'), frames: cardFrames() }),
  pal: () => sheet({ cols: 8, rows: 1, w: 256, h: 320, view: [-0.4, 0.4, -0.02, 0.98], build: () => buildCard('pal'), frames: cardFrames() }),
  ...Object.fromEntries(Object.entries(BALLOONS).map(([k, c]) => [`balloon-${k}`, () => sheet({ cols: 8, rows: 1, w: 192, h: 288, view: [-0.2, 0.2, -0.4, 0.2], build: () => buildBalloon(c), frames: balloonFrames(c), over: paintPop })])),
  counter: () => sheet({ cols: 1, rows: 1, w: 1024, h: 256, view: [-1.6, 1.6, -0.05, 0.75], build: buildCounter, frames: { 0: {} } }),
  'midway-ducks': midwayDucks,
  'midway-shelves': midwayShelves,
  'midway-alley': midwayAlley,
  'midway-sky': midwaySky,
  'range-bay': bayImage,
  'range-bay-near': bayNear,
  // Marsh Flight: three plumages of the same bird, the clay disc, and the three places with their near layers.
  'bird-slate': () => sheet({ cols: 8, rows: 5, w: 256, h: 256, view: [-0.5, 0.5, -0.5, 0.5], build: () => buildBird('slate'), frames: birdFrames() }),
  'bird-brown': () => sheet({ cols: 8, rows: 5, w: 256, h: 256, view: [-0.5, 0.5, -0.5, 0.5], build: () => buildBird('brown'), frames: birdFrames() }),
  'bird-gold': () => sheet({ cols: 8, rows: 5, w: 256, h: 256, view: [-0.5, 0.5, -0.5, 0.5], build: () => buildBird('gold'), frames: birdFrames() }),
  // The cartoon option: the same bird, big-headed and toon-shaded, in bright plumages with an outline.
  'toon-bird-sky': () => sheet({ cols: 8, rows: 5, w: 256, h: 256, view: [-0.5, 0.5, -0.5, 0.5], build: () => buildBird('sky', 'cartoon'), frames: birdFrames(), lightOpts: TOON_LIGHT, outline: 3 }),
  'toon-bird-violet': () => sheet({ cols: 8, rows: 5, w: 256, h: 256, view: [-0.5, 0.5, -0.5, 0.5], build: () => buildBird('violet', 'cartoon'), frames: birdFrames(), lightOpts: TOON_LIGHT, outline: 3 }),
  'toon-bird-sunny': () => sheet({ cols: 8, rows: 5, w: 256, h: 256, view: [-0.5, 0.5, -0.5, 0.5], build: () => buildBird('sunny', 'cartoon'), frames: birdFrames(), lightOpts: TOON_LIGHT, outline: 3 }),
  'toon-marsh': toonMarsh,
  'toon-marsh-near': toonMarshNear,
  'toon-corn': toonCorn,
  'toon-corn-near': toonCornNear,
  'toon-lake': toonLake,
  'toon-lake-near': toonLakeNear,
  clay: () => sheet({ cols: 8, rows: 2, w: 128, h: 128, view: [-0.2, 0.2, -0.2, 0.2], build: buildClay, frames: clayFrames() }),
  'marsh-dawn': marshDawn,
  'marsh-dawn-near': marshDawnNear,
  cornfield,
  'cornfield-near': cornfieldNear,
  'lake-dusk': lakeDusk,
  'lake-dusk-near': lakeDuskNear,
};
