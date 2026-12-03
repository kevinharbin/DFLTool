/** Gun profiles (spec 4 and M1): a name, an optional magazine size and the zero, kept on this device. */
import type { Zero } from '@dfl/detector';

export interface Gun {
  id: string;
  name: string;
  /** Used only when the pack sets no magazine size. */
  magazine?: number;
  zero: Zero | null;
}

interface Store {
  guns: Gun[];
  current: string;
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
