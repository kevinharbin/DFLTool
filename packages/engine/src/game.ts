/**
 * Plays one level of a pack for one player (spec 6.1 to 6.5). The app calls update(dt) each frame and
 * strike(x, y) for each laser strike or test click, draws sprites() and hud(), and plays what drain()
 * returns. Times: the game clock always runs; the scene clock drives scene events and the camera and
 * pauses during holds and choices, while enemies keep attacking.
 */
import { resolveRules, type Actor, type Level, type LevelEvent, type Pack, type ResolvedRules, type Scene } from '@dfl/schema';
import { expandPath, hasDwell, pathAt, type Expanded } from './path.ts';
import { along, ease, inBox, moveAnimation, moveDirection, project, spriteBox, zoneAt, type Box, type View } from './view.ts';

export type Difficulty = 'easy' | 'normal' | 'hard';

/** The on-screen reload spot, bottom right, at the size from spec 6.4 (17% of width, 18% of height). */
export const RELOAD_SPOT: Box = { left: 0.82, top: 0.81, w: 0.17, h: 0.18 };
/** Movement direction is taken over this many seconds of path. */
const MOVE_SAMPLE = 0.1;
/** How long before an attack lands the actor shows its attack animation. */
const ATTACK_SHOW = 0.4;
/** A crouched actor stands up this long before its attack lands. */
const POP_UP = 0.9;
/** Telegraph sound this long before the attack lands. */
const TELEGRAPH_LEAD = 0.8;
const HIT_SHOW = 0.15;
const FRIENDLY_HIT_DAMAGE = 10;

export type Outgoing =
  | { type: 'sound'; sfx: string; volume?: number }
  | { type: 'tone'; name: 'shot' | 'empty' | 'reload' | 'reloaded' | 'hurt' | 'collect' }
  | { type: 'effect'; particle: string; x: number; y: number }
  | { type: 'points'; x: number; y: number; points: number; label?: string }
  | { type: 'marker'; x: number; y: number; result: StrikeResult }
  | { type: 'damage'; amount: number };

export type StrikeResult = 'ignored' | 'reload' | 'empty' | 'miss' | 'cover' | 'hit' | 'kill' | 'projectile' | 'pickup' | 'choice' | 'trigger' | 'friendly';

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
  tag?: string;
  health: number;
  /** Game time it can be shot from. */
  shootable: number;
  nextAttack: number;
  attacked: boolean;
  dying: number | null;
  hitAt: number;
  telegraphed: boolean;
  /** Projectiles: damage on impact and approach speed (depth per second). */
  impact?: { damage: number; speed: number };
  damageMult: number;
  delayMult: number;
  /** The animation chosen for each state (a state may list several to pick from). */
  anims: Anims;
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
}

interface PickupInst {
  uid: number;
  id: string;
  x: number;
  y: number;
  depth: number;
  until: number;
}

type TriggerEvent = Extract<LevelEvent, { type: 'trigger' }>;
interface TriggerInst {
  uid: number;
  e: TriggerEvent;
  until: number;
}

/** The view on its way from one scene to the next (spec addition: scene enter). */
export interface Transition {
  kind: 'fade' | 'move' | 'dolly' | 'turn_left' | 'turn_right';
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
  score: number;
}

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
  kind: 'enemy' | 'friendly' | 'boss' | 'target' | 'projectile' | 'pickup' | 'choice' | 'barrier' | 'trigger';
  /** Crouched behind cover: its crouch_zones apply. */
  crouched?: boolean;
  /** Actor id, pickup id or choice target id. */
  id: string;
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
}

export interface GameOptions {
  difficulty?: Difficulty;
  /** Random numbers in [0, 1); Math.random by default. Tests pass their own. */
  random?: () => number;
  /** Gun profile's magazine, used when the pack sets none. */
  gunMagazine?: number;
  /** Scene to begin at (index), for play-testing from the editor; a restart before any checkpoint returns here. */
  startScene?: number;
}

export class Game {
  readonly level: Level;
  readonly rules: ResolvedRules;
  readonly difficulty: Difficulty;
  phase: 'playing' | 'down' | 'complete' = 'playing';
  time = 0;
  sceneIndex = 0;
  sceneClock = 0;
  health: number;
  armor = 0;
  ammo: number;
  reloadingUntil = 0;
  score = 0;
  combo = 0;
  shots = 0;
  hits = 0;
  kills = 0;
  restarts = 0;
  damageTaken = false;
  flags = new Set<string>();
  /** Choice id to the target shot, for string conditions. */
  choices = new Map<string, string>();
  messages: { text: string; position: string; until: number }[] = [];
  summary: Summary | null = null;
  emptyUntil = 0;

  private pack: Pack;
  private uid = 0;
  private actors: ActorInst[] = [];
  private pickups: PickupInst[] = [];
  private nextEvent = 0;
  private events: LevelEvent[] = [];
  private hold: { until: 'clear' | 'time'; endsAt: number | null } | null = null;
  private choice: { event: Extract<LevelEvent, { type: 'choice' }>; timeoutAt: number | null } | null = null;
  private triggers: TriggerInst[] = [];
  /** Where this scene goes when it ends, set by shooting a trigger. */
  private nextOverride: string | null = null;
  /** Game time the scene began, for its timer. */
  private sceneStart = 0;
  private trans: { kind: Transition['kind']; start: number; time: number; from: Scene; fromView: View } | null = null;
  private checkpoint: Checkpoint;
  private reactions: number[] = [];
  private friendliesShot = 0;
  private friendliesSpawned = 0;
  private outbox: Outgoing[] = [];
  private random: () => number;

  constructor(pack: Pack, levelId: string, opts: GameOptions = {}) {
    const level = pack.levels.get(levelId);
    if (!level) throw new Error(`No level ${levelId} in pack ${pack.manifest.id}`);
    this.pack = pack;
    this.level = level;
    this.difficulty = opts.difficulty ?? 'normal';
    this.random = opts.random ?? Math.random;
    this.rules = resolveRules(pack.rules, level, opts.gunMagazine);
    this.health = this.rules.player.health;
    this.ammo = this.rules.player.magazine;
    const first = Math.max(0, Math.min(level.scenes.length - 1, opts.startScene ?? 0));
    this.startScene(first);
    this.checkpoint = { scene: first, event: 0, clock: 0, score: 0 };
  }

  get scene(): Scene {
    return this.level.scenes[this.sceneIndex]!;
  }
  get reloading() {
    return this.time < this.reloadingUntil;
  }
  get comboMult(): number {
    let m = 1;
    for (const s of this.rules.combo_steps) if (this.combo >= s.at) m = s.mult;
    return m;
  }
  private get diff() {
    return this.rules.difficulty[this.difficulty];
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
    const from = this.scene, fromView = this.view();
    this.trans = null;
    this.sceneIndex = i;
    this.sceneStart = this.time;
    this.triggers = [];
    this.nextOverride = null;
    const en = this.scene.enter;
    if (enter && en && en.type !== 'cut') {
      // A move only glides over the same background; to a different one it crossfades.
      const same = from.background.length === this.scene.background.length && from.background.every((l, k) => l.image === this.scene.background[k]!.image);
      this.trans = { kind: en.type === 'move' && !same ? 'fade' : en.type, start: this.time, time: en.time, from, fromView };
    }
    this.sceneClock = 0;
    this.nextEvent = 0;
    // Stable sort by time, so authors may list events out of order.
    this.events = this.scene.events.map((e, k) => [e, k] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([e]) => e);
    this.actors = [];
    this.pickups = [];
    this.hold = null;
    this.choice = null;
  }

  private goto(target: string) {
    if (target === 'end') return this.complete();
    const i = target === 'next' ? this.sceneIndex + 1 : this.level.scenes.findIndex((s) => s.id === target);
    if (i < 0 || i >= this.level.scenes.length) return this.complete();
    this.startScene(i, true);
  }

  update(dt: number) {
    if (this.phase !== 'playing') return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    if (this.reloadingUntil && this.time >= this.reloadingUntil) {
      this.reloadingUntil = 0;
      this.ammo = this.rules.player.magazine;
      this.outbox.push({ type: 'tone', name: 'reloaded' });
    }
    this.messages = this.messages.filter((m) => m.until > this.time);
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
      const clear = !this.actors.some((a) => (a.def.kind === 'enemy' || a.def.kind === 'boss' || a.def.kind === 'target') && a.dying === null);
      if ((this.hold.until === 'clear' && clear) || (this.hold.endsAt !== null && this.time >= this.hold.endsAt)) this.hold = null;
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
    this.pickups = this.pickups.filter((p) => p.until > this.time);
    this.triggers = this.triggers.filter((t) => t.until > this.time);

    // A scene with no end_scene event ends at its duration, or when its events and camera are done and it is clear.
    const s = this.scene;
    const lastCam = s.camera[s.camera.length - 1]!.t;
    const done = this.nextEvent >= this.events.length && !this.hold && !this.choice;
    if (s.duration !== undefined ? this.sceneClock >= s.duration : done && this.sceneClock >= lastCam && !this.actors.some((a) => a.def.kind !== 'friendly' && a.dying === null)) {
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
        const def = this.pack.actors.get(e.actor)!;
        const ov = def.difficulty?.[this.difficulty];
        const anims = this.pickAnims(def);
        const spawnAnim = anims.spawn ? this.animLength(def.sprite.sheet, anims.spawn) : 0;
        const a: ActorInst = {
          uid: ++this.uid,
          id: def.id,
          def,
          x: e.at[0], // mirror_spawns applies in split-screen only, which comes later
          y: e.at[1],
          depth: e.depth,
          born: this.time,
          health: Math.max(1, Math.ceil(def.health * (ov?.health_mult ?? 1))),
          shootable: this.time + spawnAnim,
          nextAttack: Infinity,
          attacked: false,
          dying: null,
          hitAt: -1,
          telegraphed: false,
          damageMult: (ov?.damage_mult ?? 1) * this.diff.damage_mult,
          delayMult: (ov?.delay_mult ?? 1) * this.diff.timer_mult,
          anims,
        };
        if (e.path) {
          a.route = expandPath(e.path, e.loop, e.depth);
          a.holdFire = hasDwell(e.path);
        }
        if (e.tag) a.tag = e.tag;
        if (def.attack) a.nextAttack = a.shootable + def.attack.delay * a.delayMult;
        if (def.kind === 'friendly') this.friendliesSpawned++;
        this.actors.push(a);
        if (def.sounds?.spawn) this.outbox.push({ type: 'sound', sfx: def.sounds.spawn });
        break;
      }
      case 'move': {
        const a = this.actors.find((x) => x.tag === e.target && x.dying === null);
        if (a) {
          const p = this.actorPos(a);
          a.x = p.x;
          a.y = p.y;
          a.depth = p.depth;
          a.born = this.time;
          a.route = expandPath(e.path, e.loop, p.depth);
          a.holdFire = hasDwell(e.path);
        }
        break;
      }
      case 'pickup': {
        const def = this.pack.pickups?.pickups.find((p) => p.id === e.pickup);
        if (def) this.pickups.push({ uid: ++this.uid, id: def.id, x: e.at[0], y: e.at[1], depth: e.depth, until: this.time + (e.lifetime ?? def.lifetime) });
        break;
      }
      case 'checkpoint':
        this.checkpoint = { scene: this.sceneIndex, event: this.nextEvent, clock: e.t, score: this.score };
        break;
      case 'choice':
        this.choice = { event: e, timeoutAt: e.timeout !== undefined ? this.time + e.timeout * this.diff.timer_mult : null };
        break;
      case 'hold':
        this.hold = { until: e.until, endsAt: e.until === 'time' ? this.time + (e.time ?? 0) : e.max_hold !== undefined ? this.time + e.max_hold : null };
        break;
      case 'sound':
        this.outbox.push({ type: 'sound', sfx: e.sfx, ...(e.volume !== undefined ? { volume: e.volume } : {}) });
        break;
      case 'message':
        this.messages.push({ text: e.text, position: e.position, until: this.time + e.duration });
        break;
      case 'effect': {
        const p = project(this.view(), e.at[0], e.at[1], e.depth);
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

  private actorPos(a: ActorInst, at = this.time) {
    if (!a.route) return { x: a.x, y: a.y, depth: a.depth, dwelling: false, crouch: false };
    return pathAt(a.route, at - a.born, a.x, a.y, a.depth);
  }

  private updateActors(dt: number) {
    for (const a of this.actors) {
      if (a.dying !== null) continue;
      if (a.impact) {
        a.depth -= a.impact.speed * dt;
        if (a.depth <= 0) {
          a.dying = this.time;
          a.health = 0;
          this.hurt(a.impact.damage);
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
        if (atk.type !== 'projectile') this.hurt(atk.damage * a.damageMult);
        if (atk.type !== 'telegraph' && atk.projectile) this.fire(a, atk.projectile.actor, atk.projectile.speed, atk.damage * a.damageMult);
        a.nextAttack = atk.repeat !== undefined ? this.time + atk.repeat * a.delayMult : Infinity;
        a.telegraphed = false;
      }
    }
    // Remove actors whose death animation (or a short fade) has finished.
    this.actors = this.actors.filter((a) => {
      if (a.dying === null) return true;
      const die = a.anims.die;
      return this.time - a.dying < (die ? this.animLength(a.def.sprite.sheet, die) : 0.3);
    });
  }

  private fire(from: ActorInst, actorId: string, speed: number, damage: number) {
    const def = this.pack.actors.get(actorId);
    if (!def) return;
    const p = this.actorPos(from);
    const fromBox = this.boxOf(from, p);
    // Start at the shooter's middle: convert its screen centre back to a scene point at its depth.
    const view = this.view();
    const c = project(view, p.x, p.y, p.depth);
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
      telegraphed: false,
      impact: { damage, speed },
      damageMult: 1,
      delayMult: 1,
      anims: this.pickAnims(def),
    });
  }

  private hurt(amount: number) {
    if (this.phase !== 'playing' || amount <= 0) return;
    const fromArmor = Math.min(this.armor, amount);
    this.armor -= fromArmor;
    this.health = Math.max(0, this.health - (amount - fromArmor));
    this.damageTaken = true;
    this.combo = 0;
    this.outbox.push({ type: 'damage', amount }, { type: 'tone', name: 'hurt' });
    if (this.health <= 0) this.phase = 'down';
  }

  private boxOf(a: ActorInst, p = this.actorPos(a)): Box {
    const sheet = this.pack.sheets.get(a.def.sprite.sheet)!;
    return spriteBox(this.view(), sheet, p.x, p.y, p.depth, a.def.sprite.height, a.def.sprite.anchor, a.def.sprite.depth_scale);
  }

  /** Everything to draw, far to near. */
  sprites(): Sprite[] {
    const view = this.view();
    const out: Sprite[] = [];
    for (const a of this.actors) {
      const p = this.actorPos(a);
      const anims = a.anims;
      let animation = anims.idle, start = a.shootable, crouched = false;
      if (a.dying !== null) [animation, start] = [anims.die ?? anims.idle, a.dying];
      else if (this.time < a.shootable && anims.spawn) [animation, start] = [anims.spawn, a.born];
      else if (this.time - a.hitAt < HIT_SHOW && anims.hit) [animation, start] = [anims.hit, a.hitAt];
      else if (anims.attack && a.nextAttack - this.time < ATTACK_SHOW) [animation, start] = [anims.attack, a.nextAttack - ATTACK_SHOW];
      else if (p.crouch && anims.crouch) {
        // Down behind cover, up to shoot.
        if (a.nextAttack - this.time >= POP_UP) [animation, start, crouched] = [anims.crouch, a.born, true];
      } else if (a.route) {
        // Walking, running or flying along a path: the animation for the way it is going.
        const q = this.actorPos(a, this.time - MOVE_SAMPLE);
        const move = moveAnimation(anims as unknown as Record<string, string>, moveDirection(p.x - q.x, p.y - q.y, p.depth - q.depth, MOVE_SAMPLE));
        if (move) [animation, start] = [move, a.born];
      }
      const delay = a.def.attack ? a.def.attack.delay * a.delayMult : 0;
      const threat = a.dying === null && !a.impact && a.def.kind !== 'friendly' && Number.isFinite(a.nextAttack) && delay > 0 ? Math.max(0, 1 - (a.nextAttack - this.time) / (a.attacked && a.def.attack?.repeat ? a.def.attack.repeat * a.delayMult : delay)) : null;
      const fade = a.dying !== null && !anims.die ? 1 - (this.time - a.dying) / 0.3 : 1;
      out.push({
        uid: a.uid,
        sheet: a.def.sprite.sheet,
        animation,
        time: this.time - start,
        box: this.boxOf(a, p),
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
      const box = spriteBox(view, sheet, b.at[0], b.at[1], b.depth, b.height, [0.5, 1], 1);
      out.push({ uid: -2 - i, sheet: b.sprite.sheet, animation: b.sprite.animation, time: this.time, box, depth: b.depth, alpha: 1, flash: false, threat: null, kind: 'barrier', id: `barrier-${i}` });
    });
    for (const p of this.pickups) {
      const def = this.pack.pickups!.pickups.find((d) => d.id === p.id)!;
      if (!def.sprite) continue;
      const sheet = this.pack.sheets.get(def.sprite.sheet)!;
      const left = p.until - this.time;
      out.push({ uid: p.uid, sheet: def.sprite.sheet, animation: def.sprite.animation, time: this.time, box: spriteBox(view, sheet, p.x, p.y, p.depth, 0.08, [0.5, 0.5], 1), depth: p.depth, alpha: left < 2 ? 0.4 + 0.6 * (Math.floor(left * 6) % 2) : 1, flash: false, threat: null, kind: 'pickup', id: p.id });
    }
    for (const t of this.triggers) {
      const e = t.e;
      const sheet = this.pack.sheets.get(e.sprite.sheet);
      if (!sheet) continue;
      const left = t.until - this.time;
      out.push({ uid: t.uid, sheet: e.sprite.sheet, animation: e.sprite.animation, time: this.time, box: spriteBox(view, sheet, e.at[0], e.at[1], e.depth, e.height, [0.5, 0.5], 1), depth: e.depth, alpha: left < 2 ? 0.4 + 0.6 * (Math.floor(left * 6) % 2) : 1, flash: false, threat: null, kind: 'trigger', id: e.id });
    }
    if (this.choice) {
      for (const t of this.choice.event.targets) {
        const sheet = this.pack.sheets.get(t.sprite.sheet)!;
        out.push({ uid: -1, sheet: t.sprite.sheet, animation: t.sprite.animation, time: this.time, box: spriteBox(view, sheet, t.at[0], t.at[1], t.depth, 0.2, [0.5, 0.5], 1), depth: t.depth, alpha: 1, flash: false, threat: null, kind: 'choice', id: t.id });
      }
    }
    return out.sort((a, b) => b.depth - a.depth);
  }

  /**
   * A laser strike or test click at a screen point (0 to 1 across and down the picture). Returns what it did.
   */
  strike(x: number, y: number): StrikeResult {
    const r = this.resolveStrike(x, y);
    this.outbox.push({ type: 'marker', x, y, result: r });
    return r;
  }

  private resolveStrike(x: number, y: number): StrikeResult {
    if (this.phase !== 'playing') return 'ignored';
    if (inBox(RELOAD_SPOT, x, y)) {
      if (this.reloading || this.ammo >= this.rules.player.magazine) return 'ignored';
      this.reloadingUntil = this.time + this.rules.player.reload_time;
      this.outbox.push({ type: 'tone', name: 'reload' });
      return 'reload';
    }
    if (this.reloading || this.trans) return 'ignored';
    if (this.ammo <= 0) {
      this.emptyUntil = this.time + 0.6;
      this.outbox.push({ type: 'tone', name: 'empty' });
      return 'empty';
    }
    this.ammo--;
    this.shots++;
    this.outbox.push({ type: 'tone', name: 'shot' });

    // Nearest first: sprites() is far to near.
    const sprites = this.sprites().reverse();
    for (const s of sprites) {
      if (s.alpha <= 0) continue;
      if (s.kind === 'choice' && inBox(s.box, x, y)) {
        const c = this.choice!.event;
        this.hits++;
        this.choose(c.targets.find((t) => t.id === s.id)!, c);
        return 'choice';
      }
      if (s.kind === 'pickup' && inBox(s.box, x, y)) {
        this.collect(s.uid, x, y);
        return 'pickup';
      }
      if (s.kind === 'trigger' && inBox(s.box, x, y)) return this.hitTrigger(s.uid, x, y);
      if (s.kind === 'barrier') {
        const b = this.scene.barriers[-2 - s.uid];
        // Openings (a port in a wall) are shares of the barrier's box that shots pass through.
        const u = (x - s.box.left) / s.box.w, v = (y - s.box.top) / s.box.h;
        const open = b?.openings.some(([cx, cy, w, h]) => Math.abs(u - cx) <= w / 2 && Math.abs(v - cy) <= h / 2);
        if (b?.blocks && !open && inBox(s.box, x, y)) {
          this.combo = 0;
          return 'cover';
        }
        continue;
      }
      const a = this.actors.find((q) => q.uid === s.uid);
      if (!a || a.dying !== null || this.time < a.shootable) continue;
      const zones = s.crouched ? (a.def.crouch_zones ?? a.def.zones) : a.def.zones;
      const zi = zoneAt(zones, s.box, x, y);
      if (zi < 0) continue;
      return this.hitActor(a, zones[zi]!, x, y);
    }
    this.combo = 0;
    return 'miss';
  }

  private choose(t: { id: string; goto: string; sets_flag?: string | undefined }, c: Extract<LevelEvent, { type: 'choice' }>) {
    if (t.sets_flag) this.flags.add(t.sets_flag);
    if (c.id) this.choices.set(c.id, t.id);
    this.choice = null;
    this.goto(t.goto);
  }

  private hitTrigger(uid: number, x: number, y: number): StrikeResult {
    const i = this.triggers.findIndex((t) => t.uid === uid);
    const e = this.triggers[i]!.e;
    this.triggers.splice(i, 1);
    this.hits++;
    this.combo++;
    if (e.points) {
      const pts = Math.round(e.points * this.diff.score_mult);
      this.score += pts;
      this.outbox.push({ type: 'points', x, y, points: pts });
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

  private collect(uid: number, x: number, y: number) {
    const i = this.pickups.findIndex((p) => p.uid === uid);
    const p = this.pickups[i]!;
    this.pickups.splice(i, 1);
    const def = this.pack.pickups!.pickups.find((d) => d.id === p.id)!;
    this.hits++;
    this.combo++;
    const v = def.value ?? 0;
    if (def.type === 'health') this.health = Math.min(this.rules.player.health, this.health + v);
    if (def.type === 'armor') this.armor = Math.min(this.rules.player.armor_max, this.armor + v);
    const pts = Math.round((def.points + (def.type === 'score' ? v : 0)) * this.diff.score_mult);
    this.score += pts;
    this.outbox.push({ type: 'points', x, y, points: pts, label: def.type === 'health' ? `+${v} health` : def.type }, { type: 'tone', name: 'collect' });
    if (def.collect_sfx) this.outbox.push({ type: 'sound', sfx: def.collect_sfx });
    if (def.effect) this.outbox.push({ type: 'effect', particle: def.effect, x, y });
  }

  private hitActor(a: ActorInst, zone: Actor['zones'][number], x: number, y: number): StrikeResult {
    const def = a.def;
    if (def.kind === 'friendly') {
      a.dying = this.time;
      this.friendliesShot++;
      this.score = Math.max(0, this.score - this.rules.score.friendly_penalty);
      this.outbox.push({ type: 'points', x, y, points: -this.rules.score.friendly_penalty, label: 'friendly' });
      this.hurt(FRIENDLY_HIT_DAMAGE * this.diff.damage_mult);
      return 'friendly';
    }
    this.hits++;
    this.combo++;
    a.health -= zone.damage_mult;
    a.hitAt = this.time;
    if (def.effects?.hit) this.outbox.push({ type: 'effect', particle: def.effects.hit, x, y });
    if (def.sounds?.hit) this.outbox.push({ type: 'sound', sfx: def.sounds.hit });
    // A target scores every hit by the zone it lands in (practical shooting: two hits on paper, A/C/D).
    if (def.kind === 'target') {
      const pts = Math.round(def.points * zone.score_mult * this.comboMult * this.diff.score_mult);
      this.score += pts;
      this.outbox.push({ type: 'points', x, y, points: pts, label: zone.name });
      if (a.health > 0) return 'hit';
      a.dying = this.time;
      this.kills++;
      this.reactions.push(this.time - a.shootable);
      if (def.effects?.die) this.outbox.push({ type: 'effect', particle: def.effects.die, x, y });
      if (def.sounds?.die) this.outbox.push({ type: 'sound', sfx: def.sounds.die });
      return 'kill';
    }
    if (a.health > 0) return 'hit';

    a.dying = this.time;
    if (def.effects?.die) this.outbox.push({ type: 'effect', particle: def.effects.die, x, y });
    if (def.sounds?.die) this.outbox.push({ type: 'sound', sfx: def.sounds.die });
    const mult = this.comboMult * this.diff.score_mult;
    if (a.impact) {
      const pts = Math.round((def.points || this.rules.score.projectile_points) * mult);
      this.score += pts;
      this.outbox.push({ type: 'points', x, y, points: pts });
      return 'projectile';
    }
    this.kills++;
    const killTime = this.time - a.shootable;
    this.reactions.push(killTime);
    let pts = def.points * zone.score_mult;
    let label = zone.score_mult > 1 ? zone.name : undefined;
    if (def.attack && !a.attacked) {
      const delay = def.attack.delay * a.delayMult;
      const bonus = def.points * this.rules.score.speed_bonus_factor * Math.max(0, 1 - killTime / delay);
      if (bonus >= 1) label = label ? `${label}, fast` : 'fast';
      pts += bonus;
    }
    const total = Math.round(pts * mult);
    this.score += total;
    this.outbox.push({ type: 'points', x, y, points: total, ...(label ? { label } : {}) });
    return 'kill';
  }

  /** After going down: back to the last checkpoint with the score saved there (spec 6.5.1). */
  restart() {
    if (this.phase !== 'down') return;
    const cp = this.checkpoint;
    this.restarts++;
    this.phase = 'playing';
    this.health = this.rules.player.health;
    this.armor = 0;
    this.ammo = this.rules.player.magazine;
    this.reloadingUntil = 0;
    this.combo = 0;
    this.score = cp.score;
    this.startScene(cp.scene);
    this.nextEvent = cp.event;
    this.sceneClock = cp.clock;
    this.sceneStart = this.time - cp.clock;
    this.messages = [];
  }

  private complete() {
    this.phase = 'complete';
    const sc = this.rules.score;
    const d = this.diff.score_mult;
    const accuracy = this.shots ? this.hits / this.shots : 0;
    const cut = Math.max(0, 1 - this.restarts * sc.restart_bonus_cut);
    const bonuses: { name: string; points: number }[] = [];
    const add = (name: string, p: number) => {
      const v = Math.round(p * cut * d);
      if (v > 0) bonuses.push({ name, points: v });
    };
    add(`Accuracy ${(accuracy * 100).toFixed(0)}%`, sc.accuracy_bonus * accuracy ** sc.accuracy_power);
    const holds = this.level.scenes.some((s) => s.events.some((e) => e.type === 'hold' && e.until === 'clear'));
    if (holds && this.level.par_time) add('Clear time', sc.clear_time_bonus * Math.max(0, 1 - this.time / this.level.par_time));
    if (!this.damageTaken) add('Flawless', sc.flawless_bonus);
    add(`Health ${Math.round(this.health)}`, sc.health_bonus_per_point * this.health);
    add('Friendlies saved', sc.friendlies_saved * Math.max(0, this.friendliesSpawned - this.friendliesShot));
    const total = this.score + bonuses.reduce((a, b) => a + b.points, 0);
    const par = this.level.par_score ?? estimatePar(this.pack, this.level, this.rules);
    const ratio = par ? total / (par * d) : 0;
    const r = this.rules.ranks;
    const rank = ratio >= r.S ? 'S' : ratio >= r.A ? 'A' : ratio >= r.B ? 'B' : ratio >= r.C ? 'C' : 'D';
    this.summary = {
      level: this.level.id,
      kills: this.kills,
      shots: this.shots,
      hits: this.hits,
      accuracy,
      reaction: this.reactions.length ? this.reactions.reduce((a, b) => a + b, 0) / this.reactions.length : null,
      score: this.score,
      bonuses,
      total,
      par,
      parEstimated: this.level.par_score === undefined,
      rank,
      restarts: this.restarts,
      damageTaken: this.damageTaken,
      health: this.health,
    };
  }

  hud() {
    const max = this.rules.player.magazine;
    return {
      health: this.health,
      healthMax: this.rules.player.health,
      armor: this.armor,
      ammo: this.ammo,
      magazine: max,
      reloading: this.reloading,
      reloadProgress: this.reloading ? 1 - (this.reloadingUntil - this.time) / this.rules.player.reload_time : 0,
      low: this.ammo <= Math.max(1, Math.floor(max / 4)),
      empty: this.time < this.emptyUntil,
      score: this.score,
      combo: this.combo,
      comboMult: this.comboMult,
      holding: !!this.hold,
      choosing: !!this.choice,
      scene: this.scene.name ?? this.scene.id,
      /** Seconds left on the scene timer when it is shown; null otherwise. */
      timeLeft: this.scene.timer?.show && !this.trans ? Math.max(0, this.scene.timer.time * this.diff.timer_mult - (this.time - this.sceneStart)) : null,
    };
  }
}

/**
 * Par score when the level gives none (spec 6.11.7: the analyzer estimates it). A good run: every
 * enemy killed with a weak-point shot halfway through its attack delay at a x2 combo, every pickup
 * taken, 90% accuracy, no damage.
 */
export function estimatePar(pack: Pack, level: Level, rules: ResolvedRules): number {
  const sc = rules.score;
  let pts = 0;
  for (const s of level.scenes) {
    for (const e of s.events) {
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
