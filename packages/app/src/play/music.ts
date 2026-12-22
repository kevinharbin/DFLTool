// Plays a pack's MIDI music with a small built-in synth, in the spirit of the FM sound cards these tracks
// were written for: a patch of a few oscillators, a filter and an envelope for each family of General MIDI
// instruments, and a drum kit made from tones and noise. No samples, so a pack carries only its MIDI file.
import type { MidiEvent, Song } from './midi.ts';

type Osc = { type: OscillatorType; mul?: number; detune?: number; gain: number };
interface Patch {
  oscs: Osc[];
  /** Low-pass cutoff (Hz) of the channel's filter. */
  cutoff: number;
  /** Attack, decay, release (s); sustain level (0 to 1). */
  a: number;
  d: number;
  s: number;
  r: number;
  /** Through a soft clipper first: an overdriven guitar. */
  drive?: boolean;
  gain: number;
}

const P = (oscs: Osc[], cutoff: number, a: number, d: number, s: number, r: number, more: Partial<Patch> = {}): Patch => ({ oscs, cutoff, a, d, s, r, gain: 1, ...more });
const saw2 = (cents: number, gain = 0.5): Osc[] => [{ type: 'sawtooth', detune: -cents, gain }, { type: 'sawtooth', detune: cents, gain }];

/** The patch for a General MIDI program (0 to 127). */
export function patchFor(program: number): Patch {
  const f = program >> 3;
  if (program >= 29 && program <= 31) return P([...saw2(7, 0.45), { type: 'square', mul: 0.5, gain: 0.25 }], 2800, 0.005, 0.3, 0.75, 0.12, { drive: true, gain: 0.8 });
  if (program === 28) return P([{ type: 'sawtooth', gain: 0.8 }], 1300, 0.003, 0.15, 0, 0.08);
  if (program === 80) return P([{ type: 'square', gain: 0.55 }], 3600, 0.005, 0.2, 0.8, 0.1);
  if (program === 81) return P(saw2(4), 3600, 0.005, 0.2, 0.8, 0.1);
  if (program === 55) return P(saw2(8), 2400, 0.003, 0.35, 0, 0.2);
  switch (f) {
    case 0: return P([{ type: 'triangle', gain: 0.8 }, { type: 'sine', mul: 2, gain: 0.3 }], 4000, 0.004, 1.4, 0.12, 0.3);
    case 1: return P([{ type: 'sine', gain: 0.8 }, { type: 'sine', mul: 4, gain: 0.2 }], 6000, 0.002, 0.7, 0, 0.4);
    case 2: return P([{ type: 'square', gain: 0.35 }, { type: 'sine', mul: 2, gain: 0.3 }], 3000, 0.01, 0.1, 0.9, 0.08);
    case 3: return P([{ type: 'sawtooth', gain: 0.7 }], 2400, 0.004, 0.5, 0.2, 0.2);
    case 4: return P([{ type: 'sawtooth', gain: 0.55 }, { type: 'sine', gain: 0.8 }], 750, 0.004, 0.4, 0.55, 0.1, { gain: 1.1 });
    case 5: return P(saw2(6), 2600, 0.12, 0.3, 0.8, 0.35);
    case 6: return program >= 52 ? P([{ type: 'triangle', gain: 0.7 }, { type: 'sine', mul: 2, gain: 0.25 }], 2000, 0.2, 0.3, 0.9, 0.5) : P(saw2(7), 2400, 0.18, 0.3, 0.8, 0.5);
    case 7: return P(saw2(5), 1900, 0.04, 0.3, 0.75, 0.15);
    case 8: return P([{ type: 'square', gain: 0.45 }, { type: 'sawtooth', gain: 0.25 }], 2200, 0.03, 0.2, 0.8, 0.1);
    case 9: return P([{ type: 'triangle', gain: 0.8 }, { type: 'sine', mul: 2, gain: 0.15 }], 3500, 0.04, 0.2, 0.85, 0.12);
    case 10: return P([{ type: 'sawtooth', gain: 0.45 }, { type: 'square', mul: 0.5, gain: 0.25 }], 3200, 0.005, 0.2, 0.8, 0.12);
    case 11: return P([...saw2(10, 0.4), { type: 'triangle', mul: 0.5, gain: 0.3 }], 1400, 0.4, 1, 0.8, 0.8, { gain: 0.8 });
    case 12: return P([{ type: 'triangle', gain: 0.6 }, { type: 'sine', mul: 2.01, gain: 0.3 }], 2500, 0.2, 0.6, 0.7, 0.8, { gain: 0.8 });
    case 13: return P([{ type: 'sawtooth', gain: 0.6 }], 2600, 0.004, 0.4, 0.1, 0.2);
    case 14: return P([{ type: 'sine', gain: 0.9 }], 4000, 0.002, 0.3, 0, 0.15);
    default: return P([{ type: 'sawtooth', gain: 0.5 }], 900, 0.01, 0.3, 0, 0.2, { gain: 0.5 });
  }
}

interface Channel {
  program: number;
  volume: number;
  expression: number;
  /** Bend range in semitones (RPN 0), and the bend now (-1 to 1). */
  range: number;
  bend: number;
  rpn: [number, number];
  /** Notes go into input; then the patch's drive (when it has one) and filter, one for the whole channel. */
  input: GainNode;
  shaper: WaveShaperNode;
  filter: BiquadFilterNode;
  /** Whether input goes through the drive now (null: not wired yet). */
  driven: boolean | null;
  gain: GainNode;
  pan: StereoPannerNode;
}

interface Voice {
  ch: number;
  note: number;
  oscs: { o: OscillatorNode; detune: number }[];
  env: GainNode;
  start: number;
  /** When released (or ends by itself), the time it is silent. */
  done: number;
  released: boolean;
  release: number;
  /** Its nodes, taken off the graph once it is silent (sweep): Chrome keeps working on nodes left connected. */
  parts: AudioNode[];
}

/** Most voices sounding at once; the oldest goes first. */
const MAX_VOICES = 28;
/** How far ahead events are handed to the audio clock (s), and how often (ms). */
const AHEAD = 0.35, TICK = 60;
/** The gap before a song starts again (s). */
const LOOP_GAP = 1.5;

export class MusicPlayer {
  private readonly master: GainNode;
  private channels: Channel[] = [];
  private voices: Voice[] = [];
  /** Every voice not yet taken off the graph, sounding or not. */
  private wired: Voice[] = [];
  /** Drum hits handed to the audio clock: stopped on a pause or stop. */
  private hits: { src: AudioBufferSourceNode; end: number }[] = [];
  /** Drum samples by kind, and the shared velocity steps they play through. */
  private samples = new Map<string, AudioBuffer>();
  private steps: GainNode[] = [];
  private song: Song | null = null;
  /** Where in the song play starts, and starts again when it loops (s): a song's intro can be skipped. */
  private from = 0;
  private next = 0;
  /** Audio-clock time of the song's start, and where it was when paused. */
  private t0 = 0;
  private pausedAt: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private static drive: Float32Array<ArrayBuffer> | null = null;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode, private readonly base = 0.35) {
    this.master = ctx.createGain();
    this.master.gain.value = base;
    this.master.connect(out);
  }

  get playing(): boolean {
    return !!this.song && this.pausedAt === null;
  }

  /** Starts a song from its beginning at a volume (0 to 1, the song's own); it loops until stopped. */
  play(song: Song, volume = 1, from = 0) {
    this.stop();
    this.master.gain.setValueAtTime(this.base * volume, this.ctx.currentTime);
    this.song = song;
    this.from = Math.min(Math.max(0, from), song.duration);
    this.reset();
    this.t0 = this.ctx.currentTime + 0.1 - this.from;
    this.seek(this.t0 + this.from);
    this.pausedAt = null;
    this.timer = setInterval(() => this.pump(), TICK);
    this.pump();
  }

  /**
   * Renders the first seconds of a song into an offline context, all at once (for previews and checks):
   * the timer that feeds a live context does not run there.
   */
  static async render(song: Song, seconds: number, volume = 1, from = 0, rate = 44100): Promise<AudioBuffer> {
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
    const m = new MusicPlayer(ctx, ctx.destination, 0.35 * volume);
    m.song = song;
    m.reset();
    // Shifted so the start point plays at 0.
    if (from) song = { duration: song.duration - from, events: song.events.filter((e) => e.t >= from || (e.kind !== 'on' && e.kind !== 'off')).map((e) => ({ ...e, t: Math.max(0, e.t - from) })) };
    // As the live player does: hand over the events a little ahead, and take finished notes off the graph.
    let i = 0;
    const feed = (until: number) => {
      for (; i < song.events.length && song.events[i]!.t < Math.min(until, seconds); i++) m.apply(song.events[i]!, song.events[i]!.t);
    };
    feed(0.5);
    for (let t = 0.25; t < seconds; t += 0.25)
      void ctx.suspend(t).then(() => {
        m.sweep(t);
        feed(t + 0.5);
        return ctx.resume();
      });
    return ctx.startRendering();
  }

  pause() {
    if (!this.song || this.pausedAt !== null) return;
    this.pausedAt = this.ctx.currentTime - this.t0;
    this.halt(0.05);
    // Events already handed over past the pause point are dropped by halt; play on from the pause point.
    this.next = this.song.events.findIndex((e) => e.t >= this.pausedAt!);
    if (this.next < 0) this.next = this.song.events.length;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  resume() {
    if (!this.song || this.pausedAt === null) return;
    this.t0 = this.ctx.currentTime + 0.05 - this.pausedAt;
    this.pausedAt = null;
    this.timer = setInterval(() => this.pump(), TICK);
    this.pump();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.halt(0.15);
    this.song = null;
    this.pausedAt = null;
  }

  /** Fades every voice out over about fade seconds. */
  private halt(fade: number) {
    const now = this.ctx.currentTime;
    for (const v of this.voices) {
      v.done = Math.min(v.done, now + fade * 2);
      hold(v.env.gain, now);
      v.env.gain.setTargetAtTime(0, now, fade / 3);
      for (const { o } of v.oscs) {
        try {
          o.stop(now + fade * 2);
        } catch {
          /* already stopped */
        }
      }
    }
    this.voices = [];
    for (const h of this.hits) {
      try {
        h.src.stop(now + fade);
      } catch {
        /* already stopped */
      }
    }
    this.hits = [];
  }

  /**
   * Gets ready to play from the start point: the settings before it (instruments, volumes, pan, bend) are
   * applied at time at, its notes skipped, and play goes on from the first event at or after it.
   */
  private seek(at: number) {
    const s = this.song!;
    let i = 0;
    for (; i < s.events.length && s.events[i]!.t < this.from; i++) {
      const e = s.events[i]!;
      if (e.kind !== 'on' && e.kind !== 'off') this.apply(e, at);
    }
    this.next = i;
  }

  /** Takes voices silent since a moment before now off the graph. */
  private sweep(now: number) {
    this.wired = this.wired.filter((v) => {
      if (v.done + 0.1 > now) return true;
      for (const n of v.parts) n.disconnect();
      return false;
    });
  }

  private reset() {
    for (const c of this.channels) for (const n of [c.input, c.shaper, c.filter, c.gain, c.pan]) n.disconnect();
    this.channels = Array.from({ length: 16 }, (_, i) => {
      const ctx = this.ctx;
      const input = ctx.createGain(), shaper = ctx.createWaveShaper(), filter = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
      shaper.curve = MusicPlayer.drive ??= driveCurve();
      filter.type = 'lowpass';
      filter.Q.value = 0.8;
      shaper.connect(filter);
      filter.connect(gain).connect(pan).connect(this.master);
      const c: Channel = { program: 0, volume: 100, expression: 127, range: 2, bend: 0, rpn: [127, 127], input, shaper, filter, driven: null, gain, pan };
      if (i === 9) {
        input.connect(gain); // drums skip the channel filter
        this.steps = [];
      }
      else this.patch(c, ctx.currentTime);
      this.level(c, ctx.currentTime);
      return c;
    });
  }

  /** Sets the channel's drive and filter for its program. */
  private patch(c: Channel, t: number) {
    const p = patchFor(c.program);
    if (c.driven !== !!p.drive) {
      c.input.disconnect();
      c.input.connect(p.drive ? c.shaper : c.filter);
      c.driven = !!p.drive;
    }
    c.filter.frequency.setValueAtTime(p.cutoff, t);
  }

  private level(c: Channel, t: number) {
    c.gain.gain.setValueAtTime((c.volume / 127) ** 2 * (c.expression / 127) ** 2, t);
  }

  /** Hands the audio clock every event due in the next AHEAD seconds. */
  private pump() {
    const s = this.song;
    if (!s || this.pausedAt !== null) return;
    const horizon = this.ctx.currentTime + AHEAD;
    for (;;) {
      if (this.next >= s.events.length) {
        // The end: start over from the start point after a short gap, with the channels as there.
        const end = this.t0 + s.duration + LOOP_GAP;
        if (end > horizon) break;
        this.t0 = end - this.from;
        for (const c of this.channels) Object.assign(c, { bend: 0, range: 2 });
        this.seek(end);
        continue;
      }
      const e = s.events[this.next]!;
      const t = this.t0 + e.t;
      if (t > horizon) break;
      this.next++;
      this.apply(e, Math.max(t, this.ctx.currentTime));
    }
    const now = this.ctx.currentTime;
    this.voices = this.voices.filter((v) => v.done > now);
    this.sweep(now);
    this.hits = this.hits.filter((h) => h.end > now);
  }

  private apply(e: MidiEvent, t: number) {
    const c = this.channels[e.ch]!;
    switch (e.kind) {
      case 'on':
        if (e.ch === 9) this.drum(e.note, e.vel, t, c);
        else this.noteOn(e.ch, e.note, e.vel, t, c);
        break;
      case 'off':
        for (const v of this.voices) if (v.ch === e.ch && v.note === e.note && !v.released) this.release(v, t);
        break;
      case 'program':
        c.program = e.program;
        if (e.ch !== 9) this.patch(c, t);
        break;
      case 'bend':
        c.bend = e.value;
        for (const v of this.voices) if (v.ch === e.ch) for (const o of v.oscs) o.o.detune.setValueAtTime(o.detune + c.bend * c.range * 100, t);
        break;
      case 'cc':
        if (e.cc === 7 || e.cc === 11) {
          if (e.cc === 7) c.volume = e.value;
          else c.expression = e.value;
          this.level(c, t);
        }
        else if (e.cc === 10) c.pan.pan.setValueAtTime(Math.max(-1, (e.value - 64) / 63), t);
        else if (e.cc === 101) c.rpn[0] = e.value;
        else if (e.cc === 100) c.rpn[1] = e.value;
        else if (e.cc === 6 && c.rpn[0] === 0 && c.rpn[1] === 0) c.range = Math.min(24, e.value);
        else if (e.cc === 121) {
          Object.assign(c, { expression: 127, bend: 0 });
          this.level(c, t);
        }
        else if (e.cc === 120 || e.cc === 123) for (const v of this.voices) if (v.ch === e.ch && !v.released) this.release(v, t);
        break;
    }
  }

  /**
   * Makes room for a note starting at t: voices silent by then are dropped, and past MAX_VOICES the one that
   * goes quiet soonest (else the oldest) is cut at t. Everything is in audio-clock time, as notes are
   * handed over ahead of time: a voice cut "now" would be one that has not started yet.
   */
  private room(t: number) {
    this.voices = this.voices.filter((v) => v.done > t);
    if (this.voices.length < MAX_VOICES) return;
    let k = 0;
    for (let i = 1; i < this.voices.length; i++) {
      const a = this.voices[i]!, b = this.voices[k]!;
      if (a.done < b.done || (a.done === b.done && a.start < b.start)) k = i;
    }
    const [v] = this.voices.splice(k, 1);
    v!.done = t + 0.05;
    hold(v!.env.gain, t);
    v!.env.gain.setTargetAtTime(0, t, 0.01);
    for (const { o } of v!.oscs) {
      try {
        o.stop(t + 0.05);
      } catch {
        /* already stopped */
      }
    }
  }

  private noteOn(ch: number, note: number, vel: number, t: number, c: Channel) {
    this.room(t);
    const p = patchFor(c.program);
    const ctx = this.ctx;
    const freq = 440 * 2 ** ((note - 69) / 12);
    const env = ctx.createGain();
    // The oscillators' own gains fold into the envelope: the first one sets it, the others are scaled to it.
    const lead = p.oscs[0]!.gain;
    const peak = p.gain * lead * (vel / 127) ** 1.5 * 0.5;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + p.a);
    env.gain.setTargetAtTime(peak * p.s, t + p.a, p.d / 3);
    env.connect(c.input);
    const bend = c.bend * c.range * 100;
    const parts: AudioNode[] = [env];
    const oscs = p.oscs.map((s) => {
      const o = ctx.createOscillator();
      o.type = s.type;
      o.frequency.value = freq * (s.mul ?? 1);
      o.detune.value = (s.detune ?? 0) + bend;
      let g: GainNode | null = null;
      if (s.gain === lead) o.connect(env);
      else {
        g = ctx.createGain();
        g.gain.value = s.gain / lead;
        o.connect(g).connect(env);
      }
      o.start(t);
      parts.push(o);
      if (g) parts.push(g);
      return { o, detune: s.detune ?? 0 };
    });
    // A sound that dies away by itself (no sustain) ends on its own after its decay.
    const selfEnd = p.s === 0 ? t + p.a + p.d * 1.5 : Infinity;
    const v: Voice = { ch, note, oscs, env, start: t, done: selfEnd, released: false, release: p.r, parts };
    this.wired.push(v);
    if (selfEnd !== Infinity) for (const { o } of oscs) o.stop(selfEnd + 0.05);
    this.voices.push(v);
  }

  private release(v: Voice, t: number) {
    v.released = true;
    hold(v.env.gain, t);
    v.env.gain.setTargetAtTime(0, t, v.release / 3);
    const end = t + v.release * 1.5;
    if (end < v.done) {
      v.done = end;
      for (const { o } of v.oscs) {
        try {
          o.stop(end + 0.05);
        } catch {
          /* already stopped */
        }
      }
    }
  }

  /**
   * One hit of the drum kit (General MIDI channel 10): a sample made once (drumSample) played through one of
   * the shared velocity steps, so a hit is a single node that frees itself when done.
   */
  private drum(note: number, vel: number, t: number, c: Channel) {
    const key = drumKind(note);
    let buf = this.samples.get(key);
    if (!buf) this.samples.set(key, (buf = drumSample(this.ctx, key)));
    const step = Math.min(VEL_STEPS - 1, Math.floor((vel / 128) * VEL_STEPS));
    let g = this.steps[step];
    if (!g) {
      g = this.steps[step] = this.ctx.createGain();
      g.gain.value = ((step + 0.5) / VEL_STEPS) ** 1.5 * 0.55;
      g.connect(c.input);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(g);
    src.start(t);
    this.hits.push({ src, end: t + buf.duration });
  }
}


/** Holds a value where it is at time t, dropping later changes (cancelAndHoldAtTime where there is one). */
function hold(p: AudioParam, t: number) {
  const q = p as AudioParam & { cancelAndHoldAtTime?: (t: number) => void };
  if (q.cancelAndHoldAtTime) q.cancelAndHoldAtTime(t);
  else {
    q.cancelScheduledValues(t);
    q.setValueAtTime(q.value, t);
  }
}

/** Velocity steps for drum hits. */
const VEL_STEPS = 12;

/** The kind of drum sound a General MIDI drum note makes (toms by their own pitch). */
export function drumKind(note: number): string {
  if (note === 35 || note === 36) return 'kick';
  if (note === 38 || note === 40 || note === 39) return 'snare';
  if (note === 37) return 'rim';
  if (note === 42 || note === 44) return 'hat';
  if (note === 46) return 'openhat';
  if ([41, 43, 45, 47, 48, 50].includes(note)) return `tom${note}`;
  if (note === 49 || note === 57 || note === 52) return 'crash';
  if (note === 55) return 'splash';
  if (note === 51 || note === 59 || note === 53) return 'ride';
  return 'tick';
}

/** A drum sound, worked out sample by sample: a falling tone and noise through simple filters. */
export function drumSample(ctx: BaseAudioContext, kind: string): AudioBuffer {
  const sr = ctx.sampleRate;
  const spec = (k: string): { len: number; tone?: [number, number, number, number]; noise?: [number, number, number, number] } => {
    // tone: [start Hz, end Hz, level, decay s]; noise: [high-pass Hz, low-pass Hz, level, decay s]
    if (k === 'kick') return { len: 0.32, tone: [150, 42, 1.4, 0.09] };
    if (k === 'snare') return { len: 0.25, tone: [200, 140, 0.6, 0.03], noise: [1000, 6000, 1.3, 0.05] };
    if (k === 'rim') return { len: 0.06, noise: [1800, 4000, 1, 0.012] };
    if (k === 'hat') return { len: 0.07, noise: [7000, 16000, 0.6, 0.012] };
    if (k === 'openhat') return { len: 0.35, noise: [7000, 16000, 0.55, 0.09] };
    if (k.startsWith('tom')) {
      const f = 70 + (Number(k.slice(3)) - 41) * 16;
      return { len: 0.4, tone: [f * 1.6, f, 1.1, 0.1] };
    }
    if (k === 'crash') return { len: 1.4, noise: [5000, 16000, 0.55, 0.35] };
    if (k === 'splash') return { len: 0.5, noise: [5000, 16000, 0.55, 0.12] };
    if (k === 'ride') return { len: 0.7, tone: [520, 500, 0.12, 0.15], noise: [6000, 12000, 0.4, 0.18] };
    return { len: 0.1, noise: [1500, 3500, 0.6, 0.02] };
  };
  const p = spec(kind);
  const n = Math.ceil(p.len * sr);
  const b = ctx.createBuffer(1, n, sr);
  const d = b.getChannelData(0);
  let phase = 0, seed = 22222, hp = 0, lp = 0, last = 0;
  const pole = (hz: number) => Math.exp((-2 * Math.PI * Math.min(hz, sr * 0.45)) / sr);
  const [ah, al] = p.noise ? [pole(p.noise[0]), pole(p.noise[1])] : [0, 0];
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = 0;
    if (p.tone) {
      const [f0, f1, lvl, dec] = p.tone;
      phase += (2 * Math.PI * (f1 + (f0 - f1) * Math.exp(-t / 0.04))) / sr;
      v += Math.sin(phase) * lvl * Math.exp(-t / dec);
    }
    if (p.noise) {
      const [, , lvl, dec] = p.noise;
      seed = (seed * 16807) % 2147483647;
      const x = (seed / 2147483647) * 2 - 1;
      // High-pass (one pole), then low-pass (one pole).
      hp = ah * (hp + x - last);
      last = x;
      lp = al * lp + (1 - al) * hp;
      v += lp * lvl * 1.6 * Math.exp(-t / dec);
    }
    // A short fade at the end, so it stops without a click.
    d[i] = v * Math.min(1, (n - i) / (sr * 0.005));
  }
  return b;
}

function driveCurve(): Float32Array<ArrayBuffer> {
  const n = 1024, c = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(4 * x) / Math.tanh(4);
  }
  return c;
}
