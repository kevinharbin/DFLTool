// The actor dialog, for a new actor or one the pack already has: a sprite sheet made from a 3D model's clips
// (rendered here) or from a picture of frames, the sheet's animations and the one each role plays, hit zones
// drawn on the frame (for all poses, crouched, or one role), the actor's health, points, movement and attack,
// and its finer settings (actor-more.ts). Saving writes the sheet, the actor (and a rendered picture, with
// its credit) into the pack. An existing actor keeps anything else its file has.
import type { PackFiles } from '../packio.ts';
import type { Credit } from './assets.ts';
import { actorFiles, fitBox, framesText, KINDS, MOVES, namesOf, parseFrames, pickMore, POSES, problems, ROLES, type ActorSpec, type Anim, type Kind, type Pose, type Role, type ZoneSpec } from './new-actor.ts';
import { moreSettings, type MoreRefs } from './actor-more.ts';
import { modelInfo, renderModelSheet, type ModelInfo } from './model-sheet.ts';
import { cellAt, choose, creditFields, renderedCredit, drawCell, el, field, fitRect, gridOf, idClean, numIn, targetPicker, type FormTarget } from './form-kit.ts';

type J = Record<string, unknown>;

/** An actor the pack has (its own or the core library's), to edit. */
export interface Existing {
  actorPath: string;
  actor: J;
  /** Its sheet's file and JSON, when found. */
  sheetPath?: string;
  sheet?: J;
  /** Whether the actor file is the pack's own (else core's: saving makes the pack's own copy). */
  own: boolean;
  /** Other actors that use the same sheet: changing its animations changes them too. */
  sharedWith: string[];
}

export interface ActorCtx {
  /** The pack with the core library: models and pictures to pick from. */
  view(): PackFiles;
  /** Decoded pictures of the view, by path. */
  images(): Map<string, ImageBitmap>;
  /** A file's credit in the pack's (or core's) manifest. */
  credit(file: string): Credit | undefined;
  defaultAuthor(): string;
  /** Whether the pack (or core) already has an actor of this id. */
  taken(id: string): boolean;
  /** The actors and pickups that can be edited, by id. */
  actors(): string[];
  pickups(): string[];
  /** Opens the dialog on something else (the picker at its top). */
  open(t: FormTarget): void;
  /** Sounds, particle effects, pickups and projectile actors, for More settings. */
  refs(): MoreRefs;
  /** Writes the files (only those that changed); a rendered picture comes with its credit. */
  save(json: [string, J][], png: { path: string; bytes: Uint8Array; credit: Credit } | null, actorId: string, editing: boolean): void;
}

const ROLE_HINT: Record<Role, string> = {
  idle: 'standing (needed)',
  spawn: 'appearing',
  attack: 'shooting',
  hit: 'hit but still up',
  die: 'going down',
  move: 'moving, when no direction has its own',
  move_left: 'moving left',
  move_right: 'moving right',
  move_toward: 'coming nearer',
  move_away: 'going away',
  crouch: 'crouched',
  rise: 'standing up from cover',
  sink: 'ducking back into cover',
  flee: 'running off',
};
/** A model's clip that seems to be for a role, by its name. */
const GUESS: Record<Role, RegExp> = {
  idle: /idle|stand$/i,
  spawn: /spawn|appear/i,
  attack: /attack|fire|shoot/i,
  hit: /hit|pain|flinch/i,
  die: /die|death|dead/i,
  move: /(^|-)(move|walk|run)$/i,
  move_left: /left/i,
  move_right: /right/i,
  move_toward: /toward|forward/i,
  move_away: /away|back/i,
  crouch: /crouch|duck/i,
  rise: /rise|stand-?up/i,
  sink: /sink/i,
  flee: /flee/i,
};

/** A sheet animation as the form edits it: frames as typed. */
type AnimRow = { name: string; frames: string; fps: number; loop: boolean };

/** Opens the dialog: a new actor, or `existing` to edit. */
export function openActorForm(ctx: ActorCtx, existing?: Existing | null) {
  const files = ctx.view();
  const models = [...files.keys()].filter((f) => f.endsWith('.glb')).sort();
  const pictures = [...files.keys()].filter((f) => /\.(png|webp|jpg)$/.test(f) && ctx.images().has(f)).sort((a, b) => Number(!a.startsWith('assets/sheets/')) - Number(!b.startsWith('assets/sheets/')) || a.localeCompare(b));
  const editing = !!existing;
  const A = (existing?.actor ?? {}) as J & { sprite?: J; animations?: Record<string, string | string[]>; attack?: J; movement?: J; zones?: ZoneSpec[] };
  const S = existing?.sheet as (J & { grid?: ActorSpec['grid']; animations?: Record<string, Anim>; image?: string }) | undefined;
  /** A sheet that lists its frames one by one (no grid): the dialog leaves it as it is. */
  const sheetLocked = editing && (!S || !S.grid);
  let id = 'my-actor';
  for (let k = 2; !editing && ctx.taken(id); k++) id = `my-actor-${k}`;
  const anchor = (A.sprite?.anchor as [number, number] | undefined) ?? [0.5, 1];
  const st = {
    id: editing ? String(A.id) : id,
    name: (A.name as string | undefined) ?? '',
    kind: ((A.kind as Kind | undefined) ?? 'enemy') as Kind,
    health: (A.health as number | undefined) ?? 2,
    points: (A.points as number | undefined) ?? 100,
    movement: ((A.movement?.type as ActorSpec['movement'] | undefined) ?? (editing ? 'none' : 'walk')) as ActorSpec['movement'],
    height: (A.sprite?.height as number | undefined) ?? 0.3,
    anchor,
    attack: { delay: (A.attack?.delay as number) ?? 1.5, damage: (A.attack?.damage as number) ?? 10, accuracy: (A.attack?.accuracy as number) ?? 0.8 },
    source: (editing || !models.length ? 'picture' : 'model') as 'model' | 'picture',
    model: (A.model as string | undefined) ?? '',
    info: null as ModelInfo | null,
    picture: S?.image ?? pictures[0] ?? '',
    cols: S?.grid?.cols ?? 4,
    rows: S?.grid?.rows ?? 1,
    /** The sheet's own cell size, kept until the cells across or down change. */
    cell: S?.grid ? { w: S.grid.frame_w, h: S.grid.frame_h } : (null as null | { w: number; h: number }),
    anims: (S?.animations ? Object.entries(S.animations).map(([name, a]) => ({ name, frames: framesText(a.frames), fps: a.fps ?? 12, loop: !!a.loop })) : [{ name: 'idle', frames: '0', fps: 12, loop: true }]) as AnimRow[],
    roleAnim: Object.fromEntries(ROLES.map((r) => [r, namesOf(A.animations?.[r] ?? (editing ? undefined : r === 'idle' ? 'idle' : undefined))])) as Record<Role, string[]>,
    /** Model clips for each role, and their frames per second, for Make sheet. */
    clips: Object.fromEntries(ROLES.map((r) => [r, { clip: '', fps: 12 }])) as Record<Role, { clip: string; fps: number }>,
    /** A sheet rendered from the model: its picture and what it holds. */
    rendered: null as null | { model: string; png: Uint8Array; canvas: HTMLCanvasElement; grid: ActorSpec['grid']; anims: Map<string, { frames: number[]; fps: number; loop: boolean }> },
    credit: { author: ctx.defaultAuthor(), license: 'CC0-1.0', origin: 'human', source: '' } as Credit,
    zones: [] as ZoneSpec[],
    /** Zones for all poses (''), crouched, and each role with its own (pose_zones); st.zones is the set being edited. */
    zoneSets: {
      '': (A.zones ? JSON.parse(JSON.stringify(A.zones)) : []) as ZoneSpec[],
      ...(A.crouch_zones ? { crouch: JSON.parse(JSON.stringify(A.crouch_zones)) } : {}),
      ...(A.pose_zones ? JSON.parse(JSON.stringify(A.pose_zones)) : {}),
    } as Record<string, ZoneSpec[] | undefined>,
    zoneKey: '' as '' | 'crouch' | Pose,
    more: pickMore(A),
    moreOpen: { v: false },
    selZone: -1,
    preview: 'idle' as Role,
    playing: true,
    shape: 'rect' as 'rect' | 'ellipse',
  };

  st.zones = st.zoneSets['']!;
  /** The role whose frame shows while zones of a key are drawn. */
  const zoneRole = (k: typeof st.zoneKey): Role => (k === '' ? 'idle' : k);
  const left = el('div', { style: 'flex:1 1 380px;min-width:300px' });
  const cv = el('canvas', { width: 360, height: 400, style: 'background:#0b0d12;border:1px solid var(--line);border-radius:8px;cursor:crosshair;touch-action:none' });
  const right = el('div', { style: 'flex:0 0 370px;position:sticky;top:0;align-self:flex-start' });
  const msg = el('div', { className: 'warn', style: 'margin-top:8px' });
  const dlg = el('div', { className: 'dlg' });
  const card = el('div', { className: 'card', style: 'max-width:1000px' });
  dlg.append(card);
  let raf = 0;
  const close = () => {
    cancelAnimationFrame(raf);
    dlg.remove();
  };

  /** The sheet as it stands: picture, grid and animations, and what is wrong with them. */
  function sheetNow(): { img: CanvasImageSource | null; grid: ActorSpec['grid'] | null; animations: Record<string, Anim>; roles: Partial<Record<Role, string | string[]>>; errors: string[] } {
    const roles: Partial<Record<Role, string | string[]>> = {};
    const errors: string[] = [];
    if (st.source === 'model') {
      const r = st.rendered && st.rendered.model === st.model ? st.rendered : null;
      if (!r) return { img: null, grid: null, animations: {}, roles, errors: [st.model ? 'Press Make sheet to render the model’s clips.' : 'Pick a model.'] };
      for (const role of ROLES) {
        const c = st.clips[role].clip;
        if (c && r.anims.has(c)) roles[role] = c;
        else if (c) errors.push(`The sheet has no ${c}: press Make sheet again.`);
      }
      return { img: r.canvas, grid: r.grid, animations: Object.fromEntries(r.anims), roles, errors };
    }
    const bmp = ctx.images().get(st.picture);
    if (!bmp) return { img: null, grid: null, animations: {}, roles, errors: ['Pick a picture of frames (add yours with Add file…).'] };
    const grid = st.cell ? { cols: st.cols, rows: st.rows, frame_w: st.cell.w, frame_h: st.cell.h } : gridOf(bmp, st.cols, st.rows);
    const animations: Record<string, Anim> = {};
    for (const a of st.anims) {
      const f = parseFrames(a.frames, st.cols * st.rows);
      if (typeof f === 'string') errors.push(`${a.name}: ${f}.`);
      else animations[a.name] = { frames: f, fps: a.fps, loop: a.loop };
    }
    for (const role of ROLES) {
      const n = st.roleAnim[role];
      if (n.length) roles[role] = n.length === 1 ? n[0]! : n;
    }
    return { img: bmp, grid, animations, roles, errors };
  }
  /** The animation shown for a role: the first it plays. */
  const animFor = (sh: ReturnType<typeof sheetNow>, role: Role) => sh.animations[namesOf(sh.roles[role])[0] ?? ''];

  function spec(): { s: ActorSpec; errors: string[] } {
    const sh = sheetNow();
    const s: ActorSpec = {
      id: st.id,
      name: st.name || undefined,
      kind: st.kind,
      sheetId: editing ? String(A.sprite?.sheet) : `${st.id}-sheet`,
      image: st.source === 'model' ? `assets/sheets/${st.id}.png` : st.picture,
      grid: sh.grid ?? { cols: 1, rows: 1, frame_w: 1, frame_h: 1 },
      animations: sh.animations,
      roles: sh.roles,
      height: st.height,
      anchor: st.anchor,
      health: st.health,
      points: st.points,
      movement: st.movement,
      attack: st.kind === 'enemy' || st.kind === 'boss' ? st.attack : undefined,
      zones: st.zoneSets['']!,
      crouchZones: st.zoneSets.crouch ?? null,
      poseZones: Object.fromEntries(POSES.filter((p) => st.zoneSets[p]).map((p) => [p, st.zoneSets[p]!])),
      model: st.model || undefined,
      more: st.more,
    };
    const errors = sheetLocked ? [] : [...sh.errors];
    if (sheetLocked) {
      // The sheet is left alone: check the roles against its animations as they are.
      s.animations = (S?.animations as Record<string, Anim> | undefined) ?? {};
      s.roles = Object.fromEntries(ROLES.filter((r) => st.roleAnim[r].length).map((r) => [r, st.roleAnim[r].length === 1 ? st.roleAnim[r][0]! : st.roleAnim[r]]));
      s.grid = { cols: 1e6, rows: 1, frame_w: 1, frame_h: 1 };
    }
    errors.push(...problems(s));
    if (!editing && ctx.taken(st.id)) errors.unshift(`There is already an actor ${st.id}: pick another id, or edit that one.`);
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
        // An existing actor whose roles already name clips keeps them; else guessed from the clip names. A death
        // clip is only ever die's (die-forward is not coming forward), and a sideways walk not toward.
        const had = st.roleAnim[role][0];
        const clip = (had && st.info.clips.find((x) => x.name === had)) || st.info.clips.find((x) => GUESS[role].test(x.name) && (role === 'die') === GUESS.die.test(x.name) && !(role === 'move_toward' && /left|right|away/i.test(x.name)));
        st.clips[role].clip = clip?.name ?? '';
        const a = clip && st.anims.find((x) => x.name === clip.name);
        if (a) st.clips[role].fps = a.fps;
      }
    } catch (e) {
      msg.textContent = `${path} does not open as a model: ${e instanceof Error ? e.message : e}`;
    }
    render();
  }

  async function makeSheet() {
    const want = [...new Set(ROLES.map((r) => st.clips[r].clip).filter(Boolean))].map((name) => ({ name, fps: st.clips[ROLES.find((r) => st.clips[r].clip === name)!].fps }));
    if (!want.length) return void (msg.textContent = 'Pick a clip for idle at least.');
    msg.textContent = 'Rendering…';
    try {
      const r = await renderModelSheet(files.get(st.model)!, want);
      st.rendered = { model: st.model, png: r.png, canvas: r.canvas, grid: r.grid, anims: new Map([...r.anims].map(([n, a]) => [n, { frames: a.frames, fps: a.fps, loop: a.loop }])) };
      msg.textContent = '';
      if (!st.zoneSets['']!.length) fitZone();
    } catch (e) {
      msg.textContent = `Could not render the model: ${e instanceof Error ? e.message : e}`;
    }
    render();
  }

  /** Frame `cell` of the sheet, drawn into a canvas of its own size. */
  function frameCanvas(img: CanvasImageSource, grid: ActorSpec['grid'], cell: number) {
    const c = el('canvas', { width: grid.frame_w, height: grid.frame_h });
    drawCell(c.getContext('2d')!, img, grid, cell, { x: 0, y: 0, w: grid.frame_w, h: grid.frame_h });
    return c;
  }
  /** A body zone round the visible pixels of the idle frame. */
  function fitZone() {
    const sh = sheetNow();
    const role = zoneRole(st.zoneKey);
    const a = animFor(sh, role) ?? animFor(sh, 'idle');
    if (!sh.img || !sh.grid || !a) return void (msg.textContent = 'Give an idle animation first.');
    const c = frameCanvas(sh.img, sh.grid, a.frames[0]!);
    const box = fitBox(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (!box) return void (msg.textContent = 'The idle frame is empty.');
    const at = st.zones.findIndex((z) => z.name === 'body');
    if (at >= 0) st.zones[at] = { ...st.zones[at]!, shape: st.zones[at]!.shape === 'polygon' ? 'rect' : st.zones[at]!.shape, box, points: undefined };
    else st.zones.push({ name: 'body', shape: 'rect', box });
    render();
  }

  // ---------- The frame and its zones ----------
  /** A zone's box, or the box round a polygon's points. */
  const boxOf = (z: ZoneSpec): [number, number, number, number] | null => {
    if (z.box) return z.box;
    if (!z.points?.length) return null;
    const xs = z.points.map((p) => p[0]), ys = z.points.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return [(x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0];
  };
  let drag: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const rectOf = (grid: ActorSpec['grid']) => fitRect(cv.width, cv.height, grid.frame_w, grid.frame_h);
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
      const under = st.zones
        .map((z, i) => ({ b: boxOf(z), i }))
        .filter(({ b }) => b && Math.abs(d.x0 - b[0]) <= b[2] / 2 && Math.abs(d.y0 - b[1]) <= b[3] / 2)
        .sort((a, b) => a.b![2] * a.b![3] - b.b![2] * b.b![3]);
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
    let sh = sheetNow();
    if (sheetLocked && S?.image) sh = { ...sh, img: null };
    const a = animFor(sh, st.preview) ?? animFor(sh, 'idle');
    if (!sh.img || !sh.grid || !a) {
      g.fillStyle = '#8a93a6';
      g.font = '13px system-ui';
      g.textAlign = 'center';
      g.fillText(sheetLocked ? 'This sheet lists its frames one by one' : st.source === 'model' ? 'Pick a model and press Make sheet' : 'Pick a picture and give idle frames', cv.width / 2, cv.height / 2);
      return;
    }
    const R = rectOf(sh.grid);
    g.strokeStyle = '#2a3140';
    g.strokeRect(R.x, R.y, R.w, R.h);
    drawCell(g, sh.img, sh.grid, cellAt(a, st.playing ? (performance.now() - t0) / 1000 : 0), R);
    const zone = (z: Pick<ZoneSpec, 'shape' | 'box' | 'points'>, on: boolean) => {
      g.strokeStyle = on ? '#ffd36b' : '#5fd0ff';
      g.lineWidth = on ? 2 : 1.5;
      g.beginPath();
      if (z.shape === 'polygon' && z.points) z.points.forEach(([x, y], i) => (i ? g.lineTo(R.x + x * R.w, R.y + y * R.h) : g.moveTo(R.x + x * R.w, R.y + y * R.h)));
      else if (z.box) {
        const [cx, cy, w, h] = z.box;
        if (z.shape === 'ellipse') g.ellipse(R.x + cx * R.w, R.y + cy * R.h, (w * R.w) / 2, (h * R.h) / 2, 0, 0, Math.PI * 2);
        else g.rect(R.x + (cx - w / 2) * R.w, R.y + (cy - h / 2) * R.h, w * R.w, h * R.h);
      }
      g.closePath();
      g.stroke();
    };
    st.zones.forEach((z, i) => zone(z, i === st.selZone));
    if (drag) zone({ shape: st.shape, box: [(drag.x0 + drag.x1) / 2, (drag.y0 + drag.y1) / 2, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)] }, true);
    // The anchor: where it stands.
    g.fillStyle = '#ffd36b';
    g.beginPath();
    g.arc(R.x + st.anchor[0] * R.w, R.y + st.anchor[1] * R.h, 4, 0, Math.PI * 2);
    g.fill();
  }

  // ---------- The form ----------
  function render() {
    const sh = sheetNow();
    left.replaceChildren();
    const idIn = el('input', { type: 'text', value: st.id, maxLength: 48, disabled: editing, title: editing ? 'Levels name the actor by its id, so it stays' : '' });
    idIn.oninput = () => (idIn.value = idClean(idIn.value));
    idIn.onchange = () => ((st.id = idIn.value), render());
    const nameIn = el('input', { type: 'text', value: st.name, placeholder: '(optional)' });
    nameIn.onchange = () => (st.name = nameIn.value.trim());
    const anchorKey = st.anchor[0] === 0.5 && st.anchor[1] === 1 ? 'feet' : st.anchor[0] === 0.5 && st.anchor[1] === 0.5 ? 'middle' : 'own';
    const anchorOpts: [string, string][] = [
      ['feet', 'its feet (bottom of the frame)'],
      ['middle', 'its middle (a flyer)'],
    ];
    if (anchorKey === 'own') anchorOpts.push(['own', `its own point (${st.anchor.join(', ')})`]);
    left.append(
      el('h3', {}, 'Actor'),
      field('id', idIn),
      field('name', nameIn),
      field('kind', choose(KINDS, st.kind, (v) => ((st.kind = v), render()))),
      el('p', { className: 'hint' }, { enemy: 'Shoots back; a scene waits for it.', boss: 'A big enemy with a health bar.', target: 'Shot for points; never shoots back (paper, steel).', friendly: 'Must not be shot.', object: 'A thing that can be shot, such as a barrel.' }[st.kind]),
      field('health', numIn(st.health, (v) => (st.health = v), { min: 1 }), el('span', { className: 'hint' }, '  body hits to go down'), numIn(st.points, (v) => (st.points = v), { min: 0, step: 10 }), el('span', { className: 'hint' }, ' points')),
      field('moves', choose<ActorSpec['movement']>(MOVES, st.movement, (v) => ((st.movement = v), v === 'fly' && anchorKey === 'feet' && (st.anchor = [0.5, 0.5]), render()))),
      field('height', numIn(st.height, (v) => (st.height = v), { min: 0.02, max: 1, step: 0.01 }), el('span', { className: 'hint' }, '  of the picture, at middle depth (a person 0.3)')),
      field('stands on', choose<string>(anchorOpts, anchorKey, (v) => v !== 'own' && (st.anchor = v === 'feet' ? [0.5, 1] : [0.5, 0.5]))),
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

    left.append(el('h3', {}, 'Sprite sheet'));
    if (editing && existing!.sharedWith.length) left.append(el('p', { className: 'warnline' }, `The sheet is also used by ${existing!.sharedWith.join(', ')}: changing its animations or picture changes ${existing!.sharedWith.length > 1 ? 'them' : 'it'} too.`));
    if (sheetLocked) {
      left.append(el('p', { className: 'hint' }, `${existing?.sheetPath ?? 'Its sheet'} lists its frames one by one (not in a grid), so its frames are left as they are. Pick the animation each role plays below; to change the frames, make the sheet again from a picture of frames or a 3D model.`));
      const names = Object.keys(S?.animations ?? {});
      for (const role of ROLES) left.append(roleRow(role, names));
      left.append(field('3D model', choose<string>([['', '(none)'], ...(st.model && !models.includes(st.model) ? [st.model] : []).map((m) => [m, m] as [string, string]), ...models.map((m) => [m, m] as [string, string])], st.model, (v) => (st.model = v))));
    } else {
      left.append(field('made from', choose<'model' | 'picture'>([['model', 'a 3D model (rendered here)'], ['picture', editing ? 'its picture of frames' : 'a picture of frames']], st.source, (v) => ((st.source = v), v === 'model' && st.model && !st.info && void pickModel(st.model), render()))));
      if (st.source === 'model') modelPart(sh);
      else picturePart(sh);
    }
    left.append(moreSettings(st.more, { kind: st.kind, moves: st.movement !== 'none', refs: ctx.refs(), open: st.moreOpen, redraw: render }));

    // The preview and zones.
    right.replaceChildren();
    const roles = ROLES.filter((r) => animFor(sh, r));
    right.append(
      el('h3', {}, 'Hit zones'),
      el('p', { className: 'hint' }, 'Drag on the frame to draw a zone (a head inside the body too); click one to pick it. Shots are judged by these zones on every frame, so cover the body as it moves.'),
      cv,
      el(
        'div',
        { className: 'row', style: 'margin:6px 0;gap:6px;align-items:center' },
        roles.length ? choose<Role>(roles, roles.includes(st.preview) ? st.preview : 'idle', (v) => (st.preview = v)) : '',
        el('label', {}, Object.assign(el('input', { type: 'checkbox', checked: st.playing }), { onchange: (e: Event) => (st.playing = (e.target as HTMLInputElement).checked) }), ' play'),
        choose<'rect' | 'ellipse'>([['rect', 'draw boxes'], ['ellipse', 'draw ellipses']], st.shape, (v) => (st.shape = v)),
        el('button', { className: 'small', textContent: 'Fit body', title: 'A body zone round the idle frame', onclick: fitZone }),
      ),
    );
    // Zones for a pose: where the body sits elsewhere in the frame (crouched, turned, leaning out).
    const keys: [typeof st.zoneKey, string][] = [['', 'all poses'], ...(animFor(sh, 'crouch') || st.zoneSets.crouch ? [['crouch', 'crouched'] as [typeof st.zoneKey, string]] : []), ...POSES.filter((p) => animFor(sh, p) || st.zoneSets[p]).filter((p) => p !== 'idle' || st.zoneSets.idle).map((p) => [p, p] as [typeof st.zoneKey, string])];
    const own = st.zoneKey === '' || !!st.zoneSets[st.zoneKey];
    const setKey = (k: typeof st.zoneKey) => {
      st.zoneKey = k;
      st.zones = st.zoneSets[k] ?? st.zoneSets['']!;
      st.selZone = -1;
      if (animFor(sh, zoneRole(k))) st.preview = zoneRole(k);
      render();
    };
    if (keys.length > 1) {
      const tail: Node[] = [];
      if (st.zoneKey !== '' && !own) tail.push(el('button', { className: 'small', textContent: 'Own zones', title: 'Zones of its own for this pose, starting from a copy of those for all poses', onclick: () => ((st.zoneSets[st.zoneKey] = JSON.parse(JSON.stringify(st.zoneSets['']))), setKey(st.zoneKey)) }));
      if (st.zoneKey !== '' && own) tail.push(el('button', { className: 'small', textContent: 'Use all poses’', title: 'Drop this pose’s own zones', onclick: () => (delete st.zoneSets[st.zoneKey], setKey(st.zoneKey)) }));
      right.append(el('div', { className: 'row', style: 'gap:6px;align-items:center;margin:4px 0' }, el('span', { className: 'hint' }, 'zones for'), choose(keys, st.zoneKey, (v) => setKey(v)), ...tail));
      if (!own) right.append(el('p', { className: 'hint' }, 'This pose uses the zones for all poses: drawing here changes those. Press Own zones to give it its own.'));
    }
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
          z.shape === 'polygon' ? el('span', { className: 'hint', style: 'width:72px' }, 'polygon') : choose<'rect' | 'ellipse'>(['rect', 'ellipse'], z.shape, (v) => (z.shape = v)),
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

  /** A role's row: the animation it plays (a list picked from at random is kept until one is picked). */
  function roleRow(role: Role, names: string[]) {
    const cur = st.roleAnim[role];
    const s = choose<string>([['', '—'], ...names.map((n) => [n, n] as [string, string])], cur[0] && names.includes(cur[0]) ? cur[0] : '', (v) => ((st.roleAnim[role] = v ? [v] : []), render()));
    s.style.width = '170px';
    return field(role, s, el('span', { className: 'hint' }, cur.length > 1 ? `or ${cur.slice(1).join(', ')}, at random` : ROLE_HINT[role]));
  }

  function modelPart(sh: ReturnType<typeof sheetNow>) {
    if (!models.length) left.append(el('p', { className: 'warn' }, 'The pack has no 3D models. Add a .glb with Add file…, or use a picture of frames.'));
    const ms = choose<string>([['', '(pick a model)'], ...models.map((m) => [m, m] as [string, string])], st.model, (v) => void pickModel(v));
    left.append(field('model', ms), el('p', { className: 'hint' }, `Each frame is the model at that moment of its clip, from the front, lit as the built-in sheets are, so the sprite and the model match.${editing ? ' Saving replaces the sheet’s picture and animations with the rendered ones.' : ''} See docs/enemy-models.md for making one.`));
    if (!st.info) return;
    const opts: [string, string][] = [['', '—'], ...st.info.clips.map((c) => [c.name, `${c.name} (${c.duration.toFixed(2)} s${c.loop ? ', loops' : ''})`] as [string, string])];
    for (const role of ROLES) {
      const row = st.clips[role];
      const cs = choose<string>(opts, row.clip, (v) => ((row.clip = v), render()));
      cs.style.width = '190px';
      left.append(field(role, cs, numIn(row.fps, (v) => (row.fps = v), { min: 1, max: 30, width: '56px' }), el('span', { className: 'hint' }, ` fps · ${ROLE_HINT[role]}`)));
    }
    left.append(
      el('div', { className: 'row', style: 'margin:6px 0' }, el('button', { className: 'primary', textContent: st.rendered?.model === st.model ? 'Make sheet again' : 'Make sheet', onclick: () => void makeSheet() })),
      sh.grid ? el('p', { className: 'hint' }, `${sh.grid.cols} × ${sh.grid.rows} cells of ${sh.grid.frame_w} × ${sh.grid.frame_h} pixels, saved as assets/sheets/${st.id}.png.`) : '',
      ...creditFields(st.credit),
    );
  }

  function picturePart(sh: ReturnType<typeof sheetNow>) {
    if (!pictures.length) left.append(el('p', { className: 'warn' }, 'The pack has no pictures. Add a picture of frames with Add file….'));
    const pics = pictures.includes(st.picture) || !st.picture ? pictures : [st.picture, ...pictures];
    left.append(
      field('picture', choose<string>(pics.length ? pics : [''], st.picture, (v) => ((st.picture = v), (st.cell = null), render()))),
      field('cells', numIn(st.cols, (v) => ((st.cols = Math.max(1, Math.round(v))), (st.cell = null), render()), { min: 1, width: '60px' }), el('span', { className: 'hint' }, ' across, '), numIn(st.rows, (v) => ((st.rows = Math.max(1, Math.round(v))), (st.cell = null), render()), { min: 1, width: '60px' }), el('span', { className: 'hint' }, ' down')),
      sh.grid ? el('p', { className: 'hint' }, `Each frame is ${sh.grid.frame_w} × ${sh.grid.frame_h} pixels. Frames count from 0, left to right, then down; write them as 0-3, 8.`) : '',
      field('3D model', choose<string>([['', '(none)'], ...(st.model && !models.includes(st.model) ? [st.model] : []).map((m) => [m, m] as [string, string]), ...models.map((m) => [m, m] as [string, string])], st.model, (v) => (st.model = v))),
      el('p', { className: 'hint' }, 'Optional: drawn in its place in world levels, with a clip named as each of its animations (docs/enemy-models.md). The sprite still decides where it is hit.'),
      el('h3', {}, 'Animations'),
    );
    st.anims.forEach((a, i) => {
      const nm = el('input', { type: 'text', value: a.name, style: 'width:110px', maxLength: 40 });
      nm.onchange = () => {
        const v = nm.value.trim();
        if (!v || st.anims.some((x, j) => j !== i && x.name === v)) return void (nm.value = a.name);
        for (const r of ROLES) st.roleAnim[r] = st.roleAnim[r].map((n) => (n === a.name ? v : n));
        a.name = v;
        render();
      };
      const f = el('input', { type: 'text', value: a.frames, style: 'width:110px', placeholder: '0-3' });
      f.onchange = () => ((a.frames = f.value), render());
      const lp = el('input', { type: 'checkbox', checked: a.loop });
      lp.onchange = () => (a.loop = lp.checked);
      left.append(
        el(
          'div',
          // One line at any width: name and frames share what is left after the rest.
          { className: 'animrow' },
          nm,
          f,
          numIn(a.fps, (v) => (a.fps = v), { min: 1, max: 60, width: '52px' }),
          el('span', { className: 'hint' }, 'fps'),
          el('label', { className: 'hint' }, lp, 'loops'),
          el('button', { className: 'small', textContent: '×', title: 'Remove', onclick: () => (st.anims.splice(i, 1), ROLES.forEach((r) => (st.roleAnim[r] = st.roleAnim[r].filter((n) => n !== a.name))), render()) }),
        ),
      );
    });
    left.append(
      el(
        'div',
        { className: 'row', style: 'margin:4px 0 8px' },
        el('button', {
          className: 'small',
          textContent: 'Add animation',
          onclick: () => {
            // Named for the first role with nothing to play, which then plays it.
            const role = ROLES.find((r) => !st.roleAnim[r].length && !st.anims.some((x) => x.name === r));
            let name = role ?? 'anim';
            for (let k = 2; st.anims.some((x) => x.name === name); k++) name = `${role ?? 'anim'}-${k}`;
            st.anims.push({ name, frames: '0', fps: 12, loop: role?.startsWith('move') ?? false });
            if (role) st.roleAnim[role] = [name];
            render();
          },
        }),
      ),
      el('h3', {}, 'What each role plays'),
    );
    const names = st.anims.map((a) => a.name);
    for (const role of ROLES) left.append(roleRow(role, names));
  }

  function save() {
    const { s, errors } = spec();
    if (errors.length) return void (msg.textContent = errors.join(' '));
    const out = actorFiles(s, existing ? { actor: existing.actor, sheet: existing.sheet } : undefined);
    const png = st.source === 'model' && st.rendered && !sheetLocked ? { path: s.image, bytes: st.rendered.png, credit: renderedCredit(st.credit, st.model) } : null;
    const json: [string, J][] = [[existing?.actorPath ?? `actors/${s.id}.json`, out.actor]];
    if (!sheetLocked) json.unshift([existing?.sheetPath ?? `assets/sheets/${s.sheetId}.json`, out.sheet]);
    close();
    ctx.save(json, png, s.id, editing);
  }

  const pickOther = targetPicker(ctx.actors(), ctx.pickups(), editing ? `actor:${st.id}` : 'new-actor', (t) => {
    close();
    ctx.open(t);
  });
  card.append(
    el('div', { className: 'row', style: 'align-items:center' }, el('h1', {}, editing ? `Edit actor ${st.id}` : 'New actor'), pickOther),
    el(
      'p',
      {},
      editing
        ? `${existing!.own ? '' : 'This is the core library’s actor: saving makes the pack’s own copy, which replaces it in this pack only. '}Saving writes ${existing!.actorPath}.`
        : 'An enemy, target, friendly or object of your own: its sprite sheet, animations, hit zones, and under More settings its sounds, effects, drops and the rest. Create adds it to the palette.',
    ),
    el('div', { style: 'display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start' }, left, right),
    msg,
    el('div', { className: 'row', style: 'margin-top:10px' }, el('button', { className: 'primary', textContent: editing ? 'Save' : 'Create', onclick: save }), el('button', { textContent: 'Cancel', onclick: close })),
  );
  document.body.append(dlg);
  render();
  draw();
}
