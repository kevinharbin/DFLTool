// Actors drawn live in a world level's 3D set: each sprite whose actor has a 3D model (actor.model, a .glb
// made by packages/art/models.mjs) is drawn as that model, playing the clip of the sprite's animation at
// the sprite's time, standing where the sprite stands and exactly as tall on the screen. The sprite itself
// is still what the game uses (where it can be hit, its zones and frames); only the picture changes. Props
// in front hide a model by the depth buffer, as they hide the set, and an enemy that ducks behind one sinks
// out of sight behind it. Pickups (in over) are drawn over the set: one floats where it was put, its lower
// half often under the floor there.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { capMaterial } from '../glare.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Sprite } from '@dfl/engine';

/** A loaded model, ready to copy for each actor that uses it. */
export interface LiveModel {
  template: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  /** The sprite sheet's view of the model: [left, right, bottom, top], meters. */
  view: [number, number, number, number];
  loops: Set<string>;
  /** The actor's sprite anchor: the point of the frame that stands at the sprite's spot. */
  anchor: readonly [number, number];
}

interface Live {
  model: LiveModel;
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  action: THREE.AnimationAction | null;
  anim: string;
  mats: THREE.Material[];
  /** The materials' own emissive colours (null for unlit ones), to put back after a hit flash. */
  glow: (THREE.Color | null)[];
  seen: boolean;
}

/** Reads a model from its .glb bytes; the parts that never move apart are merged, for fewer draw calls. */
export async function loadModel(bytes: Uint8Array, anchor: readonly [number, number]): Promise<LiveModel> {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  const root = gltf.scene.children[0] ?? gltf.scene;
  const dfl = (root.userData?.dfl ?? {}) as { view?: [number, number, number, number]; loop?: string[] };
  const moving = new Set(gltf.animations.flatMap((c) => c.tracks.map((t) => t.name.slice(0, t.name.lastIndexOf('.')))));
  merge(root, moving);
  return {
    template: root,
    clips: new Map(gltf.animations.map((c) => [c.name, c])),
    view: dfl.view ?? [-1, 1, 0, 2],
    loops: new Set(dfl.loop ?? []),
    anchor,
  };
}

/**
 * Merges the meshes under each node that share a material and never move by themselves (no clip moves
 * them, and nothing hangs under them) into one mesh: a soldier of 90 parts becomes about 25 draws.
 */
function merge(root: THREE.Object3D, moving: Set<string>) {
  const nodes: THREE.Object3D[] = [];
  root.traverse((o) => nodes.push(o));
  for (const parent of nodes) {
    // Same material, same vertex attributes, both indexed or both not: mergeGeometries needs that.
    const groups = new Map<string, THREE.Mesh[]>();
    for (const c of parent.children) {
      if (!(c instanceof THREE.Mesh) || c.children.length || moving.has(c.name) || Array.isArray(c.material)) continue;
      const g = c.geometry as THREE.BufferGeometry;
      if (Object.keys(g.morphAttributes).length) continue;
      const key = `${(c.material as THREE.Material).uuid}|${Object.keys(g.attributes).sort().join(',')}|${!!g.index}`;
      const list = groups.get(key) ?? [];
      list.push(c);
      groups.set(key, list);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const mat = list[0]!.material as THREE.Material;
      const geos = list.map((m) => {
        m.updateMatrix();
        return (m.geometry as THREE.BufferGeometry).clone().applyMatrix4(m.matrix);
      });
      const merged = mergeGeometries(geos);
      if (!merged) continue;
      for (const m of list) parent.remove(m);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${parent.name}-merged-${mat.name || mat.uuid.slice(0, 4)}`;
      parent.add(mesh);
    }
  }
}

/** The live actors of one world: a model copy for each sprite drawn that way, kept while the sprite lives. */
export class LiveActors {
  readonly group = new THREE.Group();
  /** Pickups: drawn over the set, not cut by its depth. */
  readonly over = new THREE.Group();
  private live = new Map<number, Live>();
  /** Models by actor id, and by pickup:<id> for pickups. */
  models = new Map<string, LiveModel>();
  /** The sprites drawn live in the last placing. */
  readonly drawn = new Set<number>();

  /** The model a sprite is drawn with: its actor's, or its pickup's. */
  static key(s: Sprite): string | null {
    if (s.kind === 'pickup') return `pickup:${s.id}`;
    return s.kind === 'choice' || s.kind === 'barrier' || s.kind === 'trigger' ? null : s.id;
  }

  /** Which of these sprites would be drawn live. */
  has(s: Sprite): boolean {
    const k = LiveActors.key(s);
    return s.dist !== undefined && k !== null && this.models.has(k);
  }

  /**
   * Puts each sprite's model where the sprite is seen through camera (already placed and turned), as tall
   * on the screen as the sprite's box. The picture is 1 wide and 1 high, y down, as sprite boxes are.
   */
  place(sprites: readonly Sprite[], camera: THREE.PerspectiveCamera) {
    this.drawn.clear();
    for (const l of this.live.values()) l.seen = false;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom;
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    for (const s of sprites) {
      if (!this.has(s)) continue;
      const model = this.models.get(LiveActors.key(s)!)!;
      let l = this.live.get(s.uid);
      if (!l || l.model !== model) {
        if (l) this.drop(s.uid);
        l = this.make(model, s.kind === 'pickup');
        this.live.set(s.uid, l);
      }
      l.seen = true;
      this.drawn.add(s.uid);
      // The sprite's anchor on the screen, at its distance, in the world.
      const d = s.dist!;
      const [ax, ay] = model.anchor;
      const sx = s.box.left + ax * s.box.w, sy = s.box.top + ay * s.box.h;
      const at = new THREE.Vector3((sx * 2 - 1) * d * tan * camera.aspect, (1 - sy * 2) * d * tan, -d).applyMatrix4(camera.matrixWorld);
      // As tall as the box: the sheet's frame covers the view's height of the model.
      const [vl, vr, vb, vt] = model.view;
      const k = (s.box.h * 2 * d * tan) / (vt - vb);
      // Facing the camera across the floor, as the sheet's camera sees it.
      const yaw = Math.atan2(camPos.x - at.x, camPos.z - at.z);
      const local = new THREE.Vector3(vl + ax * (vr - vl), vt - ay * (vt - vb), 0).multiplyScalar(k).applyAxisAngle(UP, yaw);
      l.root.position.copy(at).sub(local);
      l.root.rotation.set(0, yaw, 0);
      l.root.scale.setScalar(k);
      this.pose(l, s);
    }
    for (const [uid, l] of this.live) if (!l.seen) this.drop(uid);
  }

  private make(model: LiveModel, over = false): Live {
    const root = model.template.clone(true);
    // Its own materials, for a hit flash or a fade that is its alone.
    const mats: THREE.Material[] = [];
    const copies = new Map<THREE.Material, THREE.Material>();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.Material;
      let c = copies.get(m);
      if (!c) {
        c = m.clone();
        // Everything drawn live here can be shot at (or is shot past): no glare where the laser dot lands.
        capMaterial(c);
        copies.set(m, c);
        mats.push(c);
      }
      o.material = c;
    });
    (over ? this.over : this.group).add(root);
    return { model, root, mixer: new THREE.AnimationMixer(root), action: null, anim: '', mats, glow: mats.map((m) => (m instanceof THREE.MeshStandardMaterial ? m.emissive.clone() : null)), seen: true };
  }

  private pose(l: Live, s: Sprite) {
    if (s.animation !== l.anim) {
      l.anim = s.animation;
      l.action?.stop();
      const clip = l.model.clips.get(s.animation);
      l.action = clip ? l.mixer.clipAction(clip).play() : null;
    }
    if (l.action) {
      const dur = l.action.getClip().duration;
      // Looping clips go round; the others stop on their last frame, as the sheet's animations do.
      l.action.time = l.model.loops.has(l.anim) ? s.time % dur : Math.min(s.time, dur - 1e-4);
      l.mixer.update(0);
    }
    const fade = s.alpha < 0.999;
    l.mats.forEach((m, i) => {
      // Its own fade on top of a material that is see-through anyway (a pickup's ring).
      const own = (m.userData.opacity ??= m.opacity) as number;
      // One see-through as made (a soft glow, a cut-out texture) stays so, whatever its opacity.
      const made = (m.userData.transparent ??= m.transparent) as boolean;
      const see = fade || own < 1 || made;
      if (m.transparent !== see) {
        m.transparent = see;
        m.needsUpdate = true;
      }
      m.opacity = own * s.alpha;
      // A hit: the model dims for a moment, as the sprite does.
      const g = l.glow[i];
      if (m instanceof THREE.MeshStandardMaterial) {
        const base = (m.userData.color ??= m.color.clone()) as THREE.Color;
        m.color.copy(base);
        if (g) m.emissive.copy(g);
        if (s.flash) {
          m.color.multiplyScalar(HIT_DIM);
          m.emissive.multiplyScalar(HIT_DIM);
        }
      }
    });
  }

  private drop(uid: number) {
    const l = this.live.get(uid)!;
    l.root.removeFromParent();
    l.mixer.stopAllAction();
    for (const m of l.mats) m.dispose();
    this.live.delete(uid);
  }

  /** How many are drawn now: when any are, the set is drawn every frame. */
  get count() {
    return this.drawn.size;
  }

  dispose() {
    for (const uid of [...this.live.keys()]) this.drop(uid);
    for (const m of this.models.values())
      m.template.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    this.models.clear();
  }
}

/** A hit dims the model for a moment (as play/main.ts's HIT_DIM does a sprite): the follow-up shot lands there. */
const HIT_DIM = 0.6;
const UP = new THREE.Vector3(0, 1, 0);
