// The pack as a whole in the editor: a new pack, and campaigns kept in step with levels.
import { fileURLToPath } from 'node:url';
import { validatePack, withCore, type PackFiles } from '@dfl/schema';
import { readFiles } from '@dfl/schema/node';
import { describe, expect, it } from 'vitest';
import { appendLevel, isChain, newPackFiles, relinkChain, newPackProblems, orderLinks, packIdFrom, readCond, removeLevel, renameLevel, writeCond, type Campaign } from '../src/editor/pack-form.ts';

const core = readFiles(fileURLToPath(new URL('../../../packs/core', import.meta.url)));
const json = (f: PackFiles, p: string) => JSON.parse(new TextDecoder().decode(f.get(p)));
const chain = (...levels: string[]): Campaign => ({
  schema: 1,
  id: 'main',
  name: 'Main',
  start: 'n1',
  nodes: levels.map((level, i) => ({ id: `n${i + 1}`, level, ...(i < levels.length - 1 ? { next: [{ to: `n${i + 2}` }] } : { end: true }) })),
});

describe('a new pack', () => {
  it('loads with no problems: a manifest, a campaign, and a first level in it', () => {
    const f = newPackFiles({ name: 'My Pack', id: 'my-pack', author: 'Me', modes: ['one', 'color'], background: [{ image: 'assets/images/hangar-far.png' }] });
    expect([...f.keys()].sort()).toEqual(['levels/level-1.json', 'manifest.json', 'strings/main.json']);
    const r = validatePack(withCore(f, core));
    expect(r.messages.filter((m) => m.severity === 'error')).toEqual([]);
    expect(r.pack).not.toBeNull();
    expect(json(f, 'manifest.json')).toMatchObject({ id: 'my-pack', name: 'My Pack', modes: ['one', 'color'], strings: ['main'] });
    expect(json(f, 'strings/main.json').nodes).toEqual([{ id: 'n1', level: 'level-1', end: true }]);
  });

  it('says what is missing, and makes an id from the name', () => {
    expect(newPackProblems({ name: '', id: 'A b', author: '', modes: [], background: [] })).toHaveLength(4);
    expect(packIdFrom('  Night Shift: Part 2! ')).toBe('night-shift-part-2');
    expect(packIdFrom('!!!')).toBe('my-pack');
  });
});

describe('campaigns follow the levels', () => {
  it('a new level goes at the end, reached from where the campaign ended', () => {
    const c = chain('a', 'b');
    expect(appendLevel(c, 'c')).toBe(true);
    expect(c.nodes.map((n) => [n.id, n.level, n.next?.map((l) => l.to), !!n.end])).toEqual([
      ['n1', 'a', ['n2'], false],
      ['n2', 'b', ['n3'], false],
      ['n3', 'c', undefined, true],
    ]);
    expect(appendLevel(c, 'c')).toBe(false);
  });

  it('a renamed level is renamed in every step that plays it', () => {
    const c = chain('a', 'b', 'a');
    expect(renameLevel(c, 'a', 'z')).toBe(true);
    expect(c.nodes.map((n) => n.level)).toEqual(['z', 'b', 'z']);
  });

  it('a deleted level: links go on past it, keeping their conditions', () => {
    const c = chain('a', 'b', 'c');
    c.nodes[0]!.next = [{ to: 'n2', when: { score_at_least: 500 } }, { to: 'n3' }];
    expect(removeLevel(c, 'b')).toBe(true);
    expect(c.nodes.map((n) => n.id)).toEqual(['n1', 'n3']);
    // Both links now lead to n3; they differ in condition, so both stay.
    expect(c.nodes[0]!.next).toEqual([{ to: 'n3', when: { score_at_least: 500 } }, { to: 'n3' }]);
    // The first level: the campaign starts at the next.
    const d = chain('a', 'b');
    removeLevel(d, 'a');
    expect(d.start).toBe('n2');
    // The last: the one before ends the campaign.
    const e = chain('a', 'b');
    removeLevel(e, 'b');
    expect(e.nodes).toEqual([{ id: 'n1', level: 'a', end: true }]);
    // A campaign's only level cannot go.
    expect(removeLevel(chain('a'), 'a')).toBe(false);
  });

  it('conditions: the simple ones are edited, a combined one is kept as it is', () => {
    expect(readCond(undefined)).toEqual({ kind: 'always' });
    expect(readCond({ score_at_least: 900 })).toEqual({ kind: 'score', n: 900 });
    expect(readCond({ choice: { id: 'fork', target: 'left' } })).toEqual({ kind: 'choice', id: 'fork', target: 'left' });
    const all = { all: [{ flag: 'x' }, { health_at_least: 50 }] };
    expect(readCond(all)).toEqual({ kind: 'combined' });
    expect(writeCond({ kind: 'combined' }, all)).toBe(all);
    expect(writeCond({ kind: 'health', n: 140 })).toEqual({ health_at_least: 100 });
    expect(writeCond({ kind: 'always' })).toBeUndefined();
  });
});

describe('ways on', () => {
  it('those with a condition go before the plain one', () => {
    const c = chain('a', 'b', 'c');
    c.nodes[0]!.next = [{ to: 'n2' }, { to: 'n3', when: { flag: 'x' } }];
    orderLinks(c);
    expect(c.nodes[0]!.next).toEqual([{ to: 'n3', when: { flag: 'x' } }, { to: 'n2' }]);
  });
});

describe('level order', () => {
  it('a plain run of levels plays in its list order; moving a step relinks it', () => {
    const c = chain('a', 'b', 'c');
    expect(isChain(c)).toBe(true);
    [c.nodes[0], c.nodes[1]] = [c.nodes[1]!, c.nodes[0]!];
    relinkChain(c);
    expect(c.start).toBe('n2');
    expect(c.nodes.map((n) => [n.level, n.next?.[0]?.to ?? 'end'])).toEqual([['b', 'n1'], ['a', 'n3'], ['c', 'end']]);
    expect(isChain(c)).toBe(true);
  });

  it('a campaign that branches is not a plain run', () => {
    const c = chain('a', 'b', 'c');
    c.nodes[0]!.next = [{ to: 'n3', when: { score_at_least: 1 } }, { to: 'n2' }];
    expect(isChain(c)).toBe(false);
    expect(isChain({ ...chain('a', 'b'), start: 'n2' })).toBe(false);
  });
});
