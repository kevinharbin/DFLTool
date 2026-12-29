/**
 * Survival (a level with `survival`): waves made up as you play, until you are down. Each wave is a scene
 * built from one of the level's arena scenes (its place, camera and cover) with new events: a banner, the
 * wave's enemies coming on at the arena's points, a hold until they are cleared, and on to the next. The
 * waves grow stronger and come in kinds, so no two runs play the same:
 *
 * - assault: a mix from the enemy list, by weight;
 * - rush: many of the cheapest, quickly;
 * - heavies: the toughest, fewer of them;
 * - pincer: in pairs from the arena's far left and far right at once;
 * - air raid: flyers (movement fly), at the arena's air points;
 * - crowd: crew (don't-shoot actors) cross among the enemies;
 * - powder keg: explosive barrels among the enemies;
 * - boss: every boss_every-th wave, a boss with an escort (an elite squad when the list has no boss).
 *
 * Every supply_every-th wave drops the supply pickup (for two players, one on each half). Arenas change every arena_waves waves, so a world
 * level turns or moves the camera to the next.
 */
import { schemas, type Level, type LevelEvent, type Pack, type Scene } from '@dfl/schema';

type Survival = NonNullable<Level['survival']>;
type Point = Survival['arenas'][number]['points'][number];
export type WaveKind = 'assault' | 'rush' | 'heavies' | 'pincer' | 'air' | 'crowd' | 'powder' | 'boss' | 'elite';

const LABEL: Record<WaveKind, string> = {
  assault: 'Assault',
  rush: 'Rush',
  heavies: 'Heavies',
  pincer: 'Pincer: both sides',
  air: 'Air raid',
  crowd: 'Crowd: watch your fire',
  powder: 'Powder keg',
  boss: 'Boss',
  elite: 'Elite squad',
};
/** The most that come in one wave. */
const MAX_FOES = 26;
/** Crew walk across at this many picture widths per second. */
const WALK = 0.11;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const ev = (e: Record<string, unknown>): LevelEvent => schemas.event.parse(e);

/** The wave number of a scene made here, or null. */
export function waveOf(scene: Scene): number | null {
  const m = /^wave-(\d+)$/.exec(scene.id);
  return m ? +m[1]! : null;
}

/** The kinds of wave this pack can make. */
function kindsFor(pack: Pack, sv: Survival): WaveKind[] {
  const flies = sv.enemies.some((e) => pack.actors.get(e.actor)?.movement?.type === 'fly');
  const k: WaveKind[] = ['assault', 'rush', 'heavies', 'pincer'];
  if (flies) k.push('air');
  if (sv.friendlies.length) k.push('crowd');
  if (sv.objects.length) k.push('powder');
  return k;
}

/** Chooses the kind of wave n; the first is always an assault, and no kind comes twice running. */
export function waveKind(n: number, sv: Survival, kinds: WaveKind[], last: WaveKind | null, random: () => number): WaveKind {
  if (n === 1) return 'assault';
  if (n % sv.boss_every === 0) return sv.bosses.length ? 'boss' : 'elite';
  const choice = kinds.filter((k) => k !== last);
  return choice[Math.floor(random() * choice.length)] ?? 'assault';
}

/** The level with its waves in place of its scenes. */
export function expandSurvival(pack: Pack, level: Level, random: () => number): Level {
  const sv = level.survival!;
  const byId = new Map(level.scenes.map((s) => [s.id, s]));
  const kinds = kindsFor(pack, sv);
  const flies = (a: string) => pack.actors.get(a)?.movement?.type === 'fly';
  const scenes: Scene[] = [];
  let last: WaveKind | null = null;
  for (let n = 1; n <= sv.waves; n++) {
    const arena = sv.arenas[Math.floor((n - 1) / sv.arena_waves) % sv.arenas.length]!;
    const base = byId.get(arena.scene)!;
    const kind = waveKind(n, sv, kinds, last, random);
    last = kind;
    const ground = arena.points.filter((p) => !p.air), air = arena.points.filter((p) => p.air);
    const events: LevelEvent[] = [];
    events.push(ev({ t: 0, type: 'message', text: `WAVE ${n}`, position: 'center', duration: 2, size: 10, color: '#ffe7a0', outline: '#141824' }));
    events.push(ev({ t: 0.25, type: 'message', text: LABEL[kind], at: [0.5, 0.6], duration: 1.8, size: 5 }));

    // The enemies: the wave's strength spent on the list, as its kind says.
    const eligible = sv.enemies.filter((e) => e.from_wave <= n && (kind !== 'air' || flies(e.actor)));
    const pool = eligible.length ? eligible : sv.enemies.filter((e) => e.from_wave <= n);
    const cheapest = Math.min(...pool.map((e) => e.cost));
    let budget = sv.strength + sv.growth * (n - 1);
    if (kind === 'rush') budget *= 1.2;
    if (kind === 'boss') budget *= 0.4;
    if (kind === 'elite') budget *= 1.4;
    const weight = (e: Survival['enemies'][number]) =>
      kind === 'rush' ? (e.cost <= cheapest * 1.01 ? e.weight : 0) : kind === 'heavies' || kind === 'elite' ? e.weight * e.cost * e.cost : e.weight;
    const picks: string[] = [];
    while (picks.length < MAX_FOES) {
      const can = pool.filter((e) => e.cost <= budget + 1e-9 && weight(e) > 0);
      if (!can.length) break;
      const total = can.reduce((a, e) => a + weight(e), 0);
      let r = random() * total, pick = can[0]!;
      for (const e of can) if ((r -= weight(e)) <= 0) { pick = e; break; }
      picks.push(pick.actor);
      budget -= pick.cost;
    }
    if (!picks.length) picks.push(pool[0]!.actor);

    // When they come: quicker each wave, quickest in a rush; two at a time in a pincer.
    let gap = Math.max(0.45, 1.5 * 0.97 ** (n - 1));
    if (kind === 'rush') gap *= 0.5;
    if (kind === 'heavies' || kind === 'elite') gap *= 1.3;
    const byX = [...ground].sort((a, b) => a.at[0] - b.at[0]);
    const lastUsed = new Map<Point, number>();
    const pointFor = (t: number, flyer: boolean, side?: 'left' | 'right'): Point => {
      const list = flyer && air.length ? air : side ? (side === 'left' ? byX.slice(0, Math.max(1, Math.ceil(byX.length / 3))) : byX.slice(-Math.max(1, Math.ceil(byX.length / 3)))) : ground;
      const free = list.filter((p) => t - (lastUsed.get(p) ?? -9) > 1.6);
      const from = free.length ? free : list;
      const p = from[Math.floor(random() * from.length)]!;
      lastUsed.set(p, t);
      return p;
    };
    const spawn = (actor: string, t: number, p: Point) => {
      const e: Record<string, unknown> = { t: r3(t), type: 'spawn', actor, at: p.path ? [p.path[0]!.x, p.path[0]!.y] : p.at, depth: p.path?.[0]?.depth ?? p.depth };
      if (p.path) e.path = p.path;
      events.push(ev(e));
    };
    let t = 1.4;
    if (kind === 'boss') {
      // The boss at the farthest point (in the air, for a flyer, where the arena has air points), the escort after it.
      const boss = sv.bosses[(n / sv.boss_every - 1) % sv.bosses.length]!;
      const from = flies(boss) && air.length ? air : ground;
      const far = [...from].sort((a, b) => b.depth - a.depth)[0]!;
      spawn(boss, t, far);
      lastUsed.set(far, t);
      t += 2;
    }
    if (kind === 'powder') {
      // Barrels first, next to where the enemies will stand.
      const spots = [...ground].sort(() => random() - 0.5).slice(0, Math.min(3, Math.max(1, Math.floor(ground.length / 3))));
      for (const p of spots) {
        const o = sv.objects[Math.floor(random() * sv.objects.length)]!;
        const at = p.path ? p.path[p.path.length - 1]! : { x: p.at[0], y: p.at[1], depth: p.depth };
        events.push(ev({ t: r3(t - 0.6), type: 'spawn', actor: o, at: [r3(at.x + 0.05), at.y], depth: r3((at.depth ?? p.depth) + 0.02) }));
      }
    }
    picks.forEach((actor, i) => {
      const flyer = flies(actor);
      if (kind === 'pincer') {
        const side = i % 2 ? 'right' : 'left';
        spawn(actor, t, pointFor(t, flyer, side));
        if (i % 2) t += gap * 1.6;
      } else {
        spawn(actor, t, pointFor(t, flyer));
        t += gap * (0.7 + random() * 0.6);
      }
    });
    if (kind === 'crowd') {
      // Crew cross among them, from one ground point to another at about the same depth.
      const n2 = Math.min(4, 2 + Math.floor(n / 8));
      for (let k = 0; k < n2; k++) {
        const a = ground[Math.floor(random() * ground.length)]!;
        const others = ground.filter((b) => b !== a && Math.abs(b.depth - a.depth) < 0.2 && Math.abs(b.at[0] - a.at[0]) > 0.25);
        const b = others.length ? others[Math.floor(random() * others.length)]! : { at: [1 - a.at[0], a.at[1]] as [number, number], depth: a.depth };
        const dur = Math.abs(b.at[0] - a.at[0]) / WALK;
        events.push(ev({
          t: r3(1.6 + k * 2.2 + random()), type: 'spawn', actor: sv.friendlies[k % sv.friendlies.length], at: a.at, depth: a.depth,
          path: [{ t: 0, x: a.at[0], y: a.at[1], depth: a.depth }, { t: r3(dur), x: b.at[0], y: b.at[1], depth: b.depth }], escape: r3(dur + 0.3),
        }));
      }
    }
    if (sv.supply && n % sv.supply_every === 0) {
      const p = ground[Math.floor(random() * ground.length)]!;
      const t = r3(2 + random() * 2);
      // One player: anywhere. Two: one on each half, at the ground points nearest the middle of each (spec 6.7.1).
      const near = (x: number) => ground.reduce((a, b) => (Math.abs(b.at[0] - x) < Math.abs(a.at[0] - x) ? b : a));
      const supply = (q: { at: readonly number[]; depth: number }, players: 1 | 2, x = q.at[0]!) =>
        events.push(ev({ t, type: 'pickup', pickup: sv.supply!, at: [x, r3(q.at[1]! - 0.08)], depth: q.depth, lifetime: 15, players }));
      supply(p, 1);
      const l = near(0.25), r = near(0.75);
      // A side with no ground point of its own: the other side's, mirrored.
      supply(l, 2, l.at[0]! < 0.45 ? l.at[0] : r3(1 - r.at[0]!));
      supply(r.at[0]! > 0.55 ? r : l, 2, r.at[0]! > 0.55 ? r.at[0] : r3(1 - l.at[0]!));
    }
    events.sort((a, b) => a.t - b.t);
    const end = events[events.length - 1]!.t;
    events.push(ev({ t: r3(end + 0.1), type: 'hold', until: 'clear', max_hold: 40 + n, linger: 4 }));
    events.push(ev({ t: r3(end + 0.8), type: 'end_scene', goto: 'next' }));
    // The arena's place, camera and cover; not its own events, timer or length. Only the first wave fades in.
    const place: Scene = { ...base, id: `wave-${n}`, name: `Wave ${n}: ${LABEL[kind]}`, events };
    delete place.timer;
    delete place.duration;
    if (n > 1 && place.enter?.type === 'fade') delete place.enter;
    scenes.push(place);
  }
  return { ...level, scenes };
}
