import { describe, expect, it } from 'vitest';
import type { Strike } from '@dfl/detector';
import { LOG_MAX, PlayLog } from '../src/laser/playlog.ts';

const strike = (x: number, y: number, peak = 40): Strike => ({ ts: 0, t: 0, x, y, confidence: 0.83333, area: 12, peak, color: 'red', pulseFrames: null, pulseMs: null });

describe('the laser play log', () => {
  it('keeps each strike with what the game did, and its pulse once the pulse has ended', () => {
    const log = new PlayLog();
    const s = strike(0.512345, 0.4);
    log.add(s, [0.5, 0.41], 'shot', { aimed: [0.49, 0.4], result: 'miss', level: 'training', scene: 'basics' });
    log.add(strike(0.1, 0.9, 25), [0.05, 0.95], 'masked');
    s.pulseFrames = 3;
    s.pulseMs = 100;
    const j = log.toJSON({ build: 'abc' });
    expect(j.kind).toBe('laser-play-log');
    expect((j as Record<string, unknown>).build).toBe('abc');
    expect(j.clips).toEqual([]);
    expect(j.strikes[0]).toMatchObject({ cam: [0.5123, 0.4], pic: [0.5, 0.41], conf: 0.83, use: 'shot', result: 'miss', scene: 'basics', pulseFrames: 3, pulseMs: 100 });
    expect(j.strikes[0]).not.toHaveProperty('strike');
    expect(j.strikes[0]).not.toHaveProperty('clip');
    expect(j.strikes[1]).toMatchObject({ use: 'masked', peak: 25, pulseMs: null });
  });

  it('keeps at most LOG_MAX strikes, the newest, and empties on clear', () => {
    const log = new PlayLog();
    for (let i = 0; i < LOG_MAX + 5; i++) log.add(strike(i / (LOG_MAX + 5), 0.5), [0, 0], 'shot');
    expect(log.entries).toHaveLength(LOG_MAX);
    expect(log.entries[0]!.cam[0]).toBeCloseTo(5 / (LOG_MAX + 5), 4);
    log.clear();
    expect(log.entries).toHaveLength(0);
    expect(log.recordedMs).toBe(0);
  });
});
