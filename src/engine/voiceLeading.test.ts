import { describe, expect, it } from 'vitest';
import { PRESETS } from '../data/presets';
import type { ChordSlot } from '../types/music';
import {
  BASS_MAX_MIDI,
  BASS_MIN_MIDI,
  TONAL_CENTER_MIDI,
  VOICING_MAX_MIDI,
  VOICING_MIN_MIDI,
  measureAverageVoiceDistance,
  parseChordSymbol,
  resolveProgression,
} from './voiceLeading';

describe('voiceLeading', () => {
  it('parses slash chords with bass note in octave 2 (E2 for C/E, G2 for Em/G)', () => {
    const ce = parseChordSymbol('C/E');
    expect(ce.root).toBe('C');
    expect(ce.bassNote).toBe('E2');
    expect(ce.bassMidi).toBe(40);

    const emg = parseChordSymbol('Em/G');
    expect(emg.root).toBe('E');
    expect(emg.bassNote).toBe('G2');
    expect(emg.bassMidi).toBe(43);

    const ebg = parseChordSymbol('Eb/G');
    expect(ebg.bassNote).toBe('G2');
    expect(ebg.bassMidi).toBe(43);
  });

  it('resolves all chords in all 6 presets plus Dm11/G13 within strict MIDI bounds without bass collision', () => {
    const extraSlots: ChordSlot[] = [
      { id: 'ex-1', symbol: 'Dm11', beats: 4, octaveOffset: 0, muted: false },
      { id: 'ex-2', symbol: 'G13', beats: 4, octaveOffset: 0, muted: false },
      { id: 'ex-3', symbol: 'A7alt', beats: 4, octaveOffset: 0, muted: false },
      { id: 'ex-4', symbol: 'E7#9', beats: 4, octaveOffset: 0, muted: false },
    ];

    const progressions = [...PRESETS.map((p) => p.slots), extraSlots];

    for (const slots of progressions) {
      for (const enableVL of [true, false]) {
        const resolved = resolveProgression(slots, enableVL);
        expect(resolved).toHaveLength(slots.length);

        for (const chord of resolved) {
          expect(chord.bassMidi).toBeGreaterThanOrEqual(BASS_MIN_MIDI);
          expect(chord.bassMidi).toBeLessThanOrEqual(BASS_MAX_MIDI);
          expect(chord.voicingMidis.length).toBeGreaterThanOrEqual(3);

          for (const midi of chord.voicingMidis) {
            expect(midi).toBeGreaterThanOrEqual(VOICING_MIN_MIDI);
            expect(midi).toBeLessThanOrEqual(VOICING_MAX_MIDI);
            expect(midi).toBeGreaterThan(chord.bassMidi);
          }
        }
      }
    }
  });

  it('reduces average voice-leading distance compared to root-position chords', () => {
    const targetPresetIds = [
      'late-night-walk',
      'rainy-rhodes',
      'neo-soul-velvet',
      'sunday-coffee',
    ];

    for (const id of targetPresetIds) {
      const preset = PRESETS.find((p) => p.id === id);
      expect(preset).toBeDefined();
      if (!preset) continue;

      const withVL = resolveProgression(preset.slots, true);
      const withoutVL = resolveProgression(preset.slots, false);

      const avgWithVL = measureAverageVoiceDistance(withVL);
      const avgWithoutVL = measureAverageVoiceDistance(withoutVL);

      expect(avgWithVL).toBeLessThan(avgWithoutVL);
    }
  });

  it('anchors the first active chord near tonal center MIDI 60 (C4)', () => {
    const slots: ChordSlot[] = [
      { id: '1', symbol: 'Fmaj7', beats: 4, octaveOffset: 0, muted: false },
      { id: '2', symbol: 'C/E', beats: 4, octaveOffset: 0, muted: false },
      { id: '3', symbol: 'Am9', beats: 4, octaveOffset: 0, muted: false },
      { id: '4', symbol: 'Em/G', beats: 4, octaveOffset: 0, muted: false },
    ];
    const resolved = resolveProgression(slots, true);
    const firstMidis = resolved[0].voicingMidis;
    const meanMidi =
      firstMidis.reduce((acc, val) => acc + val, 0) / firstMidis.length;
    expect(Math.abs(meanMidi - TONAL_CENTER_MIDI)).toBeLessThanOrEqual(6);
  });
});
