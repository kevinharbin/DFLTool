// Small DOM helpers shared by the editor's dialogs (actors, pickups).

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') n.setAttribute('style', String(v));
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  n.append(...kids);
  return n;
}
export const field = (name: string, ...c: (Node | string)[]) => el('label', { className: 'field' }, el('span', {}, name), el('div', {}, ...c));
export function numIn(v: number, set: (v: number) => void, o: { min?: number; max?: number; step?: number; width?: string } = {}) {
  const i = el('input', { type: 'number', value: String(v), step: String(o.step ?? 1), style: `width:${o.width ?? '80px'}` });
  if (o.min !== undefined) i.min = String(o.min);
  if (o.max !== undefined) i.max = String(o.max);
  i.onchange = () => {
    const n = Number(i.value);
    if (Number.isFinite(n)) set(n);
  };
  return i;
}
export function choose<T extends string>(opts: readonly T[] | [T, string][], v: T, set: (v: T) => void) {
  const s = el('select');
  for (const o of opts) {
    const [val, label] = Array.isArray(o) ? o : [o, o];
    s.append(el('option', { value: val }, label));
  }
  s.value = v;
  s.onchange = () => set(s.value as T);
  return s;
}
/** A number box that may be left empty (undefined). */
export function optNum(v: number | undefined, set: (v: number | undefined) => void, o: { min?: number; max?: number; step?: number; placeholder?: string; width?: string } = {}) {
  const i = el('input', { type: 'number', value: v === undefined ? '' : String(v), step: String(o.step ?? 0.1), placeholder: o.placeholder ?? '', style: `width:${o.width ?? '70px'}` });
  if (o.min !== undefined) i.min = String(o.min);
  if (o.max !== undefined) i.max = String(o.max);
  i.onchange = () => {
    const n = i.value.trim() === '' ? undefined : Number(i.value);
    set(n === undefined || !Number.isFinite(n) ? undefined : n);
  };
  return i;
}
/** A pick of an id, or none. */
export function optPick(options: string[], v: string | undefined, set: (v: string | undefined) => void, none = '(none)') {
  const s = el('select', { style: 'width:auto;max-width:190px' });
  for (const [val, t] of [['', none], ...(v && !options.includes(v) ? [[v, v]] : []), ...options.map((o) => [o, o])]) s.append(el('option', { value: val! }, t!));
  s.value = v ?? '';
  s.onchange = () => set(s.value || undefined);
  return s;
}
export const idClean = (t: string) => t.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 48);

/** What the dialog's picker can open: a new actor or pickup, or one the pack has. */
export type FormTarget = 'new-actor' | 'new-pickup' | `actor:${string}` | `pickup:${string}`;
/** The picker at the top of the dialog: every actor and pickup, and new ones, apart from the one open. */
export function targetPicker(actors: string[], pickups: string[], open: FormTarget | null, go: (t: FormTarget) => void) {
  const s = el('select', { style: 'width:auto;margin-left:auto' });
  s.append(el('option', { value: '' }, '(open another)'));
  const add = (label: string, list: [FormTarget, string][]) => {
    const g = el('optgroup', { label });
    for (const [v, t] of list) if (v !== open) g.append(el('option', { value: v }, t));
    if (g.children.length) s.append(g);
  };
  add('New', [
    ['new-actor', 'a new actor'],
    ['new-pickup', 'a new pickup'],
  ]);
  add('Actors', actors.map((a) => [`actor:${a}`, a]));
  add('Pickups', pickups.map((p) => [`pickup:${p}`, p]));
  s.onchange = () => s.value && go(s.value as FormTarget);
  return s;
}

// ---------- Sprite sheet previews (the actor and pickup dialogs) ----------

/** A sheet's grid of cells. */
export type Grid = { cols: number; rows: number; frame_w: number; frame_h: number };
/** A picture cut into cols × rows cells. */
export const gridOf = (img: { width: number; height: number }, cols: number, rows: number): Grid => ({ cols, rows, frame_w: Math.floor(img.width / cols), frame_h: Math.floor(img.height / rows) });
/** A w × h box fitted in the middle of a cw × ch canvas, `pad` pixels from its edges. */
export function fitRect(cw: number, ch: number, w: number, h: number, pad = 10) {
  const k = Math.min((cw - 2 * pad) / w, (ch - 2 * pad) / h);
  return { x: (cw - w * k) / 2, y: (ch - h * k) / 2, w: w * k, h: h * k };
}
/** Draws cell `cell` of a sheet picture into a box. */
export function drawCell(g: CanvasRenderingContext2D, img: CanvasImageSource, grid: Grid, cell: number, R: { x: number; y: number; w: number; h: number }) {
  g.drawImage(img, (cell % grid.cols) * grid.frame_w, Math.floor(cell / grid.cols) * grid.frame_h, grid.frame_w, grid.frame_h, R.x, R.y, R.w, R.h);
}
/** The cell an animation shows `t` seconds in, for a preview: one that does not loop holds its last frame a moment, then starts again. */
export function cellAt(a: { frames: number[]; fps: number; loop: boolean }, t: number): number {
  const k = Math.floor(t * a.fps);
  return a.frames[a.loop ? k % a.frames.length : Math.min(k % (a.frames.length + 6), a.frames.length - 1)]!;
}
/** The author and license fields of a sheet rendered from a model, editing `c` in place. */
export function creditFields(c: { author: string; license: string }): Node[] {
  const au = el('input', { type: 'text', value: c.author });
  au.onchange = () => (c.author = au.value);
  const li = el('input', { type: 'text', value: c.license });
  li.onchange = () => (c.license = li.value);
  return [field('sheet author', au), field('license', li)];
}
/** The credit of a sheet rendered from a model: the model's, saying where it came from. */
export const renderedCredit = <C extends { source?: string }>(c: C, model: string): C => ({ ...c, source: c.source || `rendered from ${model}` });
