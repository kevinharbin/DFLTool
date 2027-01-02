// The pack's rules, weapons, grenade and particle effects without the DOM: entries put into (or taken out
// of) the pack's own weapons.json and assets/particles.json, new entries, and what is wrong with them. The
// dialog is rules-ui.ts.
import { tidy } from './new-actor.ts';

type J = Record<string, unknown>;

export const WEAPONS = 'weapons.json';
export const PARTICLES = 'assets/particles.json';
export const RULES = 'rules.json';
export const AUDIO = 'assets/audio.json';

/** assets/audio.json with the sounds in `sfx` put in (or, null, taken out), each tidied; songs and the rest kept. */
export function withSounds(file: J | null, sfx: Record<string, J | null>): J {
  const f: J = file ? structuredClone(file) : { schema: 1, id: 'audio', sfx: {} };
  const all = (f.sfx && typeof f.sfx === 'object' ? f.sfx : (f.sfx = {})) as J;
  for (const [id, e] of Object.entries(sfx)) {
    if (!e) delete all[id];
    else {
      const t = tidy({ ...e, volume: e.volume === 1 ? undefined : e.volume }) as J;
      all[id] = t;
    }
  }
  return f;
}

/** A registry file with `entry` in place of the entry of its id, or added: weapons (a list) or presets (by id). */
export function withEntry(file: J | null, kind: 'weapon' | 'effect', id: string, entry: J): J {
  if (kind === 'weapon') {
    const f: J = file ? structuredClone(file) : { schema: 1, id: 'weapons', weapons: [] };
    const list = (Array.isArray(f.weapons) ? f.weapons : (f.weapons = [])) as J[];
    const e = tidy({ ...entry, id }) as J;
    const at = list.findIndex((w) => w.id === id);
    if (at >= 0) list[at] = e;
    else list.push(e);
    return f;
  }
  const f: J = file ? structuredClone(file) : { schema: 1, id: 'particles', presets: {} };
  const presets = (f.presets && typeof f.presets === 'object' ? f.presets : (f.presets = {})) as J;
  presets[id] = tidy(entry) ?? {};
  return f;
}

/** The file without the entry of that id. */
export function withoutEntry(file: J, kind: 'weapon' | 'effect', id: string): J {
  const f = structuredClone(file);
  if (kind === 'weapon') f.weapons = ((f.weapons as J[]) ?? []).filter((w) => w.id !== id);
  else delete (f.presets as J)[id];
  return f;
}

/** The grenade put into (or, null, taken out of) the pack's own weapons.json. */
export function withGrenade(file: J | null, g: J | null): J {
  const f: J = file ? structuredClone(file) : { schema: 1, id: 'weapons', weapons: [] };
  const t = g && tidy(g);
  if (t) f.grenade = t;
  else delete f.grenade;
  return f;
}

export const newWeapon = (id: string): J => ({ id, name: id, hit_radius: 0.02, duration_seconds: 20 });
export const newEffect = (image: string): J => ({ image, count: 8, lifetime: 0.4, speed: [0.3, 0.8], angle: [0, 360] });

/** What is wrong with a weapon: messages. */
export function weaponProblems(w: J): string[] {
  const out: string[] = [];
  if (!String(w.name ?? '').trim()) out.push('Give the weapon a name.');
  if (w.duration_seconds === undefined && w.duration_rounds === undefined) out.push('Say how long the weapon lasts: seconds, rounds or both.');
  const b = w.blast as J | undefined;
  if (b && !((b.radius as number) > 0 && (b.damage as number) > 0)) out.push('A burst needs a reach and damage above 0.');
  return out;
}
/** What is wrong with a particle effect: messages. */
export function effectProblems(p: J): string[] {
  const out: string[] = [];
  if (!p.image === !p.sheet) out.push('Give the effect a picture or a sprite sheet.');
  if (!((p.count as number) >= 1)) out.push('It needs at least 1 particle.');
  if (!((p.lifetime as number) > 0)) out.push('Its particles must last more than 0 s.');
  return out;
}
/** What is wrong with rules: messages. */
export function rulesProblems(r: J): string[] {
  const out: string[] = [];
  const steps = r.combo_steps as { at: number; mult: number }[] | undefined;
  if (steps && !steps.some((s) => s.at === 0)) out.push('The combo steps need one at 0 hits.');
  const m = (r.player as J | undefined)?.magazine as number | undefined;
  if (m !== undefined && !(m >= 1 && m <= 30)) out.push('The magazine holds 1 to 30 rounds.');
  return out;
}
