import { describe, expect, it } from 'vitest';
import type { Bend } from '../types/music';
import { PRESETS } from '../data/presets';
import {
  BEND_RECIPES,
  BEND_SHAPES,
  defaultBend,
  noteBend,
  scaleOffset,
  type BendContext,
} from './bend';
import { resolveProgression } from './voiceLeading';

const C_MAJOR = [0, 2, 4, 5, 7, 9, 11];
const bendOf = (patch: Partial<Bend>): Bend => ({
  ...defaultBend,
  enabled: true,
  ...patch,
});
const FMAJ7 = [57, 60, 64, 65];
const context = (patch: Partial<BendContext> = {}): BendContext => ({
  track: 'chords',
  midi: 60,
  chord: FMAJ7,
  voice: 0,
  songBeat: 0,
  sectionBeat: 0,
  durationBeats: 4,
  key: 'C Major',
  bpm: 82,
  seed: 3,
  ...patch,
});
/** Pitches of a whole chord over time. */
const play = (bend: Bend, chord = FMAJ7, patch: Partial<BendContext> = {}) =>
  chord.map((midi, voice) => {
    const curve = noteBend(bend, context({ midi, chord, voice, ...patch }));
    return curve ? Array.from(curve, (v) => midi + v) : null;
  });

describe('scale steps', () => {
  it('counts steps from diatonic and chromatic notes in both directions', () => {
    expect(scaleOffset(64, 1, C_MAJOR)).toBe(1);
    expect(scaleOffset(60, 2, C_MAJOR)).toBe(4);
    expect(scaleOffset(60, -1, C_MAJOR)).toBe(-1);
    expect(scaleOffset(68, 1, C_MAJOR)).toBe(1);
    expect(scaleOffset(68, -1, C_MAJOR)).toBe(-1);
    expect(scaleOffset(60, 0, C_MAJOR)).toBe(0);
  });
});

describe('in key', () => {
  it.each(BEND_SHAPES.map((s) => s.id))(
    'keeps every note of %s on the scale, apart from short glides',
    (shape) => {
      for (const mode of ['global', 'retrigger', 'mpe'] as const)
        for (const line of play(bendOf({ shape, mode, depth: 2 }))) {
          const inTune = line!.filter(
            (v) =>
              Math.abs(v - Math.round(v)) < 0.16 &&
              C_MAJOR.includes(Math.round(v) % 12),
          ).length;
          expect(inTune / line!.length).toBeGreaterThan(0.6);
        }
    },
  );

  it('moves the whole chord to the neighbouring chord of the key', () => {
    const lines = play(bendOf({ mode: 'global', shape: 'sine', depth: 1 }));
    const top = Math.round((lines[0]!.length - 1) / 4);
    expect(lines.map((l) => l![top])).toEqual([59, 62, 65, 67]);
    expect(lines.map((l) => l![0])).toEqual(FMAJ7);
  });

  it('ends the entrance recipes on the written chord, quickly', () => {
    for (const { bend } of BEND_RECIPES.slice(0, 2)) {
      const lines = play(bend);
      const settled = Math.ceil((0.5 * 82) / 60 / 4 * lines[0]!.length);
      expect(lines.map((l) => l![0])).not.toEqual(FMAJ7);
      lines.forEach((l, i) =>
        expect(l!.slice(settled).every((v) => v === FMAJ7[i])).toBe(true),
      );
    }
  });

  it('never rubs voices at a semitone in MPE and keeps the lowest one still', () => {
    for (const { slots, key } of PRESETS)
      for (const chord of resolveProgression(slots, true)) {
        const notes = [...chord.voicingMidis];
        const lines = play(bendOf({ mode: 'mpe', shape: 'arch', depth: 1 }), notes, { key });
        const low = Math.min(...notes);
        lines.forEach((line, i) => {
          if (notes[i] === low) expect(new Set(line)).toEqual(new Set([low]));
          const target = Math.round(line![Math.round(line!.length / 2)]);
          if (target !== notes[i])
            for (const other of notes)
              if (other !== notes[i])
                expect(Math.abs(other - target)).toBeGreaterThan(1);
        });
      }
  });

  it('turns curves too small for a step into a light vibrato', () => {
    const line = noteBend(bendOf({ shape: 'vibrato', depth: 1 }), context())!;
    const peak = Math.max(...line.map(Math.abs));
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThan(0.16);
  });
});

describe('tape', () => {
  it('bends chords, bass and melody by the same amount at the same time', () => {
    const bend = bendOf({ tuning: 'tape', mode: 'mpe', depth: 1, random: 0.5 });
    const chord = noteBend(bend, context({ voice: 3 }))!;
    expect(noteBend(bend, context({ track: 'bass', midi: 41 }))).toEqual(chord);
    // A melody note that starts later joins the curve where it already is.
    const late = noteBend(
      bend,
      context({ track: 'melody', midi: 76, songBeat: 2, durationBeats: 2 }),
    )!;
    expect(late[0]).toBeCloseTo(chord[(chord.length - 1) / 2]);
    expect(noteBend(bend, context({ track: 'drums' }))).toBeNull();
  });

  it('leaves bass and melody alone in the other tunings', () => {
    for (const tuning of ['key', 'free'] as const)
      expect(noteBend(bendOf({ tuning }), context({ track: 'bass' }))).toBeNull();
  });
});
