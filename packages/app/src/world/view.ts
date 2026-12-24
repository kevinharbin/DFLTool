// Draws a world level's 3D set from a camera onto its own WebGL canvas. The game shows that canvas under
// its sprite canvas; the editor copies it under its sprites. What its props hide is worked out from their
// cover boxes (world/cover.ts), not drawn here.
import * as THREE from 'three';
import { ASPECT, type Cam3, type PropDef, type Sprite } from '@dfl/engine';
import { sceneLinks, type Level } from '@dfl/schema';
import { buildWorld, type TexImage, type WorldPlan } from './build.ts';
import { LiveActors } from './actors.ts';

/** Most pixels the set is drawn at; a bigger picture shows it scaled up (sprites stay sharp on their own canvas). */
const MAX_PIXELS = 1920 * 1080;
/** Size of the small copy of the last picture, for the laser's content mask. */
const SMALL_W = 160, SMALL_H = 90;

export class WorldView {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera = new THREE.PerspectiveCamera(55, ASPECT, 0.3, 1200);
  /** The world definition this was built from, to tell when the level changed it. */
  readonly key: string;
  /** The set seen from above: its walls, buildings and boulders, for the editor's map. */
  readonly plan: WorldPlan;
  /** Its props, as the level gives them (cover for sprites and shots). */
  readonly props: PropDef[];
  /** What the canvas shows now (camera and size), so an unchanged picture is not drawn again. */
  private shown = '';
  private smallCv: HTMLCanvasElement | null = null;
  private smallOk = false;
  /** How many times the set has been drawn; with info, for a frame rate counter. */
  draws = 0;
  /** Draw calls and triangles of the last drawing. */
  get info() {
    return this.renderer.info.render;
  }
  /** Actors drawn live as 3D models (when their models are loaded into it). */
  readonly actors = new LiveActors();
  /**
   * The live actors are drawn over the set in a second pass, keeping its depth (props still hide them), lit
   * by their own lights: the ones their sprite sheets were rendered with, turned with the camera, so they are
   * as bright as their sprites whatever the set's lighting.
   */
  private actorScene = new THREE.Scene();
  private actorLights = new THREE.Group();
  /** Live actors were drawn last time: the set is drawn again, if only to take them away. */
  private hadActors = false;
  /** Parts that move by themselves: each set for a time and camera, returning what it shows. */
  private animate: ((time: number, cam: THREE.Vector3) => string)[];

  constructor(level: Level, images?: ReadonlyMap<string, TexImage>) {
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(1);
    this.scene = buildWorld(level, images);
    this.plan = this.scene.userData.plan as WorldPlan;
    this.animate = this.scene.userData.animate as typeof this.animate;
    this.props = level.world?.props ?? [];
    this.scene.updateMatrixWorld(true);
    this.key = WorldView.keyOf(level);
    this.camera.rotation.order = 'YXZ';
    this.actorScene.add(this.actors.group, this.actors.over, this.actorLights);
    // As packages/art/src/kit.js lights a model facing its camera (+z toward the camera).
    this.actorLights.add(new THREE.HemisphereLight(0xb8c4d6, 0x3a332c, 0.9));
    for (const [c, i, p] of [[0xfff0dc, 2.4, [-3, 5, 6]], [0x9fd8ff, 1.6, [4, 3, -5]], [0xd8e0ff, 0.5, [5, 1, 4]]] as const) {
      const l = new THREE.DirectionalLight(c, i);
      l.position.set(p[0], p[1], p[2]);
      this.actorLights.add(l, l.target);
    }
  }

  /** What the built world depends on: the world block, the stations, and the scene links (its ways). */
  static keyOf(level: Level): string {
    return JSON.stringify([level.world, level.scenes.map((s) => s.station), sceneLinks(level.scenes)]);
  }

  /** The pixel size the set is drawn at for a picture of w x h device pixels. */
  static size(w: number, h: number): [number, number] {
    const k = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, w * h)));
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  }

  /**
   * Renders the world through cam for a picture of w x h device pixels; returns the canvas. With
   * again false it is not drawn when camera and size are as last time: the canvas still shows it, when it
   * is on the page (copy it elsewhere only right after a call with again true). With a time (seconds,
   * any running clock), parts that move by themselves move: an elevator's doors close behind the camera.
   * With sprites, those whose actors have models loaded are drawn live in the set (see actors.drawn).
   */
  render(cam: Cam3, w: number, h: number, again = true, time?: number, sprites?: readonly Sprite[]): HTMLCanvasElement {
    [w, h] = WorldView.size(w, h);
    let moving = '';
    if (time !== undefined && this.animate.length) {
      const at = new THREE.Vector3(cam.x, cam.y, -cam.z);
      for (const f of this.animate) moving += f(time, at);
    }
    const k = `${cam.x},${cam.y},${cam.z},${cam.yaw},${cam.pitch},${cam.fov},${cam.zoom},${w},${h},${moving}`;
    const live = !!sprites && this.actors.models.size > 0 && sprites.some((s) => this.actors.has(s));
    if (!again && !live && !this.hadActors && k === this.shown) return this.canvas;
    this.shown = k;
    if (this.canvas.width !== w || this.canvas.height !== h) this.renderer.setSize(w, h, false);
    const c = this.camera;
    c.fov = cam.fov;
    c.zoom = cam.zoom;
    c.aspect = ASPECT;
    c.position.set(cam.x, cam.y, -cam.z);
    c.rotation.set(cam.pitch, -cam.yaw, 0);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    this.actors.place(live ? sprites! : [], c);
    this.hadActors = live;
    this.renderer.render(this.scene, c);
    if (live) {
      // Their lights turn with the camera across the floor, as the sheet's camera always faces them.
      this.actorLights.position.copy(c.position);
      this.actorLights.rotation.set(0, c.rotation.y, 0);
      this.renderer.autoClear = false;
      // In the set: its props hide them, as they hide what is behind them (and an enemy ducking behind one).
      this.actors.over.visible = false;
      this.renderer.render(this.actorScene, c);
      // Pickups over it, as sprites are: one floats where it was put, its lower half often under the floor.
      if (this.actors.over.children.length) {
        this.actors.over.visible = true;
        this.actors.group.visible = false;
        this.renderer.clearDepth();
        this.renderer.render(this.actorScene, c);
        this.actors.group.visible = true;
      }
      this.renderer.autoClear = true;
    }
    this.draws++;
    this.smallOk = false;
    return this.canvas;
  }

  /** Whether small() would need the picture drawn again (it has not been copied since it was drawn). */
  get smallStale(): boolean {
    return !this.smallOk;
  }

  /**
   * A 160 x 90 copy of the picture, for the laser's content mask. Call it in the same frame as a render
   * that drew: the copy is made then and kept while the picture stays the same.
   */
  small(): HTMLCanvasElement {
    if (!this.smallCv) {
      this.smallCv = document.createElement('canvas');
      [this.smallCv.width, this.smallCv.height] = [SMALL_W, SMALL_H];
    }
    if (!this.smallOk) {
      const x = this.smallCv.getContext('2d')!;
      x.clearRect(0, 0, SMALL_W, SMALL_H);
      x.drawImage(this.canvas, 0, 0, SMALL_W, SMALL_H);
      this.smallOk = true;
    }
    return this.smallCv;
  }

  dispose() {
    this.actors.dispose();
    this.renderer.dispose();
    this.canvas.remove();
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
