// The New actor form's files: a sprite sheet (a picture's grid and its animations) and the actor that uses
// it, from what the designer filled in. Kept apart from the form so it can be tested without a browser.

/** The actor animations the form offers, idle first (the only one it needs). */
export const ROLES = ['idle', 'spawn', 'attack', 'hit', 'die', 'move_left', 'move_right', 'move_toward', 'move_away', 'crouch', 'flee'] as const;
export type Role = (typeof ROLES)[number];
export const KINDS = ['enemy', 'target', 'friendly', 'object', 'boss'] as const;
export type Kind = (typeof KINDS)[number];

/** One sheet animation: its name in the sheet, its frames (cells, left to right then down), speed and loop. */
export interface AnimSpec {
  name: string;
  frames: number[];
  fps: number;
  loop: boolean;
}
/** A hit zone: box is [center x, center y, width, height] in shares of the frame. */
export interface ZoneSpec {
  name: string;
  shape: 'rect' | 'ellipse';
  box: [number, number, number, number];
  damage_mult?: number;
  score_mult?: number;
  weak?: boolean;
}
export interface ActorSpec {
  id: string;
  name?: string;
  kind: Kind;
  /** The sheet's picture, a path in the pack. */
  image: string;
  grid: { cols: number; rows: number; frame_w: number; frame_h: number };
  anims: Partial<Record<Role, AnimSpec>>;
  /** Height on screen at depth 0.5, a share of the picture's height. */
  height: number;
  /** The point of the frame that stands on its spot: [0.5, 1] its feet, [0.5, 0.5] its middle (flyers). */
  anchor: [number, number];
  health: number;
  points: number;
  movement: 'none' | 'walk' | 'run' | 'fly';
  attack?: { delay: number; damage: number; accuracy: number };
  zones: ZoneSpec[];
  model?: string;
  tags?: string[];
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

/** What the spec needs before it makes a working actor: messages, empty when it is ready. */
export function problems(s: ActorSpec): string[] {
  const out: string[] = [];
  if (!/^[a-z0-9_-]{1,48}$/.test(s.id)) out.push('The id needs lowercase letters, digits, hyphens or underscores.');
  if (!s.anims.idle) out.push('It needs an idle animation.');
  if (!s.zones.length) out.push('It needs at least one hit zone: draw one on the frame.');
  if (!(s.height > 0)) out.push('Its height must be more than 0.');
  if (!(s.health >= 1)) out.push('Its health must be at least 1.');
  if ((s.kind === 'enemy' || s.kind === 'boss') && !s.attack) out.push(`An ${s.kind} needs an attack.`);
  const names = new Map<string, AnimSpec>();
  for (const a of Object.values(s.anims)) {
    const was = names.get(a.name);
    if (was && JSON.stringify(was) !== JSON.stringify(a)) out.push(`Two animations are named ${a.name} with different frames.`);
    names.set(a.name, a);
  }
  return out;
}

/** The sheet (assets/sheets/<id>-sheet.json) and actor (actors/<id>.json) for the spec. */
export function actorFiles(s: ActorSpec): { sheetPath: string; sheet: object; actorPath: string; actor: object } {
  const sheetId = `${s.id}-sheet`;
  const animations: Record<string, { frames: number[]; fps: number; loop: boolean }> = {};
  const roles: Record<string, string> = {};
  for (const role of ROLES) {
    const a = s.anims[role];
    if (!a) continue;
    animations[a.name] ??= { frames: a.frames, fps: a.fps, loop: a.loop };
    roles[role] = a.name;
  }
  const zones = s.zones.map((z) => ({
    name: z.name,
    shape: z.shape,
    box: z.box,
    ...(z.damage_mult !== undefined && z.damage_mult !== 1 ? { damage_mult: z.damage_mult } : {}),
    ...(z.score_mult !== undefined && z.score_mult !== 1 ? { score_mult: z.score_mult } : {}),
    ...(z.weak ? { weak: true } : {}),
  }));
  const anchorDefault = s.anchor[0] === 0.5 && s.anchor[1] === 1;
  const actor = {
    schema: 1,
    id: s.id,
    kind: s.kind,
    ...(s.name ? { name: s.name } : {}),
    sprite: { sheet: sheetId, ...(anchorDefault ? {} : { anchor: s.anchor }), height: s.height },
    ...(s.model ? { model: s.model } : {}),
    ...(s.tags?.length ? { tags: s.tags } : {}),
    animations: roles,
    health: Math.round(s.health),
    points: Math.round(s.points),
    zones,
    ...(s.attack && s.kind !== 'target' && s.kind !== 'object' && s.kind !== 'friendly' ? { attack: { type: 'telegraph', ...s.attack } } : {}),
    ...(s.movement !== 'none' ? { movement: { type: s.movement } } : {}),
  };
  return {
    sheetPath: `assets/sheets/${sheetId}.json`,
    sheet: { schema: 1, id: sheetId, image: s.image, grid: s.grid, animations },
    actorPath: `actors/${s.id}.json`,
    actor,
  };
}
