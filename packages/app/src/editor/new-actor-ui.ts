// The New actor dialog: a sprite sheet made from a 3D model's clips (rendered here) or from a picture of
// frames, the actor's animations, hit zones drawn on its frame, and its health, points, movement and
// attack. Create writes the sheet, the actor (and a rendered picture, with its credit) into the pack.
import type { PackFiles } from '../packio.ts';
import type { Credit } from './assets.ts';
import { actorFiles, fitBox, KINDS, parseFrames, problems, ROLES, type ActorSpec, type AnimSpec, type Kind, type Role, type ZoneSpec } from './new-actor.ts';
import { modelInfo, renderModelSheet, type ModelInfo } from './model-sheet.ts';

export interface NewActorCtx {
  /** The pack with the core library: models and pictures to pick from. */
  view(): PackFiles;
  /** Decoded pictures of the view, by path. */
  images(): Map<string, ImageBitmap>;
  /** A file's credit in the pack's (or core's) manifest. */
  credit(file: string): Credit | undefined;
  defaultAuthor(): string;
  /** Whether the pack (or core) already has an actor of this id. */
  taken(id: string): boolean;
  /** Writes the files; a rendered picture comes with its credit. Then the actor is offered for placing. */
  create(json: [string, object][], png: { path: string; bytes: Uint8Array; credit: Credit } | null, actorId: string): void;
}

const ROLE_HINT: Record<Role, string> = {
  idle: 'standing (needed)',
  spawn: 'appearing',
  attack: 'shooting',
  hit: 'hit but still up',
  die: 'going down',
  move_left: 'moving left',
  move_right: 'moving right',
  move_toward: 'coming nearer',
  move_away: 'going away',
  crouch: 'crouched',
  flee: 'running off',
};
/** A model's clip that seems to be for a role, by its name. */
const GUESS: Record<Role, RegExp> = {
  idle: /idle|stand/i,
  spawn: /spawn|appear/i,
  attack: /attack|fire|shoot/i,
  hit: /hit|pain|flinch/i,
  die: /die|death|dead/i,
  move_left: /left/i,
  move_right: /right/i,
  move_toward: /toward|forward/i,
  move_away: /away|back/i,
  crouch: /crouch|duck/i,
  flee: /flee/i,
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'style') n.setAttribute('style', String(v));
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  n.append(...kids);
  return n;
}
const field = (name: string, ...c: (Node | string)[]) => el('label', { className: 'field' }, el('span', {}, name), el('div', {}, ...c));
function numIn(v: number, set: (v: number) => void, o: { min?: number; max?: number; step?: number; width?: string } = {}) {
  const i = el('input', { type: 'number', value: String(v), step: String(o.step ?? 1), style: `width:${o.width ?? '80px'}` });
  if (o.min !== undefined) i.min = String(o.min);
  if (o.max !== undefined) i.max = String(o.max);
  i.onchange = () => {
    const n = Number(i.value);
    if (Number.isFinite(n)) set(n);
  };
  return i;
}
function choose<T extends string>(opts: readonly T[] | [T, string][], v: T, set: (v: T) => void) {
  const s = el('select');
  for (const o of opts) {
    const [val, label] = Array.isArray(o) ? o : [o, o];
    s.append(el('option', { value: val }, label));
  }
  s.value = v;
  s.onchange = () => set(s.value as T);
  return s;
}

type RoleRow = { clip: string; fps: number; frames: string; loop: boolean };

export function openNewActor(ctx: NewActorCtx) {
  const files = ctx.view();
  const models = [...files.keys()].filter((f) => f.endsWith('.glb')).sort();
  const pictures = [...files.keys()].filter((f) => /\.(png|webp|jpg)$/.test(f) && ctx.images().has(f)).sort((a, b) => Number(!a.startsWith('assets/sheets/')) - Number(!b.startsWith('assets/sheets/')) || a.localeCompare(b));
  let id = 'my-actor';
  for (let k = 2; ctx.taken(id); k++) id = `my-actor-${k}`;
  const st = {
    id,
    name: '',
    kind: 'enemy' as Kind,
    health: 2,
    points: 100,
    movement: 'walk' as ActorSpec['movement'],
    height: 0.3,
    feet: true,
    attack: { delay: 1.5, damage: 10, accuracy: 0.8 },
    source: (models.length ? 'model' : 'picture') as 'model' | 'picture',
    model: '',
    info: null as ModelInfo | null,
    picture: pictures[0] ?? '',
    cols: 4,
    rows: 1,
    roles: Object.fromEntries(ROLES.map((r) => [r, { clip: '', fps: 12, frames: r === 'idle' ? '0' : '', loop: r === 'idle' || r.startsWith('move') }])) as Record<Role, RoleRow>,
    /** A sheet rendered from the model: its picture and what it holds. */
    rendered: null as null | { model: string; png: Uint8Array; canvas: HTMLCanvasElement; grid: ActorSpec['grid']; anims: Map<string, AnimSpec> },
    credit: { author: ctx.defaultAuthor(), license: 'CC0-1.0', origin: 'human', source: '' } as Credit,
    zones: [] as ZoneSpec[],
    selZone: -1,
    preview: 'idle' as Role,
    playing: true,
    shape: 'rect' as ZoneSpec['shape'],
  };

  const left = el('div', { style: 'flex:1 1 380px;min-width:300px' });
  const cv = el('canvas', { width: 320, height: 400, style: 'background:#0b0d12;border:1px solid var(--line);border-radius:8px;cursor:crosshair;touch-action:none' });
  const right = el('div', { style: 'flex:0 0 330px;position:sticky;top:0;align-self:flex-start' });
  const msg = el('div', { className: 'warn', style: 'margin-top:8px' });
  const dlg = el('div', { className: 'dlg' });
  const card = el('div', { className: 'card', style: 'max-width:1000px' });
  dlg.append(card);
  let raf = 0;
  const close = () => {
    cancelAnimationFrame(raf);
    dlg.remove();
  };

  /** The sheet as it stands: picture, grid and the animation for each role given. */
  function sheetNow(): { img: CanvasImageSource | null; grid: ActorSpec['grid'] | null; anims: Partial<Record<Role, AnimSpec>>; errors: string[] } {
    const anims: Partial<Record<Role, AnimSpec>> = {};
    const errors: string[] = [];
    if (st.source === 'model') {
      const r = st.rendered && st.rendered.model === st.model ? st.rendered : null;
      if (!r) return { img: null, grid: null, anims, errors: [st.model ? 'Press Make sheet to render the model’s clips.' : 'Pick a model.'] };
      for (const role of ROLES) {
        const a = st.roles[role].clip && r.anims.get(st.roles[role].clip);
        if (a) anims[role] = a;
        else if (st.roles[role].clip) errors.push(`The sheet has no ${st.roles[role].clip}: press Make sheet again.`);
      }
      return { img: r.canvas, grid: r.grid, anims, errors };
    }
    const bmp = ctx.images().get(st.picture);
    if (!bmp) return { img: null, grid: null, anims, errors: ['Pick a picture of frames (add yours with Add file…).'] };
    const grid = { cols: st.cols, rows: st.rows, frame_w: Math.floor(bmp.width / st.cols), frame_h: Math.floor(bmp.height / st.rows) };
    for (const role of ROLES) {
      const row = st.roles[role];
      if (!row.frames.trim()) continue;
      const f = parseFrames(row.frames, st.cols * st.rows);
      if (typeof f === 'string') errors.push(`${role}: ${f}`);
      else anims[role] = { name: role, frames: f, fps: row.fps, loop: row.loop };
    }
    return { img: bmp, grid, anims, errors };
  }

  function spec(): { s: ActorSpec; errors: string[] } {
    const sh = sheetNow();
    const s: ActorSpec = {
      id: st.id,
      name: st.name || undefined,
      kind: st.kind,
      image: st.source === 'model' ? `assets/sheets/${st.id}.png` : st.picture,
      grid: sh.grid ?? { cols: 1, rows: 1, frame_w: 1, frame_h: 1 },
      anims: sh.anims,
      height: st.height,
      anchor: st.feet ? [0.5, 1] : [0.5, 0.5],
      health: st.health,
      points: st.points,
      movement: st.movement,
      attack: st.kind === 'enemy' || st.kind === 'boss' ? st.attack : undefined,
      zones: st.zones,
      model: st.source === 'model' ? st.model : undefined,
    };
    const errors = [...sh.errors, ...problems(s)];
    if (ctx.taken(st.id)) errors.unshift(`There is already an actor ${st.id}: pick another id.`);
    if (st.source === 'model' && (!st.credit.author.trim() || !st.credit.license.trim())) errors.push('Give the sheet’s author and license (taken from the model’s, when it has one).');
    return { s, errors };
  }

  async function pickModel(path: string) {
    st.model = path;
    st.info = null;
    render();
    if (!path) return;
    try {
      st.info = await modelInfo(files.get(path)!);
      const c = ctx.credit(path);
      if (c) st.credit = { ...c };
      for (const role of ROLES) {
        // A death clip is only ever die's (die-forward is not coming forward), and a sideways walk not toward.
        const clip = st.info.clips.find((x) => GUESS[role].test(x.name) && (role === 'die') === GUESS.die.test(x.name) && !(role === 'move_toward' && /left|right|away/i.test(x.name)));
        st.roles[role].clip = clip?.name ?? '';
      }
    } catch (e) {
      msg.textContent = `${path} does not open as a model: ${e instanceof Error ? e.message : e}`;
    }
    render();
  }

  async function makeSheet() {
    const want = [...new Set(ROLES.map((r) => st.roles[r].clip).filter(Boolean))].map((name) => ({ name, fps: st.roles[ROLES.find((r) => st.roles[r].clip === name)!].fps }));
    if (!want.length) return void (msg.textContent = 'Pick a clip for idle at least.');
    msg.textContent = 'Rendering…';
    try {
      const r = await renderModelSheet(files.get(st.model)!, want);
      st.rendered = { model: st.model, ...r };
      if (!st.zones.length) fitZone();
      msg.textContent = '';
    } catch (e) {
      msg.textContent = `Could not render the model: ${e instanceof Error ? e.message : e}`;
    }
    render();
  }

  /** Frame `cell` of the sheet, drawn into a canvas of its own size. */
  function frameCanvas(img: CanvasImageSource, grid: ActorSpec['grid'], cell: number) {
    const c = el('canvas', { width: grid.frame_w, height: grid.frame_h });
    c.getContext('2d')!.drawImage(img, (cell % grid.cols) * grid.frame_w, Math.floor(cell / grid.cols) * grid.frame_h, grid.frame_w, grid.frame_h, 0, 0, grid.frame_w, grid.frame_h);
    return c;
  }
  /** A body zone round the visible pixels of the idle frame. */
  function fitZone() {
    const sh = sheetNow();
    const a = sh.anims.idle;
    if (!sh.img || !sh.grid || !a) return void (msg.textContent = 'Give an idle animation first.');
    const c = frameCanvas(sh.img, sh.grid, a.frames[0]!);
    const box = fitBox(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (!box) return void (msg.textContent = 'The idle frame is empty.');
    const at = st.zones.findIndex((z) => z.name === 'body');
    const z: ZoneSpec = { name: 'body', shape: 'rect', box };
    if (at >= 0) st.zones[at] = { ...st.zones[at]!, box };
    else st.zones.push(z);
    render();
  }

  // ---------- The frame and its zones ----------
  let drag: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const rectOf = (grid: ActorSpec['grid']) => {
    const k = Math.min((cv.width - 20) / grid.frame_w, (cv.height - 20) / grid.frame_h);
    const w = grid.frame_w * k, h = grid.frame_h * k;
    return { x: (cv.width - w) / 2, y: (cv.height - h) / 2, w, h };
  };
  const toFrame = (e: PointerEvent) => {
    const sh = sheetNow();
    if (!sh.grid) return null;
    const R = rectOf(sh.grid), b = cv.getBoundingClientRect();
    const px = ((e.clientX - b.left) / b.width) * cv.width, py = ((e.clientY - b.top) / b.height) * cv.height;
    return { x: Math.min(1, Math.max(0, (px - R.x) / R.w)), y: Math.min(1, Math.max(0, (py - R.y) / R.h)) };
  };
  cv.onpointerdown = (e) => {
    const p = toFrame(e);
    if (!p) return;
    cv.setPointerCapture(e.pointerId);
    drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
  };
  cv.onpointermove = (e) => {
    const p = drag && toFrame(e);
    if (p) Object.assign(drag!, { x1: p.x, y1: p.y });
  };
  cv.onpointerup = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    const w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
    if (w < 0.02 || h < 0.02) {
      // A click: pick the smallest zone under it (a head inside a body).
      const under = st.zones.map((z, i) => ({ z, i })).filter(({ z }) => Math.abs(d.x0 - z.box[0]) <= z.box[2] / 2 && Math.abs(d.y0 - z.box[1]) <= z.box[3] / 2);
      under.sort((a, b) => a.z.box[2] * a.z.box[3] - b.z.box[2] * b.z.box[3]);
      st.selZone = under[0]?.i ?? -1;
      return render();
    }
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const used = new Set(st.zones.map((z) => z.name));
    const name = ['body', 'head', 'legs', 'arm'].find((n) => !used.has(n)) ?? `zone-${st.zones.length + 1}`;
    st.zones.push({ name, shape: st.shape, box: [r((d.x0 + d.x1) / 2), r((d.y0 + d.y1) / 2), r(w), r(h)], ...(name === 'head' ? { damage_mult: 2, score_mult: 2 } : {}) });
    st.selZone = st.zones.length - 1;
    render();
  };
  const t0 = performance.now();
  function draw() {
    raf = requestAnimationFrame(draw);
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, cv.width, cv.height);
    const sh = sheetNow();
    const a = sh.anims[st.preview] ?? sh.anims.idle;
    if (!sh.img || !sh.grid || !a) {
      g.fillStyle = '#8a93a6';
      g.font = '13px system-ui';
      g.textAlign = 'center';
      g.fillText(st.source === 'model' ? 'Pick a model and press Make sheet' : 'Pick a picture and give idle frames', cv.width / 2, cv.height / 2);
      return;
    }
    const R = rectOf(sh.grid);
    const secs = st.playing ? (performance.now() - t0) / 1000 : 0;
    const k = Math.floor(secs * a.fps);
    const cell = a.frames[a.loop ? k % a.frames.length : Math.min(k % (a.frames.length + 6), a.frames.length - 1)]!;
    g.strokeStyle = '#2a3140';
    g.strokeRect(R.x, R.y, R.w, R.h);
    g.drawImage(sh.img, (cell % sh.grid.cols) * sh.grid.frame_w, Math.floor(cell / sh.grid.cols) * sh.grid.frame_h, sh.grid.frame_w, sh.grid.frame_h, R.x, R.y, R.w, R.h);
    const zone = (box: number[], shape: string, on: boolean) => {
      const [cx, cy, w, h] = box as [number, number, number, number];
      g.strokeStyle = on ? '#ffd36b' : '#5fd0ff';
      g.lineWidth = on ? 2 : 1.5;
      g.beginPath();
      if (shape === 'ellipse') g.ellipse(R.x + cx * R.w, R.y + cy * R.h, (w * R.w) / 2, (h * R.h) / 2, 0, 0, Math.PI * 2);
      else g.rect(R.x + (cx - w / 2) * R.w, R.y + (cy - h / 2) * R.h, w * R.w, h * R.h);
      g.stroke();
    };
    st.zones.forEach((z, i) => zone(z.box, z.shape, i === st.selZone));
    if (drag) zone([(drag.x0 + drag.x1) / 2, (drag.y0 + drag.y1) / 2, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)], st.shape, true);
    // The anchor: where it stands.
    g.fillStyle = '#ffd36b';
    g.beginPath();
    g.arc(R.x + R.w / 2, R.y + (st.feet ? R.h : R.h / 2), 4, 0, Math.PI * 2);
    g.fill();
  }

  // ---------- The form ----------
  function render() {
    const sh = sheetNow();
    left.replaceChildren();
    const idIn = el('input', { type: 'text', value: st.id, maxLength: 48 });
    idIn.oninput = () => (idIn.value = idIn.value.toLowerCase().replace(/[^a-z0-9_-]/g, '_'));
    idIn.onchange = () => ((st.id = idIn.value), render());
    const nameIn = el('input', { type: 'text', value: st.name, placeholder: '(optional)' });
    nameIn.onchange = () => (st.name = nameIn.value.trim());
    left.append(
      el('h3', {}, 'Actor'),
      field('id', idIn),
      field('name', nameIn),
      field('kind', choose(KINDS, st.kind, (v) => ((st.kind = v), render()))),
      el('p', { className: 'hint' }, { enemy: 'Shoots back; a scene waits for it.', boss: 'A big enemy with a health bar.', target: 'Shot for points; never shoots back (paper, steel).', friendly: 'Must not be shot.', object: 'A thing that can be shot, such as a barrel.' }[st.kind]),
      field('health', numIn(st.health, (v) => (st.health = v), { min: 1 }), el('span', { className: 'hint' }, '  body hits to go down'), numIn(st.points, (v) => (st.points = v), { min: 0, step: 10 }), el('span', { className: 'hint' }, ' points')),
      field('moves', choose<ActorSpec['movement']>(['none', 'walk', 'run', 'fly'], st.movement, (v) => ((st.movement = v), v === 'fly' && st.feet && ((st.feet = false), 0), render()))),
      field('height', numIn(st.height, (v) => (st.height = v), { min: 0.02, max: 1, step: 0.01 }), el('span', { className: 'hint' }, '  of the picture, at middle depth (a person 0.3)')),
      field('stands on', choose<'feet' | 'middle'>([['feet', 'its feet (bottom of the frame)'], ['middle', 'its middle (a flyer)']], st.feet ? 'feet' : 'middle', (v) => (st.feet = v === 'feet'))),
    );
    if (st.kind === 'enemy' || st.kind === 'boss')
      left.append(
        field(
          'attack',
          numIn(st.attack.delay, (v) => (st.attack.delay = v), { min: 0.1, step: 0.1, width: '64px' }),
          el('span', { className: 'hint' }, ' s aim, '),
          numIn(st.attack.damage, (v) => (st.attack.damage = v), { min: 0, width: '60px' }),
          el('span', { className: 'hint' }, ' damage, '),
          numIn(st.attack.accuracy, (v) => (st.attack.accuracy = v), { min: 0, max: 1, step: 0.05, width: '64px' }),
          el('span', { className: 'hint' }, ' accuracy'),
        ),
      );

    left.append(el('h3', {}, 'Sprite sheet'), field('made from', choose<'model' | 'picture'>([['model', 'a 3D model (rendered here)'], ['picture', 'a picture of frames']], st.source, (v) => ((st.source = v), render()))));
    if (st.source === 'model') {
      if (!models.length) left.append(el('p', { className: 'warn' }, 'The pack has no 3D models. Add a .glb with Add file…, or make the sheet from a picture.'));
      const ms = choose<string>([['', '(pick a model)'], ...models.map((m) => [m, m] as [string, string])], st.model, (v) => void pickModel(v));
      left.append(field('model', ms), el('p', { className: 'hint' }, 'Each frame is the model at that moment of its clip, from the front, lit as the built-in sheets are, so the sprite and the model match. See docs/enemy-models.md for making one.'));
      if (st.info) {
        const opts: [string, string][] = [['', '—'], ...st.info.clips.map((c) => [c.name, `${c.name} (${c.duration.toFixed(2)} s${c.loop ? ', loops' : ''})`] as [string, string])];
        for (const role of ROLES) {
          const row = st.roles[role];
          const cs = choose<string>(opts, row.clip, (v) => ((row.clip = v), render()));
          cs.style.width = '190px';
          left.append(field(role, cs, numIn(row.fps, (v) => (row.fps = v), { min: 1, max: 30, width: '56px' }), el('span', { className: 'hint' }, ` fps · ${ROLE_HINT[role]}`)));
        }
        const au = el('input', { type: 'text', value: st.credit.author });
        au.onchange = () => (st.credit.author = au.value);
        const li = el('input', { type: 'text', value: st.credit.license });
        li.onchange = () => (st.credit.license = li.value);
        left.append(
          el('div', { className: 'row', style: 'margin:6px 0' }, el('button', { className: 'primary', textContent: st.rendered?.model === st.model ? 'Make sheet again' : 'Make sheet', onclick: () => void makeSheet() })),
          sh.grid ? el('p', { className: 'hint' }, `${sh.grid.cols} × ${sh.grid.rows} cells of ${sh.grid.frame_w} × ${sh.grid.frame_h} pixels, saved as assets/sheets/${st.id}.png.`) : '',
          field('sheet author', au),
          field('license', li),
        );
      }
    } else {
      if (!pictures.length) left.append(el('p', { className: 'warn' }, 'The pack has no pictures. Add a picture of frames with Add file….'));
      left.append(
        field('picture', choose<string>(pictures.length ? pictures : [''], st.picture, (v) => ((st.picture = v), render()))),
        field('cells', numIn(st.cols, (v) => ((st.cols = Math.max(1, Math.round(v))), render()), { min: 1, width: '60px' }), el('span', { className: 'hint' }, ' across, '), numIn(st.rows, (v) => ((st.rows = Math.max(1, Math.round(v))), render()), { min: 1, width: '60px' }), el('span', { className: 'hint' }, ' down')),
        sh.grid ? el('p', { className: 'hint' }, `Each frame is ${sh.grid.frame_w} × ${sh.grid.frame_h} pixels. Frames count from 0, left to right, then down; write them as 0-3, 8.`) : '',
      );
      for (const role of ROLES) {
        const row = st.roles[role];
        const f = el('input', { type: 'text', value: row.frames, placeholder: ROLE_HINT[role], style: 'width:140px' });
        f.onchange = () => ((row.frames = f.value), render());
        const lp = el('input', { type: 'checkbox', checked: row.loop });
        lp.onchange = () => (row.loop = lp.checked);
        left.append(field(role, f, numIn(row.fps, (v) => (row.fps = v), { min: 1, max: 30, width: '56px' }), el('span', { className: 'hint' }, ' fps '), el('label', {}, lp, ' loops')));
      }
    }

    // The preview and zones.
    right.replaceChildren();
    const roles = ROLES.filter((r) => sh.anims[r]);
    right.append(
      el('h3', {}, 'Hit zones'),
      el('p', { className: 'hint' }, 'Drag on the frame to draw a zone (a head inside the body too); click one to pick it. Shots are judged by these zones on every frame, so cover the body as it moves.'),
      cv,
      el(
        'div',
        { className: 'row', style: 'margin:6px 0;gap:6px;align-items:center' },
        roles.length ? choose<Role>(roles, roles.includes(st.preview) ? st.preview : 'idle', (v) => (st.preview = v)) : '',
        el('label', {}, Object.assign(el('input', { type: 'checkbox', checked: st.playing }), { onchange: (e: Event) => (st.playing = (e.target as HTMLInputElement).checked) }), ' play'),
        choose<ZoneSpec['shape']>([['rect', 'draw boxes'], ['ellipse', 'draw ellipses']], st.shape, (v) => (st.shape = v)),
        el('button', { className: 'small', textContent: 'Fit body', title: 'A body zone round the idle frame', onclick: fitZone }),
      ),
    );
    st.zones.forEach((z, i) => {
      const nm = el('input', { type: 'text', value: z.name, style: 'width:60px' });
      nm.onchange = () => (z.name = nm.value.trim() || z.name);
      const weak = el('input', { type: 'checkbox', checked: !!z.weak, title: 'A weak point: hits here count for a boss’s weak-point bonus' });
      weak.onchange = () => (z.weak = weak.checked || undefined);
      right.append(
        el(
          'div',
          { className: 'row', style: `gap:4px;align-items:center;margin:2px 0;${i === st.selZone ? 'outline:1px solid #ffd36b;border-radius:4px' : ''}`, onclick: () => ((st.selZone = i), 0) },
          nm,
          choose<ZoneSpec['shape']>(['rect', 'ellipse'], z.shape, (v) => (z.shape = v)),
          el('span', { className: 'hint' }, '×dmg'),
          numIn(z.damage_mult ?? 1, (v) => (z.damage_mult = v), { min: 0, step: 0.5, width: '42px' }),
          el('span', { className: 'hint' }, '×pts'),
          numIn(z.score_mult ?? 1, (v) => (z.score_mult = v), { min: 0, step: 0.5, width: '42px' }),
          el('label', { className: 'hint' }, weak, 'weak'),
          el('button', { className: 'small', textContent: '×', title: 'Remove', onclick: () => (st.zones.splice(i, 1), (st.selZone = -1), render()) }),
        ),
      );
    });
    const { errors } = spec();
    msg.textContent = msg.textContent === 'Rendering…' ? msg.textContent : errors.join(' ');
  }

  function create() {
    const { s, errors } = spec();
    if (errors.length) return void (msg.textContent = errors.join(' '));
    const out = actorFiles(s);
    const png = st.source === 'model' && st.rendered ? { path: s.image, bytes: st.rendered.png, credit: { ...st.credit, source: st.credit.source || `rendered from ${st.model}` } } : null;
    close();
    ctx.create(
      [
        [out.sheetPath, out.sheet],
        [out.actorPath, out.actor],
      ],
      png,
      s.id,
    );
  }

  card.append(
    el('h1', {}, 'New actor'),
    el('p', {}, 'An enemy, target, friendly or object of your own: its sprite sheet, animations, hit zones and the rest. Create adds it to the palette. Finer settings (sounds, drops, explosions, zones per pose) are in its file, actors/<id>.json.'),
    el('div', { style: 'display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start' }, left, right),
    msg,
    el('div', { className: 'row', style: 'margin-top:10px' }, el('button', { className: 'primary', textContent: 'Create', onclick: create }), el('button', { textContent: 'Cancel', onclick: close })),
  );
  document.body.append(dlg);
  render();
  draw();
  if (st.source === 'model' && models.length === 1) void pickModel(models[0]!);
}
