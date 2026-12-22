// Reads a Standard MIDI File (format 0 or 1) into one list of timed channel events, for the music player
// (music.ts). Tempo changes from any track are applied, so each event has its time in seconds.

export type MidiEvent =
  | { t: number; ch: number; kind: 'on'; note: number; vel: number }
  | { t: number; ch: number; kind: 'off'; note: number }
  | { t: number; ch: number; kind: 'cc'; cc: number; value: number }
  | { t: number; ch: number; kind: 'program'; program: number }
  /** Pitch bend, -1 to 1 of the channel's bend range. */
  | { t: number; ch: number; kind: 'bend'; value: number };

export interface Song {
  events: MidiEvent[];
  /** Seconds from the start to the last event or track end. */
  duration: number;
}

type Untimed = MidiEvent extends infer E ? (E extends MidiEvent ? Omit<E, 't'> : never) : never;
type Raw = { tick: number; order: number; ev?: Untimed; tempo?: number };

export function readMidi(b: Uint8Array): Song {
  let p = 0;
  const str = (n: number) => String.fromCharCode(...b.subarray(p, p + n));
  const u32 = () => ((b[p++]! << 24) | (b[p++]! << 16) | (b[p++]! << 8) | b[p++]!) >>> 0;
  const u16 = () => (b[p++]! << 8) | b[p++]!;
  const vlq = () => {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const c = b[p++]!;
      v = (v << 7) | (c & 0x7f);
      if (!(c & 0x80)) break;
    }
    return v;
  };
  if (str(4) !== 'MThd') throw new Error('not a MIDI file');
  p = 4;
  const hdrLen = u32();
  const format = u16(), tracks = u16(), division = u16();
  p = 8 + hdrLen;
  if (format > 1) throw new Error(`MIDI format ${format} is not supported`);
  // Ticks a beat; or, for SMPTE timing, frames a second times ticks a frame, with no tempo.
  const smpte = (division & 0x8000) !== 0;
  const tpb = division || 96;
  const smpteSpt = smpte ? 1 / ((256 - (division >> 8)) * (division & 0xff || 1)) : 0;
  const raw: Raw[] = [];
  let order = 0;
  let end = 0;
  for (let tr = 0; tr < tracks && p + 8 <= b.length; tr++) {
    const id = str(4);
    p += 4;
    const len = u32();
    const stop = Math.min(b.length, p + len);
    if (id !== 'MTrk') {
      p = stop;
      continue;
    }
    let tick = 0, status = 0;
    while (p < stop) {
      tick += vlq();
      let s = b[p]!;
      if (s & 0x80) p++;
      else s = status; // running status
      if (s === 0xff) {
        const type = b[p++]!, n = vlq();
        if (type === 0x51 && n === 3) raw.push({ tick, order: order++, tempo: ((b[p]! << 16) | (b[p + 1]! << 8) | b[p + 2]!) / 1e6 });
        p += n;
        if (type === 0x2f) break;
        continue;
      }
      if (s === 0xf0 || s === 0xf7) {
        p += vlq();
        continue;
      }
      status = s;
      const ch = s & 0x0f, hi = s & 0xf0;
      const a = b[p++]!;
      const two = hi !== 0xc0 && hi !== 0xd0;
      const c = two ? b[p++]! : 0;
      const ev: Untimed | null =
        hi === 0x90 && c > 0 ? { ch, kind: 'on', note: a, vel: c }
        : hi === 0x80 || hi === 0x90 ? { ch, kind: 'off', note: a }
        : hi === 0xb0 ? { ch, kind: 'cc', cc: a, value: c }
        : hi === 0xc0 ? { ch, kind: 'program', program: a }
        : hi === 0xe0 ? { ch, kind: 'bend', value: Math.max(-1, ((c << 7) | a) / 8192 - 1) }
        : null;
      if (ev) raw.push({ tick, order: order++, ev });
    }
    end = Math.max(end, tick);
    p = stop;
  }
  raw.sort((x, y) => x.tick - y.tick || x.order - y.order);
  // Ticks to seconds through the tempo map (120 beats a minute until the first tempo).
  let spt = smpte ? smpteSpt : 0.5 / tpb, lastTick = 0, lastT = 0;
  const at = (tick: number) => lastT + (tick - lastTick) * spt;
  const events: MidiEvent[] = [];
  for (const r of raw) {
    if (r.tempo !== undefined) {
      lastT = at(r.tick);
      lastTick = r.tick;
      if (!smpte) spt = r.tempo / tpb;
    } else events.push({ ...r.ev!, t: at(r.tick) } as MidiEvent);
  }
  return { events, duration: Math.max(at(end), events.at(-1)?.t ?? 0) };
}
