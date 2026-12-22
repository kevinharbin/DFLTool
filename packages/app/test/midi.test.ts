import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readMidi } from '../src/play/midi.ts';
import { patchFor } from '../src/play/music.ts';

const file = (n: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../packs/relay-station/assets/music/${n}.mid`, import.meta.url))));

describe('readMidi', () => {
  it("reads Relay Station's two songs: every note, in time order, through their tempo changes", () => {
    // Counts and lengths as the mido library reads them.
    for (const [n, notes, secs] of [['steel-and-brass', 4792, 186.19], ['flood-the-city', 3687, 255]] as const) {
      const s = readMidi(file(n));
      expect(s.events.filter((e) => e.kind === 'on').length).toBe(notes);
      expect(s.duration).toBeCloseTo(secs, 1);
      expect(s.events.every((e, i) => i === 0 || e.t >= s.events[i - 1]!.t)).toBe(true);
      expect(s.events.some((e) => e.kind === 'on' && e.ch === 9)).toBe(true);
    }
  });

  it('handles running status, a note-on of velocity 0 as a note-off, and pitch bend', () => {
    const track = [0x00, 0x90, 60, 100, 0x60, 60, 0, 0x00, 0xe0, 0x00, 0x60, 0x00, 0xff, 0x2f, 0x00];
    const b = new Uint8Array([...'MThd'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 6, 0, 0, 0, 1, 0, 96], [...'MTrk'].map((c) => c.charCodeAt(0)), [0, 0, 0, track.length], track));
    const s = readMidi(b);
    expect(s.events.map((e) => e.kind)).toEqual(['on', 'off', 'bend']);
    expect(s.events[1]!.t).toBeCloseTo(0.5); // 96 ticks at 120 a minute
    expect((s.events[2] as { value: number }).value).toBeCloseTo(0.5);
  });

  it('has a patch for every General MIDI program', () => {
    for (let p = 0; p < 128; p++) expect(patchFor(p).oscs.length).toBeGreaterThan(0);
  });
});
