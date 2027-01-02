/**
 * Plays one level of a pack for one player (spec 6.1 to 6.5). The app calls update(dt) each frame and
 * strike(x, y) for each laser strike or test click, draws sprites() and hud(), and plays what drain()
 * returns. Times: the game clock always runs; the scene clock drives scene events and the camera and
 * pauses during holds and choices, while enemies keep attacking.
 */
import { forPlayers, resolveRules, type Actor, type Level, type LevelEvent, type Pack, type ResolvedRules, type Scene, type Sheet, type Weapons } from '@dfl/schema';
import { expandPath, hasDwell, pathAt, type Expanded } from './path.ts';
import { along, ASPECT, depthSize, ease, frameAspect, inBox, moveAnimation, moveDirection, project, spriteBox, zoneAt, zonesFor, type Box, type View } from './view.ts';
import { expandSurvival, waveOf } from './survival.ts';
import { axes, BLAST_DEPTH, groundY, crossesLine, distToBody, landingPoint, propBlocks, wallAlong, legOf, makeRoute, projectScene, projectWorld, propCoverAt, routeCam, sceneCam, sceneMeters, scenePoint, spriteBox3, stationCam, type Cam3, type Route, type V3 } from './world.ts';

export type Difficulty = 'easy' | 'normal' | 'hard';

/** A message showing on screen. Style fields left out draw the default banner: bold white sans with a black outline. */
export interface Banner {
  text: string;
  position: string;
  until: number;
  at?: [number, number];
  blink?: number;
  from?: number;
  font?: string;
  bold?: boolean;
  size?: number;
  color?: string;
  outline?: string;
}
const FONT_STACKS: Record<string, string> = {
  sans: 'system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, Menlo, Consolas, monospace',
  condensed: 'Impact, "Arial Narrow", "Roboto Condensed", sans-serif',
  rounded: 'ui-rounded, "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif',
};
/** CSS font for a banner on a screen this many pixels high. */
export function bannerFont(m: Pick<Banner, 'font' | 'bold' | 'size'>, screenH: number): string {
  return `${m.bold === false ? 500 : 800} ${Math.round(((m.size ?? 5.5) / 100) * screenH)}px ${FONT_STACKS[m.font ?? 'sans'] ?? FONT_STACKS.sans}`;
}
/** Screen height (0 top, 1 bottom) of a message banner's middle for each preset position. */
export function messageY(position: string | undefined): number {
  return position === 'top' ? 0.14 : position === 'bottom' ? 0.75 : 0.45;
}
/** Whether a blinking message shows at this many seconds after it appeared: on for the first half of each blink. */
export function messageOn(blink: number | undefined, age: number): boolean {
  return !blink || (age * blink) % 1 < 0.5;
}
/** The reload spot, bottom right corner (spec 6.4). */
export const RELOAD_SPOT: Box = { left: 0.905, top: 0.9, w: 0.085, h: 0.09 };
/** The grenade button, bottom left (spec 6.4): shoot it to arm a grenade, then shoot where it should land. Only there when the pack has grenades. */
export const GRENADE_SPOT: Box = { left: 0.01, top: 0.9, w: 0.085, h: 0.09 };
/** Seconds from firing a launcher's round to its burst. */
const ROUND_FLIGHT = 0.12;
/**
 * A blast's reach, damage and look: a grenade's, a launcher round's, or an exploding actor's. r is its reach
 * across the picture (share of its height) and depth, for an actor's, the depth it reaches about: both for
 * flat-picture levels. rm is its reach in meters, all round, in world levels.
 */
type BlastSpec = { r: number; rm?: number; damage: number; scoreMult: number; effect?: string; sfx?: string; depth?: number; label: string };
/** Seconds from throwing a grenade to the blast. */
export const GRENADE_FUSE = 0.5;
/**
 * Seconds after arming or putting away a grenade in which the grenade button does nothing: a laser shot can
 * be seen twice (a faint second strike beside it, or the armed button's own change of look), which put the
 * grenade straight away again (2026-12-29: with the shotgun, the grenade armed but was not thrown).
 */
export const ARM_GUARD = 0.5;

/**
 * The reload and grenade spots of a player (picture shares). One player: reload bottom right, grenade
 * bottom left. Two players (spec 6.4, 6.7.1): each has both in their own bottom corner, player 1 on the
 * left and player 2 on the right, the grenade beside the reload toward the middle.
 */
export function spotsFor(player: number, players: number): { reload: Box; grenade: Box } {
  if (players < 2) return { reload: RELOAD_SPOT, grenade: GRENADE_SPOT };
  const { w, h, top } = RELOAD_SPOT;
  return player === 0
    ? { reload: { left: 0.01, top, w, h }, grenade: { left: 0.01 + w + 0.01, top, w, h } }
    : { reload: { left: 0.99 - w, top, w, h }, grenade: { left: 0.99 - 2 * w - 0.01, top, w, h } };
}

/** One player's own state (spec 6.7.1: each has their own magazine, reload, health, score, combo and weapon). */
export interface Player {
  /** 0 for player 1, 1 for player 2. */
  index: number;
  health: number;
  armor: number;
  ammo: number;
  reloadingUntil: number;
  score: number;
  combo: number;
  shots: number;
  hits: number;
  kills: number;
  damageTaken: boolean;
  emptyUntil: number;
  grenades: number;
  grenadeArmed: boolean;
  /** When the grenade was last armed or put away (game seconds), for ARM_GUARD. */
  armedAt: number;
  /** The weapon from a pickup or the loadout, while it lasts. */
  weapon: { def: Weapon; until: number | null; seconds: number | null; rounds: number | null; roundsMax: number | null; free: number } | null;
  /** Seconds from an enemy showing to its kill, for the summary. */
  reactions: number[];
  friendliesShot: number;
  /** Two players: at zero health while the other plays on (spec 6.7.2). Never set with one player: the game goes down instead. */
  down: boolean;
}
/** Match mode: seconds of "Shooter ready" before "Standby". */
const READY_TIME = 1.4;
/** Movement direction is taken over this many seconds of path. */
const MOVE_SAMPLE = 0.1;
/** How long before an attack lands the actor shows its attack animation. */
const ATTACK_SHOW = 0.4;
/** A crouched actor stands up this long before its attack lands. */
const POP_UP = 0.9;
/** Telegraph sound this long before the attack lands. */
const TELEGRAPH_LEAD = 0.8;
const HIT_SHOW = 0.15;
/** Behind a world prop: seconds to rise from cover or sink back, and to stay up after shooting. */
const RISE = 0.3;
/** World levels: how long a living actor left by an ended scene takes to fade out, at most how many are kept, and how far off they go. */
const LEFT_FADE = 1;
const MAX_LEFT = 12;
const LEFT_FAR = 60;
const STAY_UP = 0.35;
const FRIENDLY_HIT_DAMAGE = 10;

export type Outgoing =
  | { type: 'sound'; sfx: string; volume?: number }
  | { type: 'tone'; name: 'shot' | 'empty' | 'reload' | 'reloaded' | 'hurt' | 'collect' | 'arm' | 'disarm' | 'toss' | 'explode' | 'whiz' | 'beep' }
  | { type: 'effect'; particle: string; x: number; y: number }
  | { type: 'points'; x: number; y: number; points: number; label?: string; player?: number }
  | { type: 'marker'; x: number; y: number; result: StrikeResult; player?: number }
  | { type: 'damage'; amount: number; player?: number }
  /** Two players: one is down (waits for the other to clear the wave), or back in. */
  | { type: 'down'; player: number }
  | { type: 'back'; player: number }
  /** A grenade going off: center and radius (share of picture height). */
  | { type: 'blast'; x: number; y: number; r: number }
  /** An enemy's shot missed the player; where the shooter is. */
  | { type: 'near_miss'; x: number; y: number };

export type StrikeResult = 'ignored' | 'reload' | 'arm' | 'grenade' | 'empty' | 'miss' | 'cover' | 'hit' | 'kill' | 'projectile' | 'pickup' | 'choice' | 'trigger' | 'friendly';

type Weapon = Weapons['weapons'][number];
/** Results in order of what a strike achieved, for a spread of pellets: the best one counts. */
const RANK: StrikeResult[] = ['miss', 'cover', 'pickup', 'trigger', 'choice', 'friendly', 'hit', 'projectile', 'kill'];

interface ActorInst {
  uid: number;
  id: string;
  def: Actor;
  x: number;
  y: number;
  depth: number;
  born: number;
  /** Its path, from born, with stops and loop worked out. */
  route?: Expanded;
  /** Its path has stops, so it attacks only while stopped. */
  holdFire?: boolean;
  /** Hits it has taken (targets: misses are the hits still needed at the end). */
  hitsTaken: number;
  tag?: string;
  health: number;
  /** The spawn's drop: a pickup it always leaves, in place of its actor's drops. */
  drop?: string;
  /** Its health when it appeared (after difficulty): a boss's health bar is health over this. */
  healthMax?: number;
  /** Game time it can be shot from. */
  shootable: number;
  nextAttack: number;
  attacked: boolean;
  dying: number | null;
  hitAt: number;
  telegraphed: boolean;
  /** Projectiles: damage on impact and approach speed (depth per second). */
  impact?: { damage: number; speed: number; chance: number };
  damageMult: number;
  delayMult: number;
  /** How fast it goes along its path (difficulty): path time runs this many times real time. */
  speedMult?: number;
  /** Difficulty and the actor's own override, on its attack's accuracy. */
  accuracyMult: number;
  /** The animation chosen for each state (a state may list several to pick from). */
  anims: Anims;
  /** Game time of its last attack. */
  lastAttackAt: number;
  /** Game time it flies off if still alive (spawn escape); Infinity when it stays. */
  escapeAt: number;
  /** Escaped: when and where from, its scale there, and for one on foot the screen speed it runs off sideways at (- left, + right). */
  fled: { at: number; x: number; y: number; depth: number; s: number; run?: number } | null;
  /** World levels: the station camera it was placed from, once the scene it belongs to has ended. */
  frame?: Cam3;
  /** Left behind by an ended scene (world levels): when. Still alive then, it fades out and does nothing. */
  leftAt?: number;
  /** Placed in the world from the start of the level (a spawn with placed, world levels): its scene's index. */
  placedIn?: number;
  /**
   * Placed, and its scene's spawn time not come yet: it stands at the start of its path and does nothing (no
   * attack, no escape; crouched behind cover). Its spawn event, when it comes, wakes it as if it had just appeared.
   */
  waiting?: Extract<LevelEvent, { type: 'spawn' }>;
  /** A placed friendly not yet counted among those to save: counted when it wakes or is shot. */
  uncounted?: boolean;
  /** The spawn event it came from: its scene and its index there (for analysis, such as the balance score). */
  src?: { scene: number; event: number };
}

interface Anims {
  idle: string;
  spawn?: string;
  attack?: string;
  hit?: string;
  die?: string;
  move?: string;
  move_left?: string;
  move_right?: string;
  move_toward?: string;
  move_away?: string;
  crouch?: string;
  rise?: string;
  sink?: string;
  flee?: string;
}

interface PickupInst {
  uid: number;
  id: string;
  x: number;
  y: number;
  depth: number;
  until: number;
  /** This one's settings from its event: grenades given or weapon rounds, and weapon seconds. */
  count?: number | undefined;
  seconds?: number | undefined;
  /** World levels: the station camera it was placed from, once the scene it belongs to has ended. */
  frame?: Cam3;
  /** Dropped by an actor: it stands on the ground where the actor died (anchor at its bottom), rather than centered on its point. */
  dropped?: boolean;
  /** The pickup event it came from: its scene and its index there (for analysis). */
  src?: { scene: number; event: number };
}

type TriggerEvent = Extract<LevelEvent, { type: 'trigger' }>;
interface TriggerInst {
  uid: number;
  e: TriggerEvent;
  until: number;
}

/** The view on its way from one scene to the next (spec addition: scene enter). */
export interface Transition {
  /** travel: a world level's camera on its way along the route to the next station. */
  kind: 'fade' | 'move' | 'dolly' | 'turn_left' | 'turn_right' | 'travel';
  /** 0 to 1. */
  progress: number;
  /** The scene being left and where its camera was, for drawing it on the way out. */
  from: Scene;
  fromView: View;
}

interface Checkpoint {
  scene: number;
  event: number;
  clock: number;
  /** Each player's score by then. */
  score: number[];
  /** Tally marks made by then. */
  tally: number;
  /** What was placed in the world and still stood by then, by its spawn event ("scene:event"); all when not given. */
  placed?: Set<string>;
}

/** Seconds an escaping actor takes to fly off, and how fast it climbs (picture heights per second). */
const FLEE_TIME = 2;
const FLEE_SPEED = 0.8;
/** Least screen widths per second an escape on foot runs off at; faster when the edge is far, so it is gone within FLEE_TIME. */
const RUN_OFF_SPEED = 0.45;

export interface Sprite {
  uid: number;
  sheet: string;
  animation: string;
  /** Seconds into the animation. */
  time: number;
  box: Box;
  depth: number;
  alpha: number;
  flash: boolean;
  /** 0 when the attack timer starts, 1 when it lands; null when no attack is coming. */
  threat: number | null;
  kind: 'enemy' | 'friendly' | 'boss' | 'target' | 'projectile' | 'object' | 'pickup' | 'choice' | 'barrier' | 'trigger';
  /** Crouched behind cover: its crouch_zones apply. */
  crouched?: boolean;
  /** Actor id, pickup id or choice target id. */
  id: string;
  /** In a world level: how far in front of the camera it is (m, along the view), for cover by props. */
  dist?: number;
  /** Down behind a prop: nothing of it below this screen y is drawn (its feet stay where they were). */
  clipBottom?: number;
}

export interface Summary {
  level: string;
  kills: number;
  shots: number;
  hits: number;
  accuracy: number;
  /** Mean seconds from shootable to kill. */
  reaction: number | null;
  score: number;
  bonuses: { name: string; points: number }[];
  total: number;
  par: number;
  parEstimated: boolean;
  rank: string;
  restarts: number;
  damageTaken: boolean;
  health: number;
  /** Practical match scoring, when the rules set match. */
  match: MatchSummary | null;
  /** A level with a quota: targets killed, how many there were, and how many were needed. */
  tally: { hits: number; total: number; quota: number } | null;
  /** Survival: the waves cleared before going down. */
  survival: { waves: number } | null;
  /** Whose this is: 0 for player 1. */
  player: number;
}

/** Survival ranks: waves cleared for each. */
export const SURVIVAL_RANKS = { S: 25, A: 18, B: 12, C: 6 };

export interface MatchSummary {
  style: 'hit_factor' | 'time_plus';
  /** Seconds from the beep to the last shot. */
  time: number;
  /** Points from hits on targets. */
  points: number;
  /** Hits by zone name, such as A, C, D or -0, -1, -3. */
  zones: Record<string, number>;
  /** Hits targets still needed at the end, and no-shoots hit. */
  misses: number;
  noShoots: number;
  /** hit_factor: points taken off for misses and no-shoots. */
  penalties: number;
  /** hit_factor: (points - penalties) / time. */
  hitFactor: number | null;
  /** time_plus: points down from hits, and the final time (lowest wins). */
  pointsDown: number;
  final: number | null;
  /** Seconds from the beep to the first shot, and between each shot after it. */
  first: number | null;
  splits: number[];
}

export interface GameOptions {
  difficulty?: Difficulty;
  /** Random numbers in [0, 1); Math.random by default. Tests pass their own. */
  random?: () => number;
  /** Scene to begin at (index), for play-testing from the editor; a restart before any checkpoint returns here. */
  startScene?: number;
  /**
   * Two players share the scene (spec 6.7.1), each with their own health, magazine, score and weapon; strike()
   * and press() say whose shot it is. The default is one. Not for match stages.
   */
  players?: 1 | 2;
  /**
   * Where the reload and grenade buttons are: 'picture' (the default) puts them in the bottom corners of the
   * picture (RELOAD_SPOT, GRENADE_SPOT); 'bar' leaves the picture clear, for a HUD that draws them outside it
   * (a status bar) and calls press().
   */
  spots?: 'picture' | 'bar';
  /**
   * For analysis (the balance score): attacks are reported (damage events) but take no health, so nobody
   * goes down; and no shot is left to chance: each reports its damage times its chance to hit.
   */
  unhurt?: boolean;
  /** For analysis: play the events of a game for this many players (the one-player layout on a split screen). */
  eventsFor?: 1 | 2;
}

export class Game {
  readonly level: Level;
  readonly rules: ResolvedRules;
  readonly difficulty: Difficulty;
  /** Where the reload and grenade buttons are (GameOptions.spots). */
  readonly spots: 'picture' | 'bar';
  phase: 'playing' | 'down' | 'complete' = 'playing';
  private readonly unhurt: boolean;
  /** Whose events the game plays: GameOptions.eventsFor, else the number of players. */
  private readonly eventsFor: number;
  /** Why the player is down when it is not health: a missed quota. Null otherwise. */
  failed: string | null = null;
  time = 0;
  sceneIndex = 0;
  sceneClock = 0;
  /** One or two (GameOptions.players); the one-player fields below (health, score and so on) are player 1's. */
  readonly players: Player[];
  restarts = 0;
  flags = new Set<string>();
  /** Choice id to the target shot, for string conditions. */
  choices = new Map<string, string>();
  messages: Banner[] = [];
  /** Player 1's level summary once complete (the one player's, with one). */
  summary: Summary | null = null;
  /** Each player's level summary once complete. */
  summaries: Summary[] = [];

  private pack: Pack;
  private uid = 0;
  private actors: ActorInst[] = [];
  private pickups: PickupInst[] = [];
  /**
   * World levels: actors of ended scenes, still drawn where they were while the camera travels on. The
   * dying finish dying and the fleeing fly off; any still alive fade out. None can be shot or attacks, and
   * each goes once it is out of view, behind the camera or far off.
   */
  private left: ActorInst[] = [];
  /** World levels: placed actors standing in the world while their scene is not the one playing. */
  private placed: ActorInst[] = [];
  /** World levels: what hides things behind it, seen from above (wall faces, buildings): lines of [x, z] points. */
  private occluders: [number, number][][] = [];

  /**
   * World levels: the built set's walls and buildings seen from above, as lines of [x, z] points (meters).
   * A placed actor of another scene shows (and can be shot) only where the camera sees it past them.
   */
  setOccluders(lines: readonly (readonly (readonly [number, number])[])[]) {
    this.occluders = lines.filter((l) => l.length > 1).map((l) => l.map((p) => [p[0], p[1]] as [number, number]));
  }

  /**
   * The lift cars, from above: their sides and back, and their doorway, which hides what is outside only
   * while the doors are shut. The doors move as the 3D set shows them: an arriving car's open
   * ELEVATOR_WAIT seconds after the camera is first inside; any other's close that long after it comes in.
   */
  private lifts = this.makeLifts();
  private makeLifts() {
    return (this.level?.world?.props ?? []).filter((p) => p.type === 'elevator').map((p) => {
    // As propCoverAt's frame, turned back: the car spans x -1.5 to 1.5 and z -1.31 (the doorway) to 1.24.
    const h = (p.heading * Math.PI) / 180, c = Math.cos(h), sn = Math.sin(h), k = p.scale;
    const at = (lx: number, lz: number): [number, number] => [p.at[0] + (lx * c - lz * sn) * k, p.at[1] + (-lx * sn - lz * c) * k];
    const toLocal = (x: number, z: number): [number, number] => [((x - p.at[0]) * c - (z - p.at[1]) * sn) / k, (-(x - p.at[0]) * sn - (z - p.at[1]) * c) / k];
    return {
      sides: [at(-1.5, -1.31), at(-1.5, 1.24), at(1.5, 1.24), at(1.5, -1.31)],
      door: [at(-1.5, -1.31), at(1.5, -1.31)],
      inside: (x: number, z: number) => {
        const [lx, lz] = toLocal(x, z);
        return Math.abs(lx) < 1.5 && lz > -1.31 && lz < 1.24;
      },
      arrive: !!p.arrive,
      /** When the camera came in (null while out), and for an arriving car when it was first in. */
      inSince: null as number | null,
      arrivedAt: null as number | null,
    };
    });
  }

  /** The lifts' doors this frame: which have the camera in them, and so which doorways are shut. */
  private updateLifts() {
    const cam = this.cam3();
    for (const l of this.lifts) {
      const isIn = !!cam && l.inside(cam.x, cam.z);
      l.inSince = isIn ? (l.inSince ?? this.time) : null;
      if (l.arrive) l.arrivedAt ??= l.inSince;
    }
  }

  /** What hides things now: the set's walls and buildings, the lifts' sides, and their doorways while shut (more than half closed). */
  private liftLines(): [number, number][][] {
    const out: [number, number][][] = [];
    for (const l of this.lifts) {
      out.push(l.sides);
      const shut = l.arrive ? l.arrivedAt === null || this.time - l.arrivedAt < ELEVATOR_WAIT + 0.75 : l.inSince !== null && this.time - l.inSince > ELEVATOR_WAIT + 0.75;
      if (shut) out.push(l.door);
    }
    return out;
  }

  /** Whether walls or buildings stand between the camera and a placed actor (its foot, less a little: one against a wall still shows). */
  private walledOff(a: ActorInst, cam: Cam3 | null, lines: [number, number][][]): boolean {
    if (!lines.length || !cam || !a.frame) return false;
    const pos = this.actorPos(a), f = scenePoint(a.frame, pos.x, pos.y, pos.depth);
    const dx = f[0] - cam.x, dz = f[2] - cam.z, len = Math.hypot(dx, dz);
    if (len < 0.6) return false;
    const k = (len - 0.5) / len, bx = cam.x + dx * k, bz = cam.z + dz * k;
    return lines.some((line) => crossesLine(cam.x, cam.z, bx, bz, line));
  }
  private nextEvent = 0;
  private events: LevelEvent[] = [];
  /** A hold: what it waits for, when it ends at the latest, and its linger (seconds for pickups left once clear; lingerUntil once it starts). */
  private hold: { until: 'clear' | 'time'; endsAt: number | null; linger: number; lingerUntil: number | null } | null = null;
  private choice: { event: Extract<LevelEvent, { type: 'choice' }>; timeoutAt: number | null } | null = null;
  private triggers: TriggerInst[] = [];
  /** Where this scene goes when it ends, set by shooting a trigger. */
  private nextOverride: string | null = null;
  /** Game time the scene began, for its timer. */
  private sceneStart = 0;
  private trans: { kind: Transition['kind']; start: number; time: number; from: Scene; fromView: View; route?: Route; fromCam?: Cam3 } | null = null;
  private checkpoint: Checkpoint;
  /**
   * The last checkpoint event reached, or the start of the level: where a quota short at the end goes back to,
   * since a scene's start (each one a checkpoint too) cannot make up targets missed before it.
   */
  private levelCheckpoint: Checkpoint;
  private friendliesSpawned = 0;
  private outbox: Outgoing[] = [];
  private random: () => number;
  /** Blasts to come: grenades thrown, and actors that explode when they die (a radius and damage of their own). */
  private blasts: { x: number; y: number; at: number; by: Player; spec?: BlastSpec; at3?: V3 }[] = [];
  /** Targets killed (hit) or escaped (miss), in order, for a level with a quota. */
  private tally: ('hit' | 'miss')[] = [];
  private tallyTotal = 0;
  /** Something in this level can hurt the player: otherwise the HUD has no health bar. */
  private harmful = false;
  /** Match mode: when the beep sounds (game time), shot times after it, and the scoring tallies. */
  private match: { beepAt: number; beeped: boolean; shots: number[]; points: number; down: number; zones: Record<string, number>; targets: ActorInst[] } | null = null;

  constructor(pack: Pack, levelId: string, opts: GameOptions = {}) {
    const given = pack.levels.get(levelId);
    if (!given) throw new Error(`No level ${levelId} in pack ${pack.manifest.id}`);
    this.pack = pack;
    this.difficulty = opts.difficulty ?? 'normal';
    this.random = opts.random ?? Math.random;
    // Survival: the waves are made now, different each run.
    const level = given.survival ? expandSurvival(pack, given, this.random) : given;
    this.level = level;
    this.spots = opts.spots ?? 'picture';
    this.unhurt = !!opts.unhurt;
    this.rules = resolveRules(pack.rules, level);
    const n = opts.players ?? 1;
    this.eventsFor = opts.eventsFor ?? n;
    this.players = Array.from({ length: n }, (_, index) => ({
      index, health: this.rules.player.health, armor: 0, ammo: this.rules.player.magazine, reloadingUntil: 0, score: 0, combo: 0, shots: 0, hits: 0, kills: 0,
      damageTaken: false, emptyUntil: 0, grenades: 0, grenadeArmed: false, armedAt: -Infinity, weapon: null, reactions: [], friendliesShot: 0, down: false,
    }));
    const m = this.rules.match;
    if (m && n > 1) throw new Error('A match stage is for one player');
    if (m) {
      const [lo, hi] = m.start_delay;
      this.match = { beepAt: READY_TIME + lo + this.random() * Math.max(0, hi - lo), beeped: false, shots: [], points: 0, down: 0, zones: {}, targets: [] };
      this.messages.push({ text: 'Shooter ready', position: 'center', until: READY_TIME - 0.2 }, { text: 'Standby', position: 'center', until: this.match.beepAt });
    }
    const lo = level.loadout;
    for (const p of this.players) {
      if (lo?.grenades && pack.weapons?.grenade) p.grenades = Math.min(pack.weapons.grenade.max_carried, lo.grenades);
      if (lo?.weapon) this.equip(p, lo.weapon, lo.weapon_rounds, lo.weapon_time);
    }
    const first = Math.max(0, Math.min(level.scenes.length - 1, opts.startScene ?? 0));
    for (const s of level.scenes) {
      for (const e of s.events) {
        if (e.type !== 'spawn' || !forPlayers(e, this.eventsFor)) continue;
        const d = pack.actors.get(e.actor);
        if (d?.kind === 'target') this.tallyTotal++;
        if (d && ((d.attack && d.kind !== 'object') || d.kind === 'friendly')) this.harmful = true;
      }
    }
    this.lifts = this.makeLifts();
    this.placeAll();
    this.startScene(first);
    this.checkpoint = this.levelCheckpoint = { scene: first, event: 0, clock: 0, score: this.players.map(() => 0), tally: 0 };
  }

  /** A checkpoint here: this scene, its next event, the scene clock, the scores, the tally, and what still stands. */
  private save(clock: number): Checkpoint {
    const placed = new Set(this.placed.filter((a) => !gone(a) && a.src).map((a) => `${a.src!.scene}:${a.src!.event}`));
    return { scene: this.sceneIndex, event: this.nextEvent, clock, score: this.players.map((p) => p.score), tally: this.tally.length, placed };
  }

  // Player 1's state, for one-player code (the app, tests): the same as players[0].
  get health(): number {
    return this.players[0]!.health;
  }
  set health(v: number) {
    this.players[0]!.health = v;
  }
  get armor(): number {
    return this.players[0]!.armor;
  }
  set armor(v: number) {
    this.players[0]!.armor = v;
  }
  get ammo(): number {
    return this.players[0]!.ammo;
  }
  set ammo(v: number) {
    this.players[0]!.ammo = v;
  }
  get reloadingUntil(): number {
    return this.players[0]!.reloadingUntil;
  }
  set reloadingUntil(v: number) {
    this.players[0]!.reloadingUntil = v;
  }
  get score(): number {
    return this.players[0]!.score;
  }
  set score(v: number) {
    this.players[0]!.score = v;
  }
  get combo(): number {
    return this.players[0]!.combo;
  }
  set combo(v: number) {
    this.players[0]!.combo = v;
  }
  get shots(): number {
    return this.players[0]!.shots;
  }
  set shots(v: number) {
    this.players[0]!.shots = v;
  }
  get hits(): number {
    return this.players[0]!.hits;
  }
  set hits(v: number) {
    this.players[0]!.hits = v;
  }
  get kills(): number {
    return this.players[0]!.kills;
  }
  set kills(v: number) {
    this.players[0]!.kills = v;
  }
  get damageTaken(): boolean {
    return this.players[0]!.damageTaken;
  }
  set damageTaken(v: boolean) {
    this.players[0]!.damageTaken = v;
  }
  get emptyUntil(): number {
    return this.players[0]!.emptyUntil;
  }
  set emptyUntil(v: number) {
    this.players[0]!.emptyUntil = v;
  }
  get grenades(): number {
    return this.players[0]!.grenades;
  }
  set grenades(v: number) {
    this.players[0]!.grenades = v;
  }
  get grenadeArmed(): boolean {
    return this.players[0]!.grenadeArmed;
  }
  set grenadeArmed(v: boolean) {
    this.players[0]!.grenadeArmed = v;
  }
  get weapon(): Player['weapon'] {
    return this.players[0]!.weapon;
  }
  set weapon(v: Player['weapon']) {
    this.players[0]!.weapon = v;
  }

  get scene(): Scene {
    return this.level.scenes[this.sceneIndex]!;
  }
  get reloading() {
    return this.reloadingOf(this.players[0]!);
  }
  private reloadingOf(p: Player) {
    return this.time < p.reloadingUntil;
  }
  /** Rounds the magazine holds now: the gun's, plus a weapon's bonus while it lasts. */
  get magazine() {
    return this.magOf(this.players[0]!);
  }
  private magOf(p: Player) {
    return this.scene.shots ?? this.rules.player.magazine + (p.weapon?.def.magazine_bonus ?? 0);
  }
  /** Match mode: waiting for the start beep. */
  get standby() {
    return !!this.match && !this.match.beeped;
  }
  get comboMult(): number {
    return this.multOf(this.players[0]!);
  }
  private multOf(p: Player): number {
    let m = 1;
    for (const s of this.rules.combo_steps) if (p.combo >= s.at) m = s.mult;
    return m;
  }
  /** The players still in: both, or the one left standing. */
  private get living(): Player[] {
    return this.players.filter((p) => !p.down);
  }
  /**
   * Who an enemy's attack lands on: with two players, the one whose half of the picture holds it (spec
   * 6.7.1, used for both two-player modes), or the other when that one is down.
   */
  private targetOf(box: Box | null): Player {
    const living = this.living;
    if (living.length === 1 || !box) return living[0]!;
    const half = box.left + box.w / 2 < 0.5 ? 0 : 1;
    return living.find((p) => p.index === half) ?? living[0]!;
  }
  private get diff() {
    return this.rules.difficulty[this.difficulty];
  }

  /** Whether this is a 3D world level. */
  get isWorld(): boolean {
    return !!this.level.world;
  }

  /** The current scene's station camera, before its camera keys move it; null outside world levels. */
  frame(): Cam3 | null {
    const w = this.level.world, st = this.scene.station;
    return w && st ? stationCam(st, w) : null;
  }

  /** The 3D camera now: on the route between stations, or at this scene's station moved by its camera keys. Null outside world levels. */
  cam3(): Cam3 | null {
    const f = this.frame();
    if (!f) return null;
    if (this.trans?.route) return routeCam(this.trans.route, this.time - this.trans.start);
    if (this.trans?.kind === 'fade' && this.trans.fromCam && this.time - this.trans.start < this.trans.time / 2) return this.trans.fromCam;
    return sceneCam(f, this.flatView());
  }

  /** Screen point of a scene position, and s: screen units per scene unit there. */
  private proj(x: number, y: number, depth: number, frame?: Cam3): { x: number; y: number; s: number } {
    const cam = this.cam3(), f = frame ?? this.frame();
    if (!cam || !f) return project(this.view(), x, y, depth);
    const p = projectScene(cam, f, x, y, depth);
    return { x: p.x, y: p.y, s: p.k / depthSize(depth) };
  }

  /** Screen box of a sprite at a scene position, through the flat view or the 3D camera. */
  private sbox(sheet: Sheet, x: number, y: number, depth: number, height: number, anchor: readonly [number, number], depthScale: number, frame?: Cam3): Box & { dist?: number } {
    const cam = this.cam3(), f = frame ?? this.frame();
    if (!cam || !f) return spriteBox(this.view(), sheet, x, y, depth, height, anchor, depthScale);
    const b = spriteBox3(cam, f, sheet, x, y, depth, height, anchor);
    return { left: b.left, top: b.top, w: b.w, h: b.h, dist: b.dist };
  }

  /** World levels: how far along the view a shot through a screen point meets a prop (Infinity for none). */
  private propCover(x: number, y: number): number {
    const props = this.level.world?.props, cam = this.cam3();
    return props?.length && cam ? propCoverAt(cam, props, x, y) : Infinity;
  }
  /** Cover at a point as the strike is judged: now, or through the past frame's camera. */
  private coverAt(x: number, y: number): number {
    if (!this.judgeAt) return this.propCover(x, y);
    const props = this.level.world?.props, cam = this.judgeAt.cam;
    return props?.length && cam ? propCoverAt(cam, props, x, y) : Infinity;
  }

  /**
   * What a strike at a point would land on, `ago` seconds back or now, without doing anything: the nearest
   * actor (its id and zone), pickup, switch or choice there, else cover or a miss. For the laser log, to set
   * the result with lag compensation beside the one without.
   */
  peek(x: number, y: number, ago = 0): string {
    const f = this.frameAgo(ago);
    const sprites = [...(f?.sprites ?? this.sprites())].reverse();
    const props = this.level.world?.props, cam = f ? f.cam : this.cam3();
    const cover = props?.length && cam ? propCoverAt(cam, props, x, y) : Infinity;
    for (const s of sprites) {
      if (s.alpha <= 0) continue;
      if (s.dist !== undefined && s.dist > cover && s.kind !== 'choice') continue;
      if (s.kind === 'choice' || s.kind === 'pickup' || s.kind === 'trigger') {
        if (inBox(s.box, x, y)) return s.kind;
        continue;
      }
      if (s.kind === 'barrier') {
        const b = this.scene.barriers[-2 - s.uid];
        const u = (x - s.box.left) / s.box.w, v = (y - s.box.top) / s.box.h;
        const open = b?.openings.some(([cx, cy, w, h]) => Math.abs(u - cx) <= w / 2 && Math.abs(v - cy) <= h / 2);
        if (b?.blocks && !open && inBox(s.box, x, y)) return 'cover';
        continue;
      }
      const a = this.inst(s.uid);
      if (!a || gone(a) || this.time < a.shootable) continue;
      const zones = zonesFor(a.def, s);
      const zi = zoneAt(zones, s.box, x, y);
      if (zi >= 0) return `${a.id}:${zones[zi]!.name}`;
    }
    return cover < Infinity ? 'cover' : 'miss';
  }

  /** The scene's camera keys at the scene clock: the flat view (a world level moves its station camera by it). */
  private flatView(): View {
    const c = this.scene.camera;
    return {
      x: along(c, this.sceneClock, (k) => k.x, c[0]!.x),
      y: along(c, this.sceneClock, (k) => k.y, c[0]!.y),
      zoom: along(c, this.sceneClock, (k) => k.zoom, 1),
    };
  }

  /** Camera for the current scene clock; during a move transition, gliding there from the last scene's view. */
  view(): View {
    const c = this.scene.camera;
    const v = {
      x: along(c, this.sceneClock, (k) => k.x, c[0]!.x),
      y: along(c, this.sceneClock, (k) => k.y, c[0]!.y),
      zoom: along(c, this.sceneClock, (k) => k.zoom, 1),
    };
    const tr = this.transition();
    if (tr?.kind === 'move') {
      const f = ease('ease-in-out', tr.progress), a = tr.fromView;
      return { x: a.x + (v.x - a.x) * f, y: a.y + (v.y - a.y) * f, zoom: a.zoom + (v.zoom - a.zoom) * f };
    }
    return v;
  }

  /** The transition into the current scene while it plays; null otherwise. */
  transition(): Transition | null {
    const t = this.trans;
    if (!t) return null;
    return { kind: t.kind, progress: Math.min(1, (this.time - t.start) / t.time), from: t.from, fromView: t.fromView };
  }

  /** What the app should play or show since the last call. */
  drain(): Outgoing[] {
    const o = this.outbox;
    this.outbox = [];
    return o;
  }

  private startScene(i: number, enter = false) {
    // A grenade, round or barrel still on its fuse: where the camera travels on through the world, it goes off on
    // the way where it landed; otherwise (a cut, a fade, a flat level) it goes off now, in the scene it was thrown in.
    const travels = enter && !!this.level.world && !!this.scene.station && !!this.level.scenes[i]?.station && !['cut', 'fade'].includes(this.level.scenes[i]!.enter?.type ?? '');
    if (enter && !travels) this.burstAll();
    const fromIndex = this.sceneIndex;
    const from = this.scene, fromView = this.view(), fromCam = this.cam3(), fromFrame = this.frame();
    this.trans = null;
    this.sceneIndex = i;
    // A scene with its own shots starts with exactly that many; after one, the gun is full again.
    if (this.scene.shots !== undefined || (from.shots !== undefined && from !== this.scene)) {
      for (const p of this.players) {
        p.ammo = this.magOf(p);
        p.reloadingUntil = 0;
      }
    }
    this.sceneStart = this.time;
    this.triggers = [];
    this.nextOverride = null;
    const en = this.scene.enter;
    if (enter && en && en.type !== 'cut') {
      // A move only glides over the same background; to a different one it crossfades.
      const same = from.background.length === this.scene.background.length && from.background.every((l, k) => l.image === this.scene.background[k]!.image);
      this.trans = { kind: en.type === 'move' && !same ? 'fade' : en.type, start: this.time, time: en.time, from, fromView };
    }
    // In a world level the camera travels the route to the new station, unless the scene cuts or fades in.
    const w = this.level.world, st = this.scene.station;
    if (w && st && fromCam && enter && en?.type !== 'cut') {
      if (en?.type === 'fade') this.trans = { kind: 'fade', start: this.time, time: en.time, from, fromView, fromCam };
      else {
        this.sceneClock = 0;
        const to = sceneCam(stationCam(st, w), this.flatView());
        // The way from the scene just played: a branch or a rejoin has its own (arrive_from).
        const leg = legOf(this.level.scenes, fromIndex, i);
        const route = makeRoute(fromCam, to, leg.via, leg.speed ?? w.speed, w.turn_rate);
        this.trans = { kind: 'travel', start: this.time, time: route.time, from, fromView, route, fromCam };
      }
    } else if (w && this.trans) this.trans = null;
    this.sceneClock = 0;
    this.nextEvent = 0;
    // Stable sort by time, so authors may list events out of order.
    // Only those for this many players (an event's players).
    this.events = this.scene.events.map((e, k) => [e, k] as const).filter(([e]) => forPlayers(e, this.eventsFor)).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([e]) => e);
    // Traveling on in a world, what the last scene leaves is still there to pass; otherwise it all goes.
    // What was placed in the world stays there, as it is, for the camera to pass or come back to: objects, and
    // actors whose spawn time never came. One that woke is left behind like any other.
    const stay = (a: ActorInst) => a.placedIn !== undefined && !gone(a) && (!!a.waiting || a.def.kind === 'object');
    for (const a of this.actors) if (stay(a)) this.placed.push(a);
    this.actors = this.actors.filter((a) => !stay(a));
    if (this.trans?.kind === 'travel' && fromFrame) {
      for (const a of this.actors) {
        if (a.impact) continue;
        a.frame ??= fromFrame;
        a.leftAt ??= this.time;
        a.nextAttack = Infinity;
        this.left.push(a);
      }
      this.left = this.left.slice(-MAX_LEFT);
      for (const p of this.pickups) p.frame ??= fromFrame;
    } else {
      this.left = [];
      this.pickups = [];
    }
    // This scene's own placed things are its actors while it plays.
    this.actors = this.placed.filter((a) => a.placedIn === i);
    this.placed = this.placed.filter((a) => a.placedIn !== i);
    this.hold = null;
    this.choice = null;
  }

  /** Where an event is in the level (its scene and index there), for analysis. */
  private srcOf(e: LevelEvent): { src?: { scene: number; event: number } } {
    const si = this.level.scenes.findIndex((sc) => sc.events.includes(e));
    return si >= 0 ? { src: { scene: si, event: this.level.scenes[si]!.events.indexOf(e) } } : {};
  }

  /** An actor for a spawn event, appearing now. */
  private newActor(e: Extract<LevelEvent, { type: 'spawn' }>): ActorInst {
    const def = this.pack.actors.get(e.actor)!;
    const ov = def.difficulty?.[this.difficulty];
    const anims = this.pickAnims(def);
    const spawnAnim = anims.spawn ? this.animLength(def.sprite.sheet, anims.spawn) : 0;
    const a: ActorInst = {
      uid: ++this.uid,
      ...this.srcOf(e),
      id: def.id,
      def,
      x: e.at[0], // mirror_spawns applies in split-screen only, which comes later
      y: e.at[1],
      depth: e.depth,
      born: this.time,
      health: Math.max(1, Math.ceil(def.health * (ov?.health_mult ?? 1))),
      healthMax: Math.max(1, Math.ceil(def.health * (ov?.health_mult ?? 1))),
      shootable: this.time + spawnAnim,
      nextAttack: Infinity,
      attacked: false,
      dying: null,
      hitAt: -1,
      hitsTaken: 0,
      telegraphed: false,
      damageMult: (ov?.damage_mult ?? 1) * this.diff.damage_mult,
      accuracyMult: (ov?.accuracy_mult ?? 1) * this.diff.accuracy_mult,
      delayMult: (ov?.delay_mult ?? 1) * this.diff.timer_mult,
      speedMult: (ov?.speed_mult ?? 1) * this.diff.speed_mult,
      anims,
      lastAttackAt: -Infinity,
      escapeAt: e.escape !== undefined ? this.time + spawnAnim + e.escape * this.diff.timer_mult : Infinity,
      fled: null,
    };
    if (e.path) {
      a.route = expandPath(e.path, e.loop, e.depth);
      a.holdFire = hasDwell(e.path) && !e.fire_while_moving;
    }
    if (def.kind === 'target') this.match?.targets.push(a);
    if (e.tag) a.tag = e.tag;
    if (e.drop) a.drop = e.drop;
    if (def.attack && def.kind !== 'object') a.nextAttack = a.shootable + def.attack.delay * a.delayMult;
    if (def.kind === 'friendly') this.friendliesSpawned++;
    return a;
  }

  /**
   * World levels: every placed spawn of every scene, standing in the world from the start, each laid out
   * from its own scene's station. They can be seen, shot and caught in blasts before the camera gets there.
   */
  private placeAll() {
    this.placed = [];
    const w = this.level.world;
    if (!w) return;
    this.level.scenes.forEach((sc, i) => {
      if (!sc.station) return;
      const frame = stationCam(sc.station, w);
      for (const e of sc.events) {
        if (e.type !== 'spawn' || !e.placed || !forPlayers(e, this.eventsFor)) continue;
        const a = this.newActor(e);
        // There already: no spawn animation, shootable at once, and nothing more until its spawn time.
        a.born = a.shootable = this.time;
        a.nextAttack = Infinity;
        a.escapeAt = Infinity;
        a.frame = frame;
        a.placedIn = i;
        a.waiting = e;
        if (a.def.kind === 'friendly') {
          this.friendliesSpawned--;
          a.uncounted = true;
        }
        this.placed.push(a);
      }
    });
  }

  /** A placed actor's spawn time has come: from now it acts as one that has just appeared (its path, attacks and escape). */
  private wake(a: ActorInst, e: Extract<LevelEvent, { type: 'spawn' }>) {
    a.waiting = undefined;
    a.born = this.time;
    const atk = a.def.attack;
    a.nextAttack = atk && a.def.kind !== 'object' ? this.time + atk.delay * a.delayMult : Infinity;
    a.escapeAt = e.escape !== undefined ? this.time + e.escape * this.diff.timer_mult : Infinity;
    this.count(a);
  }

  /** A placed friendly is one to save from when it wakes or is shot. */
  private count(a: ActorInst) {
    if (!a.uncounted) return;
    a.uncounted = false;
    this.friendliesSpawned++;
  }

  /** Sets off every blast still on its fuse at once, and any it sets off in turn. */
  private burstAll() {
    for (let n = 0; this.blasts.length && n < 100; n++) {
      const b = this.blasts.shift()!;
      this.explode(b.by, b.x, b.y, b.spec, b.at3);
    }
    this.blasts = [];
  }

  private goto(target: string) {
    if (target === 'end') return this.complete();
    const i = target === 'next' ? this.sceneIndex + 1 : this.level.scenes.findIndex((s) => s.id === target);
    if (i < 0 || i >= this.level.scenes.length) return this.complete();
    this.startScene(i, true);
    // Each scene's start is a checkpoint: going down there plays the scene again from its start (a survival
    // run ends instead). And as at a checkpoint event, a downed player is back.
    if (!this.level.survival) {
      this.revive();
      this.checkpoint = this.save(0);
    }
  }

  update(dt: number) {
    this.advance(dt);
    this.remember();
  }

  /**
   * Lag compensation: how many seconds of what was drawn to keep (0: none), so a strike can be judged against
   * the picture the player saw that long ago (strike's `ago`). The app sets it while the laser is on.
   */
  keepPast = 0;
  private past: { time: number; sprites: Sprite[]; cam: Cam3 | null }[] = [];
  /** While a strike is judged against the past: that frame's sprites and camera. */
  private judgeAt: { sprites: Sprite[]; cam: Cam3 | null } | null = null;

  /** Keeps this frame for strikes judged later, dropping what is older than keepPast. */
  private remember() {
    if (this.keepPast <= 0) {
      if (this.past.length) this.past = [];
      return;
    }
    if (this.phase !== 'playing') return;
    this.past.push({ time: this.time, sprites: this.sprites(), cam: this.cam3() });
    while (this.past.length > 1 && this.past[1]!.time <= this.time - this.keepPast) this.past.shift();
  }

  /** The frame on screen `ago` seconds back: the last kept at or before then (the oldest kept, if none is). */
  private frameAgo(ago: number) {
    if (ago <= 0 || !this.past.length) return null;
    const when = this.time - ago;
    let f = this.past[0]!;
    for (const q of this.past) if (q.time <= when) f = q;
    return f;
  }

  private advance(dt: number) {
    if (this.phase !== 'playing') return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.updateLifts();
    for (const p of this.players) {
      if (p.reloadingUntil && this.time >= p.reloadingUntil) {
        p.reloadingUntil = 0;
        p.ammo = this.magOf(p);
        this.outbox.push({ type: 'tone', name: 'reloaded' });
      }
      if (p.weapon && p.weapon.until !== null && this.time >= p.weapon.until) this.unequip(p);
    }
    this.messages = this.messages.filter((m) => m.until > this.time);
    // One at a time: a blast can set off more (an explosive caught in it).
    for (let i = this.blasts.findIndex((b) => this.time >= b.at); i >= 0; i = this.blasts.findIndex((b) => this.time >= b.at)) {
      const b = this.blasts.splice(i, 1)[0]!;
      this.explode(b.by, b.x, b.y, b.spec, b.at3);
    }
    // Match mode: the scene's opening events show (targets stand ready) but nothing runs until the beep.
    if (this.match && !this.match.beeped) {
      while (this.nextEvent < this.events.length && this.events[this.nextEvent]!.t <= 0) this.run(this.events[this.nextEvent++]!);
      if (this.time < this.match.beepAt) return;
      this.match.beeped = true;
      this.sceneStart = this.time;
      this.outbox.push({ type: 'tone', name: 'beep' });
    }
    // On the rails between scenes: nothing happens in the new scene until the view arrives.
    if (this.trans) {
      if (this.time - this.trans.start < this.trans.time) return;
      this.trans = null;
      this.sceneStart = this.time;
    }
    // The scene timer runs on game time, through holds and choices.
    const timer = this.scene.timer;
    if (timer && this.time - this.sceneStart >= timer.time * this.diff.timer_mult) {
      if (timer.goto !== undefined) this.goto(timer.goto);
      else this.endScene('next');
      return;
    }

    // Holds and choices pause the scene clock.
    if (this.hold) {
      const clear = !this.actors.some((a) => (a.def.kind === 'enemy' || a.def.kind === 'boss' || a.def.kind === 'target') && !settled(a));
      const h = this.hold;
      if (h.lingerUntil !== null) {
        // Cleared, with pickups left: it waits for them to be taken or to go, up to its linger.
        if (!this.pickups.length || this.time >= h.lingerUntil) this.hold = null;
      } else if (h.until === 'clear' && clear) {
        // The wave is cleared: a player who was down is back in (spec 6.7.2).
        this.revive();
        if (h.linger > 0 && this.pickups.length) h.lingerUntil = this.time + h.linger;
        else this.hold = null;
      } else if (h.endsAt !== null && this.time >= h.endsAt) this.hold = null;
    }
    if (this.choice && this.choice.timeoutAt !== null && this.time >= this.choice.timeoutAt) {
      const c = this.choice.event;
      this.choose(c.targets.find((t) => t.id === c.default) ?? c.targets[0]!, c);
      return;
    }
    if (!this.hold && !this.choice) {
      this.sceneClock += dt;
      while (this.nextEvent < this.events.length && this.events[this.nextEvent]!.t <= this.sceneClock) {
        const e = this.events[this.nextEvent++]!;
        const before = this.sceneIndex;
        this.run(e);
        if (this.phase !== 'playing' || this.sceneIndex !== before || this.sceneClock === 0) return;
        if (this.hold || this.choice) {
          this.sceneClock = e.t;
          break;
        }
      }
    }

    this.updateActors(dt);
    this.updateLeft();
    this.pickups = this.pickups.filter((p) => p.until > this.time && (!p.frame || this.inView(this.pickupBox(p))));
    this.triggers = this.triggers.filter((t) => t.until > this.time);

    // A scene with no end_scene event ends at its duration, or when its events and camera are done and it is clear.
    const s = this.scene;
    const lastCam = s.camera[s.camera.length - 1]!.t;
    const done = this.nextEvent >= this.events.length && !this.hold && !this.choice;
    if (s.duration !== undefined ? this.sceneClock >= s.duration : done && this.sceneClock >= lastCam && !this.actors.some((a) => a.def.kind !== 'friendly' && a.def.kind !== 'object' && !settled(a))) {
      this.endScene('next');
    }
  }

  /** The scene ends the usual way (end_scene, duration, cleared, timer without goto): a shot trigger may have changed where it goes. */
  private endScene(target: string) {
    this.goto(this.nextOverride ?? target);
  }

  private run(e: LevelEvent) {
    switch (e.type) {
      case 'spawn': {
        // Placed in the world: it is there already (placeAll), and wakes now, unless it is gone.
        if (e.placed && this.level.world && this.scene.station) {
          const w = this.actors.find((q) => q.waiting === e);
          if (w && !gone(w)) this.wake(w, e);
          break;
        }
        const a = this.newActor(e), def = a.def;
        this.actors.push(a);
        if (def.sounds?.spawn) this.outbox.push({ type: 'sound', sfx: def.sounds.spawn });
        break;
      }
      case 'move': {
        const a = this.actors.find((x) => x.tag === e.target && !gone(x));
        if (a) {
          const p = this.actorPos(a);
          a.x = p.x;
          a.y = p.y;
          a.depth = p.depth;
          a.born = this.time;
          a.route = expandPath(e.path, e.loop, p.depth);
          a.holdFire = hasDwell(e.path) && !e.fire_while_moving;
        }
        break;
      }
      case 'pickup': {
        const def = this.pack.pickups?.pickups.find((p) => p.id === e.pickup);
        if (def) this.pickups.push({ uid: ++this.uid, id: def.id, x: e.at[0], y: e.at[1], depth: e.depth, until: this.time + (e.lifetime ?? def.lifetime), count: e.count, seconds: e.time, ...this.srcOf(e) });
        break;
      }
      case 'checkpoint':
        this.revive();
        this.checkpoint = this.levelCheckpoint = this.save(e.t);
        break;
      case 'choice':
        this.choice = { event: e, timeoutAt: e.timeout !== undefined ? this.time + e.timeout * this.diff.timer_mult : null };
        break;
      case 'hold':
        this.hold = { until: e.until, endsAt: e.until === 'time' ? this.time + (e.time ?? 0) : e.max_hold !== undefined ? this.time + e.max_hold : null, linger: e.until === 'clear' ? (e.linger ?? 0) : 0, lingerUntil: null };
        break;
      case 'sound':
        this.outbox.push({ type: 'sound', sfx: e.sfx, ...(e.volume !== undefined ? { volume: e.volume } : {}) });
        break;
      case 'message': {
        // A message where another still shows takes its place, so the two never overlap.
        const spot = (m: { at?: readonly [number, number]; position: string }) => (m.at ? m.at.join(',') : m.position);
        const here = spot(e);
        this.messages = this.messages.filter((m) => spot(m) !== here);
        this.messages.push({ text: e.text, position: e.position, until: this.time + e.duration, at: e.at, blink: e.blink, from: this.time, font: e.font, bold: e.bold, size: e.size, color: e.color, outline: e.outline });
        break;
      }
      case 'effect': {
        const p = this.proj(e.at[0], e.at[1], e.depth);
        this.outbox.push({ type: 'effect', particle: e.particle, x: p.x, y: p.y });
        break;
      }
      case 'end_scene':
        this.endScene(e.goto);
        break;
      case 'trigger':
        this.triggers.push({ uid: ++this.uid, e, until: e.lifetime !== undefined ? this.time + e.lifetime : Infinity });
        break;
    }
  }

  /** One animation per state for a new actor; a state with a list gets a random entry. */
  private pickAnims(def: Actor): Anims {
    const out: Record<string, string> = {};
    for (const [state, v] of Object.entries(def.animations)) {
      if (v === undefined) continue;
      out[state] = Array.isArray(v) ? v[Math.min(v.length - 1, Math.floor(this.random() * v.length))]! : v;
    }
    return out as unknown as Anims;
  }

  private animLength(sheetId: string, anim: string): number {
    const a = this.pack.sheets.get(sheetId)?.animations[anim];
    return a ? a.frames.length / a.fps : 0;
  }

  private actorPos(a: ActorInst, at = this.time): { x: number; y: number; depth: number; dwelling: boolean; crouch: boolean } {
    const f = a.fled;
    if (f && at >= f.at && f.run !== undefined) {
      // On foot: off to the side at a run, along the ground.
      return { x: f.x + (f.run / f.s) * (at - f.at), y: f.y, depth: f.depth, dwelling: false, crouch: false };
    }
    if (f && at >= f.at) {
      // Up and away, drifting the way it was going.
      const k = at - f.at, q = this.pathPos(a, f.at - MOVE_SAMPLE), dx = (Math.sign(f.x - q.x) * 0.25) / f.s;
      return { x: f.x + dx * k, y: f.y - (FLEE_SPEED / f.s) * k * (0.6 + 0.4 * k), depth: f.depth, dwelling: false, crouch: false };
    }
    const fall = a.def.die_fall;
    if (fall && a.dying !== null && at >= a.dying) {
      // Hit: it stops where it was, hangs a moment, then drops.
      const p = this.pathPos(a, a.dying), k = Math.max(0, at - a.dying - fall.pause);
      const s = Math.max(0.05, this.proj(p.x, p.y, p.depth, a.frame).s);
      return { ...p, y: p.y + (fall.speed / s) * k * (0.7 + 0.6 * k), dwelling: false, crouch: false };
    }
    return this.pathPos(a, at);
  }

  private pathPos(a: ActorInst, at: number) {
    if (!a.route) return { x: a.x, y: a.y, depth: a.depth, dwelling: false, crouch: false };
    // Waiting for its spawn time: at the start of its path.
    return pathAt(a.route, a.waiting ? 0 : (at - a.born) * (a.speedMult ?? 1), a.x, a.y, a.depth);
  }

  /**
   * It escapes: not shootable now, counted as escaped. A flyer flies up and away; anything else runs off the
   * picture sideways, out of whichever side is nearer.
   */
  private flee(a: ActorInst) {
    const p = this.actorPos(a), q = this.proj(p.x, p.y, p.depth);
    a.fled = { at: this.time, x: p.x, y: p.y, depth: p.depth, s: Math.max(0.05, q.s) };
    if (a.def.movement?.type !== 'fly') {
      const b = this.boxOf(a), right = q.x >= 0.5;
      // Far enough that the whole sprite is past the edge.
      const dist = right ? 1 - b.left : b.left + b.w;
      a.fled.run = (right ? 1 : -1) * Math.max(RUN_OFF_SPEED, (dist + 0.02) / (FLEE_TIME * 0.85));
    }
    a.nextAttack = Infinity;
    if (a.def.kind === 'target') {
      this.tally.push('miss');
      // Something that leaves while on the picture gets a banner; one already past its edge (a duck at the
      // end of its rail, a balloon gone over the top) has plainly gone.
      const b = this.boxOf(a), off = b.left > 1 || b.left + b.w < 0 || b.top + b.h < 0 || b.top > 1;
      if (!off && !this.messages.some((m) => m.text === 'Got away' && m.until > this.time + 0.6)) this.messages.push({ text: 'Got away', position: 'center', until: this.time + 1.2 });
    }
    if (a.def.sounds?.escape) this.outbox.push({ type: 'sound', sfx: a.def.sounds.escape });
  }

  /** Whether something drawn from an earlier station is still worth drawing: in front, near enough and on the picture. */
  private inView(b: (Box & { dist?: number }) | null): boolean {
    if (!b || b.dist === undefined) return true;
    return b.dist > 0.3 && b.dist < LEFT_FAR && b.left < 1.1 && b.left + b.w > -0.1 && b.top < 1.1 && b.top + b.h > -0.1;
  }

  private pickupBox(p: PickupInst): (Box & { dist?: number }) | null {
    const def = this.pack.pickups?.pickups.find((d) => d.id === p.id);
    const sheet = def?.sprite && this.pack.sheets.get(def.sprite.sheet);
    return def && sheet ? this.sbox(sheet, p.x, p.y, p.depth, def.height, p.dropped ? [0.5, 1] : [0.5, 0.5], 1, p.frame) : null;
  }

  /** The actor (playing, or placed elsewhere in the world) of a sprite. */
  private inst(uid: number): ActorInst | undefined {
    return this.actors.find((q) => q.uid === uid) ?? this.placed.find((q) => q.uid === uid);
  }

  /** Actors left by ended scenes: the living fade out; each goes when its dying or fleeing is done, or out of view. */
  private updateLeft() {
    this.placed = this.placed.filter((a) => gone(a) ? this.keep(a) : true);
    this.left = this.left.filter((a) => {
      if (!gone(a) && this.time - a.leftAt! >= LEFT_FADE) return false;
      if (!this.inView(this.boxOf(a))) return false;
      return this.keep(a);
    });
  }

  /** Whether an actor's death animation (or a short fade, or a fall) or its flight away is still going. */
  private stillShown(a: ActorInst): boolean {
    if (a.fled) return this.time - a.fled.at < FLEE_TIME;
    if (a.dying === null) return true;
    const die = a.anims.die, fall = a.def.die_fall;
    if (fall?.burst !== undefined) return this.time - a.dying < fall.pause + fall.burst;
    const len = Math.max(die ? this.animLength(a.def.sprite.sheet, die) : 0.3, fall ? fall.pause + 1.2 / fall.speed : 0);
    return this.time - a.dying < len;
  }

  /** Whether it is still shown; one that falls and then bursts goes in its die effect, where it is now. */
  private keep(a: ActorInst): boolean {
    if (this.stillShown(a)) return true;
    if (a.dying !== null && !a.fled && a.def.die_fall?.burst !== undefined) {
      const b = this.boxOf(a);
      if (a.def.effects?.die) this.outbox.push({ type: 'effect', particle: a.def.effects.die, x: b.left + b.w / 2, y: b.top + b.h / 2 });
      if (a.def.sounds?.die) this.outbox.push({ type: 'sound', sfx: a.def.sounds.die });
    }
    return false;
  }

  private updateActors(dt: number) {
    const spent = this.scene.shots !== undefined && this.living.every((p) => p.ammo <= 0);
    for (const a of this.actors) {
      if (gone(a)) continue;
      // Objects stay where they are and never attack.
      if (a.def.kind === 'object') continue;
      if (this.time >= a.escapeAt || (spent && a.escapeAt < Infinity && this.time >= a.shootable)) {
        this.flee(a);
        continue;
      }
      if (a.impact) {
        a.depth -= a.impact.speed * dt;
        if (a.depth <= 0) {
          a.dying = this.time;
          a.health = 0;
          if (this.unhurt) this.hurt(a.impact.damage * a.impact.chance, this.targetOf(this.boxOf(a)));
          else if (this.random() < a.impact.chance) this.hurt(a.impact.damage, this.targetOf(this.boxOf(a)));
          else this.nearMiss(a);
        }
        continue;
      }
      const atk = a.def.attack;
      if (!atk || a.def.kind === 'friendly') continue;
      // An actor with stops on its path shoots only while stopped: its attack timer waits while it moves.
      if (a.holdFire && Number.isFinite(a.nextAttack) && this.time >= a.shootable && !this.actorPos(a).dwelling) {
        a.nextAttack += dt;
        continue;
      }
      if (!a.telegraphed && this.time >= a.nextAttack - TELEGRAPH_LEAD) {
        a.telegraphed = true;
        if (atk.telegraph_sfx) this.outbox.push({ type: 'sound', sfx: atk.telegraph_sfx });
      }
      if (this.time >= a.nextAttack) {
        a.attacked = true;
        a.lastAttackAt = this.time;
        // Not every shot hits: accuracy, less while the shooter is on the move.
        // Steadier from a crouched stop, worse on the move, scaled by difficulty; never above certain.
        const stance = this.moving(a) ? atk.moving_accuracy : this.actorPos(a).crouch ? atk.crouch_accuracy : 1;
        const chance = Math.min(1, atk.accuracy * a.accuracyMult * stance);
        if (atk.type !== 'projectile') {
          if (this.unhurt) this.hurt(atk.damage * a.damageMult * chance, this.targetOf(this.boxOf(a)));
          else if (this.random() < chance) this.hurt(atk.damage * a.damageMult, this.targetOf(this.boxOf(a)));
          else this.nearMiss(a);
        }
        if (atk.type !== 'telegraph' && atk.projectile) this.fire(a, atk.projectile.actor, atk.projectile.speed, atk.damage * a.damageMult, chance);
        a.nextAttack = atk.repeat !== undefined ? this.time + atk.repeat * a.delayMult : Infinity;
        a.telegraphed = false;
      }
    }
    // Remove actors whose death animation (or a short fade, or a fall) has finished, and those that flew off.
    this.actors = this.actors.filter((a) => this.keep(a));
  }

  /**
   * How far down (screen) an enemy behind a world prop is drawn: out of sight while it waits, rising just
   * before it shoots and sinking back after. It hides only when standing still with a prop in front of its
   * feet across its width, and only while it has another attack to come.
   */
  private duck(a: ActorInst, box: Box, dist: number): Duck | null {
    if (!this.level.world?.props.length || !a.def.attack || (a.def.kind !== 'enemy' && a.def.kind !== 'boss')) return null;
    if (gone(a) || a.impact || (!Number.isFinite(a.nextAttack) && !a.waiting) || this.moving(a)) return null;
    const top = this.coverTop(box, dist);
    if (top === null) return null;
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const riseAt = a.nextAttack - POP_UP, sinkAt = a.lastAttackAt + STAY_UP;
    const rising = clamp((this.time - riseAt) / RISE), sinking = 1 - clamp((this.time - sinkAt) / RISE);
    const up = Math.max(rising, sinking, this.time - a.hitAt < STAY_UP ? 1 : 0);
    const by = (1 - up) * Math.max(0, top - box.top);
    // Which way it is moving now, for its animation: rising to shoot, or sinking after.
    const phase: Duck['phase'] = up >= 1 ? 'up' : rising > 0 && rising >= sinking ? 'rising' : sinking > 0 ? 'sinking' : 'down';
    return { by, phase, at: phase === 'rising' ? riseAt : phase === 'sinking' ? sinkAt : a.born };
  }

  /** Screen y of the top of the props in front of a sprite, across its width; null when they do not cover its feet. */
  private coverTop(box: Box, dist: number): number | null {
    const feet = box.top + box.h * 0.97;
    let worst = box.top;
    for (const u of [0.3, 0.5, 0.7]) {
      const x = box.left + box.w * u;
      if (this.propCover(x, feet) >= dist) return null;
      if (this.propCover(x, box.top) < dist) continue;
      // The cover runs up from the feet: find where it stops.
      let lo = box.top, hi = feet;
      for (let k = 0; k < 10; k++) {
        const mid = (lo + hi) / 2;
        if (this.propCover(x, mid) < dist) hi = mid;
        else lo = mid;
      }
      worst = Math.max(worst, hi);
    }
    return worst;
  }

  /** Walking, running or flying along its path right now (not stopped, not at the end of it). */
  private moving(a: ActorInst): boolean {
    if (!a.route) return false;
    const p = this.actorPos(a), q = this.actorPos(a, this.time - MOVE_SAMPLE);
    return !p.dwelling && Math.hypot(p.x - q.x, p.y - q.y, p.depth - q.depth) > 1e-4;
  }

  private nearMiss(a: ActorInst) {
    const b = this.boxOf(a);
    this.outbox.push({ type: 'near_miss', x: b.left + b.w / 2, y: b.top + b.h / 3 }, { type: 'tone', name: 'whiz' });
  }

  private fire(from: ActorInst, actorId: string, speed: number, damage: number, chance = 1) {
    const def = this.pack.actors.get(actorId);
    if (!def) return;
    const p = this.actorPos(from);
    const fromBox = this.boxOf(from, p);
    // Start at the shooter's middle: convert its screen center back to a scene point at its depth.
    const c = this.proj(p.x, p.y, p.depth);
    const midY = p.y + (fromBox.top + fromBox.h / 2 - c.y) / c.s;
    this.actors.push({
      uid: ++this.uid,
      id: def.id,
      def,
      x: p.x,
      y: midY + (def.sprite.anchor[1] - 0.5) * def.sprite.height,
      depth: p.depth,
      born: this.time,
      health: def.health,
      shootable: this.time,
      nextAttack: Infinity,
      attacked: false,
      dying: null,
      hitAt: -1,
      hitsTaken: 0,
      telegraphed: false,
      impact: { damage, speed, chance },
      damageMult: 1,
      delayMult: 1,
      accuracyMult: 1,
      anims: this.pickAnims(def),
      lastAttackAt: -Infinity,
      escapeAt: Infinity,
      fled: null,
    });
  }

  private hurt(amount: number, p: Player) {
    if (this.phase !== 'playing' || amount <= 0 || p.down) return;
    if (this.unhurt) {
      this.outbox.push({ type: 'damage', amount, player: p.index });
      return;
    }
    const fromArmor = Math.min(p.armor, amount);
    p.armor -= fromArmor;
    p.health = Math.max(0, p.health - (amount - fromArmor));
    p.damageTaken = true;
    p.combo = 0;
    this.outbox.push({ type: 'damage', amount, player: p.index }, { type: 'tone', name: 'hurt' });
    if (p.health > 0) return;
    // With a partner still in, a player at zero waits (spec 6.7.2); the last one down ends it.
    if (this.living.length > 1) {
      p.down = true;
      p.grenadeArmed = false;
      p.reloadingUntil = 0;
      this.outbox.push({ type: 'down', player: p.index });
    } else if (this.level.survival) this.endRun();
    else this.phase = 'down';
  }

  /** Survival: the waves cleared, and the one being fought (0 before the first). */
  waves(): { cleared: number; current: number } {
    const n = waveOf(this.scene) ?? 0;
    return { cleared: this.phase === 'complete' && this.survivedAll ? n : Math.max(0, n - 1), current: n };
  }
  private survivedAll = false;

  /** Survival: down is the end of the run; it is scored as it stands. */
  private endRun() {
    this.phase = 'complete';
    this.summaries = this.players.map((p) => this.summaryOf(p, this.tally.filter((m) => m === 'hit').length, this.level.quota));
    this.summary = this.summaries[0]!;
  }

  /** Players who were down are back, with full health and a full magazine (spec 6.7.2). */
  private revive() {
    for (const p of this.players) {
      if (!p.down) continue;
      p.down = false;
      p.health = this.rules.player.health;
      p.ammo = this.magOf(p);
      p.reloadingUntil = 0;
      this.outbox.push({ type: 'back', player: p.index });
    }
  }

  private boxOf(a: ActorInst, p = this.actorPos(a)): Box & { dist?: number } {
    const sheet = this.pack.sheets.get(a.def.sprite.sheet)!;
    return this.sbox(sheet, p.x, p.y, p.depth, a.def.sprite.height, a.def.sprite.anchor, a.def.sprite.depth_scale, a.frame);
  }

  /** Everything to draw, far to near. */
  sprites(): Sprite[] {
    const out: Sprite[] = [];
    const cam = this.placed.length ? this.cam3() : null, lines = cam ? [...this.liftLines(), ...this.occluders] : [];
    for (const a of [...this.left, ...this.placed.filter((q) => !this.walledOff(q, cam, lines)), ...this.actors]) {
      const p = this.actorPos(a);
      const anims = a.anims;
      const box = this.boxOf(a, p);
      // Behind a prop in a world level: down out of sight, up to shoot.
      const duck = box.dist !== undefined && a.leftAt === undefined ? this.duck(a, box, box.dist) : null;
      let animation = anims.idle, start = a.shootable, crouched = false;
      if (a.dying !== null) [animation, start] = [anims.die ?? anims.idle, a.dying];
      else if (a.fled) {
        const move = moveAnimation(anims as unknown as Record<string, string>, moveDirection(p.x - a.fled.x, p.y - a.fled.y, 0, Math.max(MOVE_SAMPLE, this.time - a.fled.at)));
        [animation, start] = [anims.flee ?? move ?? anims.idle, a.fled.at];
      }
      else if (this.time < a.shootable && anims.spawn) [animation, start] = [anims.spawn, a.born];
      else if (this.time - a.hitAt < HIT_SHOW && anims.hit) [animation, start] = [anims.hit, a.hitAt];
      else if (anims.attack && a.nextAttack - this.time < ATTACK_SHOW) [animation, start] = [anims.attack, a.nextAttack - ATTACK_SHOW];
      else if (duck && duck.phase !== 'up') {
        // Behind a prop: crouched while down, standing up to shoot, crouching again after.
        if (duck.phase === 'rising' && anims.rise) [animation, start] = [anims.rise, duck.at];
        else if (duck.phase === 'sinking' && anims.sink) [animation, start] = [anims.sink, duck.at];
        else if (anims.crouch) [animation, start] = [anims.crouch, a.born];
      } else if (p.crouch && anims.crouch) {
        // Down behind cover, up to shoot.
        const riseAt = a.nextAttack - POP_UP;
        if (this.time < riseAt) [animation, start, crouched] = [anims.crouch, a.born, true];
        else if (anims.rise && this.time - riseAt < this.animLength(a.def.sprite.sheet, anims.rise)) [animation, start] = [anims.rise, riseAt];
      } else if (a.route) {
        // Walking, running or flying along a path: the animation for the way it is going.
        const q = this.actorPos(a, this.time - MOVE_SAMPLE);
        const move = moveAnimation(anims as unknown as Record<string, string>, moveDirection(p.x - q.x, p.y - q.y, p.depth - q.depth, MOVE_SAMPLE));
        if (move) [animation, start] = [move, a.born];
      }
      const delay = a.def.attack ? a.def.attack.delay * a.delayMult : 0;
      const threat = !gone(a) && !a.impact && a.def.kind !== 'friendly' && Number.isFinite(a.nextAttack) && delay > 0 ? Math.max(0, 1 - (a.nextAttack - this.time) / (a.attacked && a.def.attack?.repeat ? a.def.attack.repeat * a.delayMult : delay)) : null;
      const fade = a.dying !== null && !anims.die && !a.def.die_fall ? 1 - (this.time - a.dying) / 0.3 : a.leftAt !== undefined && !gone(a) ? 1 - (this.time - a.leftAt) / LEFT_FADE : 1;
      const clipBottom = box.top + box.h;
      const by = duck?.by ?? 0;
      if (by > 0) box.top += by;
      out.push({
        ...(by > 0 ? { clipBottom } : {}),
        uid: a.uid,
        sheet: a.def.sprite.sheet,
        animation,
        time: this.time - start,
        box,
        ...(box.dist !== undefined ? { dist: box.dist } : {}),
        depth: p.depth,
        alpha: Math.max(0, fade),
        flash: this.time - a.hitAt < 0.08,
        threat,
        kind: a.def.kind,
        id: a.id,
        crouched,
      });
    }
    this.scene.barriers.forEach((b, i) => {
      const sheet = this.pack.sheets.get(b.sprite.sheet);
      if (!sheet) return;
      const box = this.sbox(sheet, b.at[0], b.at[1], b.depth, b.height, [0.5, 1], 1);
      out.push({ uid: -2 - i, sheet: b.sprite.sheet, animation: b.sprite.animation, time: this.time, box, depth: b.depth, alpha: 1, flash: false, threat: null, kind: 'barrier', id: `barrier-${i}` });
    });
    for (const p of this.pickups) {
      const def = this.pack.pickups!.pickups.find((d) => d.id === p.id)!;
      if (!def.sprite) continue;
      const sheet = this.pack.sheets.get(def.sprite.sheet)!;
      const left = p.until - this.time;
      const box = this.sbox(sheet, p.x, p.y, p.depth, def.height, p.dropped ? [0.5, 1] : [0.5, 0.5], 1, p.frame);
      out.push({ uid: p.uid, sheet: def.sprite.sheet, animation: def.sprite.animation, time: this.time, box, ...(box.dist !== undefined ? { dist: box.dist } : {}), depth: p.depth, alpha: left < 2 ? 0.4 + 0.6 * (Math.floor(left * 6) % 2) : 1, flash: false, threat: null, kind: 'pickup', id: p.id });
    }
    for (const t of this.triggers) {
      const e = t.e;
      const sheet = this.pack.sheets.get(e.sprite.sheet);
      if (!sheet) continue;
      const left = t.until - this.time;
      const box = this.sbox(sheet, e.at[0], e.at[1], e.depth, e.height, [0.5, 0.5], 1);
      out.push({ uid: t.uid, sheet: e.sprite.sheet, animation: e.sprite.animation, time: this.time, box, ...(box.dist !== undefined ? { dist: box.dist } : {}), depth: e.depth, alpha: left < 2 ? 0.4 + 0.6 * (Math.floor(left * 6) % 2) : 1, flash: false, threat: null, kind: 'trigger', id: e.id });
    }
    if (this.choice) {
      for (const t of this.choice.event.targets) {
        const sheet = this.pack.sheets.get(t.sprite.sheet)!;
        out.push({ uid: -1, sheet: t.sprite.sheet, animation: t.sprite.animation, time: this.time, box: this.sbox(sheet, t.at[0], t.at[1], t.depth, 0.2, [0.5, 0.5], 1), depth: t.depth, alpha: 1, flash: false, threat: null, kind: 'choice', id: t.id });
      }
    }
    // Far to near: by distance from the camera in a world level, where things from different stations mix.
    return out.sort((a, b) => (a.dist !== undefined && b.dist !== undefined ? b.dist - a.dist : b.depth - a.depth));
  }

  /**
   * For analysis (the balance score): where each actor in play and each pickup is on the picture now, cheaper
   * than sprites() (no animation, no cover). Not those dying, escaping, left behind or placed and still
   * waiting; with an actor's health, its health when it appeared, and the event it (or a pickup) came from.
   */
  places(): { uid: number; kind: Sprite['kind']; id: string; box: Box; health?: number; healthMax?: number; src?: { scene: number; event: number } }[] {
    const out: ReturnType<Game['places']> = [];
    for (const a of this.actors) {
      if (gone(a) || a.waiting || a.leftAt !== undefined) continue;
      out.push({ uid: a.uid, kind: a.def.kind, id: a.id, box: this.boxOf(a), health: a.health, healthMax: a.healthMax ?? a.health, ...(a.src ? { src: a.src } : {}) });
    }
    for (const p of this.pickups) {
      const def = this.pack.pickups!.pickups.find((d) => d.id === p.id)!;
      const sheet = def.sprite && this.pack.sheets.get(def.sprite.sheet);
      if (sheet) out.push({ uid: p.uid, kind: 'pickup', id: p.id, box: this.sbox(sheet, p.x, p.y, p.depth, def.height, p.dropped ? [0.5, 1] : [0.5, 0.5], 1, p.frame), ...(p.src ? { src: p.src } : {}) });
    }
    return out;
  }

  /**
   * For analysis without players (the balance score): what holds the level up that only a player could end.
   * A hold or a choice; 'clear', a scene whose events and camera are done, waiting for its actors to be
   * shot; or null, nothing.
   */
  stall(): 'hold' | 'choice' | 'clear' | null {
    if (this.phase !== 'playing') return null;
    if (this.choice) return 'choice';
    if (this.hold) return this.hold.lingerUntil === null ? 'hold' : null;
    const s = this.scene;
    return s.duration === undefined && this.nextEvent >= this.events.length && this.sceneClock >= s.camera[s.camera.length - 1]!.t ? 'clear' : null;
  }

  /**
   * Ends what stall() reports, as if the players had: a hold goes on as at its max_hold, a choice takes its
   * default as at its timeout, a scene waiting to be cleared ends.
   */
  skipWait() {
    const w = this.stall();
    if (w === 'choice') this.choice!.timeoutAt = this.time;
    else if (w === 'hold') this.hold!.endsAt = this.time;
    else if (w === 'clear') this.endScene('next');
  }

  /** A shot at the picture (shares across and down) by a player (0 for player 1, the default). */
  strike(x: number, y: number, player = 0, ago = 0): StrikeResult {
    const p = this.players[player];
    // With `ago` (seconds; lag compensation), it lands on what was drawn then: an actor where it stood, cover as
    // the camera saw it. Whether it is still there to hit (alive, not yet taken) is as it is now.
    this.judgeAt = this.frameAgo(ago);
    let r: StrikeResult;
    try {
      r = !p || p.down ? 'ignored' : this.resolveStrike(p, x, y);
    } finally {
      this.judgeAt = null;
    }
    this.outbox.push({ type: 'marker', x, y, result: r, player });
    return r;
  }

  /**
   * A strike on a button the HUD draws outside the picture (a status bar's ammo or grenade panel): it reloads,
   * or arms and disarms a grenade, as the matching spot in the picture would. x and y are where it landed, for
   * the marker (picture shares; below 1 down is under the picture).
   */
  press(button: 'reload' | 'grenade', x: number, y: number, player = 0): StrikeResult {
    const p = this.players[player];
    const r = this.phase !== 'playing' || !p || p.down ? 'ignored' : button === 'reload' ? this.reload(p) : this.armGrenade(p);
    this.outbox.push({ type: 'marker', x, y, result: r, player });
    return r;
  }

  private reload(p: Player): StrikeResult {
    if (this.reloadingOf(p) || p.ammo >= this.magOf(p) || this.scene.shots !== undefined) return 'ignored';
    p.reloadingUntil = this.time + this.rules.player.reload_time;
    this.outbox.push({ type: 'tone', name: 'reload' });
    return 'reload';
  }

  private armGrenade(p: Player): StrikeResult {
    const gren = this.pack.weapons?.grenade;
    if (!gren || (!p.grenades && !p.grenadeArmed)) return 'ignored';
    if (this.time - p.armedAt < ARM_GUARD) return 'ignored';
    p.grenadeArmed = !p.grenadeArmed;
    p.armedAt = this.time;
    this.outbox.push({ type: 'tone', name: p.grenadeArmed ? 'arm' : 'disarm' });
    if (p.grenadeArmed && gren.arm_sfx) this.outbox.push({ type: 'sound', sfx: gren.arm_sfx });
    return 'arm';
  }

  private resolveStrike(p: Player, x: number, y: number): StrikeResult {
    if (this.phase !== 'playing') return 'ignored';
    const gren = this.pack.weapons?.grenade;
    if (this.spots === 'picture') {
      const spot = spotsFor(p.index, this.players.length);
      if (inBox(spot.reload, x, y)) return this.reload(p);
      if (gren && inBox(spot.grenade, x, y)) return this.armGrenade(p);
    }
    if (this.reloadingOf(p) || this.trans || this.standby) return 'ignored';
    if (p.grenadeArmed && gren) {
      // Thrown, not fired: it uses no round and lands where the shot was.
      p.grenadeArmed = false;
      p.grenades--;
      this.blasts.push({ x, y, at: this.time + GRENADE_FUSE, by: p, at3: this.landing(x, y) });
      this.outbox.push({ type: 'tone', name: 'toss' });
      return 'grenade';
    }
    const w = p.weapon;
    const free = !!w && w.free > 0;
    if (p.ammo <= 0 && !free) {
      p.emptyUntil = this.time + 0.6;
      this.outbox.push({ type: 'tone', name: 'empty' });
      return 'empty';
    }
    if (free) w.free--;
    else p.ammo--;
    p.shots++;
    this.match?.shots.push(this.time);
    this.outbox.push({ type: 'tone', name: 'shot' });
    if (w?.def.fire_sfx) this.outbox.push({ type: 'sound', sfx: w.def.fire_sfx });

    // A weapon's pellets spread around the aim point; each resolves on its own, and the strike counts once.
    const pellets: [number, number][] = [[x, y]];
    const n = w?.def.pellets ?? 1, spread = w?.def.pellet_spread ?? 0;
    for (let k = 1; k < n; k++) {
      const a = (2 * Math.PI * (k - 1)) / (n - 1) + this.random() * 0.5, r = spread * (0.55 + 0.45 * this.random());
      pellets.push([x + (Math.cos(a) * r) / ASPECT, y + Math.sin(a) * r]);
    }
    const hitsBefore = p.hits, comboBefore = p.combo, sceneBefore = this.sceneIndex;
    let best: StrikeResult = 'miss';
    for (const [px, py] of pellets) {
      const r = this.resolvePellet(p, px, py, w?.def.hit_radius ?? 0, w?.def.damage_mult ?? 1);
      if (RANK.indexOf(r) > RANK.indexOf(best)) best = r;
      if (r !== 'miss' && r !== 'cover' && w?.def.hit_effect) this.outbox.push({ type: 'effect', particle: w.def.hit_effect, x: px, y: py });
      // A choice or trigger may have moved the level on: the other pellets land in nothing.
      if (this.phase !== 'playing' || this.sceneIndex !== sceneBefore || best === 'choice') break;
    }
    if (pellets.length > 1) {
      p.hits = hitsBefore + (p.hits > hitsBefore ? 1 : 0);
      if (p.combo > comboBefore) p.combo = comboBefore + 1;
    }
    if (best === 'miss' || best === 'cover') p.combo = 0;
    // A launcher's round bursts where it landed, unless it landed on a pickup, a switch or a choice.
    const bl = w?.def.blast;
    if (bl && this.phase === 'playing' && this.sceneIndex === sceneBefore && best !== 'pickup' && best !== 'trigger' && best !== 'choice')
      this.blasts.push({ x, y, at: this.time + ROUND_FLIGHT, by: p, at3: this.landing(x, y), spec: { r: bl.radius, rm: bl.radius_m, damage: bl.damage, scoreMult: bl.score_mult, effect: bl.effect, sfx: bl.sfx, label: 'blast' } });
    // Only the weapon this round came from: the shot may have picked up another, which keeps its rounds.
    if (w && p.weapon === w && w.rounds !== null && --w.rounds <= 0) this.unequip(p);
    return best;
  }

  /** One pellet (or the one bullet) at a point; with a hit radius, a near miss within it still counts. */
  private resolvePellet(p: Player, x: number, y: number, radius: number, damage: number): StrikeResult {
    const r = this.resolvePoint(p, x, y, damage);
    if (r !== 'miss' || radius <= 0) return r;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const r2 = this.resolvePoint(p, x + (Math.cos(a) * radius) / ASPECT, y + Math.sin(a) * radius, damage, true);
      if (r2 !== 'miss') return r2;
    }
    return 'miss';
  }

  /** What is at a point, nearest first; near: a hit-radius probe, which cover does not stop. */
  private resolvePoint(p: Player, x: number, y: number, damage: number, near = false): StrikeResult {
    // Nearest first: sprites() is far to near.
    const sprites = [...(this.judgeAt?.sprites ?? this.sprites())].reverse();
    // In a world level a prop in the line of fire stops the shot before anything behind it.
    const cover = near ? Infinity : this.coverAt(x, y);
    for (const s of sprites) {
      if (s.alpha <= 0) continue;
      if (s.dist !== undefined && s.dist > cover && s.kind !== 'choice') continue;
      if (s.kind === 'choice' && inBox(s.box, x, y)) {
        if (!this.choice) continue;
        const c = this.choice.event;
        p.hits++;
        this.choose(c.targets.find((t) => t.id === s.id)!, c);
        return 'choice';
      }
      if (s.kind === 'pickup' && inBox(s.box, x, y)) {
        if (!this.pickups.some((p) => p.uid === s.uid)) continue;
        this.collect(p, s.uid, x, y);
        return 'pickup';
      }
      if (s.kind === 'trigger' && inBox(s.box, x, y)) {
        if (!this.triggers.some((t) => t.uid === s.uid)) continue;
        return this.hitTrigger(p, s.uid, x, y);
      }
      if (s.kind === 'barrier') {
        if (near) continue;
        const b = this.scene.barriers[-2 - s.uid];
        // Openings (a port in a wall) are shares of the barrier's box that shots pass through.
        const u = (x - s.box.left) / s.box.w, v = (y - s.box.top) / s.box.h;
        const open = b?.openings.some(([cx, cy, w, h]) => Math.abs(u - cx) <= w / 2 && Math.abs(v - cy) <= h / 2);
        if (b?.blocks && !open && inBox(s.box, x, y)) return 'cover';
        continue;
      }
      const a = this.inst(s.uid);
      if (!a || gone(a) || this.time < a.shootable) continue;
      const zones = zonesFor(a.def, s);
      const zi = zoneAt(zones, s.box, x, y);
      if (zi < 0) continue;
      return this.hitActor(p, a, zones[zi]!, x, y, damage);
    }
    return cover < Infinity ? 'cover' : 'miss';
  }

  /**
   * World levels: where a shot at a screen point lands, in the world: on the nearest actor under it, else on a
   * prop, else on the ground, else far off. Null in flat-picture levels.
   */
  private landing(x: number, y: number): V3 | undefined {
    const cam = this.cam3();
    if (!cam) return undefined;
    let dist = Infinity;
    for (const s of this.sprites())
      if (s.dist !== undefined && s.alpha > 0.5 && s.kind !== 'pickup' && s.kind !== 'choice' && s.kind !== 'trigger' && s.kind !== 'projectile' && inBox(s.box, x, y)) dist = Math.min(dist, s.dist);
    // The set's walls stop it too.
    for (const line of [...this.liftLines(), ...this.occluders]) dist = Math.min(dist, wallAlong(cam, line, x, y));
    return landingPoint(cam, this.level.world?.props ?? [], x, y, dist);
  }

  /**
   * World levels: whether walls, props (columns, crates, a lift's walls) or the scene's blocking barriers
   * stand between a blast at `at` and an actor's body: every line from it to the body's nearest point, its
   * middle and its top is stopped. A body half behind a low crate still takes it over the top.
   */
  private shielded3(at: V3, b: { foot: V3; y0: number; y1: number }, f: Cam3): boolean {
    const props = this.level.world?.props ?? [], walls = [...this.liftLines(), ...this.occluders];
    const lo = b.foot[1] + b.y0, hi = b.foot[1] + b.y1;
    const ys = [Math.max(lo, Math.min(at[1], hi)), (lo + hi) / 2, hi - 0.1];
    const bars = this.barrierPlanes(f);
    return ys.every((y) => {
      const to: V3 = [b.foot[0], y, b.foot[2]];
      // A little short of each end: the blast against a wall's face, or an actor's back to one, is not behind it.
      const len = Math.hypot(to[0] - at[0], to[2] - at[2]);
      if (len > 0.3) {
        const k0 = 0.12 / len, k1 = 1 - 0.12 / len;
        const ax = at[0] + (to[0] - at[0]) * k0, az = at[2] + (to[2] - at[2]) * k0, bx = at[0] + (to[0] - at[0]) * k1, bz = at[2] + (to[2] - at[2]) * k1;
        if (walls.some((l) => crossesLine(ax, az, bx, bz, l))) return true;
      }
      if (propBlocks(props, at, to)) return true;
      return bars.some((q) => q(at, to));
    });
  }

  /** World levels: the scene's blocking barriers as upright panels facing its station, each a test of whether a line passes through it. */
  private barrierPlanes(f: Cam3): ((a: V3, b: V3) => boolean)[] {
    const out: ((a: V3, b: V3) => boolean)[] = [];
    const { f: fw, r } = axes(f);
    // Facing the station, level: its forward along the ground.
    const nl = Math.hypot(fw[0], fw[2]) || 1, n: V3 = [fw[0] / nl, 0, fw[2] / nl];
    const m = sceneMeters(f.fov);
    for (const bar of this.scene.barriers) {
      if (!bar.blocks) continue;
      const sheet = this.pack.sheets.get(bar.sprite.sheet);
      const c = scenePoint(f, bar.at[0], bar.at[1], bar.depth), h = bar.height * m, w = sheet ? h * frameAspect(sheet) : h;
      out.push((a, b) => {
        const da = (a[0] - c[0]) * n[0] + (a[2] - c[2]) * n[2], db = (b[0] - c[0]) * n[0] + (b[2] - c[2]) * n[2];
        if (da * db >= 0) return false;
        const t = da / (da - db), p: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        const across = (p[0] - c[0]) * r[0] + (p[2] - c[2]) * r[2], up = p[1] - c[1];
        return Math.abs(across) <= w / 2 && up >= 0 && up <= h;
      });
    }
    return out;
  }

  /**
   * Flat-picture levels: whether a blocking barrier shields an actor from a blast: it stands in front of the
   * actor and covers the middle of it, and the blast is not behind it too (an actor's blast deeper than it).
   */
  private shieldedFlat(s: Sprite, x: number, y: number, depth?: number): boolean {
    const cx = s.box.left + s.box.w / 2, cy = s.box.top + s.box.h / 2;
    return this.sprites().some((q) => {
      if (q.kind !== 'barrier' || q.depth >= s.depth || !inBox(q.box, cx, cy)) return false;
      const bar = this.scene.barriers[-2 - q.uid];
      if (!bar?.blocks) return false;
      return depth === undefined ? true : depth <= q.depth || inBox(q.box, x, y);
    });
  }

  /** World levels: an actor's upright body in the world, in meters: its foot point, its span above it and its girth. */
  private body3(a: ActorInst, f: Cam3) {
    const pos = this.actorPos(a);
    // Laid out from its own scene's station when it has one (placed, or left by a scene).
    f = a.frame ?? f;
    const foot = scenePoint(f, pos.x, pos.y, pos.depth);
    const h = a.def.sprite.height * sceneMeters(f.fov), anchor = a.def.sprite.anchor[1];
    const sheet = this.pack.sheets.get(a.def.sprite.sheet);
    const w = sheet ? h * frameAspect(sheet) : h * 0.5;
    // Its box, from its anchor (the feet, for most): the hit zones fill only part of a frame's width.
    return { foot, y0: -(1 - anchor) * h, y1: anchor * h, r: Math.min(w * 0.3, h * 0.4) };
  }

  /**
   * A blast: a grenade (spec unset), a launcher's round, or an actor that explodes as it dies. Everything it
   * reaches takes its damage, cover or not. In a world level (at3, its point in the world) it reaches rm meters
   * all round: beside it, nearer and farther alike. In a flat-picture level it reaches r across the picture,
   * and an actor's blast only actors about as far from the camera as it was (spec.depth).
   */
  private explode(p: Player, x: number, y: number, spec?: BlastSpec, at3?: V3) {
    const g = this.pack.weapons?.grenade;
    if (this.phase !== 'playing' || (!spec && !g)) return;
    const own = spec ?? { r: g!.radius, rm: g!.radius_m, damage: g!.damage, scoreMult: g!.score_mult, effect: g!.effect, sfx: g!.explode_sfx, label: 'grenade' };
    let radius = own.r;
    const damage = own.damage, scoreMult = own.scoreMult, effect = own.effect, sfx = own.sfx;
    const cam = this.cam3(), f = this.frame();
    const world = at3 && cam && f ? { at: at3, cam, f, rm: own.rm ?? own.r * sceneMeters(f.fov) } : null;
    // Its ring and effect show where it bursts on screen now; one behind the camera (passed on the way) is only heard.
    let seen = true;
    if (world) {
      const q = projectWorld(cam!, at3!);
      seen = q.k > 0;
      if (seen) {
        x = q.x;
        y = q.y;
        radius = (world.rm * q.k) / sceneMeters(cam!.fov);
      }
    }
    if (seen) this.outbox.push({ type: 'blast', x, y, r: radius });
    this.outbox.push({ type: 'tone', name: 'explode' });
    if (sfx) this.outbox.push({ type: 'sound', sfx });
    if (effect && seen) this.outbox.push({ type: 'effect', particle: effect, x, y });
    let any = false;
    for (const s of this.sprites()) {
      // Also the actors a scene left behind: a blast set off before the camera moved on still reaches them.
      const a = this.inst(s.uid) ?? (world ? this.left.find((q) => q.uid === s.uid) : undefined);
      if (!a || gone(a) || this.time < a.shootable) continue;
      if (world) {
        const b = this.body3(a, world.f);
        if (distToBody(world.at, b.foot, b.y0, b.y1, b.r) > world.rm) continue;
        if (this.shielded3(world.at, b, world.f)) continue;
      } else {
        // Distance to the nearest point of its box, in picture heights.
        const nx = Math.max(s.box.left, Math.min(x, s.box.left + s.box.w)), ny = Math.max(s.box.top, Math.min(y, s.box.top + s.box.h));
        if (Math.hypot((nx - x) * ASPECT, ny - y) > radius) continue;
        if (own.depth !== undefined && Math.abs(this.actorPos(a).depth - own.depth) > BLAST_DEPTH) continue;
        if (this.shieldedFlat(s, x, y, own.depth)) continue;
      }
      const cx = s.box.left + s.box.w / 2, cy = s.box.top + s.box.h / 2;
      if (a.def.kind === 'friendly') {
        this.hitActor(p, a, a.def.zones[0]!, cx, cy, 1);
        continue;
      }
      if (a.def.kind !== 'object') any = true;
      a.health -= damage;
      a.hitAt = this.time;
      a.hitsTaken++;
      if (a.health > 0) continue;
      a.dying = this.time;
      this.died(a, p);
      if (a.def.effects?.die) this.outbox.push({ type: 'effect', particle: a.def.effects.die, x: cx, y: cy });
      if (a.def.sounds?.die) this.outbox.push({ type: 'sound', sfx: a.def.sounds.die });
      if (a.impact) continue;
      const pts = Math.round(a.def.points * scoreMult * this.multOf(p) * this.diff.score_mult);
      if (a.def.kind !== 'object') {
        p.kills++;
        if (!a.waiting) p.reactions.push(this.time - a.shootable);
        if (a.def.kind === 'target') this.tally.push('hit');
      }
      if (!pts) continue;
      p.score += pts;
      if (this.match) this.match.points += a.def.points;
      this.outbox.push({ type: 'points', x: cx, y: cy, points: pts, label: own.label, player: p.index });
    }
    // One combo step for the blast, not one per enemy (spec 6.5.1).
    if (any) p.combo++;
  }

  /** An actor has just died at a player's hand: one that explodes goes off a moment later, where it was, its blast theirs too. */
  private died(a: ActorInst, by: Player) {
    this.dropFrom(a);
    const ex = a.def.explode;
    if (!ex) return;
    const b = this.boxOf(a);
    if (!b) return;
    // From the middle of its first hit zone (the barrel itself, not the room its sheet leaves for the blast).
    const z = a.def.zones[0]!, c = z.box ? [z.box[0], z.box[1]] : [0.5, 0.5];
    // In a world level, that point in the world: up its body from its foot point.
    const f = this.frame();
    let at3: V3 | undefined, rm: number | undefined;
    if (f && this.cam3()) {
      const body = this.body3(a, f);
      at3 = [body.foot[0], body.foot[1] + body.y1 - c[1]! * (body.y1 - body.y0), body.foot[2]];
      rm = ex.radius_m ?? ex.radius * a.def.sprite.height * sceneMeters(f.fov);
    }
    this.blasts.push({ x: b.left + c[0]! * b.w, y: b.top + c[1]! * b.h, at: this.time + ex.delay, by, at3, spec: { r: ex.radius * b.h, rm, damage: ex.damage, scoreMult: ex.score_mult, effect: ex.effect, sfx: ex.sfx, depth: this.actorPos(a).depth, label: 'blast' } });
  }

  /**
   * A killed actor's drop, on the ground where it fell: its spawn's drop, else the first of its drops whose
   * chance comes up. A flyer's, in a world level, comes down to the floor under it rather than hanging in the air.
   */
  private dropFrom(a: ActorInst) {
    const d = a.drop ? { pickup: a.drop, lifetime: undefined, count: undefined, time: undefined } : a.def.drops?.find((x) => this.random() < x.chance);
    const def = d && this.pack.pickups?.pickups.find((p) => p.id === d.pickup);
    if (!d || !def) return;
    const p = this.actorPos(a);
    const f = a.def.movement?.type === 'fly' && this.cam3() ? (a.frame ?? this.frame()) : null;
    const y = f ? groundY(f, p.depth) : p.y;
    this.pickups.push({ uid: ++this.uid, id: def.id, x: p.x, y, depth: p.depth, until: this.time + (d.lifetime ?? def.lifetime), count: d.count, seconds: d.time, dropped: true, ...(a.frame ? { frame: a.frame } : {}) });
  }

  /**
   * A weapon from the loadout or a pickup; it replaces any weapon in hand. rounds and seconds, when
   * given, are this one's limits instead of the weapon's own (0: no limit of that kind).
   */
  private equip(p: Player, id: string, rounds?: number, seconds?: number) {
    const def = this.pack.weapons?.weapons.find((w) => w.id === id);
    if (!def) return;
    if (p.weapon) this.unequip(p);
    const r = rounds ?? def.duration_rounds, sec = seconds ?? def.duration_seconds;
    p.weapon = {
      def,
      until: sec ? this.time + sec : null,
      seconds: sec || null,
      rounds: r || null,
      roundsMax: r || null,
      free: def.free_rounds,
    };
    p.ammo += def.magazine_bonus;
  }

  private unequip(p: Player) {
    p.weapon = null;
    p.ammo = Math.min(p.ammo, this.magOf(p));
  }

  private choose(t: { id: string; goto: string; sets_flag?: string | undefined }, c: Extract<LevelEvent, { type: 'choice' }>) {
    if (t.sets_flag) this.flags.add(t.sets_flag);
    if (c.id) this.choices.set(c.id, t.id);
    this.choice = null;
    this.goto(t.goto);
  }

  private hitTrigger(p: Player, uid: number, x: number, y: number): StrikeResult {
    const i = this.triggers.findIndex((t) => t.uid === uid);
    const e = this.triggers[i]!.e;
    this.triggers.splice(i, 1);
    p.hits++;
    p.combo++;
    if (e.points) {
      const pts = Math.round(e.points * this.diff.score_mult);
      p.score += pts;
      this.outbox.push({ type: 'points', x, y, points: pts, player: p.index });
    }
    if (e.sets_flag) this.flags.add(e.sets_flag);
    if (e.sfx) this.outbox.push({ type: 'sound', sfx: e.sfx });
    if (e.effect) this.outbox.push({ type: 'effect', particle: e.effect, x, y });
    if (e.goto !== undefined) {
      if (e.now) this.goto(e.goto);
      else this.nextOverride = e.goto;
    }
    return 'trigger';
  }

  /** A pickup shot: it goes to the player who shot it (spec 6.7.1). */
  private collect(pl: Player, uid: number, x: number, y: number) {
    const i = this.pickups.findIndex((p) => p.uid === uid);
    const p = this.pickups[i]!;
    this.pickups.splice(i, 1);
    const def = this.pack.pickups!.pickups.find((d) => d.id === p.id)!;
    pl.hits++;
    pl.combo++;
    const v = def.value ?? 0;
    if (def.type === 'health') pl.health = Math.min(this.rules.player.health, pl.health + v);
    // Armor up to the higher of the rules' cap and the pickup's own (heavy armor); never less than the player has.
    if (def.type === 'armor') pl.armor = Math.max(pl.armor, Math.min(Math.max(this.rules.player.armor_max, def.armor_max ?? 0), pl.armor + v));
    if (def.type === 'weapon' && def.weapon) this.equip(pl, def.weapon, p.count, p.seconds);
    const gren = this.pack.weapons?.grenade;
    const given = p.count ?? Math.max(1, Math.round(v));
    if (def.type === 'grenade' && gren) pl.grenades = Math.min(gren.max_carried, pl.grenades + given);
    const pts = Math.round((def.points + (def.type === 'score' ? v : 0)) * this.diff.score_mult);
    pl.score += pts;
    this.outbox.push({ type: 'points', x, y, points: pts, player: pl.index, label: def.type === 'health' ? `+${v} health` : def.type === 'armor' ? `+${v} armor` : def.type === 'weapon' ? (pl.weapon?.def.name ?? 'weapon') : def.type === 'grenade' ? `+${given} grenade${given === 1 ? '' : 's'}` : def.type }, { type: 'tone', name: 'collect' });
    if (def.collect_sfx) this.outbox.push({ type: 'sound', sfx: def.collect_sfx });
    if (def.effect) this.outbox.push({ type: 'effect', particle: def.effect, x, y });
  }

  private hitActor(p: Player, a: ActorInst, zone: Actor['zones'][number], x: number, y: number, damage = 1): StrikeResult {
    const def = a.def;
    if (def.kind === 'friendly') {
      a.dying = this.time;
      this.count(a);
      p.friendliesShot++;
      p.score = Math.max(0, p.score - this.rules.score.friendly_penalty);
      this.outbox.push({ type: 'points', x, y, points: -this.rules.score.friendly_penalty, label: this.match ? 'no-shoot' : 'friendly', player: p.index });
      // On a match stage a no-shoot is a penalty on the score sheet, not a wound.
      if (!this.match) this.hurt(FRIENDLY_HIT_DAMAGE * this.diff.damage_mult, p);
      return 'friendly';
    }
    p.hits++;
    p.combo++;
    a.health -= zone.damage_mult * damage;
    a.hitsTaken++;
    a.hitAt = this.time;
    if (def.effects?.hit) this.outbox.push({ type: 'effect', particle: def.effects.hit, x, y });
    if (def.sounds?.hit) this.outbox.push({ type: 'sound', sfx: def.sounds.hit });
    // An object (an explosive barrel): its points when it goes, no kill.
    if (def.kind === 'object') {
      if (a.health > 0) return 'hit';
      a.dying = this.time;
      this.died(a, p);
      if (def.effects?.die) this.outbox.push({ type: 'effect', particle: def.effects.die, x, y });
      if (def.sounds?.die) this.outbox.push({ type: 'sound', sfx: def.sounds.die });
      if (def.points) {
        const pts = Math.round(def.points * zone.score_mult * this.multOf(p) * this.diff.score_mult);
        p.score += pts;
        this.outbox.push({ type: 'points', x, y, points: pts, player: p.index });
      }
      return 'kill';
    }
    // A target scores every hit by the zone it lands in (practical shooting: two hits on paper, A/C/D).
    if (def.kind === 'target') {
      const pts = Math.round(def.points * zone.score_mult * this.multOf(p) * this.diff.score_mult);
      p.score += pts;
      this.outbox.push({ type: 'points', x, y, points: pts, label: zone.name, player: p.index });
      if (this.match) {
        this.match.points += Math.round(def.points * zone.score_mult);
        this.match.down += zone.points_down ?? 0;
        this.match.zones[zone.name] = (this.match.zones[zone.name] ?? 0) + 1;
      }
      if (a.health > 0) return 'hit';
      a.dying = this.time;
      this.died(a, p);
      p.kills++;
      this.tally.push('hit');
      if (!a.waiting) p.reactions.push(this.time - a.shootable);
      if (def.effects?.die) this.outbox.push({ type: 'effect', particle: def.effects.die, x, y });
      if (def.sounds?.die) this.outbox.push({ type: 'sound', sfx: def.sounds.die });
      return 'kill';
    }
    if (a.health > 0) return 'hit';

    a.dying = this.time;
    this.died(a, p);
    if (def.effects?.die) this.outbox.push({ type: 'effect', particle: def.effects.die, x, y });
    if (def.sounds?.die) this.outbox.push({ type: 'sound', sfx: def.sounds.die });
    const mult = this.multOf(p) * this.diff.score_mult;
    if (a.impact) {
      const pts = Math.round((def.points || this.rules.score.projectile_points) * mult);
      p.score += pts;
      this.outbox.push({ type: 'points', x, y, points: pts, player: p.index });
      return 'projectile';
    }
    p.kills++;
    // Shot before its spawn time (placed, waiting): as fast as can be, and not a reaction to time.
    const killTime = a.waiting ? 0 : this.time - a.shootable;
    if (!a.waiting) p.reactions.push(killTime);
    let pts = def.points * zone.score_mult;
    let label = zone.score_mult > 1 ? zone.name : undefined;
    if (def.attack && !a.attacked) {
      const delay = def.attack.delay * a.delayMult;
      const bonus = def.points * this.rules.score.speed_bonus_factor * Math.max(0, 1 - killTime / delay);
      if (bonus >= 1) label = label ? `${label}, fast` : 'fast';
      pts += bonus;
    }
    const total = Math.round(pts * mult);
    p.score += total;
    this.outbox.push({ type: 'points', x, y, points: total, player: p.index, ...(label ? { label } : {}) });
    return 'kill';
  }

  /** After going down: back to the last checkpoint with the score saved there (spec 6.5.1). */
  restart() {
    if (this.phase !== 'down') return;
    const cp = this.failed ? this.levelCheckpoint : this.checkpoint;
    this.checkpoint = cp;
    this.restarts++;
    this.phase = 'playing';
    for (const p of this.players) {
      p.down = false;
      p.health = this.rules.player.health;
      p.armor = 0;
      p.ammo = this.magOf(p);
      p.reloadingUntil = 0;
      p.grenadeArmed = false;
      p.combo = 0;
      p.score = cp.score[p.index] ?? 0;
    }
    this.blasts = [];
    this.tally.length = cp.tally;
    this.failed = null;
    // What was placed in the world is all back, as at the start, and the lifts as they were.
    this.actors = [];
    this.lifts = this.makeLifts();
    this.placeAll();
    // Less what was dealt with before the checkpoint.
    if (cp.placed) this.placed = this.placed.filter((a) => a.src && cp.placed!.has(`${a.src.scene}:${a.src.event}`));
    this.startScene(cp.scene);
    this.nextEvent = cp.event;
    this.sceneClock = cp.clock;
    this.sceneStart = this.time - cp.clock;
    this.messages = [];
  }

  private complete() {
    const q = this.level.quota, got = this.tally.filter((m) => m === 'hit').length;
    if (q !== undefined && got < q) {
      // Short of the quota: down, back to the last checkpoint (the start of the level if there is none).
      this.phase = 'down';
      this.failed = `You hit ${got} of ${this.tallyTotal}; you needed ${q}.`;
      return;
    }
    this.phase = 'complete';
    if (this.level.survival) this.survivedAll = true;
    this.summaries = this.players.map((p) => this.summaryOf(p, got, q));
    this.summary = this.summaries[0]!;
  }

  /**
   * A player's summary. Shared bonuses (clear time, friendlies saved) go to each player in full (spec 10.2);
   * with two players each is ranked against half the level's par.
   */
  private summaryOf(p: Player, got: number, q: number | undefined): Summary {
    const sc = this.rules.score;
    const d = this.diff.score_mult;
    const accuracy = p.shots ? p.hits / p.shots : 0;
    const cut = Math.max(0, 1 - this.restarts * sc.restart_bonus_cut);
    const bonuses: { name: string; points: number }[] = [];
    const add = (name: string, v0: number) => {
      const v = Math.round(v0 * cut * d);
      if (v > 0) bonuses.push({ name, points: v });
    };
    add(`Accuracy ${(accuracy * 100).toFixed(0)}%`, sc.accuracy_bonus * accuracy ** sc.accuracy_power);
    const holds = this.level.scenes.some((s) => s.events.some((e) => e.type === 'hold' && e.until === 'clear'));
    // Not in survival: a run ends when you are down, never cleared.
    if (holds && this.level.par_time && !this.level.survival) add('Clear time', sc.clear_time_bonus * Math.max(0, 1 - this.time / this.level.par_time));
    if (!p.damageTaken) add('Flawless', sc.flawless_bonus);
    add(`Health ${Math.round(p.health)}`, sc.health_bonus_per_point * p.health);
    const shot = this.players.reduce((n, x) => n + x.friendliesShot, 0);
    add('Friendlies saved', sc.friendlies_saved * Math.max(0, this.friendliesSpawned - shot));
    const total = p.score + bonuses.reduce((a, b) => a + b.points, 0);
    const sv = this.level.survival ? this.waves() : null;
    const par = this.level.par_score ?? (sv ? 0 : estimatePar(this.pack, this.level, this.rules, this.players.length));
    const ratio = par ? total / ((par * d) / this.players.length) : 0;
    const r = this.rules.ranks;
    // Survival is ranked by the waves cleared.
    const rank = sv
      ? sv.cleared >= SURVIVAL_RANKS.S ? 'S' : sv.cleared >= SURVIVAL_RANKS.A ? 'A' : sv.cleared >= SURVIVAL_RANKS.B ? 'B' : sv.cleared >= SURVIVAL_RANKS.C ? 'C' : 'D'
      : ratio >= r.S ? 'S' : ratio >= r.A ? 'A' : ratio >= r.B ? 'B' : ratio >= r.C ? 'C' : 'D';
    return {
      level: this.level.id,
      kills: p.kills,
      shots: p.shots,
      hits: p.hits,
      accuracy,
      reaction: p.reactions.length ? p.reactions.reduce((a, b) => a + b, 0) / p.reactions.length : null,
      score: p.score,
      bonuses,
      total,
      par,
      parEstimated: this.level.par_score === undefined && !sv,
      survival: sv ? { waves: sv.cleared } : null,
      rank,
      restarts: this.restarts,
      damageTaken: p.damageTaken,
      health: p.health,
      match: this.matchSummary(),
      tally: q !== undefined ? { hits: got, total: this.tallyTotal, quota: q } : null,
      player: p.index,
    };
  }

  /** The score sheet: time to the last shot, zone hits, misses and no-shoots, hit factor or final time. */
  private matchSummary(): MatchSummary | null {
    const m = this.match, r = this.rules.match;
    if (!m || !r) return null;
    const shots = m.shots.filter((t) => t >= m.beepAt);
    const time = shots.length ? shots[shots.length - 1]! - m.beepAt : 0;
    // Each target needs as many hits as its health; what is left is misses (steel left standing too).
    const misses = m.targets.reduce((n, a) => n + Math.max(0, Math.ceil((a.healthMax ?? a.def.health) - a.hitsTaken)), 0);
    const noShoots = this.players[0]!.friendliesShot;
    const hf = r.style === 'hit_factor';
    const penalties = hf ? (misses * r.miss_penalty + noShoots * r.no_shoot_penalty) : 0;
    const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
    return {
      style: r.style,
      time: round(time, 2),
      points: m.points,
      zones: m.zones,
      misses,
      noShoots,
      penalties,
      hitFactor: hf ? (time > 0 ? round(Math.max(0, m.points - penalties) / time, 4) : null) : null,
      pointsDown: m.down,
      final: hf ? null : round(time + (m.down + misses * r.miss_penalty) * r.down_seconds + noShoots * r.no_shoot_penalty, 2),
      first: shots.length ? round(shots[0]! - m.beepAt, 2) : null,
      splits: shots.slice(1).map((t, i) => round(t - shots[i]!, 2)),
    };
  }

  /** What a player's HUD shows (player 1's by default), with what the players share. */
  hud(player = 0) {
    const p = this.players[player] ?? this.players[0]!;
    const max = this.magOf(p);
    const w = p.weapon;
    const reloading = this.reloadingOf(p);
    return {
      /** Whose HUD this is (0 for player 1), and how many play. */
      player: p.index,
      players: this.players.length,
      /** Two players: this one is down, waiting for the other to clear the wave. */
      down: p.down,
      health: p.health,
      healthMax: this.rules.player.health,
      armor: p.armor,
      ammo: p.ammo,
      magazine: max,
      reloading,
      reloadProgress: reloading ? 1 - (p.reloadingUntil - this.time) / this.rules.player.reload_time : 0,
      low: p.ammo <= Math.max(1, Math.floor(max / 4)),
      empty: this.time < p.emptyUntil,
      score: p.score,
      combo: p.combo,
      comboMult: this.multOf(p),
      holding: !!this.hold,
      choosing: !!this.choice,
      scene: this.scene.name ?? this.scene.id,
      /** Seconds left on the scene timer when it is shown; null otherwise. */
      timeLeft: this.scene.timer?.show && !this.trans && !this.standby ? Math.max(0, this.scene.timer.time * this.diff.timer_mult - (this.time - this.sceneStart)) : null,
      /** Grenades carried, and how many can be; max 0 when the pack has none (no grenade button). */
      grenades: p.grenades,
      grenadeMax: this.pack.weapons?.grenade?.max_carried ?? 0,
      grenadeArmed: p.grenadeArmed,
      /** The weapon in hand: its name and the share of it left (by time or rounds); null for the plain gun. */
      weapon: w ? { name: w.def.name, left: Math.min(w.until !== null ? Math.max(0, (w.until - this.time) / w.seconds!) : 1, w.rounds !== null ? w.rounds / w.roundsMax! : 1), rounds: w.rounds, free: w.free } : null,
      /** Match mode: waiting for the beep, and the stage clock since it. */
      standby: this.standby,
      stageTime: this.match?.beeped ? this.time - this.match.beepAt : null,
      /** A level with a quota: each target so far (hit or escaped), how many there are, and how many must be hit. */
      tally: this.level.quota !== undefined ? { marks: [...this.tally], total: this.tallyTotal, quota: this.level.quota } : null,
      /** Whether to show health: false when nothing in the level can hurt the player. */
      showHealth: this.harmful,
      /** The scene's own shots, when it has them (no reloading). */
      shotsOnly: this.scene.shots !== undefined,
      /**
       * Shots at the picture are ignored just now: between scenes (the camera traveling, a fade, a slide) or
       * waiting for the beep. The rounds and pickups are shown muted. The reload and grenade spots still work.
       */
      holdFire: this.phase === 'playing' && (this.trans !== null || this.standby),
      /** A boss in the scene: its name and the share of its health left, shown as a bar; it stays a moment at empty after it falls. */
      boss: this.bossBar(),
    };
  }

  private bossBar(): { name: string; left: number } | null {
    const b = this.actors.find((a) => a.def.kind === 'boss' && a.fled === null && (a.dying === null || this.time - a.dying < 1.2));
    if (!b) return null;
    return { name: b.def.name ?? b.def.id, left: b.dying !== null ? 0 : Math.max(0, Math.min(1, b.health / (b.healthMax ?? b.def.health))) };
  }
}

/** Seconds a lift's doors wait, once the camera is inside, before they open (a car it arrives in) or close. */
export const ELEVATOR_WAIT = 1.2;

/** Dead, dying or flown off: no longer in play. */
function gone(a: ActorInst): boolean {
  return a.dying !== null || a.fled !== null;
}

/** An actor behind a world prop: how far down it is drawn, and whether it is down, rising, up or sinking (since at). */
interface Duck {
  by: number;
  phase: 'down' | 'rising' | 'up' | 'sinking';
  at: number;
}

/** Out of play and not still on its way off the picture (flying away or falling), which a scene waits for. */
function settled(a: ActorInst): boolean {
  // A placed actor still waiting for its spawn time does not hold the scene up, as one not spawned yet would not.
  if (a.waiting && !gone(a)) return true;
  return gone(a) && !a.fled && !(a.dying !== null && a.def.die_fall);
}

/**
 * Par score when the level gives none (spec 6.11.7: the analyzer estimates it). A good run: every
 * enemy killed with a weak-point shot halfway through its attack delay at a x2 combo, every pickup
 * taken, 90% accuracy, no damage.
 */
export function estimatePar(pack: Pack, level: Level, rules: ResolvedRules, players = 1): number {
  const sc = rules.score;
  let pts = 0;
  for (const s of level.scenes) {
    for (const e of s.events) {
      // The events of a game with this many players: a two-player game's extras raise its par.
      if (!forPlayers(e, players)) continue;
      if (e.type === 'spawn') {
        const a = pack.actors.get(e.actor);
        if (!a || a.kind === 'friendly') continue;
        const weak = Math.max(...a.zones.map((z) => z.score_mult));
        if (a.kind === 'target') pts += a.points * weak * Math.ceil(a.health / Math.max(...a.zones.map((z) => z.damage_mult))) * 2;
        else pts += (a.points * weak + (a.attack ? a.points * sc.speed_bonus_factor * 0.5 : 0)) * 2;
      }
      if (e.type === 'pickup') pts += pack.pickups?.pickups.find((p) => p.id === e.pickup)?.points ?? 0;
    }
  }
  const bonus = sc.accuracy_bonus * 0.9 ** sc.accuracy_power + sc.flawless_bonus + sc.health_bonus_per_point * rules.player.health;
  return Math.round((pts + bonus) / 100) * 100;
}
