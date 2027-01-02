/**
 * The pack file formats from spec 6.11, as zod schemas. Each file type is built twice: a strict build
 * that reports unknown fields (the validator turns those into warnings, and the JSON Schema files use
 * it so editors flag typos) and a lenient build that drops unknown fields, so a pack written for a
 * newer engine still loads where it can.
 */
import { z } from 'zod';

export const SCHEMA_VERSION = 1;
export const MODES = ['one', 'color', 'split'] as const;
/** Low-poly set kits a 3D world level can be built from. */
export const WORLD_KITS = ['canyon', 'hangar', 'street', 'base'] as const;
/** What a floor area of the base kit is: plated tech floor, carpet, a sunken pit of glowing sludge, or a grated catwalk with rails. */
export const FLOOR_TYPES = ['tech', 'carpet', 'sludge', 'catwalk'] as const;
/** How the base kit's lights in an area change by themselves. */
export const LIGHT_EFFECTS = ['flicker', 'glow'] as const;
/** Surfaces of the base kit a pack image can cover: drawn at 32 pixels a meter, repeating. */
export const WORLD_TEXTURES = ['wall', 'floor', 'carpet', 'sludge', 'catwalk', 'ceiling'] as const;
/** What a status bar panel can show. */
export const BAR_PANELS = ['ammo', 'grenade', 'health', 'armor', 'arms', 'face', 'score', 'timer'] as const;
/** Props a world can have placed in it. */
export const WORLD_PROPS = ['wreck', 'rock', 'crate', 'container', 'car', 'barrel', 'lamp', 'tree', 'pillar', 'console', 'mainframe', 'elevator', 'pod', 'crystal', 'hive'] as const;
/** Typefaces a message banner can use (each a system font stack). */
export const MESSAGE_FONTS = ['sans', 'serif', 'mono', 'condensed', 'rounded'] as const;
export const EASINGS = ['linear', 'ease-in', 'ease-out', 'ease-in-out'] as const;
export const MEDIA_EXTENSIONS = ['png', 'webp', 'jpg', 'ogg', 'mp3', 'wav', 'mid', 'glb'] as const;
export const MODEL_EXTENSIONS = ['glb'] as const;
export const IMAGE_EXTENSIONS = ['png', 'webp', 'jpg'] as const;
export const AUDIO_EXTENSIONS = ['ogg', 'mp3', 'wav'] as const;
/** Music is a Standard MIDI File, played by the game's own synth. */
export const MUSIC_EXTENSIONS = ['mid'] as const;

const ID_RE = /^[a-z0-9_-]{1,48}$/;
/**
 * Text made into a valid id: letters lowercased, and every other character an id cannot have (a space, a
 * dot, an accent) an underscore; at most 48 long.
 */
export function toId(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 48);
}
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const FILE_RE = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[^\\:*?"<>|]+\.(png|webp|jpg|ogg|mp3|wav|mid|glb|json)$/;

function build(strict: boolean) {
  const obj = <T extends z.ZodRawShape>(shape: T) => (strict ? z.strictObject(shape) : z.object(shape));

  // 6.11.1 Common types
  const id = z.string().regex(ID_RE, { message: 'must be 1 to 48 lowercase letters, digits, hyphens or underscores' });
  const ref = id;
  const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, { message: 'must be a color such as #ffd060' });
  const coord = z.number().min(-0.5).max(1.5);
  const vec2 = z.tuple([coord, coord]);
  const unit = z.number().min(0).max(1);
  const depth = unit;
  const time = z.number().min(0);
  const positive = z.number().positive();
  const count = z.number().int().min(0);
  const range = z.tuple([z.number(), z.number()]);
  const easing = z.enum(EASINGS);
  const file = z.string().regex(FILE_RE, {
    message: 'must be a path inside the pack (no leading slash or ..) ending in png, webp, jpg, ogg, mp3, wav, mid, glb or json',
  });
  const text = z.string().max(120);
  const mode = z.enum(MODES);
  const head = { $schema: z.string().optional(), schema: z.literal(SCHEMA_VERSION), id };

  // 6.11.2 manifest.json
  const assetEntry = obj({
    file,
    license: z.string().min(1).describe('An SPDX identifier such as CC0-1.0, or custom'),
    author: z.string().min(1),
    source: z.string().optional(),
    attribution: z.string().optional(),
    origin: z.enum(['human', 'ai', 'unknown']).default('unknown'),
  });
  const manifest = obj({
    ...head,
    name: z.string().min(1).max(60),
    version: z.string().regex(SEMVER_RE, { message: 'must be a version such as 1.0.0' }),
    author: z.string().min(1),
    description: z.string().max(500).optional(),
    tags: z.array(z.string()).optional(),
    engine_min: z.string().regex(SEMVER_RE, { message: 'must be a version such as 0.1.0' }),
    modes: z.array(mode).min(1),
    strings: z.array(ref).min(1),
    preview: file.optional(),
    changes: z.string().max(500).optional(),
    actors_3d: z
      .boolean()
      .default(true)
      .describe("Whether its world levels draw actors that have 3D models as those models when the player hasn't chosen: false draws the sprites until the player turns 3D actors on for this pack"),
    hud: z
      .enum(['overlay', 'status_bar'])
      .default('overlay')
      .describe('overlay: health, rounds and buttons drawn over the picture; status_bar: a paneled bar under the picture holds them, and its ammo and grenade panels are the reload and grenade buttons'),
    status_bar: obj({
      panels: z
        .array(
          obj({
            type: z.enum(BAR_PANELS).describe('What the panel shows: ammo (the reload button), grenade (the grenade button), health, armor, arms (the weapon), face, score or timer'),
            width: z.number().min(0.2).max(10).default(1).describe('Its width against the others: the panels are scaled to fill the bar'),
            label: z.string().max(12).optional().describe('The word under it; the default for its type when not given, nothing when empty'),
          }),
        )
        .min(1)
        .max(8)
        .optional()
        .describe('The panels, left to right; when not given: grenade, health, arms, face, armor, ammo'),
      colors: obj({
        digits: hexColor.optional().describe('The top of the big digits'),
        digits_low: hexColor.optional().describe('The bottom of the big digits'),
        label: hexColor.optional().describe('The words under the panels'),
        plate: hexColor.optional().describe('The bar around the panels'),
        well: hexColor.optional().describe('Inside the panels'),
        accent: hexColor.optional().describe('A weapon pickup: its name and what is left of it'),
      }).optional(),
      face: obj({
        sheet: ref.describe('A sprite sheet with animations healthy, and any of hurt, low, pain, grin and dead'),
      })
        .optional()
        .describe('The face panel draws this sheet: healthy, hurt or low by health, pain when hit, grin after a pickup, dead when down. Without it, a drawn helmet'),
    })
      .optional()
      .describe('How the status bar looks, when hud is status_bar'),
    assets: z.array(assetEntry),
  });

  // 6.11.3 Asset files
  const frameRect = obj({ x: count, y: count, w: z.number().int().positive(), h: z.number().int().positive() });
  const sheet = obj({
    ...head,
    image: file,
    grid: obj({
      cols: z.number().int().positive(),
      rows: z.number().int().positive(),
      frame_w: z.number().int().positive(),
      frame_h: z.number().int().positive(),
    }).optional(),
    frames: z.array(frameRect).min(1).optional(),
    animations: z.record(z.string().min(1), obj({
      frames: z.array(count).min(1),
      fps: positive.default(12),
      loop: z.boolean().default(false),
    })),
  }).superRefine((s, ctx) => {
    if (!s.grid === !s.frames) ctx.addIssue({ code: 'custom', path: ['grid'], message: 'give either grid or frames, not both or neither' });
  });
  const audio = obj({
    ...head,
    sfx: z.record(id, obj({ file, volume: unit.default(1), variations: z.array(file).optional() })),
    music: z
      .record(
        id,
        obj({
          file: file.describe('A Standard MIDI File (.mid), played by the game with its own General MIDI synth'),
          volume: unit.default(1),
          start: time.default(0).describe('Where play starts, and starts again when the song loops (s): skips an intro'),
          title: z.string().max(200).optional(),
          author: z.string().max(200).optional(),
        }),
      )
      .optional()
      .describe('Songs a level can play (level music): each loops until the level ends'),
  });
  const particles = obj({
    ...head,
    presets: z.record(id, obj({
      image: file.optional(),
      sheet: ref.optional(),
      count: z.number().int().positive(),
      lifetime: positive,
      speed: range,
      angle: range,
      gravity: z.number().default(0),
      scale: range.default([1, 1]),
      fade: z.boolean().default(true),
      additive: z.boolean().default(false),
    }).superRefine((p, ctx) => {
      if (!p.image === !p.sheet) ctx.addIssue({ code: 'custom', path: ['image'], message: 'give either image or sheet, not both or neither' });
    })),
  });

  // 6.11.4 actors/*.json
  const zone = obj({
    name: z.string().min(1),
    shape: z.enum(['ellipse', 'rect', 'polygon']),
    box: z.tuple([z.number(), z.number(), positive, positive]).optional(),
    points: z.array(z.tuple([z.number(), z.number()])).min(3).optional(),
    damage_mult: z.number().min(0).default(1),
    score_mult: z.number().min(0).default(1),
    weak: z.boolean().default(false),
    points_down: count.optional().describe('Points down for a hit here, for time-plus match scoring (IDPA style: -0, -1, -3)'),
  }).superRefine((zn, ctx) => {
    if (zn.shape === 'polygon' && !zn.points) ctx.addIssue({ code: 'custom', path: ['points'], message: 'a polygon zone needs points' });
    if (zn.shape !== 'polygon' && !zn.box) ctx.addIssue({ code: 'custom', path: ['box'], message: `a ${zn.shape} zone needs box [center x, center y, width, height]` });
  });
  const attack = obj({
    type: z.enum(['telegraph', 'projectile', 'both']),
    delay: time,
    damage: z.number().min(0),
    telegraph_sfx: ref.optional(),
    repeat: positive.optional(),
    projectile: obj({ actor: ref, speed: positive }).optional(),
    accuracy: unit.default(1).describe('Chance that an attack (or the projectile it fires) hits the player'),
    moving_accuracy: unit.default(0.5).describe('Accuracy is multiplied by this when the actor shoots while moving along a path'),
    crouch_accuracy: z.number().min(0).default(1.2).describe('Accuracy is multiplied by this when the actor shoots from a crouched stop (steadier than standing); the chance is capped at 1'),
  }).superRefine((a, ctx) => {
    if (a.type !== 'telegraph' && !a.projectile) ctx.addIssue({ code: 'custom', path: ['projectile'], message: `an attack of type ${a.type} needs a projectile block` });
  });
  const animName = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).describe('An animation name, or a list to pick from at random');
  const mults = obj({ health_mult: positive.optional(), delay_mult: positive.optional(), damage_mult: positive.optional(), accuracy_mult: positive.optional(), speed_mult: positive.optional().describe('Multiplies how fast it moves along its path') });
  const actor = obj({
    ...head,
    kind: z
      .enum(['enemy', 'friendly', 'boss', 'target', 'projectile', 'object'])
      .describe("target: shot for score and never shoots back (paper and steel); every hit scores points times the zone's score_mult. object: a thing in the scene that can be shot (an explosive barrel); it never attacks or escapes, and a scene does not wait for it"),
    name: z.string().optional(),
    sprite: obj({
      sheet: ref,
      anchor: z.tuple([z.number(), z.number()]).default([0.5, 1]),
      height: positive,
      depth_scale: z.number().min(0).default(1),
    }),
    model: file
      .optional()
      .describe("A 3D model of the actor (glTF binary, .glb), with a clip for each animation the actor uses, of the same name. In world levels, with the 3D actors option on, the actor is drawn as this model in the set. The sprite still decides its size, where it can be hit and its frames"),
    tags: z
      .array(z.string().regex(/^[a-z][a-z0-9 -]{0,19}$/, { message: 'must be a short lower-case word or two' }))
      .max(8)
      .optional()
      .describe("Extra words to find it by in the editor and the 3D models page (switch, crate, ...), besides those worked out from it (enemy, boss, flying, exploder, ...)"),
    // Each state names an animation in the sheet, or a list of them: one is picked at random per actor.
    animations: obj({
      idle: animName,
      spawn: animName.optional(),
      attack: animName.optional(),
      hit: animName.optional(),
      die: animName.optional(),
      // Shown while the actor moves along a path: the one for its direction, else move, else idle.
      move: animName.optional().describe('While moving, when there is no animation for the direction'),
      move_left: animName.optional().describe('While moving toward the left of the screen'),
      move_right: animName.optional().describe('While moving toward the right of the screen'),
      move_toward: animName.optional().describe('While coming toward the camera'),
      move_away: animName.optional().describe('While going away from the camera'),
      crouch: animName.optional().describe('While stopped at a path point with crouch set, or down behind a prop in a world level'),
      rise: animName.optional().describe('Standing up from a crouch to shoot (from cover)'),
      sink: animName.optional().describe('Crouching back down behind cover after shooting'),
      flee: animName.optional().describe('While escaping after its escape time (or when the scene\'s shots run out); a move animation when not given'),
    }),
    health: z.number().int().min(1),
    points: count.default(0),
    shared: z.boolean().default(false),
    zones: z.array(zone).min(1),
    crouch_zones: z.array(zone).min(1).optional().describe('Hit zones while crouched; zones when not given'),
    pose_zones: z
      .partialRecord(z.enum(['idle', 'spawn', 'attack', 'hit', 'move', 'move_left', 'move_right', 'move_toward', 'move_away', 'rise', 'sink', 'flee']), z.array(zone).min(1))
      .optional()
      .describe('Hit zones while one of its animations plays (by role, such as move_left), for poses where the body sits elsewhere in the frame; zones otherwise. crouch_zones still apply while crouched'),
    attack: attack.optional(),
    movement: obj({ type: z.enum(['none', 'walk', 'run', 'fly', 'custom']).default('none'), speed: z.number().min(0).optional() }).optional(),
    sounds: obj({ spawn: ref.optional(), hit: ref.optional(), die: ref.optional(), escape: ref.optional() }).optional(),
    die_fall: obj({
      pause: z.number().min(0).default(0.35).describe('Seconds it hangs where it was hit'),
      speed: positive.default(1.6).describe('How fast it drops, in picture heights per second'),
      burst: positive.optional().describe('Seconds after it starts to drop that it bursts in its die effect (and die sound) and is gone; without it, it drops off the picture'),
    })
      .optional()
      .describe('When killed it stops, hangs a moment, then drops (birds, clays: off the picture; drones: a short way, then bursts)'),
    effects: obj({ hit: ref.optional(), die: ref.optional() }).optional(),
    drops: z
      .array(
        obj({
          pickup: ref,
          chance: unit.default(1).describe('Chance it drops this, 0 to 1'),
          lifetime: positive.optional().describe("Seconds it stays; the pickup's own lifetime when not given"),
          count: z.number().int().min(0).optional().describe('Grenades given (grenade pickups), or rounds the weapon lasts (weapon pickups)'),
          time: z.number().min(0).optional().describe('Seconds the weapon lasts (weapon pickups)'),
        }),
      )
      .max(8)
      .optional()
      .describe('Pickups it may leave on the ground where it dies (killed, not escaped). Each has its chance in turn and the first that comes up drops: at most one drop. A spawn\'s drop overrides these'),
    explode: obj({
      radius: positive.describe("Flat-picture levels: how far the blast reaches across the picture from the middle of the actor, in the actor's own heights on screen (and only actors at about its depth)"),
      radius_m: positive.optional().describe('3D world levels: how far the blast reaches from the middle of the actor, in meters, all round (nearer and farther as well as to the sides). When not given, radius in its own heights'),
      damage: positive.describe('Damage to every actor it reaches, cover or not; another actor that explodes goes off too'),
      delay: z.number().min(0).max(5).default(0.15).describe('Seconds from its death to the blast'),
      score_mult: z.number().min(0).default(1).describe("Points for what the blast kills, times their own points"),
      effect: ref.optional().describe('Particle effect of the blast'),
      sfx: ref.optional().describe('Sound of the blast'),
    })
      .optional()
      .describe('It explodes when it dies (shot, or caught in another blast), hurting the actors near it'),
    difficulty: obj({ easy: mults.optional(), normal: mults.optional(), hard: mults.optional() }).optional(),
  }).superRefine((a, ctx) => {
    if ((a.kind === 'enemy' || a.kind === 'boss') && !a.attack) ctx.addIssue({ code: 'custom', path: ['attack'], message: `an actor of kind ${a.kind} needs an attack` });
  });

  // 6.11.5 weapons.json, pickups.json
  const weapon = obj({
    id,
    name: z.string().min(1),
    icon: file.optional(),
    hit_radius: positive.default(0.02),
    damage_mult: z.number().min(0).default(1),
    pellets: z.number().int().min(1).default(1),
    pellet_spread: z.number().min(0).default(0),
    magazine_bonus: count.default(0),
    free_rounds: count.default(0),
    duration_seconds: positive.optional(),
    duration_rounds: z.number().int().positive().optional(),
    fire_sfx: ref.optional(),
    hit_effect: ref.optional(),
    blast: obj({
      radius: positive.describe('Flat-picture levels: how far the burst reaches across the picture from where the round lands, as a share of the picture height'),
      radius_m: positive.optional().describe('3D world levels: how far the burst reaches, in meters all round, from where the round lands (the first thing in its way, else the ground). When not given, radius at depth 0.5'),
      damage: positive.describe('Damage to every actor it reaches, cover or not, besides what the round itself does'),
      score_mult: z.number().min(0).default(1).describe('Points for what the burst kills, times their own points'),
      effect: ref.optional().describe('Particle effect of the burst'),
      sfx: ref.optional().describe('Sound of the burst'),
    })
      .optional()
      .describe('Each round bursts where it lands, a moment after the shot: a launcher. A round that lands on a pickup, a switch or a choice does not burst'),
  }).superRefine((w, ctx) => {
    if (w.duration_seconds === undefined && w.duration_rounds === undefined) ctx.addIssue({ code: 'custom', path: ['duration_seconds'], message: 'give duration_seconds, duration_rounds or both' });
  });
  const weapons = obj({
    ...head,
    weapons: z.array(weapon).default([]),
    grenade: obj({
      max_carried: count.default(3),
      radius: positive.describe('Flat-picture levels: how far the blast reaches across the picture from where it lands, as a share of the picture height'),
      radius_m: positive.optional().describe('3D world levels: how far the blast reaches, in meters all round, from where it lands (the first thing in its way, else the ground). When not given, radius at depth 0.5'),
      damage: z.number().min(0),
      score_mult: z.number().min(0).default(0.75),
      arm_sfx: ref.optional(),
      explode_sfx: ref.optional(),
      effect: ref.optional(),
    }).optional(),
  });
  const pickup = obj({
    id,
    type: z.enum(['health', 'armor', 'weapon', 'grenade', 'score']),
    value: z.number().min(0).optional(),
    weapon: ref.optional(),
    sprite: obj({ sheet: ref, animation: z.string().min(1) }).optional(),
    model: file.optional().describe("A 3D model of the pickup (glTF binary, .glb) with a clip named as its sprite's animation, drawn in world levels with the 3D actors option on. The sprite still decides its size and where it can be shot"),
    height: positive.default(0.08).describe('Size on screen, as a share of the picture height at depth 0.5'),
    lifetime: positive.default(8),
    points: count.default(100),
    armor_max: positive.optional().describe("Armor only: how much armor the player can hold once they take it, when more than the rules' armor_max (heavy armor). It lasts until that armor is used up"),
    collect_sfx: ref.optional(),
    effect: ref.optional(),
  }).superRefine((p, ctx) => {
    if (p.armor_max !== undefined && p.type !== 'armor') ctx.addIssue({ code: 'custom', path: ['armor_max'], message: 'armor_max is for armor pickups' });
    if (p.type === 'weapon' && !p.weapon) ctx.addIssue({ code: 'custom', path: ['weapon'], message: 'a weapon pickup needs weapon' });
  });
  const pickups = obj({ ...head, pickups: z.array(pickup) });

  // 6.11.6 rules.json. Every field is optional here; the engine fills the rest from DEFAULT_RULES.
  const diffPreset = obj({ timer_mult: positive.optional(), damage_mult: positive.optional(), score_mult: positive.optional(), accuracy_mult: positive.optional().describe('Multiplies enemy accuracy'), speed_mult: positive.optional().describe('Multiplies how fast actors move along their paths (dwells shorten too)') });
  const rulesBody = {
    player: obj({
      health: z.number().int().positive().optional(),
      armor_max: count.optional(),
      magazine: z.number().int().min(1).max(30).optional(),
      reload_time: time.optional(),
    }).optional(),
    score: obj({
      speed_bonus_factor: z.number().min(0).optional(),
      projectile_points: count.optional(),
      grenade_kill_factor: z.number().min(0).optional(),
      pickup_points: count.optional(),
      friendly_penalty: count.optional(),
      accuracy_bonus: count.optional(),
      accuracy_power: z.number().min(0).optional(),
      clear_time_bonus: count.optional(),
      flawless_bonus: count.optional(),
      health_bonus_per_point: z.number().min(0).optional(),
      friendlies_saved: count.optional(),
      restart_bonus_cut: unit.optional(),
    }).optional(),
    combo_steps: z.array(obj({ at: count, mult: positive })).min(1).optional(),
    ranks: obj({ S: positive.optional(), A: positive.optional(), B: positive.optional(), C: positive.optional() }).optional(),
    difficulty: obj({ easy: diffPreset.optional(), normal: diffPreset.optional(), hard: diffPreset.optional() }).optional(),
    match: obj({
      style: z.enum(['hit_factor', 'time_plus']).default('hit_factor').describe('hit_factor: points less penalties, divided by time (USPSA, PCSL); time_plus: time plus points down and penalties, lowest wins (IDPA)'),
      start_delay: range.default([1, 4]).describe('Seconds from Standby to the start beep, picked at random in this range'),
      miss_penalty: count.default(10).describe('Per hit a target still needed at the end: points off (hit_factor) or points down (time_plus)'),
      no_shoot_penalty: count.default(10).describe('Per no-shoot hit: points off (hit_factor) or seconds added (time_plus)'),
      down_seconds: z.number().min(0).default(1).describe('time_plus: seconds added per point down'),
    })
      .optional()
      .describe('Practical match scoring: a start beep after a random delay, a stage clock to the last shot, misses and no-shoots as penalties, and a score sheet'),
  };
  const rulesOverride = obj(rulesBody);
  const rules = obj({ ...head, ...rulesBody });

  // 6.11.7 levels/*.json
  const pathPoint = obj({
    t: time,
    x: coord,
    y: coord,
    depth: depth.optional(),
    easing: easing.default('linear'),
    dwell: positive.optional().describe('Seconds to stop here; later points come that much later. An actor whose path has stops attacks only while stopped'),
    crouch: z.boolean().optional().describe('Crouch while stopped here (needs dwell)'),
  });
  const path = z.array(pathPoint).min(1);
  const loop = z.enum(['cycle', 'bounce']).describe('After the last point: cycle goes back to the first point and round again; bounce goes back along the path and forth again');
  const spriteRef = obj({ sheet: ref, animation: z.string().min(1) });
  const fireMoving = z.boolean().optional().describe('Attack while walking between stops too (at moving_accuracy); without it, an actor whose path has stops attacks only while stopped');
  const t = {
    t: time,
    players: z.union([z.literal(1), z.literal(2)]).optional().describe('Only in a game with this many players: 2 for an extra one for two players (an enemy for the second half, say), 1 for one that a two-player game leaves out. Both when not given'),
  };
  const event = z.discriminatedUnion('type', [
    obj({ ...t, type: z.literal('spawn'), actor: ref, at: vec2, depth: depth.default(0.5), path: path.optional(), loop: loop.optional(), fire_while_moving: fireMoving, tag: id.optional(), mirror: z.boolean().optional(), drop: ref.optional().describe("A pickup this one always leaves where it dies, in place of its actor's drops"), placed: z.boolean().optional().describe("World levels: it stands in the world from the start of the level, seen (and shootable, and caught in blasts) before the camera gets to this scene, instead of appearing at its time. Until its time comes it stands at the start of its path and does nothing (an enemy does not attack, and stays down behind cover); then it acts as if it had just appeared. Not for projectiles"), escape: positive.optional().describe('Seconds after it appears that it escapes if not killed: a flyer (movement fly) flies up and away, anything else runs off sideways out of the nearer side of the picture. It also goes when the scene\'s shots run out. Counted as escaped') }),
    obj({ ...t, type: z.literal('move'), target: id, path, loop: loop.optional(), fire_while_moving: fireMoving }),
    obj({
      ...t,
      type: z.literal('pickup'),
      pickup: ref,
      at: vec2,
      depth: depth.default(0.5),
      lifetime: positive.optional(),
      count: z.number().int().min(0).optional().describe("This one's count: grenades given (grenade pickups), or rounds the weapon lasts (weapon pickups; 0 for no round limit)"),
      time: z.number().min(0).optional().describe("This one's timer: seconds the weapon lasts (weapon pickups; 0 for no time limit)"),
    }),
    obj({ ...t, type: z.literal('checkpoint'), id }),
    obj({
      ...t,
      type: z.literal('choice'),
      id: id.optional().describe('Names the choice so string conditions can ask which target was shot'),
      targets: z.array(obj({ id, at: vec2, depth: depth.default(0.5), sprite: spriteRef, goto: id, sets_flag: id.optional() })).min(1),
      timeout: positive.optional(),
      default: id.optional(),
    }),
    obj({
      ...t,
      type: z.literal('hold'),
      until: z.enum(['clear', 'time']).default('clear'),
      time: positive.optional(),
      max_hold: positive.optional(),
      linger: positive.optional().describe('Until clear: once the enemies are cleared, wait up to this many more seconds while pickups are still on screen, ending as soon as the last is collected or goes'),
    }),
    obj({ ...t, type: z.literal('sound'), sfx: ref, volume: unit.optional() }),
    obj({ ...t, type: z.literal('message'), text: text.min(1), duration: positive.default(2), position: z.enum(['top', 'center', 'bottom']).default('center'),
      at: z.tuple([unit, unit]).optional().describe('Screen point for the middle of the text, 0 to 1 across and down; overrides position'),
      blink: z.number().min(0).max(20).default(0).describe('Blinks per second; 0 stays on'),
      font: z.enum(MESSAGE_FONTS).default('sans').describe('Typeface: sans, serif, mono, condensed or rounded'),
      bold: z.boolean().default(true),
      size: z.number().min(1).max(20).default(5.5).describe('Text height in percent of the screen height'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/, { message: 'must be a color such as #ffffff' }).default('#ffffff'),
      outline: z.string().regex(/^#[0-9a-fA-F]{6}$/, { message: 'must be a color such as #000000' }).default('#000000'),
    }),
    obj({ ...t, type: z.literal('effect'), particle: ref, at: vec2, depth: depth.default(0.5) }),
    obj({ ...t, type: z.literal('end_scene'), goto: id.default('next').describe('A scene id in this level, next or end') }),
    obj({
      ...t,
      type: z.literal('trigger'),
      id,
      sprite: spriteRef,
      at: vec2,
      depth: depth.default(0.5),
      height: positive.default(0.1),
      lifetime: positive.optional().describe('Seconds it stays shootable; for the rest of the scene when not given'),
      goto: id.optional().describe('When shot: where this scene goes when it ends (a scene id, next or end)'),
      now: z.boolean().default(false).describe('When shot: go to goto at once instead of when the scene ends'),
      sets_flag: id.optional(),
      points: count.default(0),
      sfx: ref.optional(),
      effect: ref.optional(),
    }).describe('A shootable item that changes where the level goes'),
  ]);
  const scene = obj({
    id,
    name: z.string().optional(),
    background: z.array(obj({ image: file, depth: depth.default(1), scroll: unit.optional() })).default([]).describe('Painted layers; a scene in a world level may have none'),
    station: obj({
      at: z.tuple([z.number(), z.number()]).describe('Where the camera stands, in meters: x east, z north'),
      heading: z.number().default(0).describe('Which way it looks, in degrees clockwise from north'),
      pitch: z.number().min(-60).max(60).default(0).describe('Degrees up (positive) or down'),
      eye: z.number().min(0.2).max(50).optional().describe("Camera height in meters; the world's eye height when not given"),
      via: z.array(z.tuple([z.number(), z.number()])).default([]).describe('Points the camera passes through on its way here from the last scene'),
      speed: positive.optional().describe("Travel speed in m/s on the way here; the world's speed when not given"),
      arrive_from: z
        .record(
          z.string(),
          obj({
            via: z.array(z.tuple([z.number(), z.number()])).default([]).describe('Points the camera passes through on its way here from that scene'),
            speed: positive.optional().describe('Travel speed in m/s on that way'),
          }),
        )
        .optional()
        .describe('Ways here from scenes other than the one before it in the list (a branch, a rejoin), by scene id. The world is built along every way, so the camera never goes through its walls'),
    })
      .optional()
      .describe('In a world level: where the camera stands for this scene. The scene\'s positions are laid out in front of it'),
    camera: z.array(obj({ t: time, x: z.number(), y: z.number(), zoom: positive.default(1), easing: easing.default('linear') })).min(1),
    barriers: z
      .array(obj({ sprite: spriteRef, at: vec2, depth: depth.default(0.45), height: positive.default(0.24), blocks: z.boolean().default(true), openings: z.array(z.tuple([unit, unit, positive, positive])).default([]).describe('Holes shots pass through, such as a port in a wall: [center x, center y, width, height] as shares of the barrier') }))
      .default([])
      .describe('Cover in the scene, drawn at its depth: shots that land on a blocking barrier do not reach actors behind it'),
    duration: positive.optional(),
    enter: obj({
      type: z.enum(['cut', 'fade', 'move', 'dolly', 'turn_left', 'turn_right']).default('cut'),
      time: positive.default(1.2),
    })
      .optional()
      .describe('How the view arrives at this scene: move glides the camera to its first key (another vantage point on the same background); dolly rushes forward into it; fade goes through black; turn pans sideways'),
    timer: obj({
      time: positive,
      goto: id.optional().describe('Where to go when time runs out; the scene ends as usual when not given'),
      show: z.boolean().default(true),
    })
      .optional()
      .describe('Moves on after this many seconds even if enemies are left; holds do not stop it'),
    shots: z.number().int().min(1).optional().describe('Rounds for this scene only, with no reloading: the magazine is set to this when the scene starts, and anything with an escape time escapes once they are spent'),
    events: z.array(event),
  });
  const level = obj({
    ...head,
    name: z.string().min(1),
    about: obj({
      author: z.string().min(1).optional().describe('Who made the level'),
      description: z.string().max(500).optional().describe('A line or two for the level picker'),
      credits: z.string().max(1000).optional().describe('Thanks and sources beyond the asset licenses, which live in manifest.json'),
    })
      .optional()
      .describe('Who made the level and what it is; licenses for its art and sound are in manifest.json assets'),
    modes: z.array(mode).min(1).optional(),
    par_time: positive.optional(),
    par_score: count.optional(),
    music: ref.optional().describe('A song from assets/audio.json music, played through the level and looped'),
    quota: count.optional().describe('Targets that must be killed to pass the level; a tally of hits and escapes shows along the bottom'),
    mirror_spawns: z.boolean().default(false),
    survival: obj({
      arenas: z
        .array(obj({
          scene: id.describe("A scene of this level: its place, camera and cover are the arena's; its events are not used"),
          points: z
            .array(obj({
              at: vec2,
              depth: depth.default(0.5),
              path: path.optional().describe('How an enemy comes on from here: walking in from behind cover, say. The spawn is at its first point'),
              air: z.boolean().default(false).describe('A point in the air, for flyers (movement fly)'),
            }))
            .min(2)
            .describe('Where enemies, crew and barrels can appear'),
        }))
        .min(1),
      arena_waves: z.number().int().min(1).default(3).describe('Waves fought in one arena before the next'),
      enemies: z
        .array(obj({
          actor: ref,
          weight: positive.default(1).describe('How often it is picked, against the others'),
          from_wave: z.number().int().min(1).default(1).describe('The first wave it can be in'),
          cost: positive.default(1).describe("Its share of a wave's strength: a tough one costs more, so fewer come with it"),
        }))
        .min(1),
      friendlies: z.array(ref).default([]).describe("Don't-shoot actors for the crowd waves"),
      objects: z.array(ref).default([]).describe('Objects (explosive barrels) for the powder-keg waves'),
      bosses: z.array(ref).default([]).describe('One comes every boss_every waves, in turn'),
      boss_every: z.number().int().min(2).default(5),
      supply: ref.optional().describe('A pickup (health) dropped in every supply_every-th wave: one anywhere for one player, one on each half for two'),
      supply_every: z.number().int().min(1).default(3),
      strength: positive.default(4).describe("The first wave's strength, in enemy costs"),
      growth: positive.default(1.5).describe('Strength added each wave'),
      waves: z.number().int().min(1).max(999).default(99),
    })
      .optional()
      .describe('Survival: waves made up as you play, ever stronger and of different kinds (rushes, heavies, pincers, air raids, crowds, powder kegs, bosses), until you are down. The scenes are the arenas'),
    rules: rulesOverride.optional(),
    loadout: obj({
      weapon: ref.optional().describe('A weapon from weapons.json, active from the start'),
      grenades: count.optional().describe('Grenades carried at the start (up to max_carried)'),
      weapon_rounds: count.optional().describe("Rounds the starting weapon lasts, instead of the weapon's own; 0 for no round limit"),
      weapon_time: time.optional().describe("Seconds the starting weapon lasts, instead of the weapon's own; 0 for no time limit"),
    })
      .optional()
      .describe('What the player starts the level with'),
    world: obj({
      kit: z.enum(WORLD_KITS).describe('The low-poly set the world is built from, around the route'),
      seed: count.default(1).describe('Changes the shapes of rocks, buildings and the like'),
      clutter: z.boolean().default(true).describe("The set's own scattered dressing: boulders in the canyon, crates and containers in the hangar, parked cars in the street. Off for a level that places all its props itself"),
      speed: positive.default(6).describe('Travel speed between stations, in m/s'),
      turn_rate: positive.default(90).describe('How fast the camera turns, in degrees per second'),
      eye: z.number().min(0.2).max(50).default(1.7).describe('Camera height in meters'),
      fov: z.number().min(20).max(110).default(55).describe('Vertical field of view in degrees'),
      props: z
        .array(
          obj({
            type: z.enum(WORLD_PROPS),
            at: z.tuple([z.number(), z.number()]),
            heading: z.number().default(0),
            scale: positive.default(1),
            going: z.enum(['up', 'down']).optional().describe('An elevator: which way its floor arrow points when it lights (up when not given); other props ignore it'),
            arrive: z.boolean().optional().describe('An elevator the camera arrives in: its doors start shut with the arrow lit, and open a moment after the camera is first inside; other props ignore it'),
          }),
        )
        .default([])
        .describe('Set pieces placed in the world: a wrecked ship, rocks, crates, cars...'),
      walls: z
        .array(
          obj({
            pts: z.array(z.tuple([z.number(), z.number()])).min(2).describe('Points along the foot of the wall, [x, z] m; the solid side is on the right going from point to point'),
            closed: z.boolean().default(false).describe('Joins the last point back to the first'),
          }),
        )
        .optional()
        .describe("Hand-placed walls, instead of the ones the kit builds along the ways: canyon rock, the hangar's hall walls, or the street's rows of buildings, on the right of each line"),
      floors: z
        .array(
          obj({
            type: z.enum(FLOOR_TYPES).describe('tech: plated floor; carpet; sludge: a sunken pit of glowing sludge; catwalk: a grated walkway with rails, drawn over sludge as a bridge'),
            pts: z.array(z.tuple([z.number(), z.number()])).min(3).describe('Corners of the area, [x, z] m, in order'),
          }),
        )
        .optional()
        .describe('Floor areas of the base kit, drawn over its tech floor in order: carpet, sludge pits and catwalks'),
      lights: z
        .array(
          obj({
            effect: z.enum(LIGHT_EFFECTS).describe('flicker: a failing light that dips dark now and then; glow: a slow swell between dim and full'),
            pts: z.array(z.tuple([z.number(), z.number()])).min(3).describe('Corners of the area, [x, z] m, in order'),
          }),
        )
        .optional()
        .describe("Areas where the base kit's lights move by themselves: its ceiling panels and wall strips there, and the room's light with them. They only ever dim from their steady brightness, never flash brighter"),
      textures: z
        .partialRecord(z.enum(WORLD_TEXTURES), file)
        .optional()
        .describe("Pack images for the base kit's surfaces instead of its own painted ones, at 32 pixels a meter: wall (its height is 4 m, 128 pixels), floor, carpet, sludge, catwalk and ceiling"),
    })
      .optional()
      .describe('Makes this a 3D world level: each scene is a station in it, and the camera travels between them'),
    scenes: z.array(scene).min(1),
  });

  // 6.11.8 strings/*.json
  type Cond =
    | { score_at_least: number }
    | { health_at_least: number }
    | { flag: string }
    | { choice: { id: string; target: string } }
    | { all: Cond[] }
    | { any: Cond[] };
  const condition: z.ZodType<Cond> = z.lazy(() =>
    z.union([
      obj({ score_at_least: count }),
      obj({ health_at_least: z.number().min(0).max(100) }),
      obj({ flag: id }),
      obj({ choice: obj({ id, target: id }) }),
      obj({ all: z.array(condition).min(1) }),
      obj({ any: z.array(condition).min(1) }),
    ]),
  );
  const campaign = obj({
    ...head,
    name: z.string().min(1),
    start: id,
    nodes: z.array(obj({
      id,
      level: ref,
      next: z.array(obj({ to: id, when: condition.optional(), label: text.optional() })).default([]),
      end: z.boolean().default(false),
    })).min(1),
  });

  return { manifest, sheet, audio, particles, actor, weapons, pickups, rules, level, string: campaign, condition, event };
}

/** Drops unknown fields; what the engine loads. */
export const schemas = build(false);
/** Reports unknown fields; used for warnings and for the JSON Schema files. */
export const strictSchemas = build(true);

export type FileKind = 'manifest' | 'sheet' | 'audio' | 'particles' | 'actor' | 'weapons' | 'pickups' | 'rules' | 'level' | 'string';
export type Manifest = z.output<typeof schemas.manifest>;
export type Sheet = z.output<typeof schemas.sheet>;
export type Audio = z.output<typeof schemas.audio>;
export type Particles = z.output<typeof schemas.particles>;
export type Actor = z.output<typeof schemas.actor>;
export type Weapons = z.output<typeof schemas.weapons>;
export type Pickups = z.output<typeof schemas.pickups>;
export type Rules = z.output<typeof schemas.rules>;
export type Level = z.output<typeof schemas.level>;
export type Scene = Level['scenes'][number];
export type LevelEvent = z.output<typeof schemas.event>;
export type Campaign = z.output<typeof schemas.string>;
export type Condition = z.output<typeof schemas.condition>;

/** Whether an event of a level happens in a game with this many players (its players, when it has one). */
export function forPlayers(e: { players?: 1 | 2 | undefined }, players: number): boolean {
  return e.players === undefined || e.players === players;
}
