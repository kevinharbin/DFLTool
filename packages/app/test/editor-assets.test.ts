// Adding a designer's own files from the editor: where they go, their credit, and a sound's id.
import { describe, expect, it } from 'vitest';
import { addAsset, assetKind, assetPath, baseId, readJson, tintShare, validAssetPath } from '../src/editor/assets.ts';

const enc = new TextEncoder(), dec = new TextDecoder();
const json = (v: unknown) => enc.encode(JSON.stringify(v));
const read = (f: Map<string, Uint8Array>, p: string) => JSON.parse(dec.decode(f.get(p)));
const credit = { author: 'Me', license: 'CC0-1.0', origin: 'human' as const };

describe('adding files to a pack', () => {
  it('puts each type in its folder, with its name made an id', () => {
    expect(assetPath('My Boom!.OGG')).toBe('assets/audio/my_boom.ogg');
    expect(assetPath('C:\\art\\Big Wall.jpeg')).toBe('assets/images/big_wall.jpg');
    expect(assetPath('robot.glb')).toBe('assets/models/robot.glb');
    expect(assetPath('notes.txt')).toBeNull();
    expect(assetKind('x.webp')).toBe('image');
    expect(baseId('---.png')).toBe('file');
    // Where Add file may write: under assets/, id-like names, a type the pack takes (.jpeg is written .jpg).
    expect(['assets/images/a.png', 'assets/x/y_2/z-3.glb'].map(validAssetPath)).toEqual([true, true]);
    expect(['images/a.png', 'assets/A.png', 'assets/a.jpeg', 'assets/../a.png', 'assets/a.txt'].map(validAssetPath)).toEqual([false, false, false, false, false]);
  });

  it('reads a pack file as JSON, or null when it is missing or broken', () => {
    const files = new Map([['a.json', enc.encode('{"x":1}')], ['b.json', enc.encode('{')]]);
    expect([readJson(files, 'a.json'), readJson(files, 'b.json'), readJson(files, 'c.json')]).toEqual([{ x: 1 }, null, null]);
  });

  it('lists the file in the manifest with its credit, once, and gives a sound an id', () => {
    const files = new Map([['manifest.json', json({ id: 'p', assets: [{ file: 'assets/audio/boom.ogg', license: 'x', author: 'old' }] })]]);
    const changed = addAsset(files, 'assets/audio/boom.ogg', new Uint8Array([1]), { ...credit, source: 'my recorder' }, 'boom');
    expect(changed).toEqual(['assets/audio/boom.ogg', 'manifest.json', 'assets/audio.json']);
    expect(read(files, 'manifest.json').assets).toEqual([{ file: 'assets/audio/boom.ogg', license: 'CC0-1.0', author: 'Me', origin: 'human', source: 'my recorder' }]);
    expect(read(files, 'assets/audio.json')).toEqual({ schema: 1, id: 'audio', sfx: { boom: { file: 'assets/audio/boom.ogg' } } });
    addAsset(files, 'assets/images/wall.png', new Uint8Array([2]), credit);
    expect(read(files, 'manifest.json').assets).toHaveLength(2);
    expect(Object.keys(read(files, 'assets/audio.json').sfx)).toEqual(['boom']);
  });

  it('measures how much of a picture is strong red or green, leaving out clear pixels', () => {
    const px = (r: number, g: number, b: number, a = 255) => [r, g, b, a];
    const img = new Uint8Array([...px(220, 40, 40), ...px(40, 220, 40), ...px(90, 90, 90), ...px(90, 90, 90), ...px(255, 0, 0, 0)]);
    expect(tintShare(img)).toEqual({ red: 0.25, green: 0.25 });
  });
});
