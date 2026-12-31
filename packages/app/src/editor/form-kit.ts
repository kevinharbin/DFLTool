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
