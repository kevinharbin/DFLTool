// Checks a world level's scene for things a player cannot shoot: an enemy or pickup hidden behind props the
// whole time it is there, or where it stops; standing inside a prop, the set's rock or walls, or a building;
// or off the picture. Seen from the scene's station, where the camera stands when the scene plays.
import { expandPath, inPoly, pathAt, propCoverAt, scenePoint, spriteBox3, stationCam, zoneAt, zonesFor, type Box, type Cam3 } from '@dfl/engine';
import type { Level, Pack } from '@dfl/schema';
import { wallSide, type WallLine, type WorldPlan } from '../world/build.ts';
import { propFootprint } from './map.ts';

export interface SceneIssue {
  /** Index of the event in the scene. */
  event: number;
  severity: 'error' | 'warning';
  text: string;
}

type P2 = [number, number];
/** Sampled every this many seconds along a path. */
const STEP = 0.1;

/** Even-odd test, for the set's polygons, which need not be convex. */
function inside(poly: P2[], x: number, z: number): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!, [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) r = !r;
  }
  return r;
}

/** One place it is at: scene x, y, depth, and whether it is stopped (crouched) there. */
interface Spot {
  t: number;
  x: number;
  y: number;
  depth: number;
  stop: boolean;
  crouch: boolean;
}

/** Where a spawn is from when it appears until its path ends (or, for a loop, has gone round once, the way
 * back of a cycle included): every STEP seconds, and each stop. */
function spotsOf(e: Extract<Level['scenes'][number]['events'][number], { type: 'spawn' }>): Spot[] {
  const at = { t: 0, x: e.at[0], y: e.at[1], depth: e.depth, stop: false, crouch: false };
  if (!e.path?.length) return [at];
  const p = expandPath(e.path, e.loop, e.depth);
  const out: Spot[] = [];
  for (let t = 0; t <= p.end + 1e-6; t += STEP) {
    const s = pathAt(p, t, e.at[0], e.at[1], e.depth);
    out.push({ t, x: s.x, y: s.y, depth: s.depth, stop: s.dwelling, crouch: s.crouch });
  }
  // It stays at the end of a path that does not loop.
  if (p.loop) return out;
  const s = pathAt(p, p.end, e.at[0], e.at[1], e.depth);
  out.push({ t: p.end, x: s.x, y: s.y, depth: s.depth, stop: true, crouch: s.crouch });
  return out;
}

/** Whether a shot can reach some part of these hit zones (or of the box, for zones null) on the picture. */
function shootable(cam: Cam3, props: NonNullable<Level['world']>['props'], box: Box & { dist: number }, zones: Parameters<typeof zoneAt>[0] | null): { onScreen: boolean; open: boolean } {
  let onScreen = false, open = false;
  for (let i = 0; i < 13 && !open; i++)
    for (let j = 0; j < 17 && !open; j++) {
      const sx = box.left + (box.w * (i + 0.5)) / 13, sy = box.top + (box.h * (j + 0.5)) / 17;
      if (sx < 0 || sx > 1 || sy < 0 || sy > 1) continue;
      if (zones && zoneAt(zones, box, sx, sy) < 0) continue;
      onScreen = true;
      if (propCoverAt(cam, props, sx, sy) > box.dist) open = true;
    }
  return { onScreen, open };
}

const at = (s: Spot) => (s.t ? ` at ${s.t.toFixed(1)} s` : '');

/** The problems in scene i of a world level; plan is the built set (its rock, walls and buildings), if known. */
export function checkScene(pack: Pack, level: Level, i: number, plan: WorldPlan | null): SceneIssue[] {
  const scene = level.scenes[i], w = level.world;
  if (!scene || !w || !scene.station) return [];
  const cam = stationCam(scene.station, w);
  const props = w.props;
  const out: SceneIssue[] = [];
  /**
   * Past the level's own walls: they are lines with the solid side on the right, and the set's wall pieces
   * (plan.walls) are only their faces, so a place well behind one is in no piece (Outflow's pump hall: a
   * wisp 7.5 m behind the right wall, 2026-12-30).
   */
  const own = (w.walls ?? []) as WallLine[];
  const behindWall = (x: number, z: number) => own.length > 0 && wallSide(own, [x, z]) > 0.3;
  /**
   * Whether a wall stands between the camera and a place: the 3D set does not hide sprites (only props do),
   * so one behind a wall is drawn over it, as if in it.
   */
  const wallBetween = (x: number, z: number) => {
    const ax = cam.x, az = cam.z;
    for (const wl of own) {
      const pts = wl.closed && wl.pts.length > 2 ? [...wl.pts, wl.pts[0]!] : wl.pts;
      for (let i = 1; i < pts.length; i++) {
        const [bx, bz] = pts[i - 1]!, [cx, cz] = pts[i]!;
        const d = (x - ax) * (cz - bz) - (z - az) * (cx - bx);
        if (Math.abs(d) < 1e-9) continue;
        const t = ((bx - ax) * (cz - bz) - (bz - az) * (cx - bx)) / d, u = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / d;
        // Short of the place itself by a little: one standing against a wall's face is in front of it.
        if (t > 0 && t < 1 - 0.4 / Math.max(0.4, Math.hypot(x - ax, z - az)) && u >= 0 && u <= 1) return true;
      }
    }
    return false;
  };
  /** What a ground point is inside: a prop, the set's rock or walls, a building or crate; null for open ground. */
  const solidAt = (x: number, z: number): string | null => {
    for (const p of props) if (propFootprint(p).some((poly) => inPoly(poly, x, z))) return `a ${p.type}`;
    if (plan?.walls.some((poly) => inside(poly, x, z)) || behindWall(x, z)) return w.kit === 'canyon' ? 'the canyon rock' : 'a wall';
    if (plan?.blocks.some((poly) => inside(poly, x, z))) return 'a building, crate or container of the set';
    return null;
  };
  scene.events.forEach((e, n) => {
    if (e.type === 'pickup') {
      const def = pack.pickups?.pickups.find((d) => d.id === e.pickup), sheet = def?.sprite && pack.sheets.get(def.sprite.sheet);
      if (!def || !sheet) return;
      const box = spriteBox3(cam, cam, sheet, e.at[0], e.at[1], e.depth, def.height, [0.5, 0.5]);
      const s = shootable(cam, props, box, null);
      if (!s.onScreen) out.push({ event: n, severity: 'error', text: `${e.pickup} pickup is off the picture` });
      else if (!s.open) out.push({ event: n, severity: 'error', text: `${e.pickup} pickup is hidden behind props: it cannot be shot to collect` });
      return;
    }
    if (e.type !== 'spawn') return;
    const def = pack.actors.get(e.actor);
    if (!def || (def.kind !== 'enemy' && def.kind !== 'boss')) return;
    const sheet = pack.sheets.get(def.sprite.sheet);
    if (!sheet) return;
    const flies = def.movement?.type === 'fly';
    const anim = (role: string) => {
      const v = (def.animations as Record<string, string | string[] | undefined>)[role];
      return (Array.isArray(v) ? v[0] : v) ?? '';
    };
    let everOpen = false;
    const found: { hiddenStop?: Spot; offStop?: Spot; inStart?: string; inStop?: [Spot, string]; through?: [Spot, string] } = {};
    spotsOf(e).forEach((s, k) => {
      const box = spriteBox3(cam, cam, sheet, s.x, s.y, s.depth, def.sprite.height, def.sprite.anchor);
      const zones = zonesFor(def, { crouched: s.crouch, animation: anim(s.stop || k === 0 ? 'idle' : 'move') || anim('idle') });
      const r = shootable(cam, props, box, zones);
      if (r.open) everOpen = true;
      // Where it stands: where it appears when it has no path, each stop, and the end. Crouched behind
      // cover is meant (it stands up to shoot), and coming out from behind cover too.
      const atRest = s.stop || (k === 0 && !e.path?.length);
      if (atRest && r.onScreen && !r.open && !s.crouch) found.hiddenStop ??= s;
      if (atRest && k > 0 && !r.onScreen) found.offStop ??= s;
      // Its feet, when they are on the ground (one standing on a crate is not inside it). A flyer, at any
      // height: the walls rise to the ceiling, so one in the air over a place behind a wall is in it.
      const g = scenePoint(cam, s.x, s.y, s.depth);
      if (!flies && g[1] > 0.3) return;
      const solid = (flies ? (behindWall(g[0], g[2]) ? 'a wall' : null) : solidAt(g[0], g[2])) ?? (r.onScreen && wallBetween(g[0], g[2]) ? 'behind a wall, drawn over it' : null);
      if (!solid) return;
      if (k === 0) found.inStart ??= solid;
      else if (s.stop) found.inStop ??= [s, solid];
      else found.through ??= [s, solid];
    });
    const name = def.name ?? e.actor;
    const where = (solid: string) => (solid.startsWith('behind') ? solid : `inside ${solid}`);
    // On a path that cycles or bounces it comes round again: hidden or off the picture where it stops is
    // fine when some part of the path can be shot.
    if (e.path?.length && e.loop && everOpen) found.hiddenStop = found.offStop = undefined;
    if (!everOpen) out.push({ event: n, severity: 'error', text: `${name} can never be shot: it is hidden behind props or off the picture the whole time` });
    else if (found.hiddenStop) out.push({ event: n, severity: 'warning', text: `${name} is hidden behind props where it stands${at(found.hiddenStop)}: it cannot be shot there` });
    if (found.offStop) out.push({ event: n, severity: 'warning', text: `${name} stops off the picture${at(found.offStop)}` });
    if (found.inStart) out.push({ event: n, severity: 'error', text: `${name} appears ${where(found.inStart)}` });
    if (found.inStop) out.push({ event: n, severity: 'error', text: `${name} stops ${where(found.inStop[1])}${at(found.inStop[0])}` });
    if (found.through) out.push({ event: n, severity: 'warning', text: `${name} ${flies ? 'flies' : 'walks'} ${found.through[1].startsWith('behind') ? found.through[1] : `through ${found.through[1]}`}${at(found.through[0])}` });
  });
  return out;
}
