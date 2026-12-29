// Flyers on a path stop at each point long enough to shoot, and bounce (README "Flyers"): at the
// slowest difficulty a drone still shoots from every stop, and the pack check asks for the stops.
import { fileURLToPath } from 'node:url';
import { flyerStop, resolveRules, validatePack, type Pack } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { describe, expect, it } from 'vitest';
import { Game } from '../src/index.ts';
import { FLAT } from '../../schema/test/helpers.ts';

function arena(events: unknown[]): Pack {
  const files = readPackDir(fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url)), { extra: FLAT });
  const level = {
    schema: 1,
    id: 'arena',
    name: 'Arena',
    scenes: [{ id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [...events, { t: 0.5, type: 'hold', until: 'clear', max_hold: 60 }, { t: 60, type: 'end_scene' }] }],
  };
  files.set('levels/arena.json', new TextEncoder().encode(JSON.stringify(level)));
  const r = validatePack(files);
  if (!r.pack) throw new Error(JSON.stringify(r.messages));
  return r.pack;
}
const drone = (dwell?: number, loop?: string) => ({
  t: 0,
  type: 'spawn',
  actor: 'drone',
  at: [0.2, 0.25],
  path: [0.2, 0.5, 0.8].map((x, i) => ({ t: i * 3, x, y: 0.25, ...(dwell ? { dwell } : {}) })),
  ...(loop ? { loop } : {}),
});

describe('flyers stop to shoot', () => {
  const plain = arena([]);
  const def = plain.actors.get('drone')!;
  const stop = flyerStop(def, plain.sheets.get(def.sprite.sheet), resolveRules(plain.rules, null))!;

  it('needs a stop as long as its first or next shot at the slowest difficulty', () => {
    const atk = def.attack!;
    expect(stop).toBeGreaterThanOrEqual(atk.repeat! * 1.25);
    expect(stop).toBeGreaterThanOrEqual(atk.delay * 1.25);
    expect(flyerStop(plain.actors.get('grunt'), undefined, resolveRules(plain.rules, null))).toBeNull();
    expect(flyerStop(plain.actors.get('bird-slate'), undefined, resolveRules(plain.rules, null))).toBeNull();
  });

  it('shoots from every stop on easy, going there and back', () => {
    const g = new Game(arena([drone(stop, 'bounce')]), 'arena', { difficulty: 'easy', unhurt: true });
    const seen = new Set<number>();
    const shots: number[] = [];
    for (let i = 0; i < 55 * 60 && g.phase === 'playing'; i++) {
      g.update(1 / 60);
      const sprites = g.sprites();
      const d = sprites.find((s) => s.id === 'drone');
      for (const s of sprites) if (s.kind === 'projectile' && !seen.has(s.uid)) {
        seen.add(s.uid);
        if (d) shots.push(Math.round((d.box.left + d.box.w / 2) * 10) / 10);
      }
    }
    // Out (0.2, 0.5, 0.8) and back (0.8, 0.5, 0.2): a shot from each stop, each time. A bounce plays the
    // path backwards, so the stop at each end comes twice in a row: two shots there.
    expect(shots.slice(0, 8)).toEqual([0.2, 0.5, 0.8, 0.8, 0.5, 0.2, 0.2, 0.5]);
  });

  it('the pack check asks for the stops and the bounce', () => {
    const codes = (p: unknown[]) => {
      const files = readPackDir(fileURLToPath(new URL('../../../packs/hangar-demo', import.meta.url)), { extra: FLAT });
      files.set('levels/arena.json', new TextEncoder().encode(JSON.stringify({ schema: 1, id: 'arena', name: 'Arena', scenes: [{ id: 'a', background: [{ image: 'assets/images/hangar-far.png' }], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [...p, { t: 9, type: 'end_scene' }] }] })));
      return validatePack(files).messages.filter((m) => m.file === 'levels/arena.json' && m.code !== 'level/unused').map((m) => `${m.code} ${m.path}`);
    };
    expect(codes([drone()])).toEqual(['path/flyer-stop /scenes/0/events/0/path/0/dwell', 'path/flyer-bounce /scenes/0/events/0/loop']);
    expect(codes([drone(stop - 0.5, 'bounce')])).toEqual(['path/flyer-stop /scenes/0/events/0/path/0/dwell']);
    expect(codes([drone(stop, 'bounce')])).toEqual([]);
  });
});
