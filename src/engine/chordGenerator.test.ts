import { describe, expect, it } from 'vitest';
import { Note } from 'tonal';
import {
  defaults,
  generateProgression,
  moods,
  rhythms,
} from './chordGenerator';
import { chordNotes } from './roll';
import { parseChordSymbol, resolveProgression } from './voiceLeading';

describe('seeded progression generator', () => {
  it.each(moods)('uses the active scale for stable %s progressions', (mood) => {
    for (const key of ['G Major', 'A Minor', 'F Minor', 'Eb Major']) {
      const root = Note.chroma(key.split(' ')[0])!;
      const scale = key.endsWith('Minor')
        ? [0, 2, 3, 5, 7, 8, 10]
        : [0, 2, 4, 5, 7, 9, 11];
      for (const rhythm of rhythms) {
        const settings = {
          ...defaults,
          mood,
          rhythm,
          harmonicTension: 0,
          seed: 291,
        };
        const slots = generateProgression(key, settings);
        expect(generateProgression(key, settings)).toEqual(slots);
        for (const c of resolveProgression(slots, true)) {
          expect(c.voicingMidis.length).toBeGreaterThanOrEqual(3);
          if (!c.symbol.includes('dim7'))
            expect(scale).toContain((Note.chroma(c.root)! - root + 12) % 12);
        }
      }
    }
  });
  it.each(rhythms)(
    'fills the requested bars without exceeding 16 pads: %s',
    (rhythm) => {
      for (const bars of [4, 8, 12, 16] as const) {
        const slots = generateProgression('F Minor', {
          ...defaults,
          rhythm,
          bars,
        });
        const beats = slots.map((s) => s.beats);
        expect(beats.reduce((a, b) => a + b)).toBe(bars * 4);
        expect(slots.length).toBeLessThanOrEqual(16);
        if (rhythm !== 'straight')
          expect(new Set(beats).size).toBeGreaterThan(1);
        if (rhythm === 'anticipated')
          expect(beats.slice(0, 2)).toEqual([3.5, 0.5]);
        if (rhythm === 'passing-chords') expect(beats).toContain(1);
      }
    },
  );
  it('holds locked pad identity, position, duration and voicing across seed changes', () => {
    const slots = generateProgression('Eb Major', defaults);
    slots[5] = { ...slots[5], locked: true, octaveOffset: -1, beats: 1.25 };
    const next = generateProgression(
      'Eb Major',
      { ...defaults, seed: 23, rhythm: 'straight' },
      slots,
    );
    expect(next[5]).toEqual(slots[5]);
    expect(next.reduce((sum, c) => sum + c.beats, 0)).toBe(16);
    expect(() =>
      generateProgression(
        'Eb Major',
        defaults,
        slots.map((s) => ({ ...s, locked: true, beats: 8 })),
      ),
    ).toThrow();
  });
  it('distinguishes sixth/ninth from slash bass and anticipates keys without moving bass', () => {
    expect(parseChordSymbol('C6/9/E').bassMidi).toBe(40);
    expect(parseChordSymbol('C6/9').chromas).toContain(2);
    const slots = generateProgression('C Major', {
      ...defaults,
      rhythm: 'straight',
    });
    slots[1] = { ...slots[1], compPattern: 'push' };
    slots[2] = { ...slots[2], compPattern: 'double' };
    const result = chordNotes(resolveProgression(slots, true));
    expect(
      result.some((n) => n.voice === 'chords' && n.startBeat === 3.5),
    ).toBe(true);
    expect(result.some((n) => n.voice === 'bass' && n.startBeat === 4)).toBe(
      true,
    );
    expect(result.some((n) => n.startBeat === 10)).toBe(true);
  });
});
