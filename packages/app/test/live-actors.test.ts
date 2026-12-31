// Actors drawn live in a world's set stand where their sprites stand, as tall on the screen.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Sprite } from '@dfl/engine';
import { LiveActors, type LiveModel } from '../src/world/actors.ts';

/** A 2 m post, feet at y 0, drawn in a sheet whose view is exactly its height. */
function post(): LiveModel {
  const template = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2, 0.001), new THREE.MeshStandardMaterial());
  m.position.y = 1;
  template.add(m);
  const clip = new THREE.AnimationClip('idle', 1, []);
  return { template, clips: new Map([['idle', clip]]), view: [-0.5, 0.5, 0, 2], loops: new Set(['idle']), anchor: [0.5, 1] };
}

function camera(yaw = 0) {
  const c = new THREE.PerspectiveCamera(55, 16 / 9, 0.3, 500);
  c.rotation.order = 'YXZ';
  c.position.set(3, 1.7, -2);
  c.rotation.set(-0.05, yaw, 0);
  c.updateProjectionMatrix();
  c.updateMatrixWorld();
  return c;
}

const sprite = (box: Sprite['box'], dist: number, more: Partial<Sprite> = {}): Sprite => ({
  uid: 1, sheet: 'post-sheet', animation: 'idle', time: 0, box, depth: 0.5, alpha: 1, flash: false, threat: null, kind: 'enemy', id: 'post', dist, ...more,
});

/** The screen box (picture 0..1, y down) of an object seen through the camera. */
function screenBox(o: THREE.Object3D, c: THREE.Camera) {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o);
  const xs: number[] = [], ys: number[] = [];
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
    const p = new THREE.Vector3(x, y, z).project(c);
    xs.push((p.x + 1) / 2);
    ys.push((1 - p.y) / 2);
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe('live actors', () => {
  it('stand on the sprite spot, as tall as its box, facing the camera', () => {
    for (const [yaw, dist, box] of [[0, 8, { left: 0.3, top: 0.35, w: 0.06, h: 0.3 }], [0.6, 15, { left: 0.62, top: 0.42, w: 0.03, h: 0.16 }]] as const) {
      const live = new LiveActors();
      live.models.set('post', post());
      const c = camera(yaw);
      live.place([sprite(box, dist)], c);
      expect(live.count).toBe(1);
      const root = live.group.children[0]!;
      const s = screenBox(root, c);
      // Feet on the bottom of the box, head at its top, centered across it.
      expect(s.bottom).toBeCloseTo(box.top + box.h, 2);
      expect(s.top).toBeCloseTo(box.top, 2);
      expect((s.left + s.right) / 2).toBeCloseTo(box.left + box.w / 2, 2);
      // Its front (+z) points at the camera, across the floor.
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion);
      const to = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld).sub(root.position).setY(0).normalize();
      expect(front.dot(to)).toBeGreaterThan(0.999);
    }
  });

  it('are kept while their sprite lives, and go with it; a flash and a fade are theirs alone', () => {
    const live = new LiveActors();
    live.models.set('post', post());
    const c = camera();
    const box = { left: 0.4, top: 0.4, w: 0.05, h: 0.25 };
    live.place([sprite(box, 9), sprite(box, 9, { uid: 2, flash: true, alpha: 0.5 })], c);
    expect(live.group.children).toHaveLength(2);
    const mat = (i: number) => (live.group.children[i]!.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    // A hit dims the model (it no longer lights up: the follow-up shot lands there), and only that one.
    expect(mat(1).color.r).toBeCloseTo(mat(0).color.r * 0.6, 5);
    expect(mat(0).color.r).toBeGreaterThan(0);
    expect(mat(1).transparent && mat(1).opacity).toBe(0.5);
    const first = live.group.children[0];
    live.place([sprite(box, 9)], c);
    expect(live.group.children).toEqual([first]);
    // Pickups, choices and actors without models stay sprites.
    live.place([sprite(box, 9, { kind: 'pickup' }), sprite(box, 9, { uid: 3, id: 'other' }), sprite(box, 9, { uid: 4, dist: undefined })], c);
    expect(live.count).toBe(0);
    expect(live.group.children).toHaveLength(0);
  });
});
