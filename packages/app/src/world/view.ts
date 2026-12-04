// Draws a world level's 3D set from a camera, onto its own WebGL canvas, which the game and the editor
// draw under their sprites. Its props are cover: cover() shows where they hide a sprite behind them.
import * as THREE from 'three';
import { ASPECT, type Box, type Cam3 } from '@dfl/engine';
import { sceneLinks, type Level } from '@dfl/schema';
import { buildWorld, COVER_LAYER, type WorldPlan } from './build.ts';

export class WorldView {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera = new THREE.PerspectiveCamera(55, ASPECT, 0.3, 1200);
  /** The props and their bounds, to tell quickly which could cover a sprite. */
  private props: THREE.Box3[] = [];
  /** Draws props nearer than uDist (along the view) white; nothing elsewhere. */
  private coverMat = new THREE.ShaderMaterial({
    uniforms: { uDist: { value: 0 } },
    vertexShader: 'varying float vZ; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vZ = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uDist; varying float vZ; void main() { if (vZ >= uDist) discard; gl_FragColor = vec4(1.0); }',
    side: THREE.DoubleSide,
  });
  /** The world definition this was built from, to tell when the level changed it. */
  readonly key: string;
  /** The set seen from above: its walls, buildings and boulders, for the editor's map. */
  readonly plan: WorldPlan;

  constructor(level: Level) {
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.scene = buildWorld(level);
    this.plan = this.scene.userData.plan as WorldPlan;
    this.scene.updateMatrixWorld(true);
    this.scene.traverse((o) => {
      if (o.userData.prop) this.props.push(new THREE.Box3().setFromObject(o));
    });
    this.key = WorldView.keyOf(level);
    this.camera.rotation.order = 'YXZ';
  }

  /** What the built world depends on: the world block, the stations, and the scene links (its ways). */
  static keyOf(level: Level): string {
    return JSON.stringify([level.world, level.scenes.map((s) => s.station), sceneLinks(level.scenes)]);
  }

  private aim(cam: Cam3, w: number, h: number) {
    if (this.canvas.width !== w || this.canvas.height !== h) this.renderer.setSize(w, h, false);
    const c = this.camera;
    c.fov = cam.fov;
    c.zoom = cam.zoom;
    c.aspect = ASPECT;
    c.position.set(cam.x, cam.y, -cam.z);
    c.rotation.set(cam.pitch, -cam.yaw, 0);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  /** Renders the world through cam at w x h pixels; returns the canvas. */
  render(cam: Cam3, w: number, h: number): HTMLCanvasElement {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    this.aim(cam, w, h);
    this.renderer.render(this.scene, this.camera);
    return this.canvas;
  }

  /**
   * Where props nearer than dist (meters along the view) cover a sprite's box: the canvas, white there and
   * clear elsewhere within the box (call after render, whose picture it replaces there). Null when no prop
   * can cover it.
   */
  cover(cam: Cam3, w: number, h: number, dist: number, box: Box): HTMLCanvasElement | null {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    this.aim(cam, w, h);
    if (!this.props.some((b) => this.mayCover(b, dist, box))) return null;
    const r = this.renderer, c = this.camera, s = this.scene;
    const x0 = Math.floor(box.left * w), y0 = Math.floor(box.top * h), x1 = Math.ceil((box.left + box.w) * w), y1 = Math.ceil((box.top + box.h) * h);
    const bg = s.background, fog = s.fog;
    s.background = null;
    s.fog = null;
    s.overrideMaterial = this.coverMat;
    this.coverMat.uniforms.uDist!.value = dist;
    c.layers.set(COVER_LAYER);
    r.setClearColor(0x000000, 0);
    r.setScissorTest(true);
    r.setScissor(x0, h - y1, x1 - x0, y1 - y0);
    r.setViewport(0, 0, w, h);
    r.render(s, c);
    r.setScissorTest(false);
    c.layers.set(0);
    s.overrideMaterial = null;
    s.background = bg;
    s.fog = fog;
    return this.canvas;
  }

  /** Whether a prop's bounds come nearer than dist and overlap the box on screen. */
  private mayCover(b: THREE.Box3, dist: number, box: Box): boolean {
    const inv = this.camera.matrixWorldInverse, v = new THREE.Vector3();
    let near = Infinity, l = Infinity, r = -Infinity, t = Infinity, bo = -Infinity;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(inv);
      const z = -v.z;
      near = Math.min(near, z);
      // A corner behind the camera: the prop may reach anywhere on screen.
      if (z < 0.05) return near < dist;
      v.applyMatrix4(this.camera.projectionMatrix);
      const sx = (v.x + 1) / 2, sy = (1 - v.y) / 2;
      l = Math.min(l, sx);
      r = Math.max(r, sx);
      t = Math.min(t, sy);
      bo = Math.max(bo, sy);
    }
    return near < dist && r > box.left && l < box.left + box.w && bo > box.top && t < box.top + box.h;
  }

  dispose() {
    this.renderer.dispose();
    this.coverMat.dispose();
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
