// The New actor form's files: frames as typed, the sheet's cells, a body zone round the frame, and a sheet
// and actor the pack schema takes.
import { schemas } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { actorFiles, fitBox, framesText, parseFrames, problems, sheetLayout, type ActorSpec } from '../src/editor/new-actor.ts';
import { clipFrames } from '../src/editor/model-sheet.ts';

const base: ActorSpec = {
  id: 'robo',
  kind: 'enemy',
  image: 'assets/sheets/robo.png',
  grid: { cols: 4, rows: 2, frame_w: 100, frame_h: 200 },
  anims: { idle: { name: 'idle', frames: [0, 1, 2, 3], fps: 8, loop: true }, die: { name: 'die', frames: [4, 5, 6], fps: 12, loop: false } },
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
    const f = actorFiles({ ...base, model: 'assets/models/robo.glb', anims: { ...base.anims, move_left: { name: 'walk', frames: [7], fps: 8, loop: true }, move_right: { name: 'walk', frames: [7], fps: 8, loop: true } } });
    expect(f.sheetPath).toBe('assets/sheets/robo-sheet.json');
    expect(f.actorPath).toBe('actors/robo.json');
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
    expect(problems({ ...base, anims: {}, zones: [], attack: undefined })).toEqual(['It needs an idle animation.', 'It needs at least one hit zone: draw one on the frame.', 'An enemy needs an attack.']);
  });
});
