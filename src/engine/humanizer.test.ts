import { describe, expect, it } from 'vitest';
import { DEFAULT_HUMANIZE } from '../data/presets';
import type { ChordSlot, HumanizeParams } from '../types/music';
import { humanizeChord, humanizeProgression } from './humanizer';
import { resolveProgression } from './voiceLeading';

const sampleSlots: ChordSlot[] = [
  { id: 's1', symbol: 'Fmaj7', beats: 4, octaveOffset: 0, muted: false },
  { id: 's2', symbol: 'C/E', beats: 4, octaveOffset: 0, muted: false },
  { id: 's3', symbol: 'Am9', beats: 4, octaveOffset: 0, muted: false },
  { id: 's4', symbol: 'Em/G', beats: 4, octaveOffset: 0, muted: false },
];

describe('humanizer', () => {
  it('is deterministic for a given seed and varies with a different seed', () => {
    const resolved = resolveProgression(sampleSlots, true);
    const runA = humanizeProgression(resolved, 82, {
      ...DEFAULT_HUMANIZE,
      seed: 1234,
    });
    const runB = humanizeProgression(resolved, 82, {
      ...DEFAULT_HUMANIZE,
      seed: 1234,
    });
    const runC = humanizeProgression(resolved, 82, {
      ...DEFAULT_HUMANIZE,
      seed: 9876,
    });

    expect(runA).toEqual(runB);
    expect(runA).not.toEqual(runC);
  });

  it('produces ascending strum offsets bounded by strumMs when jitter is zero', () => {
    const resolved = resolveProgression(sampleSlots, true);
    const params: HumanizeParams = {
      strumMs: 24,
      timingJitterMs: 0,
      swing: 0,
      velocityVariance: 0,
      seed: 42,
    };

    const events = humanizeChord(resolved[0], 0, 82, params);
    const chordEvents = events.filter((e) => e.track === 'chords');

    expect(chordEvents.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < chordEvents.length; i++) {
      expect(chordEvents[i].midi).toBeGreaterThan(chordEvents[i - 1].midi);
      expect(chordEvents[i].timeSec).toBeGreaterThan(chordEvents[i - 1].timeSec);
    }

    const totalStrumMs =
      (chordEvents[chordEvents.length - 1].timeSec - chordEvents[0].timeSec) *
      1000;
    expect(totalStrumMs).toBeCloseTo(24, 4);
  });

  it('never generates negative timestamps in bar 1 even with maximum jitter', () => {
    const resolved = resolveProgression(sampleSlots, true);
    for (let seed = 1; seed <= 40; seed++) {
      const events = humanizeProgression(resolved, 82, {
        strumMs: 0,
        timingJitterMs: 25,
        swing: 0,
        velocityVariance: 0.2,
        seed,
      });

      for (const ev of events) {
        expect(ev.timeSec).toBeGreaterThanOrEqual(0);
        expect(ev.offsetSec).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('clamps all chord and bass velocities strictly within [0.25, 1.0]', () => {
    const resolved = resolveProgression(sampleSlots, true);
    for (let seed = 1; seed <= 25; seed++) {
      const events = humanizeProgression(resolved, 82, {
        strumMs: 15,
        timingJitterMs: 12,
        swing: 0.2,
        velocityVariance: 0.5,
        seed,
      });

      for (const ev of events) {
        expect(ev.velocity).toBeGreaterThanOrEqual(0.25);
        expect(ev.velocity).toBeLessThanOrEqual(1.0);
      }
    }
  });

  it('produces no events for muted chord slots', () => {
    const mutedSlots: ChordSlot[] = [
      { id: 'm1', symbol: 'Fmaj7', beats: 4, octaveOffset: 0, muted: true },
    ];
    const resolved = resolveProgression(mutedSlots, true);
    expect(humanizeChord(resolved[0], 0, 82, DEFAULT_HUMANIZE)).toEqual([]);
  });
});
