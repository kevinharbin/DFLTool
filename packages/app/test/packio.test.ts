import { deflateRawSync } from 'node:zlib';
import { packRoot } from '@dfl/schema';
import { describe, expect, it } from 'vitest';
import { orderPacks, unzip, zip } from '../src/packio.ts';

const enc = new TextEncoder();
const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

/** A zip with deflated entries, as zip tools write: local headers, data, central directory, end record. */
function deflatedZip(entries: [string, string][]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, body] of entries) {
    const n = enc.encode(name), raw = enc.encode(body), data = new Uint8Array(deflateRawSync(raw));
    const l = new DataView(new ArrayBuffer(30));
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(8, 8, true);
    l.setUint32(18, data.length, true);
    l.setUint32(22, raw.length, true);
    l.setUint16(26, n.length, true);
    parts.push(new Uint8Array(l.buffer), n, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(10, 8, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, raw.length, true);
    c.setUint16(28, n.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((a, e) => a + e.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of all) out.set(p, (at += p.length) - p.length);
  return out;
}

describe('unzip (Load pack)', () => {
  it("reads back the editor's own download, its folder found by packRoot", async () => {
    const files = new Map([['manifest.json', enc.encode('{"id":"mine"}')], ['levels/a.json', enc.encode('{}')], ['assets/x.png', new Uint8Array([137, 80, 78, 71, 0, 255])]]);
    const out = packRoot(await unzip(new Uint8Array(await zip(files, 'mine').arrayBuffer())));
    expect([...out.keys()].sort()).toEqual(['assets/x.png', 'levels/a.json', 'manifest.json']);
    expect([...out.get('assets/x.png')!]).toEqual([137, 80, 78, 71, 0, 255]);
    expect(text(out.get('manifest.json'))).toBe('{"id":"mine"}');
  });

  it('inflates deflated entries and leaves out folders, hidden files and __MACOSX', async () => {
    const big = 'level '.repeat(500);
    const out = await unzip(deflatedZip([['pack/', ''], ['pack/manifest.json', '{"a":1}'], ['pack/levels/l.json', big], ['pack/.DS_Store', 'x'], ['__MACOSX/pack/._manifest.json', 'x']]));
    expect([...out.keys()].sort()).toEqual(['pack/levels/l.json', 'pack/manifest.json']);
    expect(text(out.get('pack/levels/l.json'))).toBe(big);
  });

  it('says so when the file is not a zip', async () => {
    await expect(unzip(enc.encode('not a zip at all, just some text that goes on for a while'))).rejects.toThrow('not a zip');
  });
});

describe('orderPacks', () => {
  const e = (id: string, tutorial?: boolean) => ({ id, path: `packs/${id}/`, files: [], ...(tutorial ? { tutorial } : {}) });
  const idx = [e('alpha'), e('basic', true), e('zulu')];
  it('lists a tutorial first until it has been played, then last', () => {
    expect(orderPacks(idx, false).map((p) => p.id)).toEqual(['basic', 'alpha', 'zulu']);
    expect(orderPacks(idx, true).map((p) => p.id)).toEqual(['alpha', 'zulu', 'basic']);
  });
});
