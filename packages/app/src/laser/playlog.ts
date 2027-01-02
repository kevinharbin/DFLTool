/**
 * The game's laser log: every strike the camera saw while the game ran, with where it landed, how bright and
 * large it was, and what the game did with it (a shot and its result, a menu press, zeroing, or set aside by
 * the mask), so false strikes from a play session can be looked at afterward. It can record the camera too,
 * so a strike can be checked against the frames. Kept in memory only; Save downloads it as JSON (and the clip).
 */
import type { Strike } from '@dfl/detector';

/** What happened to a strike. */
export type StrikeUse = 'shot' | 'menu' | 'zero' | 'zero-ignored' | 'check' | 'masked' | 'menu-weak' | 'faint' | 'echo' | 'health-bar' | 'setup' | 'off-picture';

export interface LogEntry {
  /** ms since the log started; with a recording, the clip it is in and ms into it. */
  t: number;
  clip?: string;
  rt?: number;
  /** Camera position (shares of the frame), and picture position before any zero. */
  cam: [number, number];
  pic: [number, number];
  /** After the zero, for shots and menus. */
  aimed?: [number, number];
  peak: number;
  area: number;
  conf: number;
  color: string;
  use: StrikeUse;
  /** The game's result for a shot (hit, miss, cover, arm, ...). */
  result?: string;
  /**
   * Lag compensation, for shots: ms it was judged back (0: as now), and what it would have landed on judged
   * the other way (with the measured or set delay when it was off, as now when it was on): an actor id and
   * zone, pickup, switch, choice, cover or miss.
   */
  lag?: number;
  other?: { lag: number; at: string };
  player?: number;
  level?: string;
  scene?: string;
  /** The strike itself, for its pulse length, which is known only once the pulse ends. */
  strike: Strike;
}

/** The most strikes kept: about an hour of play at one a second. */
export const LOG_MAX = 4000;
/** Bitrate of the camera recording: about 7.5 MB a minute (2 Mbps made 85 MB in 5.5 minutes, too big to send). */
const BITRATE = 1e6;
/** A new clip starts after this long, so each stays under about 20 MB (uploads here take up to 30 MB). */
export const CLIP_MS = 150_000;
/** The longest recording kept, in ms: it stays in the phone's memory until saved. */
export const RECORD_MAX = 10 * 60_000;

const r4 = (v: number) => +v.toFixed(4);

export class PlayLog {
  entries: LogEntry[] = [];
  private start = performance.now();
  private rec: MediaRecorder | null = null;
  private recStart = 0;
  private recName = '';
  private recorded = 0;
  /** Clips finished: the camera restarting (finding corners, a new mode) ends one. */
  clips: { blob: Blob; name: string }[] = [];

  add(s: Strike, pic: [number, number], use: StrikeUse, more: Partial<LogEntry> = {}): LogEntry {
    const now = performance.now();
    const e: LogEntry = {
      t: Math.round(now - this.start),
      ...(this.recording ? { clip: this.recName, rt: Math.round(now - this.recStart) } : {}),
      cam: [r4(s.x), r4(s.y)],
      pic: [r4(pic[0]), r4(pic[1])],
      peak: s.peak,
      area: s.area,
      conf: +s.confidence.toFixed(2),
      color: s.color,
      use,
      ...more,
      strike: s,
    };
    this.entries.push(e);
    if (this.entries.length > LOG_MAX) this.entries.shift();
    return e;
  }

  get recording(): boolean {
    return !!this.rec && this.rec.state === 'recording';
  }

  /** ms of camera recorded so far, finished clips and the one running. */
  get recordedMs(): number {
    return this.recorded + (this.recording ? performance.now() - this.recStart : 0);
  }

  /** Starts recording the camera; strikes from now carry their time in the clip. False when it cannot, or the time is used up. */
  record(stream: MediaStream): boolean {
    if (this.recording) return true;
    if (this.recordedMs >= RECORD_MAX) return false;
    let r: MediaRecorder;
    try {
      r = new MediaRecorder(stream, { videoBitsPerSecond: BITRATE });
    } catch {
      try {
        r = new MediaRecorder(stream);
      } catch (e) {
        this.note(`no recorder for this camera: ${(e as Error).message}`);
        return false;
      }
    }
    const chunks: Blob[] = [], name = `laser-play-${Date.now()}.${(r.mimeType || '').includes('mp4') ? 'mp4' : 'webm'}`, start = performance.now();
    r.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
      const now = performance.now();
      // Ends at the time limit; or ends this clip, and the caller starts the next one.
      if ((now - start + this.recorded >= RECORD_MAX || now - start >= CLIP_MS) && r.state === 'recording') r.stop();
    };
    // Ends when stopped, or by itself when the camera stops.
    r.onstop = () => {
      this.clips.push({ blob: new Blob(chunks, { type: r.mimeType || 'video/webm' }), name });
      this.recorded += performance.now() - start;
      if (this.rec === r) this.rec = null;
      this.ended?.();
    };
    try {
      r.start(1000);
    } catch (e) {
      this.note(`recording did not start: ${(e as Error).message}`);
      return false;
    }
    r.onerror = (e) => this.note(`recording failed: ${(e as ErrorEvent).message ?? e.type}`);
    this.recName = name;
    this.recStart = start;
    this.rec = r;
    return true;
  }

  private ended: (() => void) | null = null;
  /** What went wrong with recording, newest last (kept in the saved log; the same note once). */
  problems: string[] = [];
  note(p: string) {
    if (this.problems[this.problems.length - 1] !== p) this.problems.push(p);
    if (this.problems.length > 20) this.problems.shift();
  }

  /** Stops the recording, once its last data is in. */
  async stopRecording(): Promise<void> {
    const r = this.rec;
    if (!r || r.state === 'inactive') return;
    await new Promise<void>((res) => {
      this.ended = () => {
        this.ended = null;
        res();
      };
      r.stop();
    });
  }

  /** The log as a plain object for JSON: the entries with their pulse lengths, and what is passed in. */
  toJSON(meta: Record<string, unknown>) {
    return {
      kind: 'laser-play-log',
      when: new Date().toISOString(),
      clips: this.clips.map((c) => c.name),
      recordingProblems: this.problems,
      ...meta,
      strikes: this.entries.map(({ strike, ...e }) => ({ ...e, pulseFrames: strike.pulseFrames, pulseMs: strike.pulseMs })),
    };
  }

  /** Empties the log and drops the clips (after a save). */
  clear() {
    this.entries = [];
    this.clips = [];
    this.problems = [];
    this.recorded = 0;
    this.start = performance.now();
  }
}

/** Downloads a blob under a name. */
export function download(b: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
