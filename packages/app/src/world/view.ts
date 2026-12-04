// Draws a world level's 3D set from a camera, onto its own WebGL canvas, which the game and the editor
// draw under their sprites.
import * as THREE from 'three';
import { ASPECT, type Cam3 } from '@dfl/engine';
import type { Level } from '@dfl/schema';
import { buildWorld } from './build.ts';

export class WorldView {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera = new THREE.PerspectiveCamera(55, ASPECT, 0.3, 1200);
  /** The world definition this was built from, to tell when the level changed it. */
  readonly key: string;

  constructor(level: Level) {
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.scene = buildWorld(level);
    this.key = WorldView.keyOf(level);
    this.camera.rotation.order = 'YXZ';
  }

  /** What the built world depends on: the world block and the stations. */
  static keyOf(level: Level): string {
    return JSON.stringify([level.world, level.scenes.map((s) => s.station)]);
  }

  /** Renders the world through cam at w x h pixels; returns the canvas. */
  render(cam: Cam3, w: number, h: number): HTMLCanvasElement {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    if (this.canvas.width !== w || this.canvas.height !== h) this.renderer.setSize(w, h, false);
    const c = this.camera;
    c.fov = cam.fov;
    c.zoom = cam.zoom;
    c.aspect = ASPECT;
    c.position.set(cam.x, cam.y, -cam.z);
    c.rotation.set(cam.pitch, -cam.yaw, 0);
    c.updateProjectionMatrix();
    this.renderer.render(this.scene, c);
    return this.canvas;
  }

  dispose() {
    this.renderer.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const m = o.material as THREE.Material & { map?: THREE.Texture | null };
        m.map?.dispose();
        m.dispose();
      }
    });
  }
}
