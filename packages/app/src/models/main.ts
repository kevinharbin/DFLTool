/**
 * The 3D model viewer: every .glb in the hosted packs, played with its clips (the actors' animations,
 * exported from their builds in packages/art by models.mjs). Turn it with the mouse or a finger.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { coreEntry, fetchIndex, isModel } from '../packio.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14181e);
// The lights the sheets are rendered with (packages/art/src/kit.js).
scene.add(new THREE.HemisphereLight(0xb8c4d6, 0x3a332c, 0.9));
for (const [c, i, p] of [[0xfff0dc, 2.4, [-3, 5, 6]], [0x9fd8ff, 1.6, [4, 3, -5]], [0xd8e0ff, 0.5, [5, 1, 4]]] as const) {
  const l = new THREE.DirectionalLight(c, i);
  l.position.set(p[0], p[1], p[2]);
  scene.add(l);
}
const grid = new THREE.GridHelper(6, 12, 0x4a5462, 0x2a313b);
scene.add(grid);
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
camera.position.set(1.6, 1.5, 4.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.9, 0);
controls.enableDamping = true;

const loader = new GLTFLoader();
const clock = new THREE.Clock();
let shown: { gltf: GLTF; mixer: THREE.AnimationMixer; action: THREE.AnimationAction | null; view: number[]; loops: string[] } | null = null;

function size() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', size);

function buttons(box: HTMLElement, names: string[], pick: (n: string) => void) {
  box.replaceChildren(
    ...names.map((n) => {
      const b = document.createElement('button');
      b.textContent = n;
      b.onclick = () => {
        for (const o of box.children) o.classList.toggle('on', o === b);
        pick(n);
      };
      return b;
    }),
  );
  (box.firstElementChild as HTMLButtonElement | null)?.click();
}

function play(name: string) {
  if (!shown) return;
  shown.action?.stop();
  const clip = shown.gltf.animations.find((c) => c.name === name)!;
  const a = shown.mixer.clipAction(clip);
  // Falls and other one-shots stop on their last frame.
  const loops = shown.loops.includes(name);
  a.setLoop(loops ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  a.clampWhenFinished = true;
  a.reset().play();
  shown.action = a;
  $('info').textContent = `${clip.name}: ${clip.duration.toFixed(2)} s, ${clip.tracks.length} tracks`;
}

async function open(url: string) {
  const gltf = await loader.loadAsync(url);
  if (shown) scene.remove(shown.gltf.scene);
  const root = gltf.scene;
  scene.add(root);
  const extras = (root.children[0]?.userData?.dfl ?? root.userData?.dfl ?? {}) as { view?: number[]; loop?: string[] };
  const view = extras.view ?? [-1, 1, 0, 2];
  shown = { gltf, mixer: new THREE.AnimationMixer(root), action: null, view, loops: extras.loop ?? [] };
  // Frame it: the middle of the sheet's view.
  controls.target.set(0, (view[2]! + view[3]!) / 2, 0);
  const span = view[3]! - view[2]!;
  camera.position.set(span * 0.8, (view[2]! + view[3]!) / 2 + span * 0.3, span * 2.2);
  frontView();
  buttons($('clips'), gltf.animations.map((c) => c.name), play);
}

/** Sprite view: straight on from the front, as the sheet's camera sees it. */
function frontView() {
  if (!$<HTMLInputElement>('front').checked || !shown) return;
  const v = shown.view, mid = (v[2]! + v[3]!) / 2;
  controls.target.set(0, mid, 0);
  camera.position.set(0, mid, (v[3]! - v[2]!) * 2.4);
}
$('front').onchange = frontView;

// The core library's models first: every pack can use them. A pack's own model of the same name is its own version.
const core = await coreEntry();
const index = [...(core ? [core] : []), ...(await fetchIndex())];
const found = index.flatMap((p) => p.files.filter(isModel).map((f) => ({ name: f.replace(/^.*\//, '').replace(/\.glb$/, ''), url: p.path + f, pack: p.id })));
// A pack's own version of a core model is named with its pack.
const models = found.map((m) => (m.pack !== 'core' && found.some((o) => o !== m && o.name === m.name) ? { ...m, name: `${m.name} (${m.pack})` } : m));
buttons($('models'), models.map((m) => m.name), (n) => void open(models.find((m) => m.name === n)!.url));
if (!models.length) $('info').textContent = 'No 3D models in the packs.';

size();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta() * ($<HTMLInputElement>('slow').checked ? 0.25 : 1);
  shown?.mixer.update(dt);
  controls.update();
  renderer.render(scene, camera);
});
