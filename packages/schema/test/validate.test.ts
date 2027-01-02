import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatMessages, jsonSchemas, resolveRules, toId, validatePack, type PackMessage } from '../src/index.ts';
import { edited, readDir, SAMPLE } from './helpers.ts';

const errors = (ms: PackMessage[]) => ms.filter((m) => m.severity === 'error');
const codes = (ms: PackMessage[]) => ms.map((m) => m.code);

describe('the Hangar Demo sample pack', () => {
  const r = validatePack(readDir(SAMPLE));

  it('loads with no errors or warnings', () => {
    expect(formatMessages(r.messages)).toBe('');
    expect(r.ok).toBe(true);
  });

  it('gives the engine typed content with defaults filled in', () => {
    const p = r.pack!;
    expect([...p.actors.keys()].sort()).toEqual(['barrel', 'bolt', 'drifter', 'drone', 'grunt', 'gunship', 'hive-mother', 'rifleman', 'skitter', 'spit', 'spore-pod', 'stalker', 'tech', 'worker']);
    expect(p.manifest.assets).toHaveLength(58);
    const grunt = p.actors.get('grunt')!;
    expect(grunt.sprite.anchor).toEqual([0.5, 1]);
    expect(grunt.zones[1]!.damage_mult).toBe(1);
    const ev = p.levels.get('level-1')!.scenes[0]!.events[0]!;
    expect(ev.type === 'spawn' && ev.depth).toBe(0.5);
    expect(p.sheets.get('grunt-sheet')!.animations.spawn!.loop).toBe(false);
  });

  it('accepts a zip whose files sit inside the pack folder', () => {
    const nested = new Map([...readDir(SAMPLE)].map(([f, b]) => [`hangar-demo/${f}`, b]));
    expect(validatePack(nested).ok).toBe(true);
  });
});

describe('the broken variants from spec 6.12', () => {
  it('a spawn referring to an actor that does not exist', () => {
    const r = validatePack(edited('levels/level-1.json', (j) => (j.scenes[0].events[0].actor = 'grunts')));
    expect(r.ok).toBe(false);
    expect(errors(r.messages)).toEqual([
      expect.objectContaining({ file: 'levels/level-1.json', path: '/scenes/0/events/0/actor', code: 'ref/missing', text: expect.stringContaining('did you mean "grunt"') }),
    ]);
  });

  it('an event time after the scene ends', () => {
    const r = validatePack(edited('levels/level-1.json', (j) => (j.scenes[1].duration = 7.5)));
    expect(errors(r.messages).map((m) => [m.path, m.code])).toEqual([['/scenes/1/events/10/t', 'event/after-end']]);
  });

  it('an event for two players only, in a level two never play', () => {
    const two = (j: { scenes: { events: { players?: number }[] }[]; modes?: string[] }) => (j.scenes[0].events[0].players = 2);
    // A split-screen level: fine.
    expect(codes(validatePack(edited('levels/level-1.json', (j) => ((j.modes = ['one', 'split']), two(j)))).messages)).not.toContain('event/players-mode');
    // One player only: the level's own two-player pickups are warned about too.
    const r = validatePack(edited('levels/level-1.json', (j) => ((j.modes = ['one']), two(j))));
    expect(r.ok).toBe(true);
    const warned = r.messages.filter((m) => m.code === 'event/players-mode').map((m) => m.path);
    expect(warned[0]).toBe('/scenes/0/events/0/players');
    expect(warned).toHaveLength(1 + 8);
    // Only 1 or 2.
    expect(validatePack(edited('levels/level-1.json', (j) => (j.scenes[0].events[0].players = 3))).ok).toBe(false);
  });

  it('a pickup with no two-player copy, in a level two can play', () => {
    const noTwo = <M extends { code: string }>(m: M[]) => m.filter((x) => x.code === 'pickup/no-two-player');
    // Every pickup in the fixture has its copies.
    expect(noTwo(validatePack(edited('levels/level-1.json', () => {})).messages)).toEqual([]);
    // Scene 1: a health pack on the right (3) and its copy (4); then a shotgun across the middle for one player (5) and its two copies (6, 7).
    type Ev = { type: string; players?: number; t: number; at: number[] };
    const drop = (keep: (e: Ev, i: number) => boolean) => edited('levels/level-1.json', (j) => (j.scenes[0].events = j.scenes[0].events.filter(keep)));
    const one = noTwo(validatePack(drop((_e, i) => i !== 4)).messages);
    expect(one.map((m) => m.path)).toEqual(['/scenes/0/events/3/players']);
    expect(one[0]!.severity).toBe('warning');
    expect(one[0]!.text).toContain('on the other half');
    // A one-player pickup with only one of its two copies.
    const half = noTwo(validatePack(drop((_e, i) => i !== 7)).messages);
    expect(half.map((m) => [m.path, m.text])).toEqual([['/scenes/0/events/5/players', expect.stringContaining('1 of the 2')]]);
    // A copy at another time, or of another pickup, is not one.
    expect(noTwo(validatePack(edited('levels/level-1.json', (j) => (j.scenes[0].events[4].pickup = 'grenade'))).messages)).toHaveLength(1);
    // A level two never play needs none.
    expect(noTwo(validatePack(edited('levels/level-1.json', (j) => ((j.modes = ['one']), (j.scenes[0].events = j.scenes[0].events.filter((e: Ev) => e.players !== 2))))).messages)).toEqual([]);
  });

  it('a path with a time that goes backward', () => {
    const r = validatePack(edited('levels/level-1.json', (j) => j.scenes[0].events[2].path.push({ t: 3, x: 0.5, y: 0.3 })));
    expect(errors(r.messages).map((m) => [m.path, m.code])).toEqual([['/scenes/0/events/2/path/2/t', 'path/backwards']]);
  });

  it('a media file with no license entry in the manifest', () => {
    const r = validatePack(edited('manifest.json', (j) => (j.assets = j.assets.filter((a: { file: string }) => a.file !== 'assets/audio/hit.ogg'))));
    expect(errors(r.messages)).toEqual([expect.objectContaining({ file: 'assets/audio/hit.ogg', code: 'asset/no-license' })]);
  });

  it('a projectile attack with no projectile block', () => {
    const r = validatePack(edited('actors/drone.json', (j) => delete j.attack.projectile));
    expect(errors(r.messages).map((m) => [m.file, m.path, m.text])).toEqual([['actors/drone.json', '/attack/projectile', 'an attack of type projectile needs a projectile block']]);
  });

  it('a hold with no way to clear and no max_hold', () => {
    const r = validatePack(
      edited('levels/level-1.json', (j) => {
        j.scenes[1].events = j.scenes[1].events.filter((e: { type: string }) => e.type !== 'spawn');
        delete j.scenes[1].events.find((e: { type: string }) => e.type === 'hold').max_hold;
      }),
    );
    expect(codes(errors(r.messages))).toEqual(['hold/never-clears']);
  });

  it('a scene jump to a scene that does not exist', () => {
    const r = validatePack(edited('levels/level-1.json', (j) => (j.scenes[0].events.at(-1).goto = 'docks')));
    expect(errors(r.messages)).toEqual([expect.objectContaining({ path: '/scenes/0/events/11/goto', code: 'ref/scene', text: expect.stringContaining('did you mean "dock"') })]);
    // The dock scene is then only reached by... nothing.
    expect(codes(r.messages)).toContain('scene/unreachable');
  });

  it('a pack over the size limit', () => {
    const files = readDir(SAMPLE);
    files.set('assets/audio/huge.ogg', Object.assign(new Uint8Array(201 * 1024 * 1024), { 0: 0x4f, 1: 0x67, 2: 0x67, 3: 0x53 }));
    const r = validatePack(files);
    expect(codes(errors(r.messages))).toEqual(expect.arrayContaining(['limit/pack-size', 'limit/file-size', 'asset/no-license']));
  });
});

describe('other checks', () => {
  it('reports schema problems with a JSON pointer and plain words', () => {
    const r = validatePack(
      edited('actors/grunt.json', (j) => {
        j.health = 0;
        delete j.zones;
        j.kind = 'monster';
        j.color = 'red';
      }),
    );
    expect(r.messages.map((m) => `${m.severity} ${m.path} ${m.text}`).sort()).toEqual([
      'error /health health must be at least 1',
      'error /kind kind must be one of enemy, friendly, boss, target, projectile, object',
      'error /zones zones is required',
      'warning /color unknown field "color" is ignored',
    ]);
  });

  it('ids may have underscores; toId makes any text a valid id', () => {
    expect(toId('Boss Room 2.b')).toBe('boss_room_2_b');
    expect(toId('rejoin-left_a')).toBe('rejoin-left_a');
    expect(toId('x'.repeat(60))).toHaveLength(48);
    const ok = validatePack(edited('levels/level-1.json', (j) => (j.scenes.at(-1).id = 'last_room')));
    expect(ok.messages.filter((m) => m.severity === 'error')).toEqual([]);
    const bad = validatePack(edited('levels/level-1.json', (j) => (j.scenes.at(-1).id = 'last room')));
    expect(bad.messages.map((m) => m.text)).toContain('id must be 1 to 48 lowercase letters, digits, hyphens or underscores');
  });

  it('only warns about unknown fields, so newer packs still load', () => {
    const r = validatePack(edited('levels/level-1.json', (j) => (j.scenes[0].events[0].glow = true)));
    expect(r.ok).toBe(true);
    expect(r.messages).toEqual([expect.objectContaining({ severity: 'warning', path: '/scenes/0/events/0/glow', code: 'schema/unknown-field' })]);
    expect(r.pack!.levels.get('level-1')!.scenes[0]!.events[0]).not.toHaveProperty('glow');
  });

  it('names the allowed event types for an unknown one', () => {
    const r = validatePack(edited('levels/level-1.json', (j) => (j.scenes[0].events[0].type = 'spwan')));
    expect(errors(r.messages)[0]!.text).toMatch(/^type must be one of spawn, move, pickup, checkpoint, choice, hold, sound, message, effect, end_scene, trigger$/);
  });

  it('checks animations exist in the sheet and frame numbers exist in the grid', () => {
    let r = validatePack(edited('actors/bolt.json', (j) => (j.animations.die = 'dying')));
    expect(errors(r.messages)[0]).toMatchObject({ path: '/animations/die', code: 'ref/animation' });
    r = validatePack(edited('actors/grunt.json', (j) => (j.animations.die = ['die', 'die-sideways'])));
    expect(errors(r.messages)[0]).toMatchObject({ path: '/animations/die/1', code: 'ref/animation' });
    r = validatePack(edited('assets/sheets/bolt-sheet.json', (j) => j.animations.die.frames.push(4)));
    expect(errors(r.messages)[0]).toMatchObject({ path: '/animations/die/frames/2', code: 'sheet/frame-range' });
    r = validatePack(edited('assets/sheets/bolt-sheet.json', (j) => (j.grid.cols = 5)));
    expect(codes(errors(r.messages))).toEqual(['sheet/grid-size']);
  });

  it('checks a projectile is fired as an actor of kind projectile', () => {
    const r = validatePack(edited('actors/drone.json', (j) => (j.attack.projectile.actor = 'grunt')));
    expect(codes(errors(r.messages))).toEqual(['actor/projectile-kind']);
  });

  it('checks the json file is valid JSON and in a known place', () => {
    const files = readDir(SAMPLE);
    files.set('rules.json', new TextEncoder().encode('{ "schema": 1, '));
    files.set('notes/todo.json', new TextEncoder().encode('{}'));
    files.set('README.md', new TextEncoder().encode('hi'));
    files.set('LICENSE-freedoom.txt', new TextEncoder().encode('BSD'));
    const r = validatePack(files);
    expect(codes(r.messages).sort()).toEqual(['file/ignored', 'file/unknown-json', 'json/parse']);
  });

  it('checks media files are what their extension says, and says what they look like', () => {
    const files = readDir(SAMPLE);
    files.set('assets/images/spark.png', new TextEncoder().encode('<!DOCTYPE html><title>404</title>'));
    let ms = validatePack(files).messages;
    expect(errors(ms)).toEqual([expect.objectContaining({ code: 'media/format', text: expect.stringContaining('it looks like an HTML page') })]);
    files.set('assets/images/spark.png', new TextEncoder().encode('not a png'));
    ms = validatePack(files).messages;
    expect(errors(ms)[0]!.text).toMatch(/starts with bytes 6e 6f 74 20 61 20 70 6e \(9 bytes\)/);
    // A real image in another format (say a re-encoded WebP) still shows in a browser: a warning, not an error.
    const webp = Uint8Array.from([...new TextEncoder().encode('RIFF'), 0, 0, 0, 0, ...new TextEncoder().encode('WEBPVP8 '), ...new Array(20).fill(0)]);
    files.set('assets/images/spark.png', webp);
    const r = validatePack(files);
    expect(r.ok).toBe(true);
    expect(codes(r.messages)).toContain('media/format-mismatch');
  });

  it('checks strings: branches, conditions, dead ends and loops with no exit', () => {
    const base = edited('levels/level-1.json', (j) =>
      j.scenes[1].events.splice(10, 0, {
        t: 7.5,
        type: 'choice',
        id: 'exit',
        default: 'left',
        timeout: 5,
        targets: [
          { id: 'left', at: [0.25, 0.5], sprite: { sheet: 'pack-sheet', animation: 'idle' }, goto: 'hangar', sets_flag: 'went-left' },
          { id: 'right', at: [0.75, 0.5], sprite: { sheet: 'pack-sheet', animation: 'idle' }, goto: 'dock' },
        ],
      }),
    );
    const campaign = (nodes: unknown[]) => edited('strings/flat-test.json', (j) => (j.nodes = nodes), base);
    const ok = validatePack(
      campaign([
        { id: 'n1', level: 'level-1', next: [{ to: 'n2', when: { all: [{ choice: { id: 'exit', target: 'left' } }, { flag: 'went-left' }] } }, { to: 'n3' }] },
        { id: 'n2', level: 'level-1', end: true },
        { id: 'n3', level: 'level-1', end: true },
      ]),
    );
    // Only level-1 is in these strings; the demo's world levels are left out of them.
    const notUnused = (m: { code: string }) => m.code !== 'level/unused';
    expect(ok.messages.filter(notUnused)).toEqual([]);

    const bad = validatePack(
      campaign([
        { id: 'n1', level: 'level-1', next: [{ to: 'n2' }, { to: 'n3', when: { choice: { id: 'exit', target: 'middle' } } }] },
        { id: 'n2', level: 'level-1', next: [{ to: 'n1', when: { flag: 'never' } }, { to: 'n1' }] },
        { id: 'n3', level: 'level-1' },
        { id: 'n4', level: 'level-1', end: true },
      ]),
    );
    expect(bad.messages.filter(notUnused).map((m) => `${m.severity} ${m.path} ${m.code}`).sort()).toEqual([
      'error /nodes/0 string/no-exit',
      'error /nodes/0/next/1/when/choice/target ref/choice-target',
      'error /nodes/1 string/no-exit',
      'error /nodes/2 string/dead-end',
      'warning /nodes/0/next/0 string/default-not-last',
      'warning /nodes/1/next/0/when/flag flag/never-set',
      'warning /nodes/3 string/unreachable',
    ]);
  });

  it('checks move targets, checkpoints and choice defaults', () => {
    const r = validatePack(
      edited('levels/level-1.json', (j) => {
        j.scenes[0].events.splice(3, 0, { t: 4, type: 'move', target: 'd1', path: [{ t: 0, x: 0.5, y: 0.5 }] });
        j.scenes[1].events.push({ t: 8, type: 'checkpoint', id: 'cp1' });
        j.scenes[1].events.push({ t: 8, type: 'choice', timeout: 3, targets: [{ id: 'a', at: [0.5, 0.5], sprite: { sheet: 'pack-sheet', animation: 'idle' }, goto: 'dock' }] });
      }),
    );
    expect(codes(errors(r.messages)).sort()).toEqual(['choice/no-default', 'id/duplicate', 'ref/tag']);
  });
});

describe('3D models', () => {
  /** A glTF binary holding just a JSON part with these clips. */
  const glb = (clips: string[]) => {
    const json = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, animations: clips.map((name) => ({ name, channels: [], samplers: [] })) }).padEnd(4 * 64));
    const b = new Uint8Array(20 + json.length);
    const v = new DataView(b.buffer);
    b.set(new TextEncoder().encode('glTF'));
    v.setUint32(4, 2, true);
    v.setUint32(8, b.length, true);
    v.setUint32(12, json.length, true);
    v.setUint32(16, 0x4e4f534a, true);
    b.set(json, 20);
    return b;
  };

  it('the demo models have a clip for every animation of their sheets', () => {
    const r = validatePack(readDir(SAMPLE));
    expect(r.messages.filter((m) => m.code.startsWith('model/'))).toEqual([]);
    expect(r.pack!.actors.get('grunt')!.model).toBe('assets/models/grunt.glb');
    expect(r.pack!.pickups!.pickups.find((p) => p.id === 'shotgun')!.model).toBe('assets/models/shotgun.glb');
  });

  it("checks a pickup's model has a clip for its sprite's animation", () => {
    const files = readDir(SAMPLE);
    files.set('assets/models/shotgun.glb', glb(['grenade']));
    expect(validatePack(files).messages).toEqual([expect.objectContaining({ file: 'pickups.json', path: '/pickups/1/model', code: 'model/no-clip', text: expect.stringContaining('"shotgun"') })]);
  });

  it('checks the file is a glTF binary with the clips; the play page can leave models out', () => {
    const files = readDir(SAMPLE);
    files.set('assets/models/grunt.glb', glb(['idle', 'walk-left']));
    const r = validatePack(files);
    expect(r.messages).toEqual([expect.objectContaining({ file: 'actors/grunt.json', code: 'model/no-clip', severity: 'warning', text: expect.stringContaining('"spawn"') })]);
    files.set('assets/models/grunt.glb', new TextEncoder().encode('not a model at all'));
    expect(codes(validatePack(files).messages)).toContain('model/bad');
    for (const f of [...files.keys()]) if (f.endsWith('.glb')) files.delete(f);
    expect(codes(validatePack(files).messages)).toContain('file/missing');
    expect(validatePack(files, { models: false }).messages.filter((m) => m.file.startsWith('actors/'))).toEqual([]);
  });
});

describe('rules', () => {
  it('layers engine defaults, the pack and the level', () => {
    expect(resolveRules(null, null).player).toEqual({ health: 100, armor_max: 50, magazine: 15, reload_time: 0.6 });
    expect(resolveRules({ player: { magazine: 8 } }, null).player.magazine).toBe(8);
    expect(resolveRules({ player: { magazine: 8, reload_time: 0.6 } }, { player: { magazine: 5, reload_time: 1.2 } }).player).toMatchObject({ magazine: 5, reload_time: 1.2 });
    const r = resolveRules({ player: { health: 150 }, difficulty: { hard: { damage_mult: 2 } } }, { player: { reload_time: 1 }, combo_steps: [{ at: 0, mult: 1 }] });
    expect(r.player).toEqual({ health: 150, armor_max: 50, magazine: 15, reload_time: 1 });
    expect(r.difficulty.hard).toEqual({ timer_mult: 0.8, damage_mult: 2, score_mult: 1.5, accuracy_mult: 1.2, speed_mult: 1 });
    expect(r.combo_steps).toEqual([{ at: 0, mult: 1 }]);
  });
});

describe('JSON Schema files', () => {
  it('are up to date with the schemas (run pnpm gen-schema)', () => {
    for (const [name, text] of jsonSchemas()) {
      expect(readFileSync(new URL(`../json/${name}`, import.meta.url), 'utf8'), name).toBe(text);
    }
  });
});

describe('world floors and textures', () => {
  const world = (w: object) => validatePack(edited('levels/hangar-turns.json', (j) => Object.assign(j.world, w)));
  const sq = [[0, 0], [4, 0], [4, 4]];

  it('warns that only the base kit uses them', () => {
    const r = world({ floors: [{ type: 'carpet', pts: sq }], textures: { wall: 'assets/images/spark.png' } });
    expect(errors(r.messages)).toEqual([]);
    expect(codes(r.messages).sort()).toEqual(['world/floors-unused', 'world/textures-unused']);
    expect(world({ kit: 'base', floors: [{ type: 'carpet', pts: sq }] }).messages).toEqual([]);
  });

  it('needs texture files in the pack, and floors with three corners', () => {
    expect(codes(world({ kit: 'base', textures: { floor: 'assets/images/nope.png' } }).messages)).toEqual(['file/missing']);
    expect(errors(world({ kit: 'base', floors: [{ type: 'carpet', pts: sq.slice(0, 2) }] }).messages).length).toBe(1);
    expect(errors(world({ kit: 'base', floors: [{ type: 'lava', pts: sq }] }).messages).length).toBe(1);
  });
});

describe('status bar settings', () => {
  const bar = (sb: unknown, hud = 'status_bar') => validatePack(edited('manifest.json', (j) => Object.assign(j, { hud, status_bar: sb })));

  it('a full set passes', () => {
    const r = bar({ panels: [{ type: 'grenade', width: 2 }, { type: 'score', width: 3, label: 'Pts' }, { type: 'ammo', width: 2 }], colors: { digits: '#ffd060', well: '#101010' }, face: { sheet: 'pack-sheet' } });
    // pack-sheet has no healthy animation.
    expect(codes(r.messages)).toEqual(['hud/face-healthy']);
  });

  it('warns about a missing reload or grenade panel, a small button, a panel twice, laser colors, and an unused bar', () => {
    expect(codes(bar({ panels: [{ type: 'health' }] }).messages).sort()).toEqual(['hud/no-grenade', 'hud/no-reload']);
    expect(codes(bar({ panels: [{ type: 'ammo', width: 0.5 }, { type: 'grenade', width: 2 }, { type: 'arms', width: 9 }] }).messages)).toEqual(['hud/small-button']);
    expect(codes(bar({ panels: [{ type: 'ammo' }, { type: 'grenade' }, { type: 'ammo' }] }).messages)).toEqual(['hud/panel-twice']);
    expect(codes(bar({ colors: { label: '#ff0000', plate: '#00ff00' } }).messages)).toEqual(['hud/laser-color', 'hud/laser-color']);
    expect(codes(bar({ colors: {} }, 'overlay').messages)).toEqual(['hud/unused']);
    expect(codes(bar({ face: { sheet: 'nope' } }).messages)).toEqual(['ref/missing']);
  });
});
