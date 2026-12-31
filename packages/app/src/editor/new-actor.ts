// The actor form's files: a sprite sheet (a picture's grid and its animations) and the actor that uses it,
// from what the designer filled in, made new or merged into an existing actor and sheet so that what the
// form does not show (sounds, drops, explosions, zones per pose, ...) is kept. Kept apart from the form so
// it can be tested without a browser.

/** The actor animations the form offers, idle first (the only one it needs). */
export const ROLES = ['idle', 'spawn', 'attack', 'hit', 'die', 'move', 'move_left', 'move_right', 'move_toward', 'move_away', 'crouch', 'rise', 'sink', 'flee'] as const;
export type Role = (typeof ROLES)[number];
export const KINDS = ['enemy', 'target', 'friendly', 'object', 'boss'] as const;
export type Kind = (typeof KINDS)[number];
export const MOVES = ['none', 'walk', 'run', 'fly', 'custom'] as const;

/** One sheet animation: its frames (cells, left to right then down), speed and whether it loops. */
export interface Anim {
  frames: number[];
  fps: number;
  loop: boolean;
}
/** A hit zone: box is [center x, center y, width, height] in shares of the frame. */
export interface ZoneSpec {
  name: string;
  shape: 'rect' | 'ellipse' | 'polygon';
  box?: [number, number, number, number];
  points?: [number, number][];
  damage_mult?: number;
  score_mult?: number;
  weak?: boolean;
  [k: string]: unknown;
}
export interface ActorSpec {
  id: string;
  name?: string;
  kind: Kind;
  sheetId: string;
  /** The sheet's picture, a path in the pack. */
  image: string;
  grid: { cols: number; rows: number; frame_w: number; frame_h: number };
  /** Every animation of the sheet, by name. */
  animations: Record<string, Anim>;
  /** The sheet animation each role plays; a list is picked from at random. */
  roles: Partial<Record<Role, string | string[]>>;
  /** Height on screen at depth 0.5, a share of the picture's height. */
  height: number;
  /** The point of the frame that stands on its spot: [0.5, 1] its feet, [0.5, 0.5] its middle (flyers). */
  anchor: [number, number];
  health: number;
  points: number;
  movement: (typeof MOVES)[number];
  attack?: { delay: number; damage: number; accuracy: number };
  zones: ZoneSpec[];
  model?: string;
}

/**
 * Reads frames as written in the form: numbers and ranges, such as "0-3, 8, 10-12". Returns them, or a
 * message saying what is wrong. Cells count from 0; `cells` is how many the sheet has.
 */
export function parseFrames(text: string, cells: number): number[] | string {
  const out: number[] = [];
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return 'give at least one frame';
  for (const p of parts) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(p);
    if (!m) return `"${p}" is not a frame number or a range such as 0-3`;
    const a = +m[1]!, b = m[2] === undefined ? a : +m[2];
    const step = b >= a ? 1 : -1;
    for (let k = a; ; k += step) {
      if (k >= cells) return `frame ${k} is past the sheet's last cell, ${cells - 1}`;
      out.push(k);
      if (k === b) break;
    }
  }
  return out;
}

/** Frames written back as text, with runs as ranges: [0,1,2,3,8] is "0-3, 8". */
export function framesText(frames: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < frames.length; ) {
    let j = i;
    while (j + 1 < frames.length && frames[j + 1] === frames[j]! + 1) j++;
    out.push(j - i >= 2 ? `${frames[i]}-${frames[j]}` : frames.slice(i, j + 1).join(', '));
    i = j + 1;
  }
  return out.join(', ');
}

/**
 * Cells for a sheet of `count` frames whose cell is `aspect` wide for 1 high: at most `cell` pixels high
 * (made smaller to keep the picture within `side` pixels each way), at most 10 across.
 */
export function sheetLayout(count: number, aspect: number, cell = 256, side = 4096): { cols: number; rows: number; frame_w: number; frame_h: number } {
  let h = cell;
  for (;;) {
    const w = Math.max(1, Math.round(h * aspect));
    const cols = Math.max(1, Math.min(count, 10, Math.floor(side / w)));
    const rows = Math.ceil(count / cols);
    if ((rows * h <= side && cols * w <= side) || h <= 16) return { cols, rows, frame_w: w, frame_h: h };
    h = Math.floor(h * 0.85);
  }
}

/** The box round a frame's visible pixels (alpha over 32), as a zone box in shares of the frame; null if clear. */
export function fitBox(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): [number, number, number, number] | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (rgba[(y * w + x) * 4 + 3]! > 32) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return [r((x0 + x1 + 1) / 2 / w), r((y0 + y1 + 1) / 2 / h), r((x1 - x0 + 1) / w), r((y1 - y0 + 1) / h)];
}

/** The names a role plays, as a list. */
export const namesOf = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** What the spec needs before it makes a working actor: messages, empty when it is ready. */
export function problems(s: ActorSpec): string[] {
  const out: string[] = [];
  if (!/^[a-z0-9_-]{1,48}$/.test(s.id)) out.push('The id needs lowercase letters, digits, hyphens or underscores.');
  if (!s.roles.idle) out.push('It needs an idle animation.');
  for (const role of ROLES) for (const n of namesOf(s.roles[role])) if (!s.animations[n]) out.push(`${role} plays ${n}, which the sheet does not have.`);
  const cells = s.grid.cols * s.grid.rows;
  for (const [n, a] of Object.entries(s.animations)) if (a.frames.some((f) => f >= cells)) out.push(`${n} has a frame past the sheet's last cell, ${cells - 1}.`);
  if (!s.zones.length) out.push('It needs at least one hit zone: draw one on the frame.');
  if (!(s.height > 0)) out.push('Its height must be more than 0.');
  if (!(s.health >= 1)) out.push('Its health must be at least 1.');
  if ((s.kind === 'enemy' || s.kind === 'boss') && !s.attack) out.push(`An ${s.kind} needs an attack.`);
  return out;
}

type J = Record<string, unknown>;
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
const set = (o: J, k: string, v: unknown) => {
  if (v === undefined) delete o[k];
  else o[k] = v;
};

/**
 * The sheet and actor JSON for the spec. With `base` (the actor and sheet as they are), what the form
 * shows is changed in them and the rest kept as it was; without, both are made new.
 */
export function actorFiles(s: ActorSpec, base?: { actor?: J; sheet?: J }): { sheet: J; actor: J } {
  const sheet: J = clone(base?.sheet) ?? { schema: 1, id: s.sheetId };
  sheet.image = s.image;
  sheet.grid = s.grid;
  delete sheet.frames;
  sheet.animations = Object.fromEntries(Object.entries(s.animations).map(([n, a]) => [n, { frames: a.frames, fps: a.fps, loop: a.loop }]));

  const actor: J = clone(base?.actor) ?? { schema: 1, id: s.id };
  actor.kind = s.kind;
  set(actor, 'name', s.name || undefined);
  const sprite: J = { ...((actor.sprite as J) ?? {}), sheet: s.sheetId, height: s.height };
  set(sprite, 'anchor', s.anchor[0] === 0.5 && s.anchor[1] === 1 && !(actor.sprite as J | undefined)?.anchor ? undefined : s.anchor);
  actor.sprite = sprite;
  set(actor, 'model', s.model);
  const roles: J = {};
  for (const role of ROLES) if (s.roles[role] !== undefined) roles[role] = s.roles[role];
  actor.animations = roles;
  actor.health = Math.round(s.health);
  actor.points = Math.round(s.points);
  actor.zones = s.zones.map((z) => {
    const o: J = { ...z };
    for (const k of ['damage_mult', 'score_mult'] as const) if (o[k] === undefined || o[k] === 1) delete o[k];
    if (!o.weak) delete o.weak;
    return o;
  });
  const attacks = s.kind === 'enemy' || s.kind === 'boss';
  if (attacks && s.attack) actor.attack = { ...((actor.attack as J) ?? { type: 'telegraph' }), ...s.attack };
  else delete actor.attack;
  if (s.movement === 'none') delete actor.movement;
  else actor.movement = { ...((actor.movement as J) ?? {}), type: s.movement };
  // Ordered as the built-in actors are: a new actor's keys come in this order, an existing one keeps its own.
  if (!base?.actor) {
    const order = ['schema', 'id', 'kind', 'name', 'sprite', 'model', 'animations', 'health', 'points', 'zones', 'attack', 'movement'];
    return { sheet, actor: Object.fromEntries(order.filter((k) => k in actor).map((k) => [k, actor[k]])) };
  }
  return { sheet, actor };
}
