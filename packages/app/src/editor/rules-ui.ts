// The Rules dialog: the pack's rules (or one level's), its weapons, its grenade and its particle effects.
// Each tab edits a copy; Save writes only what changed: rules.json, weapons.json, assets/particles.json, or
// the open level's rules. A core weapon or effect changed here becomes the pack's own copy.
import { DEFAULT_RULES } from '@dfl/schema';
import type { PackFiles } from '../packio.ts';
import { readJson } from './assets.ts';
import { choose, el, field, idClean, optNum, optPick } from './form-kit.ts';
import { tidy } from './new-actor.ts';
import { AUDIO, effectProblems, newEffect, newWeapon, PARTICLES, RULES, rulesProblems, weaponProblems, WEAPONS, withEntry, withGrenade, withoutEntry, withSounds } from './rules-form.ts';

type J = Record<string, unknown>;

export type RulesCtx = {
  /** The pack's own files, and with the core library. */
  files: () => PackFiles;
  view: () => PackFiles;
  /** The core library alone. */
  core: () => PackFiles;
  images: () => Map<string, ImageBitmap>;
  sfx: () => string[];
  particles: () => string[];
  sheets: () => string[];
  /** The open level, for rules of its own. */
  level: () => { id: string; rules?: J } | null;
  setLevelRules: (r: J | undefined) => void;
  write: (path: string, j: unknown) => void;
  done: (status: string) => void;
};

const hint = (t: string) => el('span', { className: 'hint' }, t);
const get = (o: unknown, path: string[]): unknown => path.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as J)[k] : undefined), o);
function put(o: J, path: string[], v: unknown) {
  let cur = o;
  for (const k of path.slice(0, -1)) cur = (cur[k] && typeof cur[k] === 'object' ? cur[k] : (cur[k] = {})) as J;
  if (v === undefined) delete cur[path[path.length - 1]!];
  else cur[path[path.length - 1]!] = v;
}
const check = (on: boolean, set: (v: boolean) => void, label: string) => {
  const b = el('input', { type: 'checkbox', checked: on });
  b.onchange = () => set(b.checked);
  return el('label', {}, b, ` ${label}`);
};

const SCORE: [string, string, number][] = [
  ['speed_bonus_factor', 'speed bonus ×', 0.05],
  ['projectile_points', 'shot down', 10],
  ['grenade_kill_factor', 'grenade kill ×', 0.05],
  ['pickup_points', 'pickup taken', 10],
  ['friendly_penalty', 'friendly hit −', 50],
  ['accuracy_bonus', 'accuracy bonus', 100],
  ['accuracy_power', 'accuracy curve', 0.5],
  ['clear_time_bonus', 'quick clear', 100],
  ['flawless_bonus', 'flawless', 100],
  ['health_bonus_per_point', 'per health left', 1],
  ['friendlies_saved', 'per friendly saved', 50],
  ['restart_bonus_cut', 'restart cuts bonus ×', 0.05],
];

export function openRules(ctx: RulesCtx) {
  const files = ctx.files();
  const lv = ctx.level();
  // Working copies.
  const packRulesWas = readJson(files, RULES) as J | null;
  const packR: J = structuredClone(packRulesWas ?? { schema: 1, id: 'rules' });
  const levelR: J = structuredClone(lv?.rules ?? {});
  const levelWas = JSON.stringify(lv?.rules ?? {});
  const ownW = readJson(files, WEAPONS) as J | null;
  const ownP = readJson(files, PARTICLES) as J | null;
  const ownA = readJson(files, AUDIO) as J | null;
  const ownSfx = (ownA?.sfx as Record<string, J> | undefined) ?? {};
  const sounds = new Map<string, J>([...Object.entries((readJson(ctx.view(), AUDIO)?.sfx as Record<string, J>) ?? {}), ...Object.entries(ownSfx)].map(([k, v]) => [k, structuredClone(v)]));
  /** Sounds changed (their entries) or taken out of the pack's own file (null). */
  const soundEdits: Record<string, J | null> = {};
  const audioFiles = [...ctx.view().keys()].filter((f) => /^assets\/.+\.(ogg|mp3|wav)$/.test(f)).sort();
  let curS = [...sounds.keys()].sort()[0] ?? '';
  let audio: HTMLAudioElement | null = null;
  const coreW = readJson(ctx.view(), WEAPONS) as J | null;
  const coreP = readJson(ctx.view(), PARTICLES) as J | null;
  const ownWeapons = new Map(((ownW?.weapons as J[]) ?? []).map((w) => [String(w.id), w]));
  const weapons = new Map<string, J>([...(((coreW?.weapons as J[]) ?? []).map((w) => [String(w.id), structuredClone(w)] as [string, J])), ...[...ownWeapons].map(([k, w]) => [k, structuredClone(w)] as [string, J])]);
  const ownPresets = (ownP?.presets as Record<string, J> | undefined) ?? {};
  const effects = new Map<string, J>([...Object.entries((coreP?.presets as Record<string, J>) ?? {}), ...Object.entries(ownPresets)].map(([k, v]) => [k, structuredClone(v)]));
  const touched = { weapon: new Set<string>(), effect: new Set<string>() };
  const gone = { weapon: new Set<string>(), effect: new Set<string>() };
  let grenade: J | null = structuredClone((ownW?.grenade as J | undefined) ?? null);
  let grenadeTouched = false;
  const pictures = [...ctx.view().keys()].filter((f) => /^assets\/images\/.+\.(png|webp|jpg)$/.test(f)).sort();

  let tab: 'rules' | 'weapons' | 'grenade' | 'effects' | 'sounds' = 'rules';
  let scope: 'pack' | 'level' = 'pack';
  let curW = [...weapons.keys()][0] ?? '';
  let curE = [...effects.keys()][0] ?? '';
  let raf = 0;

  const body = el('div');
  const msg = el('p', { className: 'warn' });
  const tabs = el('div', { className: 'row', style: 'gap:6px;margin:6px 0' });
  const card = el('div', { className: 'card', style: 'max-width:760px' }, el('h1', {}, 'Rules'), el('p', {}, 'How the pack plays: the player, scoring, difficulty and match scoring, and its weapons, grenade and particle effects. Empty boxes keep the value shown in gray.'), tabs, body, msg);
  const dlg = el('div', { className: 'dlg' }, card);
  const close = () => {
    cancelAnimationFrame(raf);
    audio?.pause();
    dlg.remove();
  };
  card.append(el('div', { className: 'row', style: 'margin-top:10px;gap:8px' }, el('button', { className: 'primary', textContent: 'Save', onclick: () => save() }), el('button', { textContent: 'Cancel', onclick: close })));
  document.body.append(dlg);

  function render() {
    cancelAnimationFrame(raf);
    tabs.replaceChildren(
      ...([
        ['rules', 'Rules'],
        ['weapons', 'Weapons'],
        ['grenade', 'Grenade'],
        ['effects', 'Effects'],
        ['sounds', 'Sounds'],
      ] as const).map(([t, label]) => el('button', { className: t === tab ? 'small on' : 'small', textContent: label, onclick: () => ((tab = t), render()) })),
    );
    body.replaceChildren();
    if (tab === 'rules') rulesTab();
    else if (tab === 'weapons') weaponsTab();
    else if (tab === 'grenade') grenadeTab();
    else if (tab === 'effects') effectsTab();
    else soundsTab();
  }

  // ---------- Rules ----------
  function rulesTab() {
    const r = scope === 'pack' ? packR : levelR;
    // What an empty box means: the engine's defaults, under the pack's rules for a level.
    const base = (path: string[]) => (scope === 'level' ? (get(packR, path) ?? get(DEFAULT_RULES, path)) : get(DEFAULT_RULES, path));
    const n = (path: string[], o: { min?: number; max?: number; step?: number } = {}) => optNum(get(r, path) as number | undefined, (v) => put(r, path, v), { ...o, placeholder: String(base(path) ?? '') });
    if (lv) body.append(field('for', choose<'pack' | 'level'>([['pack', 'the whole pack (rules.json)'], ['level', `this level only (${lv.id})`]], scope, (v) => ((scope = v), render()))));
    body.append(
      el('h3', {}, 'Player'),
      field('health', n(['player', 'health'], { min: 1, step: 10 }), hint(' armor up to '), n(['player', 'armor_max'], { min: 0, step: 10 })),
      field('magazine', n(['player', 'magazine'], { min: 1, max: 30, step: 1 }), hint(' rounds, reload '), n(['player', 'reload_time'], { min: 0.1, max: 5, step: 0.1 }), hint(' s')),
      el('h3', {}, 'Score'),
    );
    // Label and box in pairs, two pairs a row when they fit, one on a phone.
    const grid = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill, minmax(220px, 1fr));gap:4px 16px' });
    for (const [k, label, step] of SCORE) grid.append(el('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, hint(label), n(['score', k], { min: 0, step })));
    body.append(grid);
    // Combo steps.
    const steps = r.combo_steps as { at: number; mult: number }[] | undefined;
    body.append(el('h3', {}, 'Combo'));
    if (!steps) {
      const shown = (base(['combo_steps']) as { at: number; mult: number }[]).map((s) => `${s.at} hits ×${s.mult}`).join(', ');
      body.append(field('steps', hint(shown), el('button', { className: 'small', textContent: 'Change', onclick: () => ((r.combo_steps = structuredClone(base(['combo_steps']))), render()) })));
    } else {
      steps.forEach((s, i) =>
        body.append(field(i ? '' : 'steps', optNum(s.at, (v) => (s.at = Math.max(0, Math.round(v ?? 0))), { min: 0, step: 1 }), hint(' hits in a row: score ×'), optNum(s.mult, (v) => (s.mult = v ?? 1), { min: 0.1, step: 0.25 }), el('button', { className: 'small', textContent: '×', onclick: () => (steps.splice(i, 1), render()) }))),
      );
      body.append(field('', el('button', { className: 'small', textContent: '+ step', onclick: () => (steps.push({ at: (steps.at(-1)?.at ?? 0) + 10, mult: (steps.at(-1)?.mult ?? 1) + 1 }), render()) }), el('button', { className: 'small', textContent: 'Back to the default', onclick: () => (delete r.combo_steps, render()) })));
    }
    body.append(el('h3', {}, 'Ranks'), field('of par score', ...(['S', 'A', 'B', 'C'] as const).flatMap((k) => [hint(` ${k} `), n(['ranks', k], { min: 0, step: 0.05 })])));
    body.append(el('h3', {}, 'Difficulty'), el('p', { className: 'hint' }, 'Multipliers on each difficulty, for every actor (an actor can add its own).'));
    const dg = el('div', { className: 'mults', style: 'display:grid;grid-template-columns:60px repeat(5, minmax(0, 74px));gap:4px;align-items:center' }, hint(''), hint('timers'), hint('damage'), hint('score'), hint('accuracy'), hint('path speed'));
    for (const d of ['easy', 'normal', 'hard']) {
      dg.append(hint(d));
      for (const k of ['timer_mult', 'damage_mult', 'score_mult', 'accuracy_mult', 'speed_mult']) dg.append(n(['difficulty', d, k], { min: 0.05, step: 0.05 }));
    }
    body.append(dg);
    // Match scoring.
    body.append(el('h3', {}, 'Match scoring'));
    const m = r.match as J | undefined;
    body.append(field('match', check(!!m, (v) => ((v ? (r.match = {}) : delete r.match), render()), 'a start beep, a stage clock and a score sheet, as practical shooting matches')));
    if (m) {
      const mn = (k: string, o: { min?: number; step?: number }, def: number) => optNum(m[k] as number | undefined, (v) => (v === undefined ? delete m[k] : (m[k] = v)), { ...o, placeholder: String(def) });
      const sd = (m.start_delay as [number, number] | undefined) ?? [1, 4];
      body.append(
        field('style', choose<string>([['hit_factor', 'hit factor: points less penalties, over time'], ['time_plus', 'time plus: time and points down, lowest wins']], (m.style as string) ?? 'hit_factor', (v) => ((m.style = v), render()))),
        field('beep after', optNum(sd[0], (v) => (m.start_delay = [v ?? 1, sd[1]])), hint(' to '), optNum(sd[1], (v) => (m.start_delay = [sd[0], v ?? 4])), hint(' s, at random')),
        field('miss', mn('miss_penalty', { min: 0, step: 1 }, 10), hint(' per hit still needed; no-shoot hit '), mn('no_shoot_penalty', { min: 0, step: 1 }, 10)),
      );
      if (m.style === 'time_plus') body.append(field('point down', mn('down_seconds', { min: 0, step: 0.5 }, 1), hint(' s each')));
    }
  }

  // ---------- Weapons ----------
  function weaponsTab() {
    body.append(el('p', { className: 'hint' }, 'A weapon pickup changes what each strike of the real gun does for a while: more pellets, a wider hit, more damage, a burst where it lands.'));
    const ids = [...weapons.keys()].filter((k) => !gone.weapon.has(k));
    const idIn = el('input', { type: 'text', placeholder: 'new weapon id', style: 'width:140px' });
    idIn.oninput = () => (idIn.value = idClean(idIn.value));
    body.append(
      el('div', { className: 'row', style: 'gap:6px;align-items:center' },
        ids.length ? choose(ids, ids.includes(curW) ? curW : ids[0]!, (v) => ((curW = v), render())) : hint('No weapons yet.'),
        idIn,
        el('button', { className: 'small', textContent: '+ weapon', onclick: () => {
          const id = idIn.value;
          if (!id || weapons.has(id) && !gone.weapon.has(id)) return (msg.textContent = id ? `There is already a weapon ${id}.` : 'Give the new weapon an id.');
          weapons.set(id, newWeapon(id));
          gone.weapon.delete(id);
          touched.weapon.add(id);
          curW = id;
          msg.textContent = '';
          render();
        } }),
      ),
    );
    const w = ids.includes(curW) ? weapons.get(curW) : ids[0] ? weapons.get((curW = ids[0])) : undefined;
    if (!w) return;
    const T = () => touched.weapon.add(curW);
    const own = ownWeapons.has(curW) || !coreHas('weapon', curW);
    const n = (k: string, o: { min?: number; max?: number; step?: number; placeholder?: string }) => optNum(w[k] as number | undefined, (v) => (T(), v === undefined ? delete w[k] : (w[k] = v)), o);
    const nameIn = el('input', { type: 'text', value: String(w.name ?? '') });
    nameIn.oninput = () => (T(), (w.name = nameIn.value));
    if (!own) body.append(el('p', { className: 'hint' }, 'The core library’s weapon: a change makes the pack’s own copy, used in this pack only.'));
    body.append(
      field('name', nameIn),
      field('icon', optPick(pictures, w.icon as string | undefined, (v) => (T(), v ? (w.icon = v) : delete w.icon))),
      field('hit', n('hit_radius', { min: 0.005, step: 0.005, placeholder: '0.02' }), hint(' of the picture’s height round the strike, damage ×'), n('damage_mult', { min: 0, step: 0.25, placeholder: '1' })),
      field('pellets', n('pellets', { min: 1, step: 1, placeholder: '1' }), hint(' spread '), n('pellet_spread', { min: 0, step: 0.005, placeholder: '0' })),
      field('rounds', n('magazine_bonus', { min: 0, step: 1, placeholder: '0' }), hint(' more in the magazine, '), n('free_rounds', { min: 0, step: 1, placeholder: '0' }), hint(' free')),
      field('lasts', n('duration_seconds', { min: 1, step: 1, placeholder: '—' }), hint(' s, or '), n('duration_rounds', { min: 1, step: 1, placeholder: '—' }), hint(' rounds (whichever ends first)')),
      field('sound', optPick(ctx.sfx(), w.fire_sfx as string | undefined, (v) => (T(), v ? (w.fire_sfx = v) : delete w.fire_sfx)), hint(' hit effect '), optPick(ctx.particles(), w.hit_effect as string | undefined, (v) => (T(), v ? (w.hit_effect = v) : delete w.hit_effect))),
      field('burst', check(!!w.blast, (v) => (T(), v ? (w.blast = { radius: 0.1, damage: 2 }) : delete w.blast, render()), 'each round bursts where it lands (a launcher)')),
    );
    const b = w.blast as J | undefined;
    if (b) {
      const bn = (k: string, o: { min?: number; step?: number; placeholder?: string }) => optNum(b[k] as number | undefined, (v) => (T(), v === undefined ? delete b[k] : (b[k] = v)), o);
      body.append(
        field('reach', bn('radius', { min: 0.01, step: 0.01 }), hint(' of the picture (flat), '), bn('radius_m', { min: 0.1, step: 0.5, placeholder: 'same' }), hint(' m (world)')),
        field('damage', bn('damage', { min: 0.5, step: 0.5 }), hint(' points ×'), bn('score_mult', { min: 0, step: 0.25, placeholder: '1' })),
        field('blast', optPick(ctx.particles(), b.effect as string | undefined, (v) => (T(), v ? (b.effect = v) : delete b.effect), '(no effect)'), optPick(ctx.sfx(), b.sfx as string | undefined, (v) => (T(), v ? (b.sfx = v) : delete b.sfx), '(no sound)')),
      );
    }
    if (ownWeapons.has(curW) || !coreHas('weapon', curW))
      body.append(el('div', { className: 'row', style: 'margin-top:6px' }, el('button', { className: 'small', textContent: coreHas('weapon', curW) ? 'Back to the core weapon' : 'Delete weapon', onclick: () => {
        touched.weapon.delete(curW);
        const c = coreEntry('weapon', curW);
        if (c) {
          // Back to core's: the pack's own copy goes.
          weapons.set(curW, structuredClone(c));
          ownWeapons.delete(curW);
          dropOwn.weapon.add(curW);
        } else gone.weapon.add(curW);
        render();
      } })));
  }
  const coreOnly = () => ctx.core();
  const coreEntry = (kind: 'weapon' | 'effect', id: string): J | undefined => (kind === 'weapon' ? ((readJson(coreOnly(), WEAPONS)?.weapons as J[]) ?? []).find((x) => x.id === id) : (readJson(coreOnly(), PARTICLES)?.presets as Record<string, J> | undefined)?.[id]);
  const coreHas = (kind: 'weapon' | 'effect', id: string) => !!coreEntry(kind, id);
  /** Own copies to drop (back to core's). */
  const dropOwn = { weapon: new Set<string>(), effect: new Set<string>() };

  // ---------- Grenade ----------
  function grenadeTab() {
    body.append(el('p', { className: 'hint' }, 'Shoot the grenade button to arm one, then shoot where it should land; it goes over cover and hurts everything near.'));
    if (!grenade) {
      const cg = readJson(coreOnly(), WEAPONS)?.grenade as J | undefined;
      body.append(el('p', {}, 'The pack has no grenades.'), el('button', { className: 'small', textContent: 'Give it grenades', onclick: () => ((grenade = structuredClone(cg ?? { max_carried: 3, radius: 0.14, radius_m: 3, damage: 3 })), (grenadeTouched = true), render()) }));
      return;
    }
    const g = grenade;
    const T = () => (grenadeTouched = true);
    const n = (k: string, o: { min?: number; step?: number; placeholder?: string }) => optNum(g[k] as number | undefined, (v) => (T(), v === undefined ? delete g[k] : (g[k] = v)), o);
    body.append(
      field('carried', n('max_carried', { min: 0, step: 1, placeholder: '3' }), hint(' at most')),
      field('reach', n('radius', { min: 0.01, step: 0.01 }), hint(' of the picture (flat), '), n('radius_m', { min: 0.1, step: 0.5, placeholder: 'same' }), hint(' m (world)')),
      field('damage', n('damage', { min: 0, step: 0.5 }), hint(' points ×'), n('score_mult', { min: 0, step: 0.05, placeholder: '0.75' })),
      field('sounds', optPick(ctx.sfx(), g.arm_sfx as string | undefined, (v) => (T(), v ? (g.arm_sfx = v) : delete g.arm_sfx), '(arming: none)'), optPick(ctx.sfx(), g.explode_sfx as string | undefined, (v) => (T(), v ? (g.explode_sfx = v) : delete g.explode_sfx), '(blast: none)')),
      field('effect', optPick(ctx.particles(), g.effect as string | undefined, (v) => (T(), v ? (g.effect = v) : delete g.effect))),
      el('div', { className: 'row', style: 'margin-top:6px' }, el('button', { className: 'small', textContent: 'No grenades', onclick: () => ((grenade = null), (grenadeTouched = true), render()) })),
    );
  }

  // ---------- Effects ----------
  function effectsTab() {
    body.append(el('p', { className: 'hint' }, 'Particle effects: sparks where a shot hits, bursts where something dies. Actors, weapons, pickups and effect events name them.'));
    const ids = [...effects.keys()].filter((k) => !gone.effect.has(k));
    const idIn = el('input', { type: 'text', placeholder: 'new effect id', style: 'width:140px' });
    idIn.oninput = () => (idIn.value = idClean(idIn.value));
    body.append(
      el('div', { className: 'row', style: 'gap:6px;align-items:center' },
        ids.length ? choose(ids, ids.includes(curE) ? curE : ids[0]!, (v) => ((curE = v), render())) : hint('No effects yet.'),
        idIn,
        el('button', { className: 'small', textContent: '+ effect', onclick: () => {
          const id = idIn.value;
          if (!id || (effects.has(id) && !gone.effect.has(id))) return (msg.textContent = id ? `There is already an effect ${id}.` : 'Give the new effect an id.');
          effects.set(id, newEffect(pictures.find((p) => p.endsWith('/spark.png')) ?? pictures[0] ?? ''));
          gone.effect.delete(id);
          touched.effect.add(id);
          curE = id;
          msg.textContent = '';
          render();
        } }),
      ),
    );
    const p = ids.includes(curE) ? effects.get(curE) : ids[0] ? effects.get((curE = ids[0])) : undefined;
    if (!p) return;
    const T = () => touched.effect.add(curE);
    const n = (k: string, o: { min?: number; step?: number; placeholder?: string }) => optNum(p[k] as number | undefined, (v) => (T(), v === undefined ? delete p[k] : (p[k] = v)), o);
    const pair = (k: string, def: [number, number], step: number, labels: [string, string]) => {
      const v = (p[k] as [number, number] | undefined) ?? def;
      return [optNum(v[0], (x) => (T(), (p[k] = [x ?? def[0], ((p[k] as [number, number] | undefined) ?? def)[1]])), { step }), hint(labels[0]), optNum(v[1], (x) => (T(), (p[k] = [((p[k] as [number, number] | undefined) ?? def)[0], x ?? def[1]])), { step }), hint(labels[1])];
    };
    if (!ownPresets[curE] && coreHas('effect', curE)) body.append(el('p', { className: 'hint' }, 'The core library’s effect: a change makes the pack’s own copy, used in this pack only.'));
    const src = p.sheet ? 'sheet' : 'image';
    body.append(
      field('drawn from', choose<string>([['image', 'a picture'], ['sheet', 'a sprite sheet']], src, (v) => (T(), v === 'sheet' ? (delete p.image, (p.sheet = ctx.sheets()[0] ?? '')) : (delete p.sheet, (p.image = pictures[0] ?? '')), render())),
        src === 'image' ? optPick(pictures, p.image as string | undefined, (v) => (T(), (p.image = v ?? ''))) : optPick(ctx.sheets(), p.sheet as string | undefined, (v) => (T(), (p.sheet = v ?? '')))),
      field('particles', n('count', { min: 1, step: 1 }), hint(' lasting '), n('lifetime', { min: 0.05, step: 0.05 }), hint(' s')),
      field('speed', ...pair('speed', [0.3, 0.8], 0.05, [' to ', ' picture heights a second'])),
      field('direction', ...pair('angle', [0, 360], 15, [' to ', '° (0 is right, 90 up)'])),
      field('size', ...pair('scale', [1, 1], 0.1, [' at the start, ', ' at the end'])),
      field('gravity', n('gravity', { step: 0.1, placeholder: '0' }), hint(' pulls them down (less than 0: up)')),
      field('', check(p.fade !== false, (v) => (T(), v ? delete p.fade : (p.fade = false)), 'fades out'), check(!!p.additive, (v) => (T(), v ? (p.additive = true) : delete p.additive), 'glows (adds light)')),
    );
    // A preview: the effect bursting again and again.
    const cv = el('canvas', { width: 320, height: 180, style: 'background:#0b0d12;border:1px solid var(--line);border-radius:8px;margin-top:6px' });
    body.append(cv);
    const g = cv.getContext('2d')!;
    let parts: { x: number; y: number; vx: number; vy: number; t: number }[] = [];
    let last = performance.now(), next = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const H = cv.height, life = Math.max(0.05, (p.lifetime as number) || 0.4);
      if (now > next) {
        const [s0, s1] = (p.speed as [number, number]) ?? [0.3, 0.8], [a0, a1] = (p.angle as [number, number]) ?? [0, 360];
        for (let i = 0; i < Math.min(200, (p.count as number) || 1); i++) {
          const a = ((a0 + Math.random() * (a1 - a0)) * Math.PI) / 180, s = (s0 + Math.random() * (s1 - s0)) * H;
          parts.push({ x: cv.width / 2, y: H / 2, vx: Math.cos(a) * s, vy: -Math.sin(a) * s, t: 0 });
        }
        next = now + Math.max(600, life * 1000 + 300);
      }
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, cv.width, H);
      const img = p.image ? ctx.images().get(p.image as string) : undefined;
      const [c0, c1] = (p.scale as [number, number]) ?? [1, 1];
      g.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
      parts = parts.filter((q) => (q.t += dt) < life);
      for (const q of parts) {
        q.vy += ((p.gravity as number) || 0) * H * dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        const k = q.t / life, sz = 12 * (c0 + (c1 - c0) * k);
        g.globalAlpha = p.fade === false ? 1 : 1 - k;
        if (img) g.drawImage(img, q.x - sz / 2, q.y - sz / 2, sz, sz);
        else {
          g.fillStyle = '#cfd6e6';
          g.fillRect(q.x - sz / 4, q.y - sz / 4, sz / 2, sz / 2);
        }
      }
      g.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    if (ownPresets[curE] || !coreHas('effect', curE))
      body.append(el('div', { className: 'row', style: 'margin-top:6px' }, el('button', { className: 'small', textContent: coreHas('effect', curE) ? 'Back to the core effect' : 'Delete effect', onclick: () => {
        touched.effect.delete(curE);
        const c = coreEntry('effect', curE);
        if (c) {
          effects.set(curE, structuredClone(c));
          delete ownPresets[curE];
          dropOwn.effect.add(curE);
        } else gone.effect.add(curE);
        render();
      } })));
  }

  // ---------- Sounds ----------
  function soundsTab() {
    body.append(el('p', { className: 'hint' }, 'The sounds actors, weapons, pickups and sound events name by id. Add new sound files with Add file…; here, set how loud each plays and other takes of it, picked at random each time.'));
    const ids = [...sounds.keys()].sort();
    if (!ids.length) return body.append(el('p', {}, 'No sounds yet: add one with Add file….'));
    if (!ids.includes(curS)) curS = ids[0]!;
    const s = sounds.get(curS)!;
    const coreS = (readJson(coreOnly(), AUDIO)?.sfx as Record<string, J> | undefined)?.[curS];
    const T = () => (soundEdits[curS] = s);
    const play = () => {
      const all = [s.file as string, ...((s.variations as string[] | undefined) ?? [])].filter(Boolean);
      const f = all[Math.floor(Math.random() * all.length)]!;
      const bytes = ctx.view().get(f);
      if (!bytes) return void (msg.textContent = `${f} is not in the pack.`);
      audio?.pause();
      audio = new Audio(URL.createObjectURL(new Blob([bytes as BlobPart])));
      audio.volume = Math.min(1, Math.max(0, (s.volume as number | undefined) ?? 1));
      void audio.play();
    };
    body.append(el('div', { className: 'row', style: 'gap:6px;align-items:center' }, choose(ids, curS, (v) => ((curS = v), render())), el('button', { className: 'small', textContent: '▶ Play', onclick: play, title: 'A take at random, at its volume' })));
    if (!ownSfx[curS] && coreS && !soundEdits[curS]) body.append(el('p', { className: 'hint' }, 'The core library’s sound: a change makes the pack’s own copy, used in this pack only.'));
    const vol = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String((s.volume as number | undefined) ?? 1), style: 'width:160px' });
    const volN = hint(` ${Math.round(100 * ((s.volume as number | undefined) ?? 1))}%`);
    vol.oninput = () => {
      s.volume = Number(vol.value);
      volN.textContent = ` ${Math.round(100 * Number(vol.value))}%`;
      T();
    };
    body.append(field('file', optPick(audioFiles, s.file as string, (v) => (T(), v && (s.file = v)), '(pick one)')), field('volume', vol, volN));
    const vars = (s.variations as string[] | undefined) ?? [];
    vars.forEach((v, i) =>
      body.append(field(i ? '' : 'other takes', optPick(audioFiles, v, (x) => (T(), x ? (vars[i] = x) : vars.splice(i, 1), (s.variations = vars), render()), '(none)'), el('button', { className: 'small', textContent: '×', onclick: () => (T(), vars.splice(i, 1), (s.variations = vars), render()) }))),
    );
    body.append(field(vars.length ? '' : 'other takes', el('button', { className: 'small', textContent: '+ take', onclick: () => (T(), (s.variations = [...vars, audioFiles.find((f) => f !== s.file) ?? audioFiles[0] ?? '']), render()) })));
    if (ownSfx[curS] || soundEdits[curS])
      body.append(el('div', { className: 'row', style: 'margin-top:6px' }, el('button', { className: 'small', textContent: coreS ? 'Back to the core sound' : 'Delete sound', onclick: () => {
        if (coreS) sounds.set(curS, structuredClone(coreS));
        else sounds.delete(curS);
        soundEdits[curS] = null;
        render();
      } })));
  }

  function save() {
    // Check what changed.
    const bad: string[] = [...rulesProblems(packR), ...rulesProblems(levelR)];
    for (const id of touched.weapon) if (!gone.weapon.has(id)) bad.push(...weaponProblems(weapons.get(id)!).map((m) => `${id}: ${m}`));
    for (const id of touched.effect) if (!gone.effect.has(id)) bad.push(...effectProblems(effects.get(id)!).map((m) => `${id}: ${m}`));
    for (const [id, e] of Object.entries(soundEdits)) if (e && !e.file) bad.push(`${id}: pick its file.`);
    if (bad.length) return void (msg.textContent = bad.join(' '));
    const wrote: string[] = [];
    const rulesNow = tidy(packR) as J;
    if (JSON.stringify(rulesNow) !== JSON.stringify(tidy(packRulesWas ?? { schema: 1, id: 'rules' }))) {
      ctx.write(RULES, rulesNow);
      wrote.push(RULES);
    }
    if (lv && JSON.stringify(tidy(levelR) ?? {}) !== levelWas) {
      ctx.setLevelRules(tidy(levelR) as J | undefined);
      wrote.push(`${lv.id}’s rules`);
    }
    let wf: J | null = ownW;
    let wChanged = false;
    for (const id of [...gone.weapon, ...dropOwn.weapon])
      if (wf && ((wf.weapons as J[]) ?? []).some((x) => x.id === id)) {
        wf = withoutEntry(wf, 'weapon', id);
        wChanged = true;
      }
    for (const id of touched.weapon)
      if (!gone.weapon.has(id)) {
        wf = withEntry(wf, 'weapon', id, weapons.get(id)!);
        wChanged = true;
      }
    if (grenadeTouched) {
      wf = withGrenade(wf, grenade);
      wChanged = true;
    }
    if (wChanged && wf) {
      ctx.write(WEAPONS, wf);
      wrote.push(WEAPONS);
    }
    if (Object.keys(soundEdits).length) {
      ctx.write(AUDIO, withSounds(ownA, soundEdits));
      wrote.push(AUDIO);
    }
    let pf: J | null = ownP;
    let pChanged = false;
    for (const id of [...gone.effect, ...dropOwn.effect])
      if (pf && (pf.presets as J | undefined)?.[id]) {
        pf = withoutEntry(pf, 'effect', id);
        pChanged = true;
      }
    for (const id of touched.effect)
      if (!gone.effect.has(id)) {
        pf = withEntry(pf, 'effect', id, effects.get(id)!);
        pChanged = true;
      }
    if (pChanged && pf) {
      ctx.write(PARTICLES, pf);
      wrote.push(PARTICLES);
    }
    close();
    if (wrote.length) ctx.done(`Saved ${wrote.join(', ')}.`);
  }
  render();
}
