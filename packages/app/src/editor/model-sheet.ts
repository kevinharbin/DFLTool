// Renders a 3D model's clips into a sprite sheet in the browser, as packages/art does for the built-in
// enemies: each frame is the model at that time in its clip, seen from the front by an orthographic camera
// over the model's view box, drawn at twice the cell size and scaled down into its cell, under the same
// lights. A model and the sheet made from it therefore match frame for frame, which the game needs: the
// sprite decides where a shot lands, the model only draws it.
import * as THREE from 'three';
import { loadModel } from '../world/actors.ts';
import { sheetLayout, type AnimSpec } from './new-actor.ts';

export interface ModelInfo {
  clips: { name: string; duration: number; loop: boolean }[];
  view: [number, number, number, number];
}

/** The clips of a model (name, seconds, whether it loops) and its view box. */
export async function modelInfo(bytes: Uint8Array): Promise<ModelInfo> {
  const m = await loadModel(bytes, [0.5, 1]);
  return { clips: [...m.clips.values()].map((c) => ({ name: c.name, duration: c.duration, loop: m.loops.has(c.name) })), view: m.view };
}

/** packages/art/src/kit.js lights(): the lights every built-in model is rendered with. */
function lights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xb8c4d6, 0x3a332c, 0.9));
  const key = new THREE.DirectionalLight(0xfff0dc, 2.4);
  key.position.set(-3, 5, 6);
  const rim = new THREE.DirectionalLight(0x9fd8ff, 1.6);
  rim.position.set(4, 3, -5);
  const fill = new THREE.DirectionalLight(0xd8e0ff, 0.5);
  fill.position.set(5, 1, 4);
  scene.add(key, rim, fill);
}

/**
 * Frames a clip gets at fps: one at its start and one every 1/fps after, to its end. A clip made a key per
 * sheet frame (docs/enemy-models.md) lasts (frames - 1) / fps, so it comes back to as many frames.
 */
export const clipFrames = (duration: number, fps: number) => Math.round(duration * fps) + 1;

/**
 * The sheet for the clips asked for, each at its fps: a PNG, its grid, and an animation for each clip named
 * as the clip (the game plays a model's clip by its sheet animation's name).
 */
export async function renderModelSheet(
  bytes: Uint8Array,
  want: { name: string; fps: number }[],
  cell = 256,
): Promise<{ png: Uint8Array; canvas: HTMLCanvasElement; grid: { cols: number; rows: number; frame_w: number; frame_h: number }; anims: Map<string, AnimSpec> }> {
  const m = await loadModel(bytes, [0.5, 1]);
  const [l, r, b, t] = m.view;
  const list = want.filter((w) => m.clips.has(w.name));
  const counts = list.map((w) => clipFrames(m.clips.get(w.name)!.duration, w.fps));
  const total = counts.reduce((a, c) => a + c, 0) || 1;
  const grid = sheetLayout(total, (r - l) / (t - b), cell);
  const { cols, frame_w: w, frame_h: h } = grid;
  const out = document.createElement('canvas');
  out.width = cols * w;
  out.height = grid.rows * h;
  const o = out.getContext('2d')!;
  o.imageSmoothingQuality = 'high';
  const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  try {
    gl.setPixelRatio(1);
    gl.setSize(w * 2, h * 2, false);
    gl.setClearColor(0x000000, 0);
    gl.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    lights(scene);
    const root = m.template;
    scene.add(root);
    const cam = new THREE.OrthographicCamera(l, r, t, b, 0.1, 50);
    cam.position.set(0, 0, 10);
    cam.lookAt(0, 0, 0);
    const mixer = new THREE.AnimationMixer(root);
    const anims = new Map<string, AnimSpec>();
    let n = 0;
    list.forEach((wnt, i) => {
      const clip = m.clips.get(wnt.name)!;
      mixer.stopAllAction();
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      const frames: number[] = [];
      for (let k = 0; k < counts[i]!; k++) {
        action.time = Math.min(k / wnt.fps, clip.duration);
        mixer.update(0);
        gl.render(scene, cam);
        o.drawImage(gl.domElement, (n % cols) * w, Math.floor(n / cols) * h, w, h);
        frames.push(n++);
      }
      anims.set(wnt.name, { name: wnt.name, frames, fps: wnt.fps, loop: m.loops.has(wnt.name) });
    });
    const blob = await new Promise<Blob>((ok, no) => out.toBlob((x) => (x ? ok(x) : no(new Error('the sheet could not be written as a PNG'))), 'image/png'));
    return { png: new Uint8Array(await blob.arrayBuffer()), canvas: out, grid, anims };
  } finally {
    gl.dispose();
  }
}
