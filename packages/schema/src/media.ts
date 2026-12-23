/** Reads the pixel size from the header of a PNG, JPEG or WebP file, without decoding it. */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const u32 = (o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
  const u16 = (o: number) => (b[o]! << 8) | b[o + 1]!;
  const le16 = (o: number) => b[o]! | (b[o + 1]! << 8);
  const le24 = (o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
  const ascii = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === 'PNG') return { w: u32(16), h: u32(20) };
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) return null;
      const m = b[o + 1]!;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: u16(o + 5), w: u16(o + 7) };
      o += 2 + u16(o + 2);
    }
    return null;
  }
  if (b.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const chunk = ascii(12, 4);
    if (chunk === 'VP8 ') return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const v = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
      return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { w: le24(24) + 1, h: le24(27) + 1 };
  }
  return null;
}

/** True when the bytes start like the format the extension names. */
export function looksLike(ext: string, b: Uint8Array): boolean {
  const ascii = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  switch (ext) {
    case 'png':
      return b[0] === 0x89 && ascii(1, 3) === 'PNG';
    case 'jpg':
      return b[0] === 0xff && b[1] === 0xd8;
    case 'webp':
      return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP';
    case 'ogg':
      return ascii(0, 4) === 'OggS';
    case 'wav':
      return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE';
    case 'mid':
      return ascii(0, 4) === 'MThd';
    case 'glb':
      return ascii(0, 4) === 'glTF';
    case 'mp3':
      return ascii(0, 3) === 'ID3' || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0);
    default:
      return true;
  }
}

/** What the bytes look like, whatever the file is called; null when unknown. */
export function sniff(b: Uint8Array): { format: string; kind: 'image' | 'audio' | 'other' } | null {
  for (const f of ['png', 'jpg', 'webp', 'ogg', 'wav', 'mp3'] as const) {
    if (looksLike(f, b)) return { format: f, kind: f === 'png' || f === 'jpg' || f === 'webp' ? 'image' : 'audio' };
  }
  if (looksLike('glb', b)) return { format: 'glb', kind: 'other' };
  const ascii = String.fromCharCode(...b.subarray(0, 6));
  if (ascii === 'GIF87a' || ascii === 'GIF89a') return { format: 'gif', kind: 'image' };
  if (b.length >= 12 && String.fromCharCode(...b.subarray(4, 12)) === 'ftypavif') return { format: 'avif', kind: 'image' };
  const head = new TextDecoder().decode(b.subarray(0, 200)).trimStart().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html')) return { format: 'an HTML page', kind: 'other' };
  if (head.startsWith('{') || head.startsWith('[')) return { format: 'JSON', kind: 'other' };
  return null;
}

/** The JSON part of a glTF binary (.glb): its nodes, animations and so on; null when it is not one. */
export function glbJson(b: Uint8Array): { animations?: { name?: string }[]; nodes?: unknown[] } | null {
  if (b.length < 20 || !looksLike('glb', b)) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint32(12, true);
  if (v.getUint32(16, true) !== 0x4e4f534a || 20 + n > b.length) return null;
  try {
    return JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + n)));
  } catch {
    return null;
  }
}
