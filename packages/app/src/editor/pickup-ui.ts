// The pickup dialog, beside the actor one (the picker at the top switches between them): a new pickup or one
// the pack has (its own or the core library's). Its type and what it gives, its size, lifetime and points,
// its collect sound, and its sprite: an animation of a sheet the pack has, or a new sheet made from a picture
// of frames or rendered from a 3D model's clip. Saving puts its entry in the pack's own pickups.json.
import type { PackFiles } from '../packio.ts';
import type { Credit } from './assets.ts';
import { choose, el, field, idClean, numIn, targetPicker, type FormTarget } from './form-kit.ts';
import { modelInfo, renderModelSheet, type ModelInfo } from './model-sheet.ts';
import { parseFrames, type Anim } from './new-actor.ts';
import { PICKUP_TYPES, pickupEntry, pickupProblems, VALUE_LABEL, type PickupSpec, type PickupType } from './pickup-form.ts';

type J = Record<string, unknown>;

export interface PickupCtx {
  view(): PackFiles;
  images(): Map<string, ImageBitmap>;
  credit(file: string): Credit | undefined;
  defaultAuthor(): string;
  /** Every sheet, with its animations. */
  sheets(): { id: string; anims: string[] }[];
  /** Draws a sheet's frame into a box; false when it cannot. */
  drawFrame(c: CanvasRenderingContext2D, sheet: string, anim: string, t: number, x: number, y: number, w: number, h: number): boolean;
  /** The size of a sheet's frames, in pixels. */
  frameSize(sheet: string, anim: string): { w: number; h: number } | null;
  weapons(): string[];
  sfx(): string[];
  /** Whether a pickup of this id exists (the pack's or core's). */
  taken(id: string): boolean;
  actors(): string[];
  pickups(): string[];
  open(t: FormTarget): void;
  /** Writes the entry (and a new sheet, and a rendered picture with its credit). */
  save(entry: J, sheet: [string, J] | null, png: { path: string; bytes: Uint8Array; credit: Credit } | null, id: string, editing: boolean): void;
}

export function openPickupForm(ctx: PickupCtx, existing?: { entry: J; own: boolean } | null) {
  const files = ctx.view();
  const models = [...files.keys()].filter((f) => f.endsWith('.glb')).sort();
  const pictures = [...files.keys()].filter((f) => /\.(png|webp|jpg)$/.test(f) && ctx.images().has(f)).sort();
  const sheets = ctx.sheets();
  const editing = !!existing;
  const E = (existing?.entry ?? {}) as J & { sprite?: { sheet: string; animation: string } };
  let id = 'my-pickup';
  for (let k = 2; !editing && ctx.taken(id); k++) id = `my-pickup-${k}`;
  const st = {
    id: editing ? String(E.id) : id,
    type: ((E.type as PickupType | undefined) ?? 'health') as PickupType,
    value: (E.value as number | undefined) ?? 25,
    weapon: (E.weapon as string | undefined) ?? ctx.weapons()[0] ?? '',
    height: (E.height as number | undefined) ?? 0.08,
    lifetime: (E.lifetime as number | undefined) ?? 8,
    points: (E.points as number | undefined) ?? 100,
    sfx: (E.collect_sfx as string | undefined) ?? (editing ? '' : ctx.sfx().includes('pickup') ? 'pickup' : ''),
    model: (E.model as string | undefined) ?? '',
    source: 'sheet' as 'sheet' | 'picture' | 'model',
    sheet: E.sprite?.sheet ?? sheets[0]?.id ?? '',
    anim: E.sprite?.animation ?? sheets[0]?.anims[0] ?? '',
    picture: pictures[0] ?? '',
    cols: 1,
    rows: 1,
    frames: '0',
    fps: 8,
    loop: true,
    clip: '',
    info: null as ModelInfo | null,
    rendered: null as null | { model: string; clip: string; png: Uint8Array; canvas: HTMLCanvasElement; grid: { cols: number; rows: number; frame_w: number; frame_h: number }; anim: Anim },
    credit: { author: ctx.defaultAuthor(), license: 'CC0-1.0', origin: 'human', source: '' } as Credit,
    /** The chosen model's clips, to say whether it has one for the sprite's animation. */
    clips: null as string[] | null,
  };

  const left = el('div', { style: 'flex:1 1 380px;min-width:300px' });
  const cv = el('canvas', { width: 260, height: 260, style: 'background:#0b0d12;border:1px solid var(--line);border-radius:8px' });
  const right = el('div', { style: 'flex:0 0 280px;position:sticky;top:0;align-self:flex-start' });
  const msg = el('div', { className: 'warn', style: 'margin-top:8px' });
  const dlg = el('div', { className: 'dlg' });
  const card = el('div', { className: 'card', style: 'max-width:820px' });
  dlg.append(card);
  let raf = 0;
  const close = () => {
    cancelAnimationFrame(raf);
    dlg.remove();
  };

  const newSheetId = () => `${st.id}-sheet`;
  /** The picture-of-frames sheet as it stands. */
  function pictureSheet(): { img: ImageBitmap; grid: { cols: number; rows: number; frame_w: number; frame_h: number }; anim: Anim } | string {
    const img = ctx.images().get(st.picture);
    if (!img) return 'Pick a picture (add yours with Add file…).';
    const f = parseFrames(st.frames, st.cols * st.rows);
    if (typeof f === 'string') return `Frames: ${f}.`;
    return { img, grid: { cols: st.cols, rows: st.rows, frame_w: Math.floor(img.width / st.cols), frame_h: Math.floor(img.height / st.rows) }, anim: { frames: f, fps: st.fps, loop: st.loop } };
  }

  function spec(): { s: PickupSpec; sheet: [string, J] | null; errors: string[] } {
    let sprite = { sheet: st.sheet, animation: st.anim };
    let sheet: [string, J] | null = null;
    const errors: string[] = [];
    let anims = (id: string) => sheets.find((x) => x.id === id)?.anims;
    let model = st.model || undefined;
    if (st.source === 'picture') {
      const p = pictureSheet();
      if (typeof p === 'string') errors.push(p);
      else {
        sprite = { sheet: newSheetId(), animation: 'idle' };
        sheet = [`assets/sheets/${newSheetId()}.json`, { schema: 1, id: newSheetId(), image: st.picture, grid: p.grid, animations: { idle: p.anim } }];
        anims = (id) => (id === newSheetId() ? ['idle'] : undefined);
      }
    } else if (st.source === 'model') {
      const r = st.rendered && st.rendered.model === st.model && st.rendered.clip === st.clip ? st.rendered : null;
      if (!r) errors.push(st.model ? 'Pick a clip and press Make sheet.' : 'Pick a model.');
      else {
        sprite = { sheet: newSheetId(), animation: r.clip };
        sheet = [`assets/sheets/${newSheetId()}.json`, { schema: 1, id: newSheetId(), image: `assets/sheets/${st.id}.png`, grid: r.grid, animations: { [r.clip]: r.anim } }];
        anims = (id) => (id === newSheetId() ? [r.clip] : undefined);
        model = st.model;
      }
      if (!st.credit.author.trim() || !st.credit.license.trim()) errors.push('Give the sheet’s author and license.');
    }
    const s: PickupSpec = {
      id: st.id,
      type: st.type,
      value: st.type === 'weapon' ? undefined : st.value,
      weapon: st.type === 'weapon' ? st.weapon : undefined,
      sprite,
      height: st.height,
      lifetime: st.lifetime,
      points: st.points,
      collect_sfx: st.sfx || undefined,
      model,
    };
    errors.push(...pickupProblems(s, anims));
    if (!editing && ctx.taken(st.id)) errors.unshift(`There is already a pickup ${st.id}: pick another id, or edit that one.`);
    if (sheet && sheets.some((x) => x.id === newSheetId()) && !(editing && E.sprite?.sheet === newSheetId())) errors.push(`There is already a sheet ${newSheetId()}: pick another id.`);
    return { s, sheet, errors };
  }

  async function pickModel(path: string) {
    st.model = path;
    st.info = null;
    st.clips = null;
    render();
    if (!path) return;
    try {
      st.info = await modelInfo(files.get(path)!);
      st.clips = st.info.clips.map((c) => c.name);
      st.clip = st.clips.includes(st.anim) ? st.anim : (st.clips.find((c) => /idle|spin|float/i.test(c)) ?? st.clips[0] ?? '');
      const c = ctx.credit(path);
      if (c) st.credit = { ...c };
    } catch (e) {
      msg.textContent = `${path} does not open as a model: ${e instanceof Error ? e.message : e}`;
    }
    render();
  }
  async function makeSheet() {
    if (!st.clip) return void (msg.textContent = 'Pick a clip.');
    msg.textContent = 'Rendering…';
    try {
      const r = await renderModelSheet(files.get(st.model)!, [{ name: st.clip, fps: st.fps }], 192);
      st.rendered = { model: st.model, clip: st.clip, png: r.png, canvas: r.canvas, grid: r.grid, anim: r.anims.get(st.clip)! };
      msg.textContent = '';
    } catch (e) {
      msg.textContent = `Could not render the model: ${e instanceof Error ? e.message : e}`;
    }
    render();
  }

  const t0 = performance.now();
  function draw() {
    raf = requestAnimationFrame(draw);
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, cv.width, cv.height);
    const t = (performance.now() - t0) / 1000;
    const fit = (w: number, h: number) => {
      const k = Math.min((cv.width - 20) / w, (cv.height - 20) / h);
      return { x: (cv.width - w * k) / 2, y: (cv.height - h * k) / 2, w: w * k, h: h * k };
    };
    const cell = (img: CanvasImageSource, grid: { cols: number; frame_w: number; frame_h: number }, a: Anim) => {
      const k = Math.floor(t * a.fps), n = a.frames[a.loop ? k % a.frames.length : Math.min(k, a.frames.length - 1)]!;
      const R = fit(grid.frame_w, grid.frame_h);
      g.drawImage(img, (n % grid.cols) * grid.frame_w, Math.floor(n / grid.cols) * grid.frame_h, grid.frame_w, grid.frame_h, R.x, R.y, R.w, R.h);
      return true;
    };
    let shown = false;
    if (st.source === 'sheet') {
      const sz = ctx.frameSize(st.sheet, st.anim);
      if (sz) {
        const R = fit(sz.w, sz.h);
        shown = ctx.drawFrame(g, st.sheet, st.anim, t, R.x, R.y, R.w, R.h);
      }
    } else if (st.source === 'picture') {
      const p = pictureSheet();
      if (typeof p !== 'string') shown = cell(p.img, p.grid, p.anim);
    } else if (st.rendered && st.rendered.model === st.model) shown = cell(st.rendered.canvas, st.rendered.grid, st.rendered.anim);
    if (!shown) {
      g.fillStyle = '#8a93a6';
      g.font = '13px system-ui';
      g.textAlign = 'center';
      g.fillText(st.source === 'model' ? 'Pick a model and press Make sheet' : 'Pick its sprite', cv.width / 2, cv.height / 2);
    }
  }

  function render() {
    left.replaceChildren();
    const idIn = el('input', { type: 'text', value: st.id, maxLength: 48, disabled: editing, title: editing ? 'Levels name the pickup by its id, so it stays' : '' });
    idIn.oninput = () => (idIn.value = idClean(idIn.value));
    idIn.onchange = () => ((st.id = idIn.value), render());
    left.append(el('h3', {}, 'Pickup'), field('id', idIn), field('type', choose(PICKUP_TYPES, st.type, (v) => ((st.type = v), render()))));
    if (st.type === 'weapon') {
      const w = ctx.weapons();
      left.append(w.length ? field('weapon', choose<string>(w.includes(st.weapon) ? w : [st.weapon, ...w], st.weapon, (v) => (st.weapon = v))) : el('p', { className: 'warn' }, 'The pack has no weapons (weapons.json).'));
    } else left.append(field('gives', numIn(st.value, (v) => (st.value = v), { min: 0 }), el('span', { className: 'hint' }, ` ${VALUE_LABEL[st.type]}`)));
    left.append(
      field('height', numIn(st.height, (v) => (st.height = v), { min: 0.01, max: 0.5, step: 0.01 }), el('span', { className: 'hint' }, '  of the picture, at middle depth (usual 0.08)')),
      field('lasts', numIn(st.lifetime, (v) => (st.lifetime = v), { min: 0.5, step: 0.5 }), el('span', { className: 'hint' }, ' s before it goes')),
      field('points', numIn(st.points, (v) => (st.points = v), { min: 0, step: 10 }), el('span', { className: 'hint' }, ' for taking it')),
      field('sound', choose<string>([['', '(none)'], ...ctx.sfx().map((x) => [x, x] as [string, string])], st.sfx, (v) => (st.sfx = v))),
      el('h3', {}, 'Sprite'),
      field(
        'from',
        choose<'sheet' | 'picture' | 'model'>(
          [
            ['sheet', 'an animation of a sheet the pack has'],
            ['picture', 'a new sheet, from a picture of frames'],
            ['model', 'a new sheet, rendered from a 3D model'],
          ],
          st.source,
          (v) => ((st.source = v), render()),
        ),
      ),
    );
    if (st.source === 'sheet') {
      const ids = sheets.map((x) => x.id);
      const anims = sheets.find((x) => x.id === st.sheet)?.anims ?? [];
      left.append(
        field('sheet', choose<string>(ids.includes(st.sheet) ? ids : [st.sheet, ...ids], st.sheet, (v) => ((st.sheet = v), (st.anim = sheets.find((x) => x.id === v)?.anims[0] ?? ''), render()))),
        field('animation', choose<string>(anims.includes(st.anim) ? anims : [st.anim, ...anims], st.anim, (v) => ((st.anim = v), render()))),
      );
    } else if (st.source === 'picture') {
      const lp = el('input', { type: 'checkbox', checked: st.loop });
      lp.onchange = () => (st.loop = lp.checked);
      const fr = el('input', { type: 'text', value: st.frames, style: 'width:120px', placeholder: '0-3' });
      fr.onchange = () => ((st.frames = fr.value), render());
      left.append(
        field('picture', choose<string>(pictures.length ? pictures : [''], st.picture, (v) => ((st.picture = v), render()))),
        field('cells', numIn(st.cols, (v) => ((st.cols = Math.max(1, Math.round(v))), render()), { min: 1, width: '60px' }), el('span', { className: 'hint' }, ' across, '), numIn(st.rows, (v) => ((st.rows = Math.max(1, Math.round(v))), render()), { min: 1, width: '60px' }), el('span', { className: 'hint' }, ' down')),
        field('frames', fr, numIn(st.fps, (v) => (st.fps = v), { min: 1, max: 60, width: '52px' }), el('span', { className: 'hint' }, 'fps'), el('label', { className: 'hint' }, lp, 'loops')),
        el('p', { className: 'hint' }, `Saved as a new sheet, ${newSheetId()}, with one animation, idle.`),
      );
    } else {
      left.append(field('model', choose<string>([['', '(pick a model)'], ...models.map((m) => [m, m] as [string, string])], st.model, (v) => void pickModel(v))));
      if (st.info) {
        const au = el('input', { type: 'text', value: st.credit.author });
        au.onchange = () => (st.credit.author = au.value);
        const li = el('input', { type: 'text', value: st.credit.license });
        li.onchange = () => (st.credit.license = li.value);
        left.append(
          field('clip', choose<string>(st.info.clips.map((c) => [c.name, `${c.name} (${c.duration.toFixed(2)} s${c.loop ? ', loops' : ''})`] as [string, string]), st.clip, (v) => ((st.clip = v), render())), numIn(st.fps, (v) => (st.fps = v), { min: 1, max: 30, width: '52px' }), el('span', { className: 'hint' }, 'fps')),
          el('div', { className: 'row', style: 'margin:6px 0' }, el('button', { className: 'primary', textContent: st.rendered?.model === st.model && st.rendered.clip === st.clip ? 'Make sheet again' : 'Make sheet', onclick: () => void makeSheet() })),
          el('p', { className: 'hint' }, `Saved as assets/sheets/${st.id}.png and a new sheet, ${newSheetId()}; the model then draws the pickup in world levels.`),
          field('sheet author', au),
          field('license', li),
        );
      }
    }
    if (st.source !== 'model') {
      // A model drawn in world levels in place of the sprite: it needs a clip named as the sprite's animation.
      const anim = st.source === 'picture' ? 'idle' : st.anim;
      left.append(
        field('3D model', choose<string>([['', '(none)'], ...models.map((m) => [m, m] as [string, string])], st.model, (v) => void pickModel(v))),
        el('p', { className: st.clips && st.model && !st.clips.includes(anim) ? 'warnline' : 'hint' }, st.clips && st.model && !st.clips.includes(anim) ? `${st.model} has no clip named ${anim}, so it would not play: give it one, or pick none.` : 'Drawn in world levels in place of the sprite, with a clip named as the sprite’s animation.'),
      );
    }
    right.replaceChildren(el('h3', {}, 'Preview'), cv, el('p', { className: 'hint' }, 'A shot anywhere on its frame takes it.'));
    const { errors } = spec();
    msg.textContent = msg.textContent === 'Rendering…' ? msg.textContent : errors.join(' ');
  }

  function save() {
    const { s, sheet, errors } = spec();
    if (errors.length) return void (msg.textContent = errors.join(' '));
    const png = st.source === 'model' && st.rendered ? { path: `assets/sheets/${st.id}.png`, bytes: st.rendered.png, credit: { ...st.credit, source: st.credit.source || `rendered from ${st.model}` } } : null;
    close();
    ctx.save(pickupEntry(s, existing?.entry), sheet, png, s.id, editing);
  }

  card.append(
    el(
      'div',
      { className: 'row', style: 'align-items:center' },
      el('h1', {}, editing ? `Edit pickup ${st.id}` : 'New pickup'),
      targetPicker(ctx.actors(), ctx.pickups(), editing ? `pickup:${st.id}` : 'new-pickup', (t) => (close(), ctx.open(t))),
    ),
    el(
      'p',
      {},
      editing
        ? `${existing!.own ? '' : 'This is the core library’s pickup: saving puts the pack’s own copy in its pickups.json, which replaces it in this pack only. '}Settings this form does not show (its effect) are kept.`
        : 'Health, armor, a weapon, grenades or points, taken by shooting it. Save adds it to the pack’s pickups.json and the palette.',
    ),
    el('div', { style: 'display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start' }, left, right),
    msg,
    el('div', { className: 'row', style: 'margin-top:10px' }, el('button', { className: 'primary', textContent: editing ? 'Save' : 'Create', onclick: save }), el('button', { textContent: 'Cancel', onclick: close })),
  );
  document.body.append(dlg);
  render();
  draw();
  if (st.model) void pickModel(st.model);
}
