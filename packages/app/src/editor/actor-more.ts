// The actor dialog's More settings: sounds, effects, the rest of the attack, falling, exploding, drops,
// difficulty and the rest, edited in a MoreSpec (new-actor.ts puts it into the actor's file).
import { el, field } from './form-kit.ts';
import { DIFFICULTIES, type Kind, type MoreSpec, type Mults } from './new-actor.ts';

export type MoreRefs = { sfx: string[]; particles: string[]; pickups: string[]; projectiles: string[] };

/** A number box that may be left empty (undefined). */
function optNum(v: number | undefined, set: (v: number | undefined) => void, o: { min?: number; max?: number; step?: number; placeholder?: string; width?: string } = {}) {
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
function optPick(options: string[], v: string | undefined, set: (v: string | undefined) => void, none = '(none)') {
  const s = el('select', { style: 'width:auto;max-width:190px' });
  for (const [val, t] of [['', none], ...(v && !options.includes(v) ? [[v, v]] : []), ...options.map((o) => [o, o])]) s.append(el('option', { value: val! }, t!));
  s.value = v ?? '';
  s.onchange = () => set(s.value || undefined);
  return s;
}
const hint = (t: string) => el('span', { className: 'hint' }, t);
const check = (on: boolean, set: (v: boolean) => void, label: string) => {
  const b = el('input', { type: 'checkbox', checked: on });
  b.onchange = () => set(b.checked);
  return el('label', {}, b, ` ${label}`);
};

/**
 * The More settings part of the actor dialog, editing `m` in place; `redraw` draws the dialog again (after
 * a part is turned on or off). `open` keeps it open across redraws.
 */
export function moreSettings(m: MoreSpec, o: { kind: Kind; moves: boolean; refs: MoreRefs; open: { v: boolean }; redraw: () => void }): HTMLElement {
  const { refs, redraw } = o;
  const box = el('details', { open: o.open.v, style: 'margin-top:10px' });
  box.ontoggle = () => (o.open.v = box.open);
  box.append(el('summary', { style: 'cursor:pointer;font-weight:600' }, 'More settings'), el('p', { className: 'hint' }, 'Sounds, effects, how it attacks, falls, explodes and drops things, and its difficulty. All optional.'));

  // Sounds and effects.
  const snd = (m.sounds ??= {});
  box.append(el('h3', {}, 'Sounds'));
  for (const [k, t] of [['spawn', 'appears'], ['hit', 'hit'], ['die', 'dies'], ['escape', 'escapes']] as const) box.append(field(t, optPick(refs.sfx, snd[k], (v) => (snd[k] = v))));
  const fx = (m.effects ??= {});
  box.append(el('h3', {}, 'Effects'));
  if (!refs.particles.length) box.append(el('p', { className: 'hint' }, 'The pack has no particle effects.'));
  else for (const [k, t] of [['hit', 'hit'], ['die', 'dies']] as const) box.append(field(t, optPick(refs.particles, fx[k], (v) => (fx[k] = v))));

  // The rest of the attack.
  if (o.kind === 'enemy' || o.kind === 'boss') {
    const at = (m.attack ??= {});
    box.append(el('h3', {}, 'Attack'));
    const type = el('select', { style: 'width:auto' });
    for (const [v, t] of [['telegraph', 'aims, then hits'], ['projectile', 'fires a shot that can be shot down'], ['both', 'both']]) type.append(el('option', { value: v! }, t!));
    type.value = at.type ?? 'telegraph';
    type.onchange = () => {
      at.type = type.value as NonNullable<typeof at.type>;
      if (at.type === 'telegraph') delete at.projectile;
      else at.projectile ??= { actor: refs.projectiles[0] ?? '', speed: 0.6 };
      redraw();
    };
    box.append(field('how', type));
    if (at.type && at.type !== 'telegraph') {
      const pr = (at.projectile ??= { actor: refs.projectiles[0] ?? '', speed: 0.6 });
      box.append(field('shot', optPick(refs.projectiles, pr.actor || undefined, (v) => (pr.actor = v ?? ''), '(pick one)'), optNum(pr.speed, (v) => (pr.speed = v ?? 0.6), { min: 0.05, step: 0.05 }), hint(' speed')));
    }
    box.append(
      field('warning sound', optPick(refs.sfx, at.telegraph_sfx, (v) => (at.telegraph_sfx = v))),
      field('again every', optNum(at.repeat, (v) => (at.repeat = v), { min: 0.1, placeholder: 'once' }), hint(' s')),
      field('on the move', optNum(at.moving_accuracy, (v) => (at.moving_accuracy = v), { min: 0, max: 1, step: 0.05, placeholder: '0.5' }), hint(' × accuracy while moving')),
      field('from a crouch', optNum(at.crouch_accuracy, (v) => (at.crouch_accuracy = v), { min: 0, step: 0.05, placeholder: '1.2' }), hint(' × accuracy')),
    );
  }
  if (o.moves) box.append(field('speed', optNum(m.speed, (v) => (m.speed = v), { min: 0, step: 0.05, placeholder: 'its kind’s' }), hint(' when it moves without a path')));

  // When killed.
  box.append(el('h3', {}, 'When killed'));
  box.append(field('falls', check(!!m.die_fall, (v) => ((m.die_fall = v ? {} : undefined), redraw()), 'stops, hangs a moment, then drops (birds, drones)')));
  if (m.die_fall) {
    const f = m.die_fall;
    box.append(field('', optNum(f.pause, (v) => (f.pause = v), { min: 0, step: 0.05, placeholder: '0.35' }), hint(' s hanging, '), optNum(f.speed, (v) => (f.speed = v), { min: 0.1, placeholder: '1.6' }), hint(' drop speed, bursts after '), optNum(f.burst, (v) => (f.burst = v), { min: 0.05, step: 0.05, placeholder: 'never' }), hint(' s')));
  }
  box.append(field('explodes', check(!!m.explode, (v) => ((m.explode = v ? { radius: 1.5, damage: 10 } : undefined), redraw()), 'hurting what is near (a barrel)')));
  if (m.explode) {
    const x = m.explode;
    box.append(
      field('reach', optNum(x.radius, (v) => (x.radius = v ?? 0), { min: 0.1 }), hint(' of its own heights (flat levels), '), optNum(x.radius_m, (v) => (x.radius_m = v), { min: 0.1, placeholder: 'same' }), hint(' m (world levels)')),
      field('damage', optNum(x.damage, (v) => (x.damage = v ?? 0), { min: 0, step: 1 }), hint(' after '), optNum(x.delay, (v) => (x.delay = v), { min: 0, max: 5, step: 0.05, placeholder: '0.15' }), hint(' s, points ×'), optNum(x.score_mult, (v) => (x.score_mult = v), { min: 0, step: 0.25, placeholder: '1' })),
      field('blast', optPick(refs.particles, x.effect, (v) => (x.effect = v), '(no effect)'), optPick(refs.sfx, x.sfx, (v) => (x.sfx = v), '(no sound)')),
    );
  }
  const drops = (m.drops ??= []);
  box.append(field('drops', hint(drops.length ? 'Each has its chance in turn; the first that comes up drops.' : 'nothing')));
  drops.forEach((d, i) =>
    box.append(
      el('div', { className: 'row', style: 'gap:4px;align-items:center;margin:2px 0 2px 96px;flex-wrap:wrap' },
        optPick(refs.pickups, d.pickup || undefined, (v) => (d.pickup = v ?? ''), '(pick one)'),
        optNum(d.chance, (v) => (d.chance = v), { min: 0, max: 1, step: 0.05, placeholder: '1', width: '56px' }), hint('chance'),
        optNum(d.lifetime, (v) => (d.lifetime = v), { min: 0.5, step: 0.5, placeholder: 'own', width: '64px' }), hint('s'),
        el('button', { className: 'small', textContent: '×', onclick: () => (drops.splice(i, 1), redraw()) }),
      ),
    ),
  );
  if (drops.length < 8 && refs.pickups.length) box.append(el('div', { style: 'margin-left:96px' }, el('button', { className: 'small', textContent: '+ drop', onclick: () => (drops.push({ pickup: refs.pickups[0]!, chance: 0.3 }), redraw()) })));

  // Difficulty.
  box.append(el('h3', {}, 'Difficulty'), el('p', { className: 'hint' }, 'Multipliers for this actor on each difficulty, over the pack’s own. Empty is 1.'));
  const dif = (m.difficulty ??= {});
  const grid = el('div', { style: 'display:grid;grid-template-columns:70px repeat(4, 64px);gap:4px;align-items:center' }, hint(''), hint('health'), hint('aim time'), hint('damage'), hint('accuracy'));
  for (const d of DIFFICULTIES) {
    const row: Mults = (dif[d] ??= {});
    grid.append(hint(d));
    for (const k of ['health_mult', 'delay_mult', 'damage_mult', 'accuracy_mult'] as const) grid.append(optNum(row[k], (v) => (row[k] = v), { min: 0.05, step: 0.05, placeholder: '1', width: '60px' }));
  }
  box.append(grid);

  // The rest.
  box.append(el('h3', {}, 'Other'));
  box.append(field('two players', check(!!m.shared, (v) => (m.shared = v || undefined), 'either player can hit it (bosses, large actors in split screen)')));
  box.append(field('depth scale', optNum(m.depth_scale, (v) => (m.depth_scale = v), { min: 0, step: 0.1, placeholder: '1' }), hint(' how much nearer makes it bigger (0 never)')));
  const tags = el('input', { type: 'text', value: (m.tags ?? []).join(', '), placeholder: 'switch, crate (optional)' });
  tags.onchange = () => {
    const t = tags.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
    m.tags = t.length ? t : undefined;
  };
  box.append(field('tags', tags), el('p', { className: 'hint' }, 'Words to find it by in the palette, besides those worked out from it.'));
  return box;
}
