// The editor's survival helpers: a level made a survival level, its arenas and their points.
import { describe, expect, it } from 'vitest';
import { validatePack } from '@dfl/schema';
import { readPackDir } from '@dfl/schema/node';
import { resolve } from 'node:path';
import { newLevel, levelText, type LevelJ } from '../src/editor/model.ts';
import { addWalkIn, arenaOf, dropWalkIn, moveFrom, movePoint, pointEnd, pushDepth, renameArena, setArena, startSurvival, survivalOf, type SPoint } from '../src/editor/survival.ts';

const level = (): LevelJ => ({ id: 'l', name: 'L', scenes: [{ id: 'a', background: [], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [] }, { id: 'b', background: [], camera: [{ t: 0, x: 0.5, y: 0.5 }], events: [] }] });

describe('editor survival', () => {
  it('makes a level a survival level that the pack check takes, and arenas follow their scenes', () => {
    const l = level();
    startSurvival(l, 'a', 'grunt');
    expect(survivalOf(l)!.arenas.map((a) => a.scene)).toEqual(['a']);
    expect(arenaOf(l, 'a')!.points).toHaveLength(2);
    setArena(l, 'b', true);
    setArena(l, 'b', true);
    expect(survivalOf(l)!.arenas.map((a) => a.scene)).toEqual(['a', 'b']);
    renameArena(l, 'b', 'bay');
    expect(arenaOf(l, 'bay')).toBeTruthy();
    renameArena(l, 'a', undefined);
    expect(survivalOf(l)!.arenas.map((a) => a.scene)).toEqual(['bay']);
    setArena(l, 'bay', false);
    expect(survivalOf(l)!.arenas).toEqual([]);
  });

  it('gives a point a walk-in from the nearer side, moves it whole or from its start, and takes it away', () => {
    const p: SPoint = { at: [0.3, 0.6], depth: 0.4 };
    addWalkIn(p);
    expect(p.at).toEqual([-0.04, 0.6]);
    expect(p.path![0]).toMatchObject({ t: 0, x: -0.04, y: 0.6, depth: 0.4 });
    expect(pointEnd(p)).toEqual({ x: 0.3, y: 0.6, depth: 0.4 });
    movePoint(p, structuredClone(p), 0.1, 0);
    // Its start is off the side of the picture, and stays there.
    expect(p.at).toEqual([-0.04, 0.6]);
    expect(pointEnd(p).x).toBeCloseTo(0.4);
    moveFrom(p, structuredClone(p), 0.05, -0.1);
    expect(p.at).toEqual([0.01, 0.5]);
    expect(p.path![0]).toMatchObject({ x: 0.01, y: 0.5 });
    // On the picture, it moves with the point.
    movePoint(p, structuredClone(p), 0.1, 0);
    expect(p.at).toEqual([0.11, 0.5]);
    expect(pointEnd(p).x).toBeCloseTo(0.5);
    pushDepth(p, 0.1);
    expect(p.depth).toBe(0.5);
    expect(p.path!.every((k) => k.depth === 0.5)).toBe(true);
    dropWalkIn(p);
    expect(p).toEqual({ at: [0.5, 0.6], depth: 0.5 });
  });

  it('a new level made a survival level in the Hangar Demo passes the pack check', () => {
    const dir = resolve(__dirname, '../../../packs/hangar-demo');
    const files = readPackDir(dir);
    const l = newLevel('arena-test', 'Arena test', [{ image: [...files.keys()].find((f) => f.endsWith('.png'))! }]);
    startSurvival(l, l.scenes[0]!.id, 'grunt');
    files.set('levels/arena-test.json', new TextEncoder().encode(levelText(l)));
    const r = validatePack(files);
    expect(r.messages.filter((m) => m.file === 'levels/arena-test.json' && m.severity === 'error')).toEqual([]);
  });
});
