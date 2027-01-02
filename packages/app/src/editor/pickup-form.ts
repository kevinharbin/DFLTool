// The pickup form's entry in pickups.json: made new, or merged into an existing entry so that anything else
// it has is kept, and put in the pack's own pickups.json in place of one of the same
// id. Kept apart from the form so it can be tested without a browser.

export const PICKUP_TYPES = ['health', 'armor', 'weapon', 'grenade', 'score'] as const;
export type PickupType = (typeof PICKUP_TYPES)[number];

export interface PickupSpec {
  id: string;
  type: PickupType;
  /** Health or armor given, grenades given, or points (score); a weapon pickup has none. */
  value?: number;
  weapon?: string;
  /** Armor only: the most armor the player can hold once they take it, when above the rules' cap (heavy armor). */
  armor_max?: number;
  sprite: { sheet: string; animation: string };
  /** Size on screen, a share of the picture height at depth 0.5. */
  height: number;
  lifetime: number;
  points: number;
  collect_sfx?: string;
  /** A particle effect where it is taken. */
  effect?: string;
  model?: string;
}

/** What the value means for each type, for the form. */
export const VALUE_LABEL: Record<PickupType, string> = { health: 'health it gives', armor: 'armor it gives', weapon: '', grenade: 'grenades it gives', score: 'points it gives' };
const ASK: Record<PickupType, string> = { health: 'how much health it gives', armor: 'how much armor it gives', weapon: '', grenade: 'how many grenades it gives', score: 'how many points it gives' };

/** What the spec needs: messages, empty when it is ready. `anims` gives each sheet's animations. */
export function pickupProblems(s: PickupSpec, anims: (sheet: string) => string[] | undefined): string[] {
  const out: string[] = [];
  if (!/^[a-z0-9_-]{1,48}$/.test(s.id)) out.push('The id needs lowercase letters, digits, hyphens or underscores.');
  if (s.type === 'weapon' && !s.weapon) out.push('A weapon pickup needs a weapon.');
  if (s.type !== 'weapon' && !(s.value !== undefined && s.value >= 0)) out.push(`Say ${ASK[s.type]}.`);
  const a = anims(s.sprite.sheet);
  if (!a) out.push('Pick its sprite sheet.');
  else if (!a.includes(s.sprite.animation)) out.push(`The sheet has no animation ${s.sprite.animation || '(none)'}.`);
  if (!(s.height > 0)) out.push('Its height must be more than 0.');
  if (!(s.lifetime > 0)) out.push('Its lifetime must be more than 0.');
  if (s.type === 'armor' && s.armor_max !== undefined && !(s.armor_max > 0)) out.push('Its armor cap must be more than 0.');
  return out;
}

type J = Record<string, unknown>;

/** The pickups.json entry for the spec; with `base` (the entry as it is), what the form does not show is kept. */
export function pickupEntry(s: PickupSpec, base?: J): J {
  const o: J = base ? JSON.parse(JSON.stringify(base)) : {};
  const put = (k: string, v: unknown) => {
    if (v === undefined) delete o[k];
    else o[k] = v;
  };
  o.id = s.id;
  put('model', s.model);
  o.type = s.type;
  put('value', s.type === 'weapon' ? undefined : s.value);
  put('weapon', s.type === 'weapon' ? s.weapon : undefined);
  put('armor_max', s.type === 'armor' ? s.armor_max : undefined);
  o.sprite = { sheet: s.sprite.sheet, animation: s.sprite.animation };
  // The defaults (height 0.08, points 100) are left out of a new entry, kept in an existing one that has them.
  put('height', s.height === 0.08 && !(base && 'height' in base) ? undefined : s.height);
  o.lifetime = s.lifetime;
  put('points', s.points === 100 && !(base && 'points' in base) ? undefined : s.points);
  put('collect_sfx', s.collect_sfx);
  put('effect', s.effect);
  if (base) return o;
  const order = ['id', 'model', 'type', 'value', 'armor_max', 'weapon', 'sprite', 'height', 'lifetime', 'points', 'collect_sfx', 'effect'];
  return Object.fromEntries(order.filter((k) => k in o).map((k) => [k, o[k]]));
}

/** The pack's own pickups.json (or a new one) with `entry` in place of the entry of its id, or added. */
export function withPickup(file: J | null, entry: J): J {
  const f: J = file ? JSON.parse(JSON.stringify(file)) : { schema: 1, id: 'pickups', pickups: [] };
  const list = (Array.isArray(f.pickups) ? f.pickups : (f.pickups = [])) as J[];
  const at = list.findIndex((p) => p.id === entry.id);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
  return f;
}
