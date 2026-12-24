import { CORE_ID, coreNeeds, withCore } from '@dfl/schema';

/**
 * Pack files in and out of the browser: the hosted pack index, fetching a pack and the core library items
 * it uses, decoding its images,
 * handing an edited pack from the editor to the play page (IndexedDB, shared by pages of this site),
 * a zip download, reading a pack from a zip or folder the player picks (Load pack on the play page),
 * and keeping those packs on the device so they open again offline (My packs).
 */

export interface IndexEntry {
  id: string;
  path: string;
  files: string[];
  /** Tagged tutorial in its manifest: listed first until it has been played on this device. */
  tutorial?: boolean;
}

/** The packs in the order the menu shows them: a tutorial first until one has been played, then last. */
export function orderPacks(index: IndexEntry[], tutorialPlayed: boolean): IndexEntry[] {
  const t = index.filter((p) => p.tutorial), rest = index.filter((p) => !p.tutorial);
  return tutorialPlayed ? [...rest, ...t] : [...t, ...rest];
}

export type PackFiles = Map<string, Uint8Array>;

let indexCache: Promise<IndexEntry[]> | null = null;

/** The hosted packs, without the core library (see coreEntry): fetched once per page. */
export async function fetchIndex(): Promise<IndexEntry[]> {
  return (await allEntries()).filter((p) => p.id !== CORE_ID);
}

function allEntries(): Promise<IndexEntry[]> {
  indexCache ??= fetch('./packs/index.json', { cache: 'no-cache' })
    .then((r) => r.json())
    .then((j: { packs: IndexEntry[] }) => j.packs);
  // A failure is not kept: the next call tries again.
  indexCache.catch(() => (indexCache = null));
  return indexCache;
}

/** The core library's entry in the pack index (packs/core), or null if there is none. */
export async function coreEntry(): Promise<IndexEntry | null> {
  return (await allEntries()).find((p) => p.id === CORE_ID) ?? null;
}

/** Core files fetched so far, by path: each is fetched once per page. */
const coreFiles = new Map<string, Promise<Uint8Array>>();

function coreFile(entry: IndexEntry, f: string): Promise<Uint8Array> {
  let p = coreFiles.get(f);
  if (!p) {
    p = fetch(entry.path + f, { cache: 'no-cache' }).then(async (r) => {
      if (!r.ok) throw new Error(`${entry.path + f}: HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    });
    p.catch(() => coreFiles.delete(f));
    coreFiles.set(f, p);
  }
  return p;
}

async function coreSet(entry: IndexEntry, list: string[]): Promise<PackFiles> {
  return new Map(await Promise.all(list.map(async (f) => [f, await coreFile(entry, f)] as [string, Uint8Array])));
}

/** Core's JSON files: what says which item uses what. */
const coreJson = async (entry: IndexEntry) => coreSet(entry, entry.files.filter((f) => f.endsWith('.json')));

/**
 * The pack with the core library items it uses merged in (spec 6.8, The core library), fetched as needed; its own items
 * win. models false: core's 3D models are left out. Without a connection (or a core) the pack is
 * returned as it is: a pack kept on this device holds the core items it used already.
 */
export async function withCoreFetched(files: PackFiles, opts: { models?: boolean } = {}): Promise<PackFiles> {
  let entry: IndexEntry | null;
  try {
    entry = await coreEntry();
  } catch {
    return files;
  }
  if (!entry) return files;
  try {
    const json = await coreJson(entry);
    const need = coreNeeds(files, json, entry.files).filter((f) => opts.models !== false || !isModel(f));
    return withCore(files, await coreSet(entry, need));
  } catch {
    return files;
  }
}

/** The whole core library, for the editor to offer (3D models, sounds and songs left out unless asked for). */
export async function fetchCore(opts: { media?: boolean } = {}): Promise<PackFiles> {
  const entry = await coreEntry().catch(() => null);
  if (!entry) return new Map();
  return coreSet(entry, entry.files.filter((f) => opts.media || !(isModel(f) || isAudio(f) || /\.mid$/i.test(f))));
}

/** Where a pack's file is fetched from: the pack's folder, or the core library's for a core file. */
export async function fileUrl(entry: IndexEntry | null, f: string): Promise<string | null> {
  if (entry?.files.includes(f)) return entry.path + f;
  const core = await coreEntry().catch(() => null);
  return core?.files.includes(f) ? core.path + f : null;
}

/**
 * A hosted pack's own files (withCoreFetched adds the core items it uses). models false: leave out the
 * 3D models (.glb); the play page fetches them only for its 3D actors option.
 */
export async function fetchPack(entry: IndexEntry, opts: { models?: boolean } = {}): Promise<PackFiles> {
  const files: PackFiles = new Map();
  // no-cache: check with the server rather than reuse a cached copy, which a browser or proxy may have re-encoded.
  await Promise.all(
    entry.files.filter((f) => opts.models !== false || !isModel(f)).map(async (f) => {
      const r = await fetch(entry.path + f, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`${entry.path + f}: HTTP ${r.status}`);
      files.set(f, new Uint8Array(await r.arrayBuffer()));
    }),
  );
  return files;
}

export const isImage = (f: string) => /\.(png|webp|jpe?g|gif|avif)$/i.test(f);
export const isModel = (f: string) => /\.glb$/i.test(f);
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

// ---------- My packs: packs the player loaded, kept on this device ----------

/** A kept pack as the pack menu lists it; its files are stored apart, read only when it is opened. */
export interface SavedPack {
  /** The pack's name from its manifest: loading a pack of the same name again replaces it. */
  key: string;
  /** The manifest id (stats are kept by it) and the number of levels; missing on packs kept before these were added. */
  id?: string;
  levels?: number;
  version: string;
  savedAt: number;
  bytes: number;
  preview: Uint8Array | null;
}

function packsDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const q = indexedDB.open('dfl-packs', 1);
    q.onupgradeneeded = () => {
      q.result.createObjectStore('meta', { keyPath: 'key' });
      q.result.createObjectStore('files');
    };
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}

/** Runs one transaction over both stores and resolves with what fn returns once it has committed. */
async function packsTx<T>(mode: IDBTransactionMode, fn: (meta: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await packsDb();
  try {
    return await new Promise<T | undefined>((res, rej) => {
      const tx = d.transaction(['meta', 'files'], mode);
      const r = fn(tx.objectStore('meta'), tx.objectStore('files'));
      tx.oncomplete = () => res(r ? r.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  } finally {
    d.close();
  }
}

/** Keeps a pack on this device, and asks the browser not to clear it when space runs low. */
export async function savePack(files: PackFiles, m: { id: string; name: string; version: string; preview?: string }): Promise<void> {
  const rec: SavedPack = {
    key: m.name,
    id: m.id,
    levels: [...files.keys()].filter((f) => /^levels\/[^/]+\.json$/.test(f)).length,
    version: m.version,
    savedAt: Date.now(),
    bytes: [...files.values()].reduce((n, b) => n + b.length, 0),
    preview: (m.preview && files.get(m.preview)) || null,
  };
  await packsTx('readwrite', (meta, store) => {
    meta.put(rec);
    store.put([...files], rec.key);
  });
  await navigator.storage?.persist?.().catch(() => false);
}

export async function listSaved(): Promise<SavedPack[]> {
  const all = (await packsTx('readonly', (meta) => meta.getAll() as IDBRequest<SavedPack[]>)) ?? [];
  return all.sort((a, b) => a.key.localeCompare(b.key));
}

export async function loadSaved(key: string): Promise<PackFiles | null> {
  const f = await packsTx('readonly', (_, files) => files.get(key) as IDBRequest<[string, Uint8Array][] | undefined>);
  return f ? new Map(f) : null;
}

export async function removeSaved(key: string): Promise<void> {
  await packsTx('readwrite', (meta, files) => {
    meta.delete(key);
    files.delete(key);
  });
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

/** A name in a zip or folder to skip: a folder, hidden files and folders, and macOS's __MACOSX copies. */
const skipName = (name: string) => name.endsWith('/') || name.split('/').some((p) => p.startsWith('.') || p === '__MACOSX');

/**
 * The files in a zip: stored or deflated entries (what the editor's download and the usual zip tools
 * write), read from the central directory. Hidden files and __MACOSX are left out. It throws on a file
 * that is not a zip, or is encrypted or packed some other way.
 */
export async function unzip(bytes: Uint8Array): Promise<PackFiles> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('This is not a zip file.');
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error('This zip is too big (zip64) to open here.');
  const dec = new TextDecoder();
  const files: PackFiles = new Map();
  for (let k = 0; k < count; k++) {
    if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014b50) throw new Error('This zip is damaged.');
    const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true);
    const size = v.getUint32(at + 20, true), nameLen = v.getUint16(at + 28, true);
    const extraLen = v.getUint16(at + 30, true), commentLen = v.getUint16(at + 32, true), local = v.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen)).replace(/\\/g, '/');
    at += 46 + nameLen + extraLen + commentLen;
    if (skipName(name)) continue;
    if (flags & 1) throw new Error(`${name} is encrypted.`);
    if (local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) throw new Error('This zip is damaged.');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    // A cut-off file would otherwise come out short, and fail later as a broken image or bad JSON.
    if (start + size > bytes.length) throw new Error(`This zip is damaged (${name} is cut off).`);
    const data = bytes.subarray(start, start + size);
    if (method === 0) files.set(name, data.slice());
    else if (method === 8) files.set(name, new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
    else throw new Error(`${name} is packed in a way this page cannot read (method ${method}).`);
  }
  return files;
}

/** The files from a folder input (webkitdirectory), named inside the folder picked; hidden files left out. */
export async function readFolder(list: Iterable<File>): Promise<{ files: PackFiles; folder: string }> {
  const files: PackFiles = new Map();
  let folder = 'pack';
  for (const file of list) {
    const parts = file.webkitRelativePath.split('/');
    folder = parts[0] || folder;
    const name = parts.slice(1).join('/');
    if (!name || skipName(name)) continue;
    files.set(name, new Uint8Array(await file.arrayBuffer()));
  }
  return { files, folder };
}
