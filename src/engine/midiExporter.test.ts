import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { DEFAULT_HUMANIZE, PRESETS } from '../data/presets';
import { exportMidiBytes } from './midiExporter';
import { resolveProgression } from './voiceLeading';
import { defaultMelody } from './melodyEngine';
import { defaultDrums, patterns } from './drumEngine';

describe('midiExporter', () => {
  it('exports exact sixteenth ticks, durations and velocities for manual chords and melody', () => {
    const chords = resolveProgression(
      PRESETS[0].slots
        .slice(0, 2)
        .map((s, i) => ({ ...s, beats: i ? 0.5 : 3.5 })),
      true,
    );
    const feel = {
      ...DEFAULT_HUMANIZE,
      strumMs: 0,
      timingJitterMs: 0,
      swing: 0,
    };
    const plain = new Midi(exportMidiBytes(chords, 120, feel));
    expect(plain.tracks[1].notes[1].ticks).toBe(3.5 * plain.header.ppq);
    const note = {
      id: 'a',
      midi: 63,
      velocity: 0.63,
      startBeat: 3.75,
      durationBeats: 0.25,
    };
    const file = new Midi(
      exportMidiBytes(chords, 120, DEFAULT_HUMANIZE, {
        key: 'C Major',
        drums: { ...defaultDrums, enabled: true },
        melody: {
          ...defaultMelody,
          enabled: true,
          notes: [
            { ...note, midi: 72 },
            { ...note, id: 'b', midi: 76 },
          ],
        },
        customChordNotes: [note, { ...note, id: 'b', midi: 42 }],
      }),
    );
    expect(file.tracks.map((t) => t.channel)).toEqual([0, 1, 2, 9]);
    expect(
      file.tracks.slice(0, 3).map((t) => t.notes.map((n) => n.midi)),
    ).toEqual([[63], [42], [72, 76]]);
    for (const n of file.tracks.slice(0, 3).flatMap((t) => t.notes)) {
      expect(n.ticks).toBe(file.header.ppq * 3.75);
      expect(n.durationTicks).toBe(file.header.ppq / 4);
      expect(n.velocity).toBeCloseTo(0.63, 1);
    }
  });
  it('round-trips melody edits and the GM kit with swing and layback on channel 10', () => {
    const chords = resolveProgression(PRESETS[0].slots, true);
    const melody = {
      ...defaultMelody,
      enabled: true,
      phrases: { 'slot-1': [85, null, null, null, null, null, null, null] },
    };
    const drums = {
      ...defaultDrums,
      enabled: true,
      pattern: patterns['Lazy Dilla'],
      drumSwing: 0.4,
      snareLaybackMs: 25,
    };
    const file = new Midi(
      exportMidiBytes(chords, 120, DEFAULT_HUMANIZE, {
        key: 'C Major',
        melody,
        drums,
      }),
    );
    expect(file.tracks.map((t) => t.name)).toEqual([
      'Chords',
      'Bass',
      'Melody',
      'Drums',
    ]);
    expect(file.tracks[2].notes[0].midi).toBe(85);
    const kit = file.tracks[3];
    expect(kit.channel).toBe(9);
    expect(new Set(kit.notes.map((n) => n.midi))).toEqual(
      new Set([36, 37, 38, 42, 46]),
    );
    expect(kit.notes.find((n) => n.midi === 38)?.time).toBeCloseTo(0.525, 3);
    expect(kit.notes.filter((n) => n.midi === 36)[1].time).toBeCloseTo(
      0.425,
      3,
    );
    expect(kit.notes.at(-1)!.time).toBeGreaterThan(7);
  });
  it('exports a Format 1 MIDI with exactly 2 tracks, exact BPM, non-negative times, bounded velocities, and slash bass', () => {
    const preset = PRESETS[0]; // Late Night Walk: Fmaj7 -> C/E -> Am9 -> Em/G at 82 BPM
    const resolved = resolveProgression(preset.slots, true);
    const bytes = exportMidiBytes(resolved, preset.bpm, {
      ...DEFAULT_HUMANIZE,
      timingJitterMs: 20,
      velocityVariance: 0.35,
      seed: 77,
    });

    const parsed = new Midi(bytes);

    expect(parsed.tracks).toHaveLength(2);
    expect(parsed.tracks[0].name).toBe('Chords');
    expect(parsed.tracks[1].name).toBe('Bass');

    expect(parsed.header.tempos.length).toBeGreaterThanOrEqual(1);
    expect(Math.round(parsed.header.tempos[0].bpm)).toBe(preset.bpm);

    expect(parsed.tracks[0].notes.length).toBeGreaterThan(0);
    expect(parsed.tracks[1].notes).toHaveLength(preset.slots.length);

    for (const track of parsed.tracks) {
      for (const note of track.notes) {
        expect(note.time).toBeGreaterThanOrEqual(0);
        expect(note.duration).toBeGreaterThan(0);
        expect(note.velocity).toBeGreaterThanOrEqual(0.25);
        expect(note.velocity).toBeLessThanOrEqual(1.0);
      }
    }

    // Slot 2 in Late Night Walk is C/E -> Bass track must contain E2 (MIDI 40)
    const secondBassNote = parsed.tracks[1].notes[1];
    expect(secondBassNote.midi).toBe(40);
    expect(secondBassNote.name).toBe('E2');
  });

  it('exports 16-pad progressions accurately across all 4 tracks including the final pad melody', () => {
    const sixteenSlots = Array.from({ length: 16 }, (_, i) => ({
      ...PRESETS[0].slots[i % 4],
      id: `slot-${i + 1}`,
    }));
    const chords = resolveProgression(sixteenSlots, true);
    const melody = {
      ...defaultMelody,
      enabled: true,
      phrases: {
        'slot-16': [81, null, null, null, null, null, null, null],
      },
      lockedSlots: ['slot-16'],
    };
    const drums = {
      ...defaultDrums,
      enabled: true,
    };

    const parsed = new Midi(
      exportMidiBytes(chords, 120, DEFAULT_HUMANIZE, {
        key: 'C Major',
        melody,
        drums,
      }),
    );

    expect(parsed.tracks).toHaveLength(4);
    expect(parsed.tracks[1].notes).toHaveLength(16);
    // At 120 BPM (0.5s/beat), pad 16 starts at beat 60 -> 30.0s
    const lastMelodyNote = parsed.tracks[2].notes.find(
      (n) => Math.abs(n.time - 30) < 0.05 && n.midi === 81,
    );
    expect(lastMelodyNote).toBeDefined();
    expect(parsed.tracks[3].notes.at(-1)!.time).toBeGreaterThan(31);
  });
});
