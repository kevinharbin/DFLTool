/** Gun profiles (spec 4 and M1): a name and the zero, kept on this device. */
import type { Zero } from '@dfl/detector';

export interface Gun {
  id: string;
  name: string;
  zero: Zero | null;
}

interface Store {
  guns: Gun[];
  /** Player 1's gun (the only one in one-player play). */
  current: string;
  /** Player 2's gun, in two-player split-screen play: a profile of its own, with its own zero. */
  second?: string;
}

const KEY = 'dfl-guns';

export function loadGuns(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Store | null;
    if (s?.guns?.length) return s;
  } catch {
    /* none saved */
  }
  return { guns: [{ id: 'gun-1', name: 'My gun', zero: null }], current: 'gun-1' };
}

export function saveGuns(s: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: profiles last for this visit */
  }
}

export function currentGun(s: Store): Gun {
  return s.guns.find((g) => g.id === s.current) ?? s.guns[0]!;
}

export function addGun(s: Store, name: string): Gun {
  const g: Gun = { id: `gun-${Date.now().toString(36)}`, name: name.trim() || `Gun ${s.guns.length + 1}`, zero: null };
  s.guns.push(g);
  s.current = g.id;
  saveGuns(s);
  return g;
}

/**
 * A player's gun: player 1's is the current one; player 2's is the one picked for them, or a new profile,
 * "Player 2's gun", made the first time it is needed (each player zeroes their own, spec 7.4.1).
 */
export function playerGun(s: Store, player: number): Gun {
  if (player === 0) return currentGun(s);
  const g = s.guns.find((x) => x.id === s.second && x.id !== s.current);
  if (g) return g;
  const other = s.guns.find((x) => x.id !== s.current);
  const two = other ?? { id: `gun-${Date.now().toString(36)}`, name: "Player 2's gun", zero: null };
  if (!other) s.guns.push(two);
  s.second = two.id;
  saveGuns(s);
  return two;
}
