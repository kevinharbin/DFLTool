/**
 * Pack files in and out of the browser: the hosted pack index, fetching a pack, decoding its images,
 * handing an edited pack from the editor to the play page (IndexedDB, shared by pages of this site),
 * and a zip download.
 */

export interface IndexEntry {
  id: string;
  path: string;
  files: string[];
}

export type PackFiles = Map<string, Uint8Array>;

export async function fetchIndex(): Promise<IndexEntry[]> {
  const r = await fetch('./packs/index.json', { cache: 'no-cache' });
  return (await r.json()).packs;
}

export async function fetchPack(entry: IndexEntry): Promise<PackFiles> {
  const files: PackFiles = new Map();
  // no-cache: check with the server rather than reuse a cached copy, which a browser or proxy may have re-encoded.
  await Promise.all(
    entry.files.map(async (f) => {
      const r = await fetch(entry.path + f, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`${entry.path + f}: HTTP ${r.status}`);
      files.set(f, new Uint8Array(await r.arrayBuffer()));
    }),
  );
  return files;
}

export const isImage = (f: string) => /\.(png|webp|jpe?g|gif|avif)$/i.test(f);
export const isAudio = (f: string) => /\.(ogg|mp3|wav)$/i.test(f);

/** Decoded images by path; files the browser cannot decode are listed and drawn as nothing. */
export async function decodeImages(files: PackFiles): Promise<{ images: Map<string, ImageBitmap>; broken: string[] }> {
  const images = new Map<string, ImageBitmap>();
  const broken: string[] = [];
  await Promise.all(
    [...files].map(async ([f, b]) => {
      if (!isImage(f)) return;
      try {
        images.set(f, await createImageBitmap(new Blob([b as BlobPart])));
      } catch {
        broken.push(f);
      }
    }),
  );
  return { images, broken };
}

// ---------- Play-testing: the editor stores the pack, the play page reads it ----------

export interface Playtest {
  files: [string, Uint8Array][];
  level: string;
  scene: number;
  /** Shown on the play page. */
  label: string;
}

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const q = indexedDB.open('dfl-editor', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('playtest');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}

export async function savePlaytest(p: Playtest): Promise<void> {
  const d = await db();
  await new Promise<void>((res, rej) => {
    const tx = d.transaction('playtest', 'readwrite');
    tx.objectStore('playtest').put(p, 'current');
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
  d.close();
}

export async function loadPlaytest(): Promise<Playtest | null> {
  const d = await db();
  const p = await new Promise<Playtest | null>((res, rej) => {
    const q = d.transaction('playtest').objectStore('playtest').get('current');
    q.onsuccess = () => res((q.result as Playtest) ?? null);
    q.onerror = () => rej(q.error);
  });
  d.close();
  return p;
}

// ---------- Zip (stored, no compression: the images are compressed already) ----------

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip of the files, each under folder/. */
export function zip(files: PackFiles, folder: string): Blob {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, data] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const n = enc.encode(`${folder}/${name}`);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, n.length, true);
    parts.push(local.buffer as ArrayBuffer, n as BlobPart, data as BlobPart);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, n.length, true);
    c.setUint32(42, offset, true);
    const entry = new Uint8Array(46 + n.length);
    entry.set(new Uint8Array(c.buffer), 0);
    entry.set(n, 46);
    central.push(entry);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((a, e) => a + e.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, central.length, true);
  end.setUint16(10, central.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer as ArrayBuffer], { type: 'application/zip' });
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
