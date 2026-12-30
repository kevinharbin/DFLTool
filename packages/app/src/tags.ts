/**
 * Words to find actors and pickups by, in the editor's palette and on the 3D models page: worked out from
 * what they are and do, plus any tags their own file gives.
 */
import type { Actor, Pickups } from '@dfl/schema';

type Pickup = NonNullable<Pickups['pickups']>[number];

/** The tag for each kind of actor. */
const KIND: Record<Actor['kind'], string> = { enemy: 'enemy', boss: 'boss', friendly: "don't shoot", target: 'target', object: 'object', projectile: 'projectile' };

/** An actor's tags: its kind, then what it does, then its own. */
export function actorTags(a: Actor): string[] {
  const t = [KIND[a.kind]];
  if (a.explode) t.push('exploder');
  const move = a.movement?.type;
  if (move === 'fly') t.push('flying');
  else if (move === 'walk' || move === 'run') t.push('walking');
  if (a.attack) t.push('attacks');
  if (a.attack?.projectile) t.push('projectiles');
  if (a.drops?.length) t.push('drops items');
  if (a.model) t.push('3D');
  return [...new Set([...t, ...(a.tags ?? [])])];
}

/** A pickup's tags: pickup, and what it gives. */
export function pickupTags(p: Pickup): string[] {
  return ['pickup', p.type, ...(p.model ? ['3D'] : [])];
}

/** The order chips are shown in: kinds first, then the rest as found. */
const ORDER = ['enemy', 'boss', "don't shoot", 'target', 'object', 'projectile', 'pickup', 'barrier', 'exploder', 'switch', 'flying', 'walking', 'attacks', 'projectiles', 'drops items', 'weapon', 'grenade', 'health', 'armor', 'score', '3D'];

/**
 * A row of filter chips for the tags these items have. One chip on at a time: clicking a chip shows only the
 * items with that tag and turns the others off, and clicking it again shows everything. changed is called with
 * the tags picked (one or none).
 */
export function filterChips(box: HTMLElement, all: string[][], changed: (picked: Set<string>) => void, picked = new Set<string>()) {
  const found = [...new Set(all.flat())].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
  for (const p of [...picked]) if (!found.includes(p)) picked.delete(p);
  // Remembered from before chips were one at a time: keep the first.
  for (const p of [...picked].slice(1)) picked.delete(p);
  box.replaceChildren(
    ...found.map((tag) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = tag;
      b.classList.toggle('on', picked.has(tag));
      b.onclick = () => {
        const was = picked.has(tag);
        picked.clear();
        if (!was) picked.add(tag);
        for (const c of box.children) c.classList.toggle('on', picked.has(c.textContent ?? ''));
        changed(picked);
      };
      return b;
    }),
  );
  return picked;
}

/** Whether an item with these tags is shown under the picked chips. */
export const shows = (tags: string[], picked: Set<string>) => [...picked].every((p) => tags.includes(p));
