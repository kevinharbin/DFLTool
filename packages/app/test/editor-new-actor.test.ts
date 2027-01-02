// The actor form's files: frames as typed, the sheet's cells, a body zone round the frame, a sheet and actor
// the pack schema takes, and an existing actor edited with what the form does not show kept.
import { readFileSync } from 'node:fs';
import { schemas } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { actorFiles, applyMore, fitBox, framesText, parseFrames, pickMore, problems, sheetLayout, type ActorSpec } from '../src/editor/new-actor.ts';
import { clipFrames } from '../src/editor/model-sheet.ts';

const base: ActorSpec = {
  id: 'robo',
  kind: 'enemy',
  sheetId: 'robo-sheet',
  image: 'assets/sheets/robo.png',
  grid: { cols: 4, rows: 2, frame_w: 100, frame_h: 200 },
  animations: { idle: { frames: [0, 1, 2, 3], fps: 8, loop: true }, die: { frames: [4, 5, 6], fps: 12, loop: false }, walk: { frames: [7], fps: 8, loop: true } },
  roles: { idle: 'idle', die: 'die' },
  height: 0.3,
  anchor: [0.5, 1],
  health: 2,
  points: 100,
  movement: 'walk',
  attack: { delay: 1.5, damage: 10, accuracy: 0.8 },
  zones: [
    { name: 'body', shape: 'rect', box: [0.5, 0.55, 0.6, 0.8] },
    { name: 'head', shape: 'ellipse', box: [0.5, 0.12, 0.3, 0.2], damage_mult: 2, score_mult: 2 },
  ],
};

describe('the New actor form', () => {
  it('reads frames and ranges, and says what is wrong', () => {
    expect(parseFrames('0-3, 8 10-11', 12)).toEqual([0, 1, 2, 3, 8, 10, 11]);
    expect(parseFrames('3-1', 12)).toEqual([3, 2, 1]);
    expect(parseFrames('12', 12)).toMatch(/past the sheet's last cell, 11/);
    expect(parseFrames('a', 12)).toMatch(/not a frame number/);
    expect(parseFrames(' ', 12)).toMatch(/at least one/);
    expect(framesText([0, 1, 2, 3, 8, 10, 11])).toBe('0-3, 8, 10, 11');
  });

  it('lays out cells at most 10 across, inside 4096 pixels', () => {
    expect(sheetLayout(4, 0.5)).toEqual({ cols: 4, rows: 1, frame_w: 128, frame_h: 256 });
    expect(sheetLayout(83, 2 / 3)).toEqual({ cols: 10, rows: 9, frame_w: 171, frame_h: 256 });
    const big = sheetLayout(300, 1);
    expect(big.rows * big.frame_h).toBeLessThanOrEqual(4096);
    expect(big.cols * big.frame_w).toBeLessThanOrEqual(4096);
    expect(big.cols * big.rows).toBeGreaterThanOrEqual(300);
  });

  it('gives a clip a frame per 1/fps from its start to its end', () => {
    // The grunt's idle: 4 sheet frames at 6 fps, its clip 0.5 s.
    expect(clipFrames(0.5, 6)).toBe(4);
    expect(clipFrames(0, 12)).toBe(1);
  });

  it('fits a body zone round the visible pixels', () => {
    const w = 10, h = 20, px = new Uint8Array(w * h * 4);
    for (let y = 5; y < 15; y++) for (let x = 2; x < 6; x++) px[(y * w + x) * 4 + 3] = 255;
    expect(fitBox(px, w, h)).toEqual([0.4, 0.5, 0.4, 0.5]);
    expect(fitBox(new Uint8Array(16), 2, 2)).toBeNull();
  });

  it('writes a sheet and an actor the pack schema takes', () => {
    expect(problems(base)).toEqual([]);
    const f = actorFiles({ ...base, model: 'assets/models/robo.glb', roles: { ...base.roles, move_left: 'walk', move_right: 'walk' } });
    expect(schemas.sheet.safeParse(f.sheet).success).toBe(true);
    const a = schemas.actor.safeParse(f.actor);
    expect(a.success).toBe(true);
    expect(a.data!.animations).toMatchObject({ idle: 'idle', die: 'die', move_left: 'walk', move_right: 'walk' });
    expect(Object.keys((f.sheet as { animations: object }).animations)).toEqual(['idle', 'die', 'walk']);
    expect(a.data!.sprite).toEqual({ sheet: 'robo-sheet', anchor: [0.5, 1], height: 0.3, depth_scale: 1 });
    expect(a.data!.zones[1]).toMatchObject({ damage_mult: 2, score_mult: 2 });
    // A target never attacks, even with attack numbers left in the form.
    expect((actorFiles({ ...base, kind: 'target' }).actor as { attack?: unknown }).attack).toBeUndefined();
  });

  it('says what is missing', () => {
    expect(problems({ ...base, roles: {}, zones: [], attack: undefined })).toEqual(['It needs an idle animation.', 'It needs at least one hit zone: draw one on the frame.', 'An enemy needs an attack.']);
    expect(problems({ ...base, roles: { idle: 'idle', hit: 'ouch' }, animations: { ...base.animations, die: { frames: [9], fps: 8, loop: false } } })).toEqual(['hit plays ouch, which the sheet does not have.', "die has a frame past the sheet's last cell, 7."]);
  });

  it('edits an existing actor and keeps what the form does not show', () => {
    const read = (p: string) => JSON.parse(readFileSync(new URL(`../../../packs/core/${p}`, import.meta.url), 'utf8'));
    const actor = read('actors/grunt.json'), sheet = read('assets/sheets/grunt-sheet.json');
    const spec: ActorSpec = {
      ...base,
      id: 'grunt',
      sheetId: actor.sprite.sheet,
      image: sheet.image,
      grid: sheet.grid,
      animations: sheet.animations,
      roles: actor.animations,
      height: actor.sprite.height,
      anchor: [0.5, 1],
      health: 3,
      points: actor.points,
      movement: actor.movement?.type ?? 'none',
      attack: { delay: 1, damage: actor.attack.damage, accuracy: actor.attack.accuracy },
      zones: actor.zones,
      model: actor.model,
    };
    const f = actorFiles(spec, { actor, sheet });
    // What changed: health and the aim delay. The rest of the attack (its sound, moving accuracy), the random
    // deaths and every other setting are as they were.
    expect(f.actor).toEqual({ ...actor, health: 3, attack: { ...actor.attack, delay: 1 } });
    expect(f.sheet).toEqual(sheet);
    expect(schemas.actor.safeParse(f.actor).success).toBe(true);
    // As a target, it loses its attack.
    expect('attack' in actorFiles({ ...spec, kind: 'target' }, { actor, sheet }).actor).toBe(false);
  });
});

describe('the actor dialog’s finer settings and pose zones', () => {
  it('writes sounds, a firing attack, a fall, an explosion, drops and difficulty the schema takes', () => {
    const { actor } = actorFiles({
      ...base,
      more: {
        sounds: { die: 'boom', hit: undefined },
        effects: {},
        attack: { type: 'projectile', projectile: { actor: 'bolt', speed: 0.5 }, telegraph_sfx: 'beep' },
        die_fall: { pause: 0.2 },
        explode: { radius: 1.5, damage: 20, sfx: 'boom' },
        drops: [{ pickup: 'health-pack', chance: 0.3 }],
        difficulty: { easy: { health_mult: 0.5 }, normal: {}, hard: {} },
        shared: true,
        tags: ['robot'],
        depth_scale: 1,
      },
    });
    expect(schemas.actor.safeParse(actor).success).toBe(true);
    expect(actor).toMatchObject({
      sounds: { die: 'boom' },
      attack: { type: 'projectile', projectile: { actor: 'bolt', speed: 0.5 }, telegraph_sfx: 'beep', delay: 1.5 },
      die_fall: { pause: 0.2 },
      explode: { radius: 1.5, damage: 20, sfx: 'boom' },
      drops: [{ pickup: 'health-pack', chance: 0.3 }],
      difficulty: { easy: { health_mult: 0.5 } },
      shared: true,
      tags: ['robot'],
    });
    // Empty parts and defaults are left out.
    expect('effects' in actor).toBe(false);
    expect('depth_scale' in (actor.sprite as object)).toBe(false);
  });

  it('reads an actor’s settings back, and writing them again changes nothing', () => {
    const core = JSON.parse(readFileSync(new URL('../../../packs/core/actors/barrel.json', import.meta.url), 'utf8'));
    const m = pickMore(core);
    expect(m.explode).toEqual(core.explode);
    const again = structuredClone(core);
    applyMore(again, m);
    expect(again).toEqual(core);
  });

  it('a firing attack with no projectile, or a broken explosion, is a problem', () => {
    expect(problems({ ...base, more: { attack: { type: 'both' } } }).join(' ')).toMatch(/projectile/);
    expect(problems({ ...base, more: { explode: { radius: 0, damage: 5 } } }).join(' ')).toMatch(/explosion/);
  });

  it('writes zones for crouched and for a pose, and takes them out', () => {
    const crouch = [{ name: 'body', shape: 'rect' as const, box: [0.5, 0.75, 0.6, 0.5] as [number, number, number, number] }];
    const { actor } = actorFiles({ ...base, crouchZones: crouch, poseZones: { move_left: crouch } });
    expect(schemas.actor.safeParse(actor).success).toBe(true);
    expect(actor.crouch_zones).toEqual(crouch);
    expect(actor.pose_zones).toEqual({ move_left: crouch });
    const { actor: off } = actorFiles({ ...base, crouchZones: null, poseZones: {} }, { actor });
    expect('crouch_zones' in off || 'pose_zones' in off).toBe(false);
    expect(problems({ ...base, crouchZones: [] }).join(' ')).toMatch(/crouched are empty/);
  });
});
