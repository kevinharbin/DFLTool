/**
 * The level editor's top-down map of a world level: the route, each scene's station with its view, the
 * via points the camera travels through, and the props, all in meters with north up. Stations, via
 * points and props are dragged to move them; the dot ahead of a station or a selected prop turns it.
 * Every way the camera can travel is drawn, forks and rejoins included (the scene links decide them).
 * Double-clicking a way adds a via point to it, and double-clicking a via point removes it. A way into a
 * station from the scene before it in the list keeps its points in the station's via; a way from any other
 * scene keeps them in the station's arrive_from, under that scene's id. Red marks a way through a prop.
 * The level's own walls (world.walls) are lines with ticks on their solid side: drag a point or a whole
 * wall, double-click a wall to add a point and a point to remove it. Red dots mark a way crossing one.
 * An actor that explodes (a barrel) shows where its blast reaches, dashed in orange.
 * The base kit's floor areas (world.floors) are filled by type: click one to select it, then drag it or its
 * corners; double-click its edge to add a corner and a corner to remove it.
 * Its light areas (world.lights), where the lights flicker or glow, are dashed outlines worked the same way:
 * click one by its outline (or inside it, off any floor area) to select it.
 */
import type { WallLine, WorldPlan } from '../world/build.ts';
import { ASPECT, levelLegs, levelPaths, PROP_COVER, smoothPath, type Cam3, type Leg } from '@dfl/engine';

export type StationJ = {
  at: [number, number];
  heading?: number;
  pitch?: number;
  eye?: number;
  via?: [number, number][];
  speed?: number;
  arrive_from?: Record<string, { via?: [number, number][]; speed?: number }>;
};
export type PropJ = { type: string; at: [number, number]; heading?: number; scale?: number; going?: 'up' | 'down'; arrive?: boolean };
export type FloorJ = { type: string; pts: [number, number][] };
export type LightJ = { effect: string; pts: [number, number][] };
export type WorldJ = { kit: string; fov?: number; props?: PropJ[]; walls?: WallLine[]; floors?: FloorJ[]; lights?: LightJ[] } & Record<string, unknown>;
/** The two kinds of area drawn on the map: floor areas by type, light areas by effect. */
export type AreaLayer = 'floors' | 'lights';
type AreaJ = { pts: [number, number][]; type?: string; effect?: string };
type LevelLike = { world?: unknown; scenes: { id: string; station?: unknown; events?: unknown[]; timer?: unknown }[] };

/** A marker for something placed in the current scene (an actor's spawn point), seen from above. */
export interface MapMark {
  x: number;
  z: number;
  color: string;
  label: string;
  selected: boolean;
  /** Where its blast reaches when it explodes (an explosive barrel): an outline of world [x, z] points. */
  zone?: [number, number][];
  /** Called when the marker is clicked. */
  pick: () => void;
  /** Moves it to a world point; false when it cannot stand there (behind the station, or out of reach). */
  move?: (x: number, z: number) => boolean;
  /** Its path over the ground, point by point (stop: it waits there). */
  path?: { x: number; z: number; stop: boolean }[];
  /** Moves path point j to a world point; false when it cannot go there. */
  movePoint?: (j: number, x: number, z: number) => boolean;
  /** Adds a path point at a world point, after point j. */
  addPoint?: (j: number, x: number, z: number) => boolean;
  /** Removes path point j. */
  removePoint?: (j: number) => boolean;
}

/** What the map needs from the editor. */
export interface MapHost {
  level(): LevelLike | null;
  sceneIndex(): number;
  setScene(i: number): void;
  /** The level as JSON before a change, and the change made: one undo step. */
  snapshot(): string;
  commit(before: string): void;
  /** Scene i's station moved since before (the level as JSON then): its things keep their place in the world. */
  stationMoved(i: number, before: string): void;
  refresh(): void;
  /** The current scene's camera at the playhead, to show where it looks now. */
  camNow(): Cam3 | null;
  marks(): MapMark[];
  /** The built set seen from above (walls, buildings, boulders); fresh false keeps the last one, for a drag. */
  plan(fresh: boolean): WorldPlan | null;
}

const PROP_COLORS: Record<string, string> = {
  wreck: '#8a96a8',
  rock: '#a08f74',
  crate: '#b98c4e',
  container: '#5d86b8',
  car: '#9a7fc0',
  barrel: '#7a8f9a',
  lamp: '#d8d2b0',
  tree: '#7f9a6a',
};
const ACCENT = '#e8b04a';
/** Blast zones on the map. */
const BLAST = '#ffb347';
/** The level's own walls on the map. */
const WALL = '#d6c7a1';
/** The base kit's floor areas on the map, by type. */
const FLOOR_COLORS: Record<string, string> = { tech: '#7d8794', carpet: '#5a6bc0', sludge: '#3fb8ad', catwalk: '#c9a940' };
/** Light areas on the map. */
const LIGHT_COLOR = '#f2d36b';

type Pt = [number, number];
type Drag =
  | { kind: 'pan'; cx: number; cz: number; px: number; py: number }
  | { kind: 'station'; i: number; from: Pt; o: Pt; before: string }
  | { kind: 'heading'; i: number; before: string }
  | { kind: 'via'; i: number; src: number; j: number; from: Pt; o: Pt; before: string }
  | { kind: 'prop'; i: number; from: Pt; o: Pt; before: string }
  | { kind: 'turn'; i: number; before: string }
  | { kind: 'wallPt'; w: number; j: number; from: Pt; o: Pt; before: string }
  | { kind: 'wall'; w: number; from: Pt; o: Pt[]; before: string }
  | { kind: 'floorPt'; layer: AreaLayer; f: number; j: number; from: Pt; o: Pt; before: string }
  | { kind: 'floor'; layer: AreaLayer; f: number; from: Pt; o: Pt[]; before: string }
  | { kind: 'mark'; m: MapMark; from: Pt; o: Pt; before: string }
  | { kind: 'markPt'; m: MapMark; j: number; from: Pt; o: Pt; before: string };

const r2 = (v: number) => Math.round(v * 100) / 100;
const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;
const norm360 = (d: number) => ((Math.round(d) % 360) + 360) % 360;

/** World point of a point in a prop's own meters (x right, z toward its back), as the engine places them. */
function propPoint(p: PropJ, lx: number, lz: number): Pt {
  const h = rad(p.heading ?? 0), c = Math.cos(h), s = Math.sin(h), k = p.scale ?? 1;
  return [p.at[0] + (lx * c - lz * s) * k, p.at[1] + (-lx * s - lz * c) * k];
}
/** A prop's footprint: the corners of each of its cover boxes, seen from above. */
export function propFootprint(p: PropJ): Pt[][] {
  return (PROP_COVER[p.type] ?? [[0, 0, 0, 1, 1, 1]]).map(([cx, , cz, w, , l]) => [
    propPoint(p, cx - w / 2, cz - l / 2),
    propPoint(p, cx + w / 2, cz - l / 2),
    propPoint(p, cx + w / 2, cz + l / 2),
    propPoint(p, cx - w / 2, cz + l / 2),
  ]);
}
/** How far a prop reaches from its spot, in meters. */
function propReach(p: PropJ): number {
  let m = 0.5;
  for (const poly of propFootprint(p)) for (const q of poly) m = Math.max(m, Math.hypot(q[0] - p.at[0], q[1] - p.at[1]));
  return m;
}
function inPoly(poly: Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!, [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** Distance from a point to a segment, and how far along it the nearest point is (0 to 1). */
function segDist(p: Pt, a: Pt, b: Pt): { d: number; f: number } {
  const vx = b[0] - a[0], vz = b[1] - a[1], L = vx * vx + vz * vz || 1;
  const f = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / L));
  return { d: Math.hypot(p[0] - a[0] - f * vx, p[1] - a[1] - f * vz), f };
}

/** Where segments a-b and c-d cross, or null. */
function cross(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + rx * t, a[1] + rz * t] : null;
}

export class MapView {
  /** Prop type being placed by clicking, or null. */
  placing: string | null = null;
  /** Placing via points: each click adds the next point of the way from scene src into scene to, until stopped. */
  placingVia: { src: number; to: number } | null = null;
  /** Index of the selected prop in the world's props, or null. */
  selectedProp: number | null = null;
  /** Index of the selected wall in the world's walls, or null. */
  selectedWall: number | null = null;
  /** Drawing a wall: each click adds its next point, until stopped. The wall's index, or null. */
  drawingWall: number | null = null;
  /** Which areas selectedFloor and drawingFloor are in: the world's floors or its lights. */
  areaLayer: AreaLayer = 'floors';
  /** Index of the selected area in the world's floors or lights (areaLayer), or null. */
  selectedFloor: number | null = null;
  /** Drawing an area: each click adds its next corner, until stopped. Its index in areaLayer, or null. */
  drawingFloor: number | null = null;
  /** The type a new floor area gets. */
  floorType = 'tech';
  /** The effect a new light area gets. */
  lightEffect = 'flicker';
  private cx = 0;
  private cz = 0;
  /** Pixels per meter. */
  private k = 6;
  private fitted = '';
  private drag: Drag | null = null;
  private readonly x: CanvasRenderingContext2D;

  constructor(
    private readonly c: HTMLCanvasElement,
    private readonly host: MapHost,
  ) {
    this.x = c.getContext('2d')!;
    c.addEventListener('pointerdown', (e) => (this.touchDown(e) ? undefined : this.down(e)));
    c.addEventListener('pointermove', (e) => (this.touchMove(e) ? undefined : this.move(e)));
    const lift = (e: PointerEvent) => {
      const pinching = this.touches.size > 1;
      this.touches.delete(e.pointerId);
      if (pinching) this.pinch = null;
      else this.up();
    };
    c.addEventListener('pointerup', lift);
    c.addEventListener('pointercancel', lift);
    c.addEventListener('dblclick', (e) => this.dbl(e));
    c.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
  }

  private world(): WorldJ | null {
    return (this.host.level()?.world as WorldJ | undefined) ?? null;
  }
  private stations(): (StationJ | undefined)[] {
    return (this.host.level()?.scenes ?? []).map((s) => s.station as StationJ | undefined);
  }
  private scenesForWays() {
    return (this.host.level()?.scenes ?? []).map((s) => ({ events: [], ...s })) as unknown as Parameters<typeof levelLegs>[0];
  }
  /** Every way between stations, from the scene links. */
  private legs(): Leg[] {
    return levelLegs(this.scenesForWays());
  }
  /**
   * The via points of the way from scene src to scene i, as stored: the station's arrive_from entry for src
   * when it has one, else its via when src is the scene before it. With make, the list is made if missing.
   */
  viaOf(src: number, i: number, make = false): Pt[] | undefined {
    const lv = this.host.level(), st = this.stations()[i], id = lv?.scenes[src]?.id;
    if (!st || id === undefined) return undefined;
    const own = st.arrive_from?.[id];
    if (own) return make ? (own.via ??= []) : own.via;
    if (src === i - 1) return make ? (st.via ??= []) : st.via;
    if (!make) return undefined;
    return ((st.arrive_from ??= {})[id] = { via: [] }).via!;
  }
  /** Drop empty via lists left by a removal. */
  tidy(src: number, i: number) {
    const lv = this.host.level(), st = this.stations()[i], id = lv?.scenes[src]?.id;
    if (!st || id === undefined) return;
    const own = st.arrive_from?.[id];
    if (own && !own.via?.length) {
      delete own.via;
      if (own.speed === undefined) delete st.arrive_from![id];
      if (!Object.keys(st.arrive_from!).length) delete st.arrive_from;
    }
    if (st.via && !st.via.length) delete st.via;
  }

  // ---------- Walls ----------

  /**
   * Starts the level's own walls from the ones the set builds now, so they can be edited: copied into the
   * world's walls. False when it has its own already or there is no set.
   */
  ownWalls(): boolean {
    const w = this.world(), plan = this.host.plan(true);
    if (!w || w.walls || !plan) return false;
    const before = this.host.snapshot();
    w.walls = plan.lines.map((l) => ({ pts: l.pts.map((p) => [...p] as Pt), ...(l.closed ? { closed: true } : {}) }));
    this.host.commit(before);
    return true;
  }
  /** Back to the walls the kit builds along the ways. */
  autoWalls() {
    const w = this.world();
    if (!w?.walls) return;
    const before = this.host.snapshot();
    delete w.walls;
    this.selectedWall = this.drawingWall = null;
    this.host.commit(before);
  }
  /** Starts drawing a new wall: clicks add its points. */
  drawWall() {
    const w = this.world();
    if (!w) return;
    // Drawn among the walls the set has now, so starting one keeps them.
    if (!w.walls) this.ownWalls();
    this.drawingWall = w.walls?.length ?? 0;
    this.selectedWall = null;
    this.selectedProp = null;
    this.placing = null;
    this.placingVia = null;
    this.host.refresh();
  }
  /** Stops drawing a wall; one with fewer than two points is dropped. */
  stopWall() {
    const w = this.world(), i = this.drawingWall;
    this.drawingWall = null;
    const wall = i !== null ? w?.walls?.[i] : undefined;
    if (wall && wall.pts.length < 2) {
      const before = this.host.snapshot();
      w!.walls!.splice(i!, 1);
      this.host.commit(before);
    } else if (wall) this.selectedWall = i;
    this.host.refresh();
  }
  /** Changes the selected wall: which side is solid (the points reversed), or whether it closes into a loop. */
  editWall(how: 'flip' | 'loop') {
    const wall = this.selectedWall !== null ? this.world()?.walls?.[this.selectedWall] : undefined;
    if (!wall) return;
    const before = this.host.snapshot();
    if (how === 'flip') wall.pts.reverse();
    else if (wall.closed) delete wall.closed;
    else if (wall.pts.length > 2) wall.closed = true;
    this.host.commit(before);
  }
  /** The selected wall's points, closed back to the first when it is a loop. */
  private wallPts(l: WallLine): Pt[] {
    return l.closed && l.pts.length > 2 ? [...l.pts, l.pts[0]!] : l.pts;
  }
  /** The nearest wall segment to a point: the wall, the segment's first point, and the distance. */
  private nearestWall(p: Pt): { w: number; j: number; d: number } | null {
    let best: { w: number; j: number; d: number } | null = null;
    (this.world()?.walls ?? []).forEach((l, w) => {
      const pts = this.wallPts(l);
      for (let j = 0; j + 1 < pts.length; j++) {
        const d = segDist(p, pts[j]!, pts[j + 1]!).d;
        if (!best || d < best.d) best = { w, j, d };
      }
    });
    return best;
  }

  // ---------- Floors ----------

  /** The areas of a layer (the current one when not given). */
  private areas(layer: AreaLayer = this.areaLayer): AreaJ[] | undefined {
    return this.world()?.[layer];
  }
  /** Drops a layer's list when it is empty, as the level file leaves it out. */
  private tidyAreas(layer: AreaLayer) {
    const w = this.world();
    if (w && !w[layer]?.length) delete w[layer];
  }
  /** The selected light area, or undefined. */
  selectedLight(): LightJ | undefined {
    return this.areaLayer === 'lights' && this.selectedFloor !== null ? this.world()?.lights?.[this.selectedFloor] : undefined;
  }
  /** The selected floor area, or undefined. */
  selectedFloorArea(): FloorJ | undefined {
    return this.areaLayer === 'floors' && this.selectedFloor !== null ? this.world()?.floors?.[this.selectedFloor] : undefined;
  }

  /** Starts drawing a new floor area of floorType, or a light area of lightEffect: clicks add its corners. */
  drawFloor(layer: AreaLayer = 'floors') {
    if (!this.world()) return;
    this.areaLayer = layer;
    this.drawingFloor = this.areas()?.length ?? 0;
    this.selectedFloor = this.selectedWall = this.selectedProp = null;
    this.drawingWall = null;
    this.placing = null;
    this.placingVia = null;
    this.host.refresh();
  }
  /** Stops drawing a floor area; one with fewer than three corners is dropped. */
  stopFloor() {
    const i = this.drawingFloor, list = this.areas();
    this.drawingFloor = null;
    const f = i !== null ? list?.[i] : undefined;
    if (f && f.pts.length < 3) {
      const before = this.host.snapshot();
      list!.splice(i!, 1);
      this.tidyAreas(this.areaLayer);
      this.host.commit(before);
    } else if (f) this.selectedFloor = i;
    this.host.refresh();
  }
  /** Sets the type for new floor areas, and of the selected one. */
  setFloorType(t: string) {
    this.floorType = t;
    if (this.areaLayer !== 'floors') {
      this.areaLayer = 'floors';
      this.selectedFloor = null;
    }
    const f = this.selectedFloorArea();
    if (!f || f.type === t) return this.host.refresh();
    const before = this.host.snapshot();
    f.type = t;
    this.host.commit(before);
  }
  /** Sets the effect for new light areas, and of the selected one. */
  setLightEffect(e: string) {
    this.lightEffect = e;
    if (this.areaLayer !== 'lights') {
      this.areaLayer = 'lights';
      this.selectedFloor = null;
    }
    const l = this.selectedLight();
    if (!l || l.effect === e) return this.host.refresh();
    const before = this.host.snapshot();
    l.effect = e;
    this.host.commit(before);
  }
  /** The nearest area edge to a point in a layer: the area, the edge's first corner, and the distance. */
  private nearestFloorEdge(p: Pt, only?: number, layer: AreaLayer = this.areaLayer): { f: number; j: number; d: number } | null {
    let best: { f: number; j: number; d: number } | null = null;
    (this.areas(layer) ?? []).forEach((fl, f) => {
      if (only !== undefined && f !== only) return;
      for (let j = 0; j < fl.pts.length; j++) {
        const d = segDist(p, fl.pts[j]!, fl.pts[(j + 1) % fl.pts.length]!).d;
        if (!best || d < best.d) best = { f, j, d };
      }
    });
    return best;
  }

  // ---------- Coordinates ----------

  private W() {
    return this.c.clientWidth;
  }
  private H() {
    return this.c.clientHeight;
  }
  private sx(x: number) {
    return this.W() / 2 + (x - this.cx) * this.k;
  }
  private sy(z: number) {
    return this.H() / 2 - (z - this.cz) * this.k;
  }
  private toWorld(e: MouseEvent): Pt {
    const r = this.c.getBoundingClientRect();
    return [this.cx + (e.clientX - r.left - this.W() / 2) / this.k, this.cz - (e.clientY - r.top - this.H() / 2) / this.k];
  }
  /** Meters per pixel times a pixel radius: how near a click must be. */
  private near(px: number) {
    return px / this.k;
  }

  /** Frame everything in the level: stations, via points and props. */
  fit() {
    const pts: Pt[] = [];
    for (const st of this.stations()) if (st) pts.push(st.at);
    for (const l of this.legs()) pts.push(...l.pts);
    for (const p of this.world()?.props ?? []) pts.push(p.at);
    if (!pts.length) pts.push([0, 0]);
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs) - 15, Math.max(...xs) + 15, Math.min(...zs) - 15, Math.max(...zs) + 25];
    this.cx = (x0 + x1) / 2;
    this.cz = (z0 + z1) / 2;
    this.k = Math.max(0.5, Math.min(40, Math.min(this.W() / (x1 - x0), (this.H() - 40) / (z1 - z0))));
  }

  // ---------- Drawing ----------

  draw() {
    const c = this.c, x = this.x, dpr = devicePixelRatio || 1, W = this.W(), H = this.H();
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = '#0d1116';
    x.fillRect(0, 0, W, H);
    const lv = this.host.level(), w = this.world();
    if (!lv || !w) {
      x.fillStyle = '#9aa4b1';
      x.font = '14px system-ui';
      x.textAlign = 'center';
      x.fillText('The map is for world levels: pick a set under World in the level settings.', W / 2, H / 2);
      return;
    }
    // Fit once per level opened.
    const key = `${lv.scenes[0]?.id}:${lv.scenes.length}:${this.c.clientWidth > 0}`;
    if (this.fitted !== key && W > 0) {
      this.fitted = key;
      this.fit();
    }
    this.grid();
    const sts = this.stations();
    const cur = this.host.sceneIndex();
    // The set's walls, buildings and boulders, as the 3D set is built: the camera's ways must stay clear of them.
    const plan = this.host.plan(!this.drag || this.drag.kind === 'pan');
    if (plan) this.drawPlan(plan, w.kit);
    // The base kit's floor areas, in order, under everything else.
    (w.floors ?? []).forEach((f, i) => {
      const sel = this.areaLayer === 'floors' && (i === this.selectedFloor || i === this.drawingFloor), col = FLOOR_COLORS[f.type] ?? '#888';
      x.beginPath();
      f.pts.forEach((q, n) => (n ? x.lineTo(this.sx(q[0]), this.sy(q[1])) : x.moveTo(this.sx(q[0]), this.sy(q[1]))));
      x.closePath();
      x.fillStyle = col;
      x.globalAlpha = 0.28;
      x.fill();
      x.globalAlpha = 1;
      x.strokeStyle = sel ? ACCENT : col;
      x.lineWidth = sel ? 2.5 : 1.2;
      x.setLineDash(f.type === 'catwalk' ? [5, 3] : []);
      x.stroke();
      x.setLineDash([]);
      if (this.k > 3 && f.pts.length) {
        const cx = f.pts.reduce((a, q) => a + q[0], 0) / f.pts.length, cz = f.pts.reduce((a, q) => a + q[1], 0) / f.pts.length;
        this.text(f.type, this.sx(cx), this.sy(cz) + 4, sel ? ACCENT : col, 10);
      }
      if (sel) for (const q of f.pts) this.handle(q, ACCENT);
    });
    // Light areas, over the floors: dashed outlines named by effect.
    (w.lights ?? []).forEach((l, i) => {
      const sel = this.areaLayer === 'lights' && (i === this.selectedFloor || i === this.drawingFloor);
      x.beginPath();
      l.pts.forEach((q, n) => (n ? x.lineTo(this.sx(q[0]), this.sy(q[1])) : x.moveTo(this.sx(q[0]), this.sy(q[1]))));
      x.closePath();
      x.fillStyle = LIGHT_COLOR;
      x.globalAlpha = 0.08;
      x.fill();
      x.globalAlpha = 1;
      x.strokeStyle = sel ? ACCENT : LIGHT_COLOR;
      x.lineWidth = sel ? 2.5 : 1.5;
      x.setLineDash(l.effect === 'flicker' ? [2, 4] : [9, 5]);
      x.stroke();
      x.setLineDash([]);
      if (l.pts.length) {
        const cx = l.pts.reduce((a, q) => a + q[0], 0) / l.pts.length, cz = l.pts.reduce((a, q) => a + q[1], 0) / l.pts.length;
        this.text(`✦ ${l.effect}`, this.sx(cx), this.sy(cz) - 8, sel ? ACCENT : LIGHT_COLOR, 10);
      }
      if (sel) for (const q of l.pts) this.handle(q, ACCENT);
    });
    // The roads the camera takes, smoothed as the game smooths them: one per way, forks and rejoins included.
    const ways = levelPaths(this.scenesForWays());
    const legs = this.legs();
    x.lineCap = x.lineJoin = 'round';
    x.strokeStyle = '#2a323d';
    x.lineWidth = Math.max(6, 6 * this.k);
    for (const wy of ways) this.polyline(wy.pts);
    x.strokeStyle = '#59636f';
    x.lineWidth = 1.5;
    x.setLineDash([6, 6]);
    for (const wy of ways) this.polyline(wy.pts);
    x.setLineDash([]);
    // The ways into the current scene's station, through their via points; the ways out of it, dashed.
    for (const l of legs) {
      if (l.to !== cur && l.from !== cur) continue;
      x.strokeStyle = ACCENT;
      x.lineWidth = 1.5;
      x.globalAlpha = l.to === cur ? 0.6 : 0.35;
      if (l.to !== cur) x.setLineDash([4, 5]);
      this.polyline(l.pts);
      x.setLineDash([]);
      x.globalAlpha = 1;
    }
    // Props.
    (w.props ?? []).forEach((p, i) => {
      const sel = i === this.selectedProp;
      for (const poly of propFootprint(p)) {
        x.beginPath();
        poly.forEach((q, n) => (n ? x.lineTo(this.sx(q[0]), this.sy(q[1])) : x.moveTo(this.sx(q[0]), this.sy(q[1]))));
        x.closePath();
        x.fillStyle = PROP_COLORS[p.type] ?? '#888';
        x.globalAlpha = 0.85;
        x.fill();
        x.globalAlpha = 1;
        x.strokeStyle = sel ? ACCENT : '#0d1116';
        x.lineWidth = sel ? 2 : 1;
        x.stroke();
      }
      if (this.k > 3) this.text(p.type, this.sx(p.at[0]), this.sy(p.at[1]) + 4, sel ? ACCENT : '#e9edf2', 11);
      if (sel) this.handle(this.turnHandle(p), ACCENT);
    });
    // Where a way runs through a prop, in red: the camera would travel through it.
    const polys = (w.props ?? []).flatMap((p) => propFootprint(p));
    x.strokeStyle = '#ff5a4a';
    x.lineWidth = 4;
    for (const l of legs) {
      let run: Pt[] = [];
      const flush = () => {
        if (run.length > 1) this.polyline(run);
        run = [];
      };
      for (const q of smoothPath(l.pts)) {
        if (polys.some((poly) => inPoly(poly, q[0], q[1]))) run.push(q);
        else flush();
      }
      flush();
    }
    // The level's own walls: a line along each foot, ticks on its solid side, its points as handles.
    (w.walls ?? []).forEach((l, i) => {
      const sel = i === this.selectedWall || i === this.drawingWall, pts = this.wallPts(l);
      x.strokeStyle = sel ? ACCENT : WALL;
      x.lineWidth = sel ? 3 : 2;
      this.polyline(pts);
      x.lineWidth = 1.5;
      x.beginPath();
      for (let j = 1; j < pts.length; j++) {
        const a = pts[j - 1]!, b = pts[j]!, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 1e-6) continue;
        const n: Pt = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L], step = Math.max(2, 14 / this.k), t = Math.min(1.5, 7 / this.k);
        for (let s = step / 2; s < L; s += step) {
          const q: Pt = [a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L];
          x.moveTo(this.sx(q[0]), this.sy(q[1]));
          x.lineTo(this.sx(q[0] + n[0] * t), this.sy(q[1] + n[1] * t));
        }
      }
      x.stroke();
      for (const q of l.pts) {
        x.fillStyle = sel ? ACCENT : WALL;
        x.fillRect(this.sx(q[0]) - 3.5, this.sy(q[1]) - 3.5, 7, 7);
        x.strokeStyle = '#0d1116';
        x.lineWidth = 1;
        x.strokeRect(this.sx(q[0]) - 3.5, this.sy(q[1]) - 3.5, 7, 7);
      }
    });
    // Where a way crosses one of them, in red: the camera would travel through the wall.
    x.fillStyle = '#ff5a4a';
    for (const l of legs) {
      const sp = smoothPath(l.pts);
      for (const wl of w.walls ?? []) {
        const wp = this.wallPts(wl);
        for (let a = 1; a < sp.length; a++)
          for (let b = 1; b < wp.length; b++) {
            const q = cross(sp[a - 1]!, sp[a]!, wp[b - 1]!, wp[b]!);
            if (!q) continue;
            x.beginPath();
            x.arc(this.sx(q[0]), this.sy(q[1]), 6, 0, Math.PI * 2);
            x.fill();
          }
      }
    }
    // The blast zones of the current scene's explosives: what each would hurt as it goes off.
    const marks = this.host.marks();
    for (const m of marks) {
      if (!m.zone) continue;
      x.beginPath();
      m.zone.forEach((q, n) => (n ? x.lineTo(this.sx(q[0]), this.sy(q[1])) : x.moveTo(this.sx(q[0]), this.sy(q[1]))));
      x.closePath();
      x.fillStyle = BLAST;
      x.globalAlpha = m.selected ? 0.3 : 0.16;
      x.fill();
      x.globalAlpha = 1;
      x.strokeStyle = BLAST;
      x.lineWidth = m.selected ? 2 : 1;
      x.setLineDash([5, 4]);
      x.stroke();
      x.setLineDash([]);
    }
    // Actors' paths: dashed from point to point, a square where it stops; the selected actor's bright.
    for (const m of marks) {
      const path = m.path;
      if (!path || path.length < 2) continue;
      x.globalAlpha = m.selected ? 1 : 0.55;
      x.strokeStyle = m.color;
      x.lineWidth = m.selected ? 2 : 1.25;
      x.setLineDash([6, 4]);
      x.beginPath();
      x.moveTo(this.sx(m.x), this.sy(m.z));
      path.forEach((q) => x.lineTo(this.sx(q.x), this.sy(q.z)));
      x.stroke();
      x.setLineDash([]);
      path.forEach((q, j) => {
        const X = this.sx(q.x), Y = this.sy(q.z), r = m.selected ? 4 : 3;
        x.fillStyle = j === path.length - 1 || q.stop ? m.color : '#0d1116';
        x.strokeStyle = m.color;
        x.lineWidth = 1.5;
        x.beginPath();
        if (q.stop) x.rect(X - r, Y - r, r * 2, r * 2);
        else x.arc(X, Y, r, 0, Math.PI * 2);
        x.fill();
        x.stroke();
      });
      x.globalAlpha = 1;
    }
    // Actors placed in the current scene.
    for (const m of marks) {
      x.beginPath();
      x.arc(this.sx(m.x), this.sy(m.z), m.selected ? 6 : 4.5, 0, Math.PI * 2);
      x.fillStyle = m.color;
      x.fill();
      x.strokeStyle = m.selected ? '#ffffff' : '#0d1116';
      x.lineWidth = m.selected ? 2 : 1;
      x.stroke();
      if (m.label) this.text(m.label, this.sx(m.x) + 8, this.sy(m.z) - 6, m.color, 10, 'left');
    }
    // Where the current scene's camera looks at the playhead (its camera keys pan and zoom it).
    const cam = this.host.camNow();
    if (cam) this.cone([cam.x, cam.z], cam.yaw, cam.fov / cam.zoom, '#7fe0ff', 0.10, 1);
    // Stations: the view from each, its via points, and its number.
    for (const l of legs) {
      const on = l.to === cur;
      for (const v of this.viaOf(l.from, l.to) ?? []) {
        const X = this.sx(v[0]), Y = this.sy(v[1]);
        x.beginPath();
        x.moveTo(X, Y - 5);
        x.lineTo(X + 5, Y);
        x.lineTo(X, Y + 5);
        x.lineTo(X - 5, Y);
        x.closePath();
        x.fillStyle = on ? ACCENT : '#59636f';
        x.fill();
        x.strokeStyle = '#0d1116';
        x.stroke();
      }
    }
    sts.forEach((s, i) => {
      if (!s) return;
      const on = i === cur;
      const fov = w.fov ?? 55;
      this.cone(s.at, rad(s.heading ?? 0), fov, on ? ACCENT : '#9aa4b1', on ? 0.16 : 0.06, on ? 1.5 : 1);
      const X = this.sx(s.at[0]), Y = this.sy(s.at[1]);
      x.beginPath();
      x.arc(X, Y, 10, 0, Math.PI * 2);
      x.fillStyle = on ? ACCENT : '#232a33';
      x.fill();
      x.strokeStyle = on ? '#1a1407' : '#9aa4b1';
      x.lineWidth = 1.5;
      x.stroke();
      this.text(String(i + 1), X, Y + 4, on ? '#1a1407' : '#e9edf2', 11);
      if (on) this.handle(this.headingHandle(s), ACCENT);
    });
    // North, and the scale.
    this.text('N ↑', W - 24, 22, '#9aa4b1', 12);
    const m = this.niceStep(90 / this.k);
    x.strokeStyle = '#9aa4b1';
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(14, H - 14);
    x.lineTo(14 + m * this.k, H - 14);
    x.stroke();
    this.text(`${m} m`, 14 + (m * this.k) / 2, H - 20, '#9aa4b1', 11);
    if (this.placing) this.banner(`Click to place a ${this.placing}. Esc stops.`);
    if (this.drawingFloor !== null) this.banner(`Click to add the corners of the ${this.areaLayer === 'lights' ? `${this.lightEffect} light` : this.floorType} area, in order. Esc or Enter stops.`);
    if (this.drawingWall !== null) this.banner('Click to add the points of the wall, in order: the solid side is on the right. Esc or Enter stops.');
    const pv = this.placingVia;
    if (pv) {
      const ids = lv.scenes;
      this.banner(`Click to add via points to the way from ${pv.src + 1}. ${ids[pv.src]?.id} into ${pv.to + 1}. ${ids[pv.to]?.id}, in order. Esc stops.`);
      // The way being placed, as it stands now.
      const from = sts[pv.src], to = sts[pv.to];
      if (from && to) {
        x.strokeStyle = ACCENT;
        x.lineWidth = 3;
        x.setLineDash([8, 5]);
        this.polyline([from.at, ...(this.viaOf(pv.src, pv.to) ?? []), to.at]);
        x.setLineDash([]);
      }
    }
  }

  private drawPlan(plan: WorldPlan, kit: string) {
    const x = this.x;
    const poly = (pts: Pt[]) => {
      x.beginPath();
      pts.forEach((q, n) => (n ? x.lineTo(this.sx(q[0]), this.sy(q[1])) : x.moveTo(this.sx(q[0]), this.sy(q[1]))));
    };
    const rockFill = kit === 'canyon' ? '#3b342b' : '#3a4049';
    x.fillStyle = rockFill;
    x.strokeStyle = rockFill;
    x.lineWidth = 1;
    for (const p of plan.walls) {
      poly(p);
      x.closePath();
      x.fill();
      // Stroked too, so neighboring pieces meet without hairline gaps.
      x.stroke();
    }
    x.strokeStyle = kit === 'canyon' ? '#a08f74' : '#8a96a8';
    x.lineWidth = 2;
    for (const e of plan.edges) {
      poly(e);
      x.stroke();
    }
    x.fillStyle = '#303843';
    x.strokeStyle = '#5b6673';
    x.lineWidth = 1;
    for (const b of plan.blocks) {
      poly(b);
      x.closePath();
      x.fill();
      x.stroke();
    }
    x.fillStyle = '#5a5044';
    for (const r of plan.rocks) {
      x.beginPath();
      x.arc(this.sx(r.at[0]), this.sy(r.at[1]), Math.max(1.5, r.r * this.k), 0, Math.PI * 2);
      x.fill();
    }
  }

  /** An instruction along the bottom of the map, clear of the toolbar. */
  private banner(t: string) {
    const x = this.x, W = this.W(), H = this.H();
    x.font = '600 13px system-ui';
    const w = x.measureText(t).width + 24;
    x.fillStyle = 'rgba(13,17,22,0.85)';
    x.fillRect(W / 2 - w / 2, H - 44, w, 26);
    this.text(t, W / 2, H - 26, ACCENT, 13);
  }

  private niceStep(m: number) {
    for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 500]) if (s >= m) return s;
    return 1000;
  }

  private grid() {
    const x = this.x, W = this.W(), H = this.H();
    const step = this.niceStep(24 / this.k), major = step * 5;
    const x0 = this.cx - W / 2 / this.k, x1 = this.cx + W / 2 / this.k, z0 = this.cz - H / 2 / this.k, z1 = this.cz + H / 2 / this.k;
    x.lineWidth = 1;
    for (let gx = Math.floor(x0 / step) * step; gx <= x1; gx += step) {
      x.strokeStyle = Math.abs(gx % major) < 1e-6 ? '#212833' : '#161c23';
      x.beginPath();
      x.moveTo(Math.round(this.sx(gx)) + 0.5, 0);
      x.lineTo(Math.round(this.sx(gx)) + 0.5, H);
      x.stroke();
    }
    for (let gz = Math.floor(z0 / step) * step; gz <= z1; gz += step) {
      x.strokeStyle = Math.abs(gz % major) < 1e-6 ? '#212833' : '#161c23';
      x.beginPath();
      x.moveTo(0, Math.round(this.sy(gz)) + 0.5);
      x.lineTo(W, Math.round(this.sy(gz)) + 0.5);
      x.stroke();
    }
    // The origin.
    x.strokeStyle = '#2f3946';
    x.beginPath();
    x.moveTo(this.sx(0), 0);
    x.lineTo(this.sx(0), H);
    x.moveTo(0, this.sy(0));
    x.lineTo(W, this.sy(0));
    x.stroke();
  }

  private polyline(pts: Pt[]) {
    const x = this.x;
    x.beginPath();
    pts.forEach((p, i) => (i ? x.lineTo(this.sx(p[0]), this.sy(p[1])) : x.moveTo(this.sx(p[0]), this.sy(p[1]))));
    x.stroke();
  }

  private text(s: string, X: number, Y: number, color: string, size: number, align: CanvasTextAlign = 'center') {
    const x = this.x;
    x.font = `600 ${size}px system-ui, sans-serif`;
    x.textAlign = align;
    x.lineWidth = 3;
    x.strokeStyle = '#0d1116';
    x.strokeText(s, X, Y);
    x.fillStyle = color;
    x.fillText(s, X, Y);
  }

  private handle(p: Pt, color: string) {
    const x = this.x;
    x.beginPath();
    x.arc(this.sx(p[0]), this.sy(p[1]), 6, 0, Math.PI * 2);
    x.fillStyle = '#0d1116';
    x.fill();
    x.strokeStyle = color;
    x.lineWidth = 2;
    x.stroke();
  }

  /** A view from a point: yaw radians clockwise from north, fov the vertical field of view in degrees. */
  private cone(at: Pt, yaw: number, fov: number, color: string, alpha: number, width: number) {
    const x = this.x;
    const half = Math.atan(Math.tan(rad(fov) / 2) * ASPECT);
    const L = Math.max(30, 140 / this.k);
    const a = (d: number): Pt => [at[0] + Math.sin(yaw + d) * L, at[1] + Math.cos(yaw + d) * L];
    const [l, r] = [a(-half), a(half)];
    x.beginPath();
    x.moveTo(this.sx(at[0]), this.sy(at[1]));
    x.lineTo(this.sx(l[0]), this.sy(l[1]));
    x.lineTo(this.sx(r[0]), this.sy(r[1]));
    x.closePath();
    x.fillStyle = color;
    x.globalAlpha = alpha;
    x.fill();
    x.globalAlpha = Math.min(1, alpha * 4);
    x.strokeStyle = color;
    x.lineWidth = width;
    x.stroke();
    x.globalAlpha = 1;
  }

  private headingHandle(s: StationJ): Pt {
    const h = rad(s.heading ?? 0), L = 45 / this.k;
    return [s.at[0] + Math.sin(h) * L, s.at[1] + Math.cos(h) * L];
  }
  private turnHandle(p: PropJ): Pt {
    const h = rad(p.heading ?? 0), L = propReach(p) + 20 / this.k;
    return [p.at[0] + Math.sin(h) * L, p.at[1] + Math.cos(h) * L];
  }

  // ---------- Picking and dragging ----------

  /** The thing under a world point, nearest first in what the eye goes to: handles, stations, via points, actors, props. */
  private hit(p: Pt): Exclude<Drag, { kind: 'pan' }> | null {
    const sts = this.stations(), cur = this.host.sceneIndex(), w = this.world()!;
    const d = (q: Pt) => Math.hypot(q[0] - p[0], q[1] - p[1]);
    const before = '';
    const sp = this.selectedProp !== null ? w.props?.[this.selectedProp] : undefined;
    if (sp && d(this.turnHandle(sp)) < this.near(9)) return { kind: 'turn', i: this.selectedProp!, before };
    const cs = sts[cur];
    if (cs && d(this.headingHandle(cs)) < this.near(9)) return { kind: 'heading', i: cur, before };
    for (let i = sts.length - 1; i >= 0; i--) {
      const s = sts[i];
      if (s && d(s.at) < this.near(11)) return { kind: 'station', i, from: p, o: [...s.at], before };
    }
    for (const l of this.legs()) {
      const vs = this.viaOf(l.from, l.to) ?? [];
      for (let j = 0; j < vs.length; j++) if (d(vs[j]!) < this.near(7)) return { kind: 'via', i: l.to, src: l.from, j, from: p, o: [...vs[j]!], before };
    }
    // The nearest marker: actors often stand close together.
    let mk: MapMark | null = null;
    for (const m of this.host.marks()) if (d([m.x, m.z]) < this.near(7) && (!mk || d([m.x, m.z]) < d([mk.x, mk.z]))) mk = m;
    if (mk) return { kind: 'mark', m: mk, from: p, o: [mk.x, mk.z], before };
    // A point of an actor's path: the selected actor's first.
    const pp = this.pathPointAt(p);
    if (pp) return { kind: 'markPt', m: pp.m, j: pp.j, from: p, o: [pp.m.path![pp.j]!.x, pp.m.path![pp.j]!.z], before };
    const layer = this.areaLayer, sf = this.selectedFloor !== null ? this.areas()?.[this.selectedFloor] : undefined;
    if (sf) for (let j = 0; j < sf.pts.length; j++) if (d(sf.pts[j]!) < this.near(7)) return { kind: 'floorPt', layer, f: this.selectedFloor!, j, from: p, o: [...sf.pts[j]!], before };
    const walls = w.walls ?? [];
    for (let i = walls.length - 1; i >= 0; i--) {
      const pts = walls[i]!.pts;
      for (let j = 0; j < pts.length; j++) if (d(pts[j]!) < this.near(7)) return { kind: 'wallPt', w: i, j, from: p, o: [...pts[j]!], before };
    }
    const props = w.props ?? [];
    for (let i = props.length - 1; i >= 0; i--) {
      const pr = props[i]!;
      if (propFootprint(pr).some((poly) => inPoly(poly, p[0], p[1])) || d(pr.at) < this.near(8)) return { kind: 'prop', i, from: p, o: [...pr.at], before };
    }
    // Working with lights (one picked or drawn, or an effect chosen): light areas come before walls and floors,
    // as they often trace a room's walls over its floor areas.
    const lit = this.areaLayer === 'lights' ? this.lightAt(p, before) : null;
    if (lit) return lit;
    const nw = this.nearestWall(p);
    if (nw && nw.d < this.near(5)) return { kind: 'wall', w: nw.w, from: p, o: walls[nw.w]!.pts.map((q) => [...q] as Pt), before };
    // A light area by its outline; then inside a floor area, the last drawn on top; then inside a light area.
    const edge = this.nearestFloorEdge(p, undefined, 'lights');
    if (edge && edge.d < this.near(5)) return this.areaDrag('lights', edge.f, p, before);
    const fls = w.floors ?? [];
    for (let i = fls.length - 1; i >= 0; i--) if (inPoly(fls[i]!.pts, p[0], p[1])) return this.areaDrag('floors', i, p, before);
    return this.lightAt(p, before);
  }

  private areaDrag(layer: AreaLayer, f: number, p: Pt, before: string) {
    return { kind: 'floor' as const, layer, f, from: p, o: this.world()![layer]![f]!.pts.map((q) => [...q] as Pt), before };
  }
  /** The light area under a point: by its outline, or inside it, the last drawn on top. */
  private lightAt(p: Pt, before: string) {
    const edge = this.nearestFloorEdge(p, undefined, 'lights');
    if (edge && edge.d < this.near(5)) return this.areaDrag('lights', edge.f, p, before);
    const lts = this.world()?.lights ?? [];
    for (let i = lts.length - 1; i >= 0; i--) if (inPoly(lts[i]!.pts, p[0], p[1])) return this.areaDrag('lights', i, p, before);
    return null;
  }

  /** The path point under a world point, the selected actor's first. */
  private pathPointAt(p: Pt): { m: MapMark; j: number } | null {
    const marks = [...this.host.marks()].sort((a, b) => Number(b.selected) - Number(a.selected));
    for (const m of marks) {
      if (!m.path || !m.movePoint) continue;
      for (let j = m.path.length - 1; j >= 0; j--) if (Math.hypot(m.path[j]!.x - p[0], m.path[j]!.z - p[1]) < this.near(6)) return { m, j };
    }
    return null;
  }

  private snap(v: number, fine: boolean) {
    return fine ? r2(Math.round(v * 10) / 10) : Math.round(v * 2) / 2;
  }

  private down(e: PointerEvent) {
    const w = this.world();
    if (!w) return;
    const p = this.toWorld(e);
    if (this.placingVia && e.button === 0) {
      // The next point of the way, before its station: the way goes through them in the order clicked.
      const before = this.host.snapshot();
      this.viaOf(this.placingVia.src, this.placingVia.to, true)!.push([this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey)]);
      this.host.commit(before);
      return;
    }
    if (this.drawingFloor !== null && e.button === 0) {
      const before = this.host.snapshot();
      const q: Pt = [this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey)];
      const fls: AreaJ[] = this.areaLayer === 'lights' ? (w.lights ??= []) : (w.floors ??= []);
      if (fls[this.drawingFloor]) fls[this.drawingFloor]!.pts.push(q);
      else this.drawingFloor = fls.push(this.areaLayer === 'lights' ? { effect: this.lightEffect, pts: [q] } : { type: this.floorType, pts: [q] }) - 1;
      this.host.commit(before);
      return;
    }
    if (this.drawingWall !== null && e.button === 0) {
      const before = this.host.snapshot();
      const walls = (w.walls ??= []);
      const q: Pt = [this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey)];
      if (walls[this.drawingWall]) walls[this.drawingWall]!.pts.push(q);
      else this.drawingWall = walls.push({ pts: [q] }) - 1;
      this.host.commit(before);
      return;
    }
    if (this.placing) {
      const before = this.host.snapshot();
      (w.props ??= []).push({ type: this.placing, at: [this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey)] });
      this.selectedProp = w.props.length - 1;
      if (!e.shiftKey) this.placing = null;
      this.host.commit(before);
      return;
    }
    const h = e.button === 0 ? this.hit(p) : null;
    if (!h) {
      if ((this.selectedProp !== null || this.selectedWall !== null || this.selectedFloor !== null) && e.button === 0) {
        this.selectedProp = this.selectedWall = this.selectedFloor = null;
        this.host.refresh();
      }
      this.drag = { kind: 'pan', cx: this.cx, cz: this.cz, px: e.clientX, py: e.clientY };
    } else if (h.kind === 'mark' || h.kind === 'markPt') {
      // Picked, and dragged when it can move.
      if (!h.m.selected) h.m.pick();
      if (h.kind === 'mark' ? !h.m.move : !h.m.movePoint) return;
      h.before = this.host.snapshot();
      this.drag = h;
    } else if (h.kind === 'floor' && (this.selectedFloor !== h.f || this.areaLayer !== h.layer)) {
      // A first click on an area selects it; the map pans as usual.
      this.areaLayer = h.layer;
      this.selectedFloor = h.f;
      this.selectedProp = this.selectedWall = null;
      const a = this.areas()?.[h.f];
      if (h.layer === 'lights') this.lightEffect = a?.effect ?? this.lightEffect;
      else this.floorType = a?.type ?? this.floorType;
      this.host.refresh();
      this.drag = { kind: 'pan', cx: this.cx, cz: this.cz, px: e.clientX, py: e.clientY };
    } else {
      h.before = this.host.snapshot();
      this.drag = h;
      if (h.kind === 'station' || h.kind === 'heading' || h.kind === 'via') {
        if (h.i !== this.host.sceneIndex()) this.host.setScene(h.i);
      }
      if (h.kind === 'prop' || h.kind === 'turn') {
        if (this.selectedProp !== h.i || this.selectedWall !== null || this.selectedFloor !== null) {
          this.selectedProp = h.i;
          this.selectedWall = this.selectedFloor = null;
          this.host.refresh();
        }
      }
      if (h.kind === 'wall' || h.kind === 'wallPt') {
        if (this.selectedWall !== h.w || this.selectedProp !== null || this.selectedFloor !== null) {
          this.selectedWall = h.w;
          this.selectedProp = this.selectedFloor = null;
          this.host.refresh();
        }
      }
    }
    this.c.setPointerCapture(e.pointerId);
  }

  private move(e: PointerEvent) {
    const g = this.drag, w = this.world();
    if (!g || !w) {
      if (w) this.c.style.cursor = this.placing || this.placingVia || this.drawingWall !== null || this.drawingFloor !== null ? 'crosshair' : this.hit(this.toWorld(e)) ? 'pointer' : 'grab';
      return;
    }
    const p = this.toWorld(e), fine = e.shiftKey;
    const sts = this.stations();
    // Moved by whole steps from where it was, so a drag keeps its other digits.
    const moved = (g: { from: Pt; o: Pt }): Pt => [r2(g.o[0] + this.snap(p[0] - g.from[0], fine)), r2(g.o[1] + this.snap(p[1] - g.from[1], fine))];
    switch (g.kind) {
      case 'pan':
        this.cx = g.cx - (e.clientX - g.px) / this.k;
        this.cz = g.cz + (e.clientY - g.py) / this.k;
        break;
      case 'station':
        sts[g.i]!.at = moved(g);
        this.host.stationMoved(g.i, g.before);
        break;
      case 'via':
        this.viaOf(g.src, g.i)![g.j] = moved(g);
        break;
      case 'heading': {
        const s = sts[g.i]!, step = fine ? 1 : 5;
        const h = norm360(Math.round(deg(Math.atan2(p[0] - s.at[0], p[1] - s.at[1])) / step) * step);
        if (h) s.heading = h;
        else delete s.heading;
        this.host.stationMoved(g.i, g.before);
        break;
      }
      case 'prop': {
        const pr = w.props![g.i]!;
        pr.at = moved(g);
        break;
      }
      case 'wallPt':
        w.walls![g.w]!.pts[g.j] = moved(g);
        break;
      case 'wall': {
        const [dx, dz] = moved({ from: g.from, o: [0, 0] });
        w.walls![g.w]!.pts = g.o.map((q) => [r2(q[0] + dx), r2(q[1] + dz)]);
        break;
      }
      case 'floorPt':
        w[g.layer]![g.f]!.pts[g.j] = moved(g);
        break;
      case 'mark': {
        // Where it cannot stand, it stays where it last could.
        const q = moved(g);
        g.m.move?.(q[0], q[1]);
        break;
      }
      case 'markPt': {
        const q = moved(g);
        g.m.movePoint?.(g.j, q[0], q[1]);
        break;
      }
      case 'floor': {
        const [dx, dz] = moved({ from: g.from, o: [0, 0] });
        w[g.layer]![g.f]!.pts = g.o.map((q) => [r2(q[0] + dx), r2(q[1] + dz)]);
        break;
      }
      case 'turn': {
        const pr = w.props![g.i]!, step = fine ? 1 : 5;
        const h = norm360(Math.round(deg(Math.atan2(p[0] - pr.at[0], p[1] - pr.at[1])) / step) * step);
        if (h) pr.heading = h;
        else delete pr.heading;
        break;
      }
    }
  }

  private up() {
    const g = this.drag;
    this.drag = null;
    if (!g || g.kind === 'pan') return;
    // A click on a wall selects it; only a drag that moved it is a change.
    if ((g.kind === 'wall' || g.kind === 'floor' || g.kind === 'mark' || g.kind === 'markPt') && JSON.stringify(this.host.level()) === g.before) return;
    this.host.commit(g.before);
  }

  /** Double-click: a via point goes; on a way between two stations, a via point is added to that way. */
  private dbl(e: MouseEvent) {
    const w = this.world();
    if (!w) return;
    const p = this.toWorld(e), before = this.host.snapshot(), legs = this.legs();
    // An actor's path: a point goes (not its first), or one is added on a leg of it.
    const pp = this.pathPointAt(p);
    if (pp) {
      if (pp.j > 0 && pp.m.removePoint?.(pp.j)) this.host.commit(before);
      return;
    }
    for (const m of [...this.host.marks()].sort((a, b) => Number(b.selected) - Number(a.selected))) {
      const path = m.path;
      if (!path || !m.addPoint) continue;
      for (let j = 0; j + 1 < path.length; j++) {
        const a = path[j]!, b = path[j + 1]!, L2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
        const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a.x) * (b.x - a.x) + (p[1] - a.z) * (b.z - a.z)) / L2)) : 0;
        if (Math.hypot(a.x + t * (b.x - a.x) - p[0], a.z + t * (b.z - a.z) - p[1]) < this.near(5)) {
          if (m.addPoint(j, this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey))) this.host.commit(before);
          return;
        }
      }
    }
    for (const l of legs) {
      const vs = this.viaOf(l.from, l.to) ?? [];
      const j = vs.findIndex((v) => Math.hypot(v[0] - p[0], v[1] - p[1]) < this.near(7));
      if (j >= 0) {
        vs.splice(j, 1);
        this.tidy(l.from, l.to);
        return this.host.commit(before);
      }
    }
    // A corner of the selected area goes (it keeps three); on its edge, a corner is added.
    const sf = this.selectedFloor !== null ? this.areas()?.[this.selectedFloor] : undefined;
    if (sf) {
      const j = sf.pts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < this.near(7));
      if (j >= 0) {
        if (sf.pts.length <= 3) return;
        sf.pts.splice(j, 1);
        return this.host.commit(before);
      }
      const ne = this.nearestFloorEdge(p, this.selectedFloor!);
      if (ne && ne.d < this.near(6)) {
        sf.pts.splice(ne.j + 1, 0, [this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey)]);
        return this.host.commit(before);
      }
    }
    // A wall's point goes; the wall goes with its last two.
    const walls = w.walls ?? [];
    for (let i = 0; i < walls.length; i++) {
      const j = walls[i]!.pts.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < this.near(7));
      if (j < 0) continue;
      if (walls[i]!.pts.length > 2) {
        walls[i]!.pts.splice(j, 1);
        if (walls[i]!.pts.length < 3) delete walls[i]!.closed;
      } else {
        walls.splice(i, 1);
        this.selectedWall = null;
      }
      return this.host.commit(before);
    }
    // The nearest way: from one station, through its via points, to the next. The way into the current scene wins a tie.
    const cur = this.host.sceneIndex();
    let best: { l: Leg; j: number; d: number } | null = null;
    for (const l of legs) {
      for (let j = 0; j + 1 < l.pts.length; j++) {
        const d = segDist(p, l.pts[j]!, l.pts[j + 1]!).d - (l.to === cur ? 0.01 : 0);
        if (!best || d < best.d) best = { l, j, d };
      }
    }
    // On a wall nearer than any way: a point added to the wall there.
    const nw = this.nearestWall(p);
    if (nw && nw.d < this.near(8) && (!best || nw.d < best.d)) {
      walls[nw.w]!.pts.splice(nw.j + 1, 0, [this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey)]);
      this.selectedWall = nw.w;
      return this.host.commit(before);
    }
    if (!best || best.d > this.near(12)) return;
    this.viaOf(best.l.from, best.l.to, true)!.splice(best.j, 0, [this.snap(p[0], e.shiftKey), this.snap(p[1], e.shiftKey)]);
    if (best.l.to !== this.host.sceneIndex()) this.host.setScene(best.l.to);
    this.host.commit(before);
  }

  /** Fingers on the map: two of them pinch to zoom and drag to pan. */
  private readonly touches = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; mx: number; my: number } | null = null;
  /** True when this touch starts a pinch (the second finger down), so it is not a click. */
  private touchDown(e: PointerEvent): boolean {
    if (e.pointerType !== 'touch') return false;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size < 2) return false;
    // The first finger's drag ends where it is.
    this.up();
    this.pinch = this.span();
    return true;
  }
  private touchMove(e: PointerEvent): boolean {
    if (e.pointerType !== 'touch' || !this.touches.has(e.pointerId)) return false;
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size < 2 || !this.pinch) return false;
    const now = this.span(), r = this.c.getBoundingClientRect();
    // Keep the world point under the fingers' midpoint under it, at the new scale.
    const at = (mx: number, my: number): Pt => [this.cx + (mx - r.left - this.W() / 2) / this.k, this.cz - (my - r.top - this.H() / 2) / this.k];
    const before = at(this.pinch.mx, this.pinch.my);
    this.k = Math.max(0.5, Math.min(60, this.k * (now.d / Math.max(1, this.pinch.d))));
    const after = at(now.mx, now.my);
    this.cx += before[0] - after[0];
    this.cz += before[1] - after[1];
    this.pinch = now;
    return true;
  }
  private span() {
    const [a, b] = [...this.touches.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  /** Zoom about the middle of the map (the + and − buttons). */
  zoomBy(f: number) {
    this.k = Math.max(0.5, Math.min(60, this.k * f));
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    const before = this.toWorld(e);
    this.k = Math.max(0.5, Math.min(60, this.k * Math.exp(-e.deltaY * 0.0015)));
    // Keep the point under the pointer where it was.
    const after = this.toWorld(e);
    this.cx += before[0] - after[0];
    this.cz += before[1] - after[1];
  }

  /** Remove the selected area, wall or prop; false when none is selected. */
  deleteSelected(): boolean {
    const w = this.world(), list = this.areas();
    if (this.selectedFloor !== null && list?.[this.selectedFloor]) {
      const before = this.host.snapshot();
      list.splice(this.selectedFloor, 1);
      this.tidyAreas(this.areaLayer);
      this.selectedFloor = null;
      this.host.commit(before);
      return true;
    }
    if (this.selectedWall !== null && w?.walls?.[this.selectedWall]) {
      const before = this.host.snapshot();
      w.walls.splice(this.selectedWall, 1);
      this.selectedWall = null;
      this.host.commit(before);
      return true;
    }
    if (this.selectedProp === null || !w?.props?.[this.selectedProp]) return false;
    const before = this.host.snapshot();
    w.props.splice(this.selectedProp, 1);
    if (!w.props.length) delete w.props;
    this.selectedProp = null;
    this.host.commit(before);
    return true;
  }

  /** Where a world point is on the map canvas, in CSS pixels. */
  screenOf(x: number, z: number): { x: number; y: number } {
    return { x: this.sx(x), y: this.sy(z) };
  }

  /** Forget the framing, so the next level opened is fitted afresh. */
  reset() {
    this.fitted = '';
    this.selectedProp = null;
    this.selectedWall = null;
    this.drawingWall = null;
    this.selectedFloor = null;
    this.drawingFloor = null;
    this.areaLayer = 'floors';
    this.placing = null;
    this.placingVia = null;
  }
}
