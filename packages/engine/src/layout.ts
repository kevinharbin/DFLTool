/**
 * Balancing a level's layout between the two halves (README "Balance score"): what each scene places
 * (spawns and pickups) is paired with its mirror image across the middle. Written into the level as
 * ordinary events, for the designer to see and change; nothing is made up while playing.
 *
 * - Pairs: an event with a mirrored partner (the same actor or pickup, at about the same time, at the
 *   mirrored place, its path mirrored too) is balanced already.
 * - The one-player layout: in a scene that leans, unpaired one-player events move to the mirrored
 *   place, one at a time, the one that raises the scene's one-player score most, while that helps (or,
 *   with no score to go by, every other one of the heavy half until the halves are within one); then
 *   the same over the whole level, where single scenes cannot be even on their own and can take turns.
 *   Nothing moves onto another event about the same time, nor where placementOk says it cannot stand.
 * - Two players: each unpaired event gets a mirrored copy for two players only (players 2), so a
 *   two-player game has more to shoot, not less. One that stands in the middle (either player could
 *   shoot it) is for one player only, with a copy squarely on each half. A copy that cannot stand where
 *   its mirror image is goes a little across, nearer or farther, on the same half; failing that, it is
 *   left out and the change says so, for a hand to place.
 */

type J = Record<string, unknown>;
interface Pt {
  t: number;
  x: number;
  y: number;
  depth?: number;
}

/** Scene x within this much of the middle counts as in the middle. */
const MIDDLE = 0.04;
/** An event that starts this near the middle would overlap its own mirrored copy. */
const NEAR_MIDDLE = 0.06;
/** Where the copies of one in the middle start: this far to each side of the middle. */
const SIDE_STEP = 0.125;
/** How close a partner must be to the mirrored place (scene units), time (s) and depth. */
const NEAR = 0.06, NEAR_T = 0.3, NEAR_DEPTH = 0.08;
/** A two-player copy may have been nudged this far across, and nearer or farther (to keep it out of a prop), and still be its event's partner. */
const NEAR_COPY = 0.45, NEAR_COPY_DEPTH = 0.21;
/** A move across may not land this near (x and y) another event's place, within CLASH_T seconds of it: a target popping up over a pal. */
const CLASH = 0.08, CLASH_T = 4;
/** Nudges tried, in order, for a copy that would stand in a prop or be hidden: across [dx], then nearer or farther as well [dx, depth]. */
const NUDGES: [number, number][] = [
  ...[0.02, -0.02, 0.04, -0.04, 0.06, -0.06, 0.09, -0.09, 0.12, -0.12].map((d): [number, number] => [d, 0]),
  ...[-0.05, 0.05, -0.1, 0.1].flatMap((dd) => [0, 0.04, -0.04, 0.08, -0.08].map((d): [number, number] => [d, dd])),
  // Last: farther along its half, as a hand would place it.
  ...[0.16, -0.16, 0.2, -0.2, 0.25, -0.25, 0.3, -0.3].flatMap((d) => [0, -0.05, 0.05, -0.1, 0.1].map((dd): [number, number] => [d, dd])),
];
/** Nudges tried for a one-player event moved across that would stand in a prop or be hidden. */
const FLIP_NUDGES = NUDGES.slice(0, 10);

/** Moved across by dx and nearer (negative) or farther by dd: its place and every point of its path. */
function nudged(e: J, dx: number, dd: number): J {
  const c = mirrored(e, dx);
  if (dd && typeof c.depth === 'number') {
    const d0 = c.depth as number;
    const md = (d: number) => r3(Math.min(0.98, Math.max(0.02, d + dd)));
    c.depth = md(d0);
    for (const k of pathOf(c) ?? []) if (typeof k.depth === 'number') k.depth = md(k.depth);
  }
  return c;
}

export interface LayoutChange {
  scene: number;
  /** The event, by index in the scene before the change. */
  event: number;
  kind: 'flip' | 'copy' | 'split';
  text: string;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const at = (e: J) => e.at as [number, number] | undefined;
const pathOf = (e: J) => (Array.isArray(e.path) ? (e.path as Pt[]) : null);
const nameOf = (e: J) => (e.type === 'spawn' ? (e.actor as string) : (e.pickup as string));

/** The event moved to the mirrored place across the middle (or across by dx), path and all. */
function mirrored(e: J, dx?: number): J {
  const c = structuredClone(e);
  const mx = (x: number) => r3(dx === undefined ? 1 - x : x + dx);
  const a = at(c);
  if (a) c.at = [mx(a[0]), a[1]];
  const p = pathOf(c);
  if (p) for (const k of p) k.x = mx(k.x);
  return c;
}

/** In the middle the whole time: its place and every point of its path. */
function inMiddle(e: J): boolean {
  const xs = [at(e)![0], ...(pathOf(e) ?? []).map((k) => k.x)];
  return xs.every((x) => Math.abs(x - 0.5) < MIDDLE);
}

/** Its half: where it spends its path on average (the place itself without one). */
function sideOf(e: J): 0 | 1 | null {
  const p = pathOf(e);
  const xs = p && p.length ? p.map((k) => k.x) : [at(e)![0]];
  const m = xs.reduce((a, x) => a + x, 0) / xs.length;
  return Math.abs(m - 0.5) < MIDDLE ? null : m < 0.5 ? 0 : 1;
}

/** Whether b stands at a's mirrored place (with its path), as the same thing at about the same time. */
function isMirror(a: J, b: J, loose = true): boolean {
  if (a.type !== b.type || nameOf(a) !== nameOf(b) || Math.abs((a.t as number) - (b.t as number)) > NEAR_T) return false;
  const pa = at(a)!, pb = at(b)!;
  const near = loose && (a.players === 2 || b.players === 2) ? NEAR_COPY : NEAR;
  if (Math.abs(pa[0] + pb[0] - 1) > near || Math.abs(pa[1] - pb[1]) > NEAR) return false;
  if (Math.abs(((a.depth as number | undefined) ?? 0.5) - ((b.depth as number | undefined) ?? 0.5)) > (near === NEAR ? NEAR_DEPTH : NEAR_COPY_DEPTH)) return false;
  const qa = pathOf(a), qb = pathOf(b);
  if (!qa !== !qb) return false;
  if (qa && qb) {
    if (qa.length !== qb.length) return false;
    return qa.every((k, i) => {
      const m = qb[i]!;
      return Math.abs(k.x + m.x - 1) <= near && Math.abs(k.y - m.y) <= NEAR && Math.abs(k.t - m.t) <= NEAR_T;
    });
  }
  return true;
}

/** How far b is from a's mirror image: its place, and the farthest point of its path. */
function mirrorError(a: J, b: J): number {
  const pa = at(a)!, pb = at(b)!, qa = pathOf(a) ?? [], qb = pathOf(b) ?? [];
  return Math.max(Math.abs(pa[0] + pb[0] - 1), ...qa.map((k, i) => Math.abs(k.x + (qb[i]?.x ?? 1 - k.x) - 1)));
}

/**
 * Pairs each event with a mirrored partner where it has one; returns the unpaired, by index. Exact mirror
 * images pair first, then a two-player copy that was nudged out of the way with its nearest event, so a
 * copy never takes another's partner and a second run pairs as the first left them.
 */
function unpaired(events: J[], idx: number[]): number[] {
  const left = new Set(idx);
  // Not across a wait (a hold or a choice): the later one comes only once the wait ends.
  const apart = (i: number, k: number) => events.slice(Math.min(i, k), Math.max(i, k)).some((e) => e.type === 'hold' || e.type === 'choice');
  for (const loose of [false, true]) {
    const pairs: [number, number, number][] = [];
    for (const i of idx)
      for (const k of idx)
        if (i < k && !inMiddle(events[i]!) && !inMiddle(events[k]!) && isMirror(events[i]!, events[k]!, loose) && !apart(i, k)) pairs.push([mirrorError(events[i]!, events[k]!) + Math.abs(k - i) * 1e-6, i, k]);
    for (const [, i, k] of pairs.sort((p, q) => p[0] - q[0]))
      if (left.has(i) && left.has(k)) {
        left.delete(i);
        left.delete(k);
      }
  }
  return idx.filter((i) => left.has(i));
}

/**
 * Event i moved across, where it fits (not on another one about the same time; placed where it can be, if
 * placementOk says): mirrored, or nudged a little from there. Null where nothing fits. Leaves events as they were.
 */
function flipFit(events: J[], laid: number[], i: number, si: number, opts: LayoutOptions): J | null {
  const was = events[i]!, m = mirrored(was), x0 = at(m)![0];
  for (const [d, dd] of [[0, 0] as [number, number], ...FLIP_NUDGES]) {
    const c = d || dd ? nudged(m, d, dd) : m;
    if (Math.abs(at(c)![0] - 0.5) < NEAR_MIDDLE || at(c)![0] < 0.5 !== x0 < 0.5 || across(c, x0) > across(m, x0)) continue;
    events[i] = c;
    const ok = !clashes(events, laid, i) && (!opts.placementOk || opts.placementOk(si, [i]));
    events[i] = was;
    if (ok) return c;
  }
  return null;
}

/** Its place and the points of its path that stand on the other half from where it starts. */
function across(e: J, x0 = at(e)![0]): number {
  return [at(e)![0], ...(pathOf(e) ?? []).map((k) => k.x)].filter((x) => x < 0.5 !== x0 < 0.5).length;
}

/** Its path drawn in toward where it starts, so that the whole of it stays on the left half (for a split's copy). */
function squeezed(e: J): J {
  const c = structuredClone(e), x0 = at(c)![0], p = pathOf(c);
  if (!p?.length) return c;
  const hi = 0.5 - MIDDLE, lo = MIDDLE;
  const max = Math.max(...p.map((k) => k.x)), min = Math.min(...p.map((k) => k.x));
  const f = Math.min(1, max > hi ? (hi - x0) / (max - x0) : 1, min < lo ? (x0 - lo) / (x0 - min) : 1);
  if (f < 1) for (const k of p) k.x = r3(x0 + (k.x - x0) * f);
  return c;
}

/** Whether event i of these, where it stands, is on top of another laid-out one about the same time. */
function clashes(events: J[], laid: number[], i: number): boolean {
  const e = events[i]!, p = at(e)!;
  return laid.some((k) => {
    if (k === i) return false;
    const o = events[k]!, q = at(o)!;
    if (o.players !== undefined && e.players !== undefined && o.players !== e.players) return false;
    return Math.abs(p[0] - q[0]) < CLASH && Math.abs(p[1] - q[1]) < CLASH && Math.abs((e.t as number) - (o.t as number)) < CLASH_T;
  });
}

export interface LayoutOptions {
  /**
   * What the event places, for balancing like with like: 'enemy' (enemies, bosses and targets), 'friendly'
   * or 'pickup'; null for what is not laid out (objects, projectiles, and events that place nothing).
   */
  kindOf: (e: J) => 'enemy' | 'friendly' | 'pickup' | null;
  /** Move some one-player events across, where a scene leans to one side (default true). */
  flip?: boolean;
  /**
   * The one-player layout's score of a scene (0 to 100), as the level stands. With it, a scene under
   * oneTarget has the unpaired one-player event whose move across raises its score most moved, again and
   * again while that helps; without it, the halves are evened by count.
   */
  oneScore?: (scene: number) => number;
  /** The one-player score a scene is evened to (default 90). */
  oneTarget?: number;
  /**
   * The one-player layout's score of the whole level, as it stands. With it, after the scenes, a level
   * under oneLevelTarget has unpaired one-player events moved across while that raises it (a scene with a
   * single target cannot be even, but the scenes together can take turns).
   */
  oneLevelScore?: () => number;
  /** The one-player score the level is evened to (default 88). */
  oneLevelTarget?: number;
  /** Add the two-player copies (default true; false for a level two never play). */
  copies?: boolean;
  /** Only these scenes (by index). */
  scenes?: number[];
  /**
   * Whether these events of a scene (by index), as the level stands, are somewhere they can be: not in a
   * prop or wall, not walking through one, not hidden where they stand. A move across that fails is not
   * made; a copy that fails is nudged sideways until it passes, or left out.
   */
  placementOk?: (scene: number, events: number[]) => boolean;
}

/**
 * Balances a level's layout in place (see above), scene by scene. Running it again changes nothing.
 * Returns what changed.
 */
export function balanceLayout(level: J, opts: LayoutOptions): LayoutChange[] {
  const changes: LayoutChange[] = [];
  const scenes = level.scenes as J[];
  const tags = new Set<string>(scenes.flatMap((s) => (s.events as J[]).map((e) => e.tag as string | undefined).filter((t): t is string => !!t)));
  const freshTag = (t: string) => {
    let n = 2, out = `${t}-2p`;
    while (tags.has(out)) out = `${t}-2p${n++}`;
    tags.add(out);
    return out;
  };
  const laidOut = (events: J[]) => events.map((e, i) => [e, i] as const).filter(([e]) => (e.type === 'spawn' || e.type === 'pickup') && at(e) && opts.kindOf(e)).map(([, i]) => i);
  scenes.forEach((s, si) => {
    if (opts.scenes && !opts.scenes.includes(si)) return;
    const events = s.events as J[];
    const laid = laidOut(events);
    const label = (e: J, i: number) => `Scene ${si + 1}, event ${i + 1} (${nameOf(e)} at x ${at(e)![0].toFixed(2)})`;

    // The one-player layout: within one on each half, by kind (enemies; pickups and friendlies apart).
    if (opts.flip !== false && opts.oneScore) {
      let best = opts.oneScore(si);
      for (let n = 0; n < 12 && best < (opts.oneTarget ?? 90); n++) {
        const cands = unpaired(events, laid.filter((i) => events[i]!.players !== 2)).filter((i) => !inMiddle(events[i]!) && sideOf(events[i]!) !== null);
        const tried: { i: number; to: J; score: number }[] = [];
        for (const i of cands) {
          const was = events[i]!, to = flipFit(events, laid, i, si, opts);
          if (!to) continue;
          events[i] = to;
          tried.push({ i, to, score: opts.oneScore(si) });
          events[i] = was;
        }
        // The best for the scene that does not lower the level's score (where a scene cannot be even alone, the level decides).
        const level0 = opts.oneLevelScore?.();
        let pick: { i: number; to: J; score: number } | null = null;
        for (const c of tried.filter((c) => c.score >= best + 1).sort((p, q) => q.score - p.score)) {
          if (level0 === undefined) {
            pick = c;
            break;
          }
          const was = events[c.i]!;
          events[c.i] = c.to;
          const lv = opts.oneLevelScore!();
          events[c.i] = was;
          if (lv >= level0) {
            pick = c;
            break;
          }
        }
        if (!pick) break;
        const e = events[pick.i]!;
        changes.push({ scene: si, event: pick.i, kind: 'flip', text: `${label(e, pick.i)}: moved to the ${sideOf(e) ? 'left' : 'right'} half (one player: ${best} to ${pick.score})` });
        events[pick.i] = pick.to;
        best = pick.score;
      }
    } else if (opts.flip !== false) {
      const one = unpaired(events, laid.filter((i) => events[i]!.players !== 2));
      const kinds = new Map<string, number[]>();
      for (const i of one) {
        const k = opts.kindOf(events[i]!)!;
        if (!kinds.has(k)) kinds.set(k, []);
        kinds.get(k)!.push(i);
      }
      for (const group of kinds.values()) {
        const by = [0, 1].map((h) => group.filter((i) => sideOf(events[i]!) === h).sort((a, b) => (events[a]!.t as number) - (events[b]!.t as number)));
        const heavy = by[0]!.length > by[1]!.length ? 0 : 1;
        let diff = by[heavy]!.length - by[1 - heavy]!.length;
        // Every other one of the heavy half, from its second, until within one.
        for (let k = 1; k < by[heavy]!.length && diff >= 2; k += 2) {
          const i = by[heavy]![k]!, e = events[i]!, to = flipFit(events, laid, i, si, opts);
          if (!to) continue;
          events[i] = to;
          changes.push({ scene: si, event: i, kind: 'flip', text: `${label(e, i)}: moved to the ${heavy ? 'left' : 'right'} half` });
          diff -= 2;
        }
      }
    }
  });

  // The one-player layout of the whole level: scenes take turns where they cannot be even on their own.
  if (opts.flip !== false && opts.oneLevelScore) {
    let best = opts.oneLevelScore();
    for (let n = 0; n < 16 && best < (opts.oneLevelTarget ?? 88); n++) {
      let pick: { si: number; i: number; to: J; score: number } | null = null;
      scenes.forEach((s, si) => {
        if (opts.scenes && !opts.scenes.includes(si)) return;
        const events = s.events as J[];
        const laid = laidOut(events);
        for (const i of unpaired(events, laid.filter((k) => events[k]!.players !== 2)).filter((k) => !inMiddle(events[k]!) && sideOf(events[k]!) !== null)) {
          const was = events[i]!, to = flipFit(events, laid, i, si, opts);
          if (!to) continue;
          events[i] = to;
          const sc = opts.oneLevelScore!();
          events[i] = was;
          if (sc > (pick?.score ?? best)) pick = { si, i, to, score: sc };
        }
      });
      const p = pick as { si: number; i: number; to: J; score: number } | null;
      if (!p || p.score < best + 1) break;
      const events = scenes[p.si]!.events as J[], e = events[p.i]!;
      changes.push({ scene: p.si, event: p.i, kind: 'flip', text: `Scene ${p.si + 1}, event ${p.i + 1} (${nameOf(e)} at x ${at(e)![0].toFixed(2)}): moved to the ${sideOf(e) ? 'left' : 'right'} half (one player, the level: ${best} to ${p.score})` });
      events[p.i] = p.to;
      best = p.score;
    }
  }

  // Two players: a mirrored copy of each unpaired event of both games.
  if (opts.copies === false) return changes;
  scenes.forEach((s, si) => {
    if (opts.scenes && !opts.scenes.includes(si)) return;
    const events = s.events as J[];
    const laid = laidOut(events);
    const label = (e: J, i: number) => `Scene ${si + 1}, event ${i + 1} (${nameOf(e)} at x ${at(e)![0].toFixed(2)})`;
    const two = unpaired(events, laid.filter((i) => events[i]!.players !== 1));
    const add: { after: number; copies: J[] }[] = [];
    for (const i of two) {
      const e = events[i]!;
      if (e.players === 2 && !inMiddle(e)) {
        // Already only for two: its copy goes on the other half too.
        add.push({ after: i, copies: [mirrored(e)] });
        changes.push({ scene: si, event: i, kind: 'copy', text: `${label(e, i)}: a two-player copy on the other half` });
        continue;
      }
      if (inMiddle(e) || Math.abs(at(e)![0] - 0.5) < NEAR_MIDDLE) {
        // Its mirrored copy would stand on it: one copy moved to start squarely on the left half, and that one's mirror image.
        if (e.players === undefined) e.players = 1;
        const left = { ...squeezed(mirrored(e, 0.5 - SIDE_STEP - at(e)![0])), players: 2 };
        add.push({ after: i, copies: [left, mirrored(left)] });
        changes.push({ scene: si, event: i, kind: 'split', text: `${label(e, i)}: in the middle, so one player only, and a two-player one on each half` });
        continue;
      }
      add.push({ after: i, copies: [{ ...mirrored(e), players: 2 }] });
      changes.push({ scene: si, event: i, kind: 'copy', text: `${label(e, i)}: a two-player copy on the other half` });
    }
    for (const a of add) for (const c of a.copies) if (typeof c.tag === 'string') c.tag = freshTag(c.tag);
    // Each copy right after its event (the same time, so the order holds), from the last, so the indices hold.
    for (const a of add.sort((p, q) => q.after - p.after)) {
      events.splice(a.after + 1, 0, ...a.copies);
      if (!opts.placementOk) continue;
      // Each copy where it can be: nudged sideways (path and all) until it passes, or left out.
      for (let k = a.copies.length - 1; k >= 0; k--) {
        const i = a.after + 1 + k, c = events[i]!;
        if (opts.placementOk(si, [i])) continue;
        const x0 = at(c)![0], over = across(c);
        // Last, anywhere on its half, nearest first.
        const half = Array.from({ length: 9 }, (_, n) => (x0 < 0.5 ? 0.08 : 0.58) + n * 0.04).sort((p, q) => Math.abs(p - x0) - Math.abs(q - x0));
        const tries = [...NUDGES, ...half.flatMap((x) => [0, -0.05, 0.05, -0.1, 0.1].map((dd): [number, number] => [x - x0, dd]))];
        const fit = tries.map(([d, dd]) => nudged(c, d, dd)).find((n) => {
          // Not onto the middle, nor across it (its path no more than it was).
          if (Math.abs(at(n)![0] - 0.5) < NEAR_MIDDLE || at(n)![0] < 0.5 !== x0 < 0.5 || across(n, x0) > over) return false;
          events[i] = n;
          return opts.placementOk!(si, [i]);
        });
        if (fit) {
          events[i] = fit;
          changes.push({ scene: si, event: a.after, kind: 'copy', text: `Scene ${si + 1}, event ${a.after + 1}: its copy nudged to x ${at(fit)![0].toFixed(2)}${fit.depth !== c.depth ? `, depth ${(fit.depth as number).toFixed(2)}` : ''} (clear of the props)` });
        } else {
          events.splice(i, 1);
          changes.push({ scene: si, event: a.after, kind: 'copy', text: `Scene ${si + 1}, event ${a.after + 1} (${nameOf(c)}): NO ROOM for its copy at x ${x0.toFixed(2)} (in or behind a prop): place one by hand` });
        }
      }
    }
  });
  return changes;
}
