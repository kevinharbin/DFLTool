// The pack's own dialogs: a new pack, the pack's details (manifest.json), and its campaigns (strings/).
import type { PackFiles } from '../packio.ts';
import type { Credit as FileCredit } from './assets.ts';

/** A file and its credit, as the manifest's `assets` lists them. */
type Credit = FileCredit & { file: string };
import { readJson } from './assets.ts';
import { choose, el, field, idClean } from './form-kit.ts';
import type { Layer } from './model.ts';
import {
  appendLevel,
  isChain,
  relinkChain,
  campaignPath,
  campaigns,
  levelFlags,
  newCampaign,
  newPackFiles,
  newPackProblems,
  orderLinks,
  packIdFrom,
  PLAY_MODES,
  readCond,
  writeCond,
  type Campaign,
  type CNode,
  type PlayMode,
  type SimpleCond,
} from './pack-form.ts';
import { freeId } from './model.ts';

function dialog(title: string, ...kids: (Node | string)[]) {
  const card = el('div', { className: 'card' }, el('h1', {}, title), ...kids);
  const dlg = el('div', { className: 'dlg' }, card);
  document.body.append(dlg);
  return { dlg, card };
}
const buttons = (...b: HTMLButtonElement[]) => el('div', { className: 'row', style: 'margin-top:10px;gap:8px' }, ...b);
const button = (t: string, onclick: () => void, primary = false) => el('button', { textContent: t, onclick, ...(primary ? { className: 'primary' } : {}) });
const small = (t: string, onclick: () => void, title = '') => el('button', { className: 'small', textContent: t, onclick, title });

function modeBoxes(now: readonly string[], set: (m: PlayMode[]) => void) {
  const boxes = PLAY_MODES.map(([m, label]) => {
    const b = el('input', { type: 'checkbox', checked: now.includes(m) });
    return [m, b, el('label', { style: 'display:block' }, b, ` ${label}`)] as const;
  });
  for (const [, b] of boxes) b.onchange = () => set(boxes.filter(([, x]) => x.checked).map(([m]) => m));
  return el('div', {}, ...boxes.map(([, , l]) => l));
}

// ---------- A new pack ----------

/** Asks for a new pack's name, author and first picture; `create` gets its files. */
export function openNewPack(backgrounds: string[], author: string, create: (files: PackFiles, id: string) => void) {
  const st = { name: '', id: '', idTouched: false, author, description: '', modes: ['one'] as PlayMode[], bg: backgrounds.includes('assets/images/hangar-far.png') ? 'assets/images/hangar-far.png' : (backgrounds[0] ?? '') };
  const name = el('input', { type: 'text', maxLength: 60, placeholder: 'My Pack' });
  const id = el('input', { type: 'text', maxLength: 48, placeholder: 'my-pack' });
  name.oninput = () => {
    st.name = name.value;
    if (!st.idTouched) id.value = st.id = name.value.trim() ? packIdFrom(name.value) : '';
  };
  id.oninput = () => {
    id.value = st.id = idClean(id.value);
    st.idTouched = true;
  };
  const au = el('input', { type: 'text', value: author, placeholder: 'your name' });
  au.oninput = () => (st.author = au.value);
  const desc = el('textarea', { rows: 2, maxLength: 500, style: 'width:100%', placeholder: 'What the pack is, in a sentence or two (optional)' });
  desc.oninput = () => (st.description = desc.value);
  const bg = choose(backgrounds, st.bg, (v) => (st.bg = v));
  const msg = el('p', { className: 'warn' });
  const { dlg } = dialog(
    'New pack',
    el('p', {}, 'A pack holds your levels, its campaign and any art or sound of your own. The core library’s enemies, pickups, pictures and sounds can all be used without copying them.'),
    field('name', name),
    field('id', id),
    el('p', { className: 'hint' }, 'Its id names it in the game; keep it your own, not one of the packs already on the site.'),
    field('author', au),
    field('about', desc),
    field('ways to play', modeBoxes(st.modes, (m) => (st.modes = m))),
    field('first picture', bg),
    el('p', { className: 'hint' }, 'It starts with one level of one scene in this picture, and a campaign that plays it. Save then asks where to put the pack folder.'),
    msg,
    buttons(
      button('Create', () => {
        const p = { name: st.name.trim(), id: st.id, author: st.author.trim(), description: st.description.trim() || undefined, modes: st.modes, background: (st.bg ? [{ image: st.bg }] : []) as Layer[] };
        const bad = newPackProblems(p);
        if (bad.length) return (msg.textContent = bad.join(' '));
        dlg.remove();
        create(newPackFiles(p), p.id);
      }, true),
      button('Cancel', () => dlg.remove()),
    ),
  );
  name.focus();
}

// ---------- The pack's details ----------

export type PackCtx = {
  files: () => PackFiles;
  /** Pictures the pack can show (its own and core's). */
  images: () => string[];
  /** The pack's level ids. */
  levels: () => string[];
  write: (path: string, j: unknown) => void;
  remove: (path: string) => void;
  /** After the dialog wrote files: check the pack again and redraw, then say this. */
  done: (status: string) => void;
};

const SEMVER = /^\d+\.\d+\.\d+$/;

/** The manifest's own settings: name, version, author, about, tags, ways to play, preview picture, news. */
export function openPackDetails(ctx: PackCtx) {
  const was = readJson(ctx.files(), 'manifest.json');
  if (!was) return ctx.done('The manifest does not open: fix manifest.json first.');
  const m = structuredClone(was);
  const text = (k: string, o: { max?: number; area?: boolean; placeholder?: string } = {}) => {
    const i = o.area ? el('textarea', { rows: 3, style: 'width:100%' }) : el('input', { type: 'text' });
    i.value = m[k] ?? '';
    if (o.max) i.maxLength = o.max;
    if (o.placeholder) i.placeholder = o.placeholder;
    i.oninput = () => {
      if (i.value.trim()) m[k] = i.value;
      else delete m[k];
    };
    return i;
  };
  const tags = el('input', { type: 'text', value: (m.tags ?? []).join(', '), placeholder: 'sci-fi, practice (optional)' });
  tags.oninput = () => {
    const t = tags.value.split(',').map((x) => x.trim()).filter(Boolean);
    if (t.length) m.tags = t;
    else delete m.tags;
  };
  const pics = ['', ...ctx.images()];
  const preview = choose(pics.map((p) => [p, p || '(none)'] as [string, string]), m.preview ?? '', (v) => (v ? (m.preview = v) : delete m.preview));
  const a3 = el('input', { type: 'checkbox', checked: m.actors_3d !== false });
  a3.onchange = () => (a3.checked ? delete m.actors_3d : (m.actors_3d = false));
  const msg = el('p', { className: 'warn' });
  /** Files taken out of the pack when the dialog is saved. */
  const removed = new Set<string>();
  /** The pack's own files and their credits (manifest assets): who made each, its license and source. */
  function filesPart() {
    const box = el('div');
    const list = el('div', { style: 'max-height:320px;overflow:auto' });
    const filter = el('input', { type: 'text', placeholder: 'filter by name', style: 'width:200px' });
    let open = '';
    const draw = () => {
      list.replaceChildren();
      const q = filter.value.trim().toLowerCase();
      const assets = ((m.assets ??= []) as Credit[]).filter((a) => !q || a.file.toLowerCase().includes(q) || (a.author ?? '').toLowerCase().includes(q));
      if (!assets.length) list.append(el('p', { className: 'hint' }, q ? 'None match.' : 'The pack has no files of its own yet: Add file… adds pictures, sounds and 3D models.'));
      for (const a of assets.slice(0, 200)) {
        const row = el('div', { className: 'afile' });
        row.append(el('div', { className: 'row', style: 'gap:6px;align-items:center' }, el('b', { style: 'flex:1' }, a.file), el('span', { className: 'hint' }, `${a.author || '?'} · ${a.license || '?'}`), small(open === a.file ? 'Done' : 'Edit', () => ((open = open === a.file ? '' : a.file), draw()))));
        if (open === a.file) {
          const t = (k: keyof Credit, placeholder = '') => {
            const i = el('input', { type: 'text', value: (a[k] as string | undefined) ?? '', placeholder });
            i.oninput = () => (i.value.trim() ? ((a as unknown as Record<string, unknown>)[k] = i.value) : delete (a as unknown as Record<string, unknown>)[k]);
            return i;
          };
          const origin = choose<string>([['human', 'a person'], ['ai', 'AI'], ['unknown', 'not known']], a.origin ?? 'unknown', (v) => (a.origin = v as Credit['origin']));
          const uses = [...ctx.files()].filter(([f, b]) => f !== a.file && f.endsWith('.json') && f !== 'manifest.json' && new TextDecoder().decode(b).includes(`"${a.file}"`)).map(([f]) => f);
          row.append(
            field('author', t('author')),
            field('license', t('license', 'CC0-1.0')),
            field('made by', origin),
            field('from', t('source', 'a link or a name (optional)')),
            field('credit line', t('attribution', 'as it should read, if it must (optional)')),
            el('div', { className: 'row', style: 'gap:6px;align-items:center' }, small('Remove file', () => {
              if (!confirm(`Remove ${a.file} from the pack?${uses.length ? ` ${uses.join(', ')} still use${uses.length === 1 ? 's' : ''} it; the pack check will list what breaks.` : ''}`)) return;
              removed.add(a.file);
              m.assets = (m.assets as Credit[]).filter((x) => x !== a);
              draw();
            }), el('span', { className: 'hint' }, uses.length ? `Used by ${uses.join(', ')}.` : 'Nothing in the pack names it.')),
          );
        }
        list.append(row);
      }
    };
    filter.oninput = draw;
    box.append(el('h3', {}, 'Files and credits'), el('p', { className: 'hint' }, 'The pack’s own pictures, sounds and models, with the credit the game shows for each.'), filter, list);
    draw();
    return box;
  }
  const { dlg } = dialog(
    'Pack details',
    el('p', {}, 'How the pack shows in the game’s pack list. Its campaigns, levels and status bar have their own buttons.'),
    field('name', text('name', { max: 60 })),
    field('id', text('id', { max: 48 })),
    field('version', text('version', { placeholder: '1.0.0' })),
    el('p', { className: 'hint' }, 'Raise it when you share a changed pack, such as 1.0.0 to 1.1.0; the game then shows “what is new”.'),
    field('what is new', text('changes', { max: 500, area: true, placeholder: 'shown when players load a newer version (optional)' })),
    field('author', text('author')),
    field('about', text('description', { max: 500, area: true })),
    field('tags', tags),
    field('ways to play', modeBoxes(m.modes ?? ['one'], (v) => (m.modes = v))),
    field('picture', preview),
    el('p', { className: 'hint' }, 'Shown in the pack list.'),
    field('3D actors', el('label', {}, a3, ' draw actors as their 3D models in world levels, until the player chooses')),
    filesPart(),
    msg,
    buttons(
      button('Save', () => {
        const bad = [!m.name?.trim() && 'Give the pack a name.', !/^[a-z0-9_-]{1,48}$/.test(m.id ?? '') && 'The id needs 1 to 48 lowercase letters, digits, hyphens or underscores.', !SEMVER.test(m.version ?? '') && 'The version is three numbers, such as 1.0.0.', !m.author?.trim() && 'Say who made it.', !m.modes?.length && 'Pick at least one way to play.'].filter(Boolean);
        if (bad.length) return (msg.textContent = bad.join(' '));
        const credits = ((m.assets as Credit[] | undefined) ?? []).filter((a) => !a.author?.trim() || !a.license?.trim());
        if (credits.length) return (msg.textContent = `Give ${credits[0]!.file} an author and a license.`);
        dlg.remove();
        for (const f of removed) ctx.remove(f);
        if (JSON.stringify(m) === JSON.stringify(was)) return removed.size && ctx.done(`Removed ${[...removed].join(', ')}.`);
        ctx.write('manifest.json', m);
        ctx.done(removed.size ? `Pack details saved; removed ${[...removed].join(', ')}.` : 'Pack details saved.');
      }, true),
      button('Cancel', () => dlg.remove()),
    ),
  );
}

// ---------- Campaigns ----------

const COND_KINDS: [SimpleCond['kind'], string][] = [
  ['always', 'always'],
  ['score', 'score at least'],
  ['health', 'health at least'],
  ['flag', 'a flag was set'],
  ['choice', 'a choice was shot'],
];

/**
 * The pack's campaigns: which levels play, in what order, and where a campaign branches. Each campaign
 * is a set of steps, each playing a level, with ways on to other steps (with a condition, if wanted).
 */
export function openCampaigns(ctx: PackCtx, focusLevel?: string) {
  const files = ctx.files();
  const manifest = readJson(files, 'manifest.json');
  if (!manifest) return ctx.done('The manifest does not open: fix manifest.json first.');
  const broken = campaigns(files).filter((x) => !x.c).map((x) => x.id);
  const list: { id: string; c: Campaign }[] = campaigns(files).flatMap((x) => (x.c ? [{ id: x.id, c: structuredClone(x.c) }] : []));
  const before = JSON.stringify(list);
  const levels = ctx.levels();
  const { flags, choices } = levelFlags(files, levels);
  let cur = Math.max(0, focusLevel ? list.findIndex((x) => x.c.nodes.some((n) => n.level === focusLevel)) : 0);
  const body = el('div');
  const msg = el('p', { className: 'warn' });
  const flagList = el('datalist', { id: 'campaignFlags' }, ...flags.map((f) => el('option', { value: f })));
  const { dlg } = dialog(
    'Campaigns',
    el('p', {}, 'A campaign is what players pick from the pack: its steps each play a level, then go on. A step with two ways on branches, by score, health, a flag a level set, or a choice target the player shot. A step with no way on ends the campaign. After a level, the first way on whose condition holds is taken, so ways with a condition come first and the plain one last (otherwise).'),
    broken.length ? el('p', { className: 'warn' }, `Not shown, as the file does not open: ${broken.map(campaignPath).join(', ')}.`) : '',
    flagList,
    body,
    msg,
    buttons(button('Save', () => save(), true), button('Cancel', () => dlg.remove())),
  );

  const render = () => {
    body.replaceChildren();
    const top = el('div', { className: 'row', style: 'gap:6px;align-items:center;flex-wrap:wrap' });
    if (list.length) top.append(choose(list.map((x, i) => [String(i), `${x.c.name} (${x.id})`] as [string, string]), String(cur), (v) => ((cur = Number(v)), render())));
    top.append(
      small('+ campaign', () => {
        if (!levels.length) return (msg.textContent = 'Make a level first.');
        const id = freeId(list.map((x) => x.id), list.length ? 'campaign' : 'main');
        list.push({ id, c: newCampaign(id, manifest.name ?? id, focusLevel && levels.includes(focusLevel) ? focusLevel : levels[0]!) });
        cur = list.length - 1;
        render();
      }),
    );
    if (list.length > 1) top.append(small('Delete campaign', () => confirm(`Delete the campaign ${list[cur]!.c.name}? Its levels stay in the pack.`) && (list.splice(cur, 1), (cur = 0), render())));
    if (list.length > 1) top.append(small('↑ Earlier', () => cur > 0 && ([list[cur - 1], list[cur]] = [list[cur]!, list[cur - 1]!], cur--, render()), 'Earlier in the game’s list'), small('↓ Later', () => cur < list.length - 1 && ([list[cur + 1], list[cur]] = [list[cur]!, list[cur + 1]!], cur++, render()), 'Later in the game’s list'));
    body.append(top);
    const x = list[cur];
    if (!x) return body.append(el('p', {}, 'No campaign yet: add one, or players cannot reach the levels.'));
    const c = x.c;
    const nameIn = el('input', { type: 'text', value: c.name, maxLength: 60 });
    nameIn.oninput = () => (c.name = nameIn.value);
    const idIn = el('input', { type: 'text', value: x.id, maxLength: 48 });
    idIn.onchange = () => {
      const v = idClean(idIn.value);
      if (v && !list.some((y, i) => i !== cur && y.id === v)) x.id = c.id = v;
      idIn.value = x.id;
    };
    orderLinks(c);
    const nodeOpts = () => c.nodes.map((n) => [n.id, `${n.id}: ${n.level}`] as [string, string]);
    body.append(field('name', nameIn), field('id', idIn), field('starts at', choose(nodeOpts(), c.start, (v) => (c.start = v))));
    const missing = levels.filter((l) => !c.nodes.some((n) => n.level === l));
    body.append(el('p', { className: 'hint' }, isChain(c) ? 'The levels play in this order, one after another: ↑ and ↓ change it. A way on with a condition makes it branch.' : 'This campaign branches (or skips about), so its ways on decide what plays next. ↑ and ↓ change only the numbered list of levels in the game.'));
    c.nodes.forEach((n, i) => body.append(nodeRow(c, n, i, nodeOpts, render)));
    const add = el('div', { className: 'row', style: 'gap:6px;margin-top:8px;align-items:center' });
    if (missing.length) {
      let pickL = missing.includes(focusLevel ?? '') ? focusLevel! : missing[0]!;
      add.append(el('span', {}, 'Add '), choose(missing, pickL, (v) => (pickL = v)), small('at the end', () => (appendLevel(c, pickL), render())));
    } else add.append(el('span', { className: 'hint' }, 'Every level of the pack is in this campaign.'));
    add.append(
      small('+ step', () => {
        const chain = isChain(c);
        c.nodes.push({ id: freeId(c.nodes.map((y) => y.id), `n${c.nodes.length + 1}`), level: levels[0]!, end: true });
        if (chain) relinkChain(c);
        render();
      }, 'A step for a level already in it, such as a second visit'),
    );
    body.append(add);
  };

  /** Moves a step in the list; in a plain run of levels, that is its play order, so the steps are linked again. */
  const move = (c: Campaign, i: number, d: -1 | 1, render: () => void) => {
    const j = i + d;
    if (j < 0 || j >= c.nodes.length) return;
    const chain = isChain(c);
    [c.nodes[i], c.nodes[j]] = [c.nodes[j]!, c.nodes[i]!];
    if (chain) relinkChain(c);
    render();
  };
  const nodeRow = (c: Campaign, n: CNode, i: number, nodeOpts: () => [string, string][], render: () => void) => {
    const box = el('div', { className: 'afile' });
    const idIn = el('input', { type: 'text', value: n.id, maxLength: 48, style: 'width:70px' });
    idIn.onchange = () => {
      const v = idClean(idIn.value);
      if (v && !c.nodes.some((y) => y !== n && y.id === v)) {
        for (const y of c.nodes) for (const l of y.next ?? []) if (l.to === n.id) l.to = v;
        if (c.start === n.id) c.start = v;
        n.id = v;
      }
      render();
    };
    const lvl = choose(levels.includes(n.level) ? levels : [n.level, ...levels], n.level, (v) => (n.level = v));
    const end = el('input', { type: 'checkbox', checked: !!n.end });
    end.onchange = () => (end.checked ? (n.end = true) : delete n.end);
    box.append(
      el('div', { className: 'row', style: 'gap:6px;align-items:center;flex-wrap:wrap' }, el('b', {}, `${i + 1}.`), idIn, el('span', {}, 'plays'), lvl, el('label', {}, end, ' can end here'),
        small('↑', () => move(c, i, -1, render), isChain(c) ? 'Play it earlier' : 'Earlier in the game’s level list (the ways on decide what plays next)'),
        small('↓', () => move(c, i, 1, render), isChain(c) ? 'Play it later' : 'Later in the game’s level list (the ways on decide what plays next)'),
        small('✕', () => {
          if (c.nodes.length === 1) return (msg.textContent = 'A campaign needs a step; delete the campaign instead.');
          c.nodes.splice(i, 1);
          for (const y of c.nodes) {
            y.next = (y.next ?? []).filter((l) => l.to !== n.id);
            if (!y.next.length) {
              delete y.next;
              y.end = true;
            }
          }
          if (c.start === n.id) c.start = c.nodes[0]!.id;
          render();
        }, 'Remove this step')),
    );
    (n.next ?? []).forEach((l, k) => {
      const s = readCond(l.when);
      const row = el('div', { className: 'row', style: 'gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 0 22px' });
      const to = choose(nodeOpts(), l.to, (v) => (l.to = v));
      const set = (v: SimpleCond) => {
        const w = writeCond(v, l.when);
        if (w) l.when = w;
        else delete l.when;
      };
      const kinds = COND_KINDS.map(([v, t]) => [v, v === 'always' && n.next!.length > 1 ? 'otherwise' : t] as [SimpleCond['kind'], string]);
      const kind = s.kind === 'combined' ? el('span', { className: 'hint' }, 'a combined condition (kept)') : choose(kinds, s.kind, (v) => (set(v === 'score' ? { kind: v, n: 1000 } : v === 'health' ? { kind: v, n: 50 } : v === 'flag' ? { kind: v, flag: flags[0] ?? '' } : v === 'choice' ? { kind: v, id: choices[0]?.id ?? '', target: choices[0]?.targets[0] ?? '' } : { kind: 'always' }), render()));
      row.append(el('span', {}, 'then'), to, el('span', {}, 'when'), kind);
      if (s.kind === 'score' || s.kind === 'health') {
        const v = el('input', { type: 'number', value: String(s.n), min: '0', step: s.kind === 'score' ? '100' : '5', style: 'width:80px' });
        v.onchange = () => set({ kind: s.kind, n: Number(v.value) || 0 });
        row.append(v);
      }
      if (s.kind === 'flag') {
        const f = el('input', { type: 'text', value: s.flag, style: 'width:120px', placeholder: 'flag' });
        f.setAttribute('list', 'campaignFlags');
        f.onchange = () => set({ kind: 'flag', flag: idClean(f.value) });
        row.append(f);
      }
      if (s.kind === 'choice') {
        const ids = choices.map((x) => x.id);
        const cid = choose(ids.includes(s.id) ? ids : [s.id, ...ids], s.id, (v) => (set({ kind: 'choice', id: v, target: choices.find((x) => x.id === v)?.targets[0] ?? '' }), render()));
        const ts = choices.find((x) => x.id === s.id)?.targets ?? [];
        row.append(cid, el('span', {}, 'target'), choose(ts.includes(s.target) ? ts : [s.target, ...ts], s.target, (v) => set({ kind: 'choice', id: s.id, target: v })));
      }
      const label = el('input', { type: 'text', value: l.label ?? '', maxLength: 120, style: 'width:120px', placeholder: 'label (optional)' });
      label.oninput = () => (label.value.trim() ? (l.label = label.value) : delete l.label);
      row.append(label, small('✕', () => {
        n.next!.splice(k, 1);
        if (!n.next!.length) {
          delete n.next;
          n.end = true;
        }
        render();
      }));
      box.append(row);
    });
    const others = c.nodes.filter((y) => y !== n);
    if (others.length)
      box.append(el('div', { style: 'margin:4px 0 0 22px' }, small('+ way on', () => {
        const next = c.nodes[i + 1] ?? others[0]!;
        n.next = [...(n.next ?? []), { to: next.id }];
        if ((n.next.length === 1) && n.end) delete n.end;
        render();
      })));
    return box;
  };

  const save = () => {
    if (!list.length) return (msg.textContent = 'The pack needs a campaign.');
    const ids = list.map((x) => x.id);
    if (new Set(ids).size < ids.length) return (msg.textContent = 'Two campaigns have the same id.');
    const bad = list.find((x) => !x.c.name.trim());
    if (bad) return (msg.textContent = `Give the campaign ${bad.id} a name.`);
    const stuck = list.find((x) => !x.c.nodes.some((n) => n.end));
    if (stuck) return (msg.textContent = `${stuck.c.name} never ends: tick “can end here” on a step.`);
    dlg.remove();
    if (JSON.stringify(list) === before) return;
    const old = campaigns(files).map((x) => x.id);
    for (const id of old) if (!ids.includes(id) && !broken.includes(id)) ctx.remove(campaignPath(id));
    const was = campaigns(files);
    for (const x of list) {
      const prev = was.find((y) => y.id === x.id)?.c;
      if (JSON.stringify(prev) !== JSON.stringify(x.c)) ctx.write(campaignPath(x.id), x.c);
    }
    const strings = [...ids, ...broken.filter((b) => !ids.includes(b))];
    if (JSON.stringify(strings) !== JSON.stringify(manifest.strings)) ctx.write('manifest.json', { ...manifest, strings });
    ctx.done('Campaigns saved.');
  };
  render();
}
