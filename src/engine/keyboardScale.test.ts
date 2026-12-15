import { Note } from 'tonal';
import { describe, expect, it } from 'vitest';
import {
  ActiveKeyTracker,
  MAX_LIVE_MIDI,
  MIN_LIVE_MIDI,
  buildKeyboardScaleMap,
  getScaleIntervals,
  getScaleNotes,
  type KeyboardScaleMode,
} from './keyboardScale';

describe('keyboardScale', () => {
  it('restricts all notes in pentatonic, diatonic, and blues strictly to the chosen Major/Minor key scale', () => {
    const keys = [
      'C Major',
      'F Minor',
      'D Minor',
      'G Major',
      'Eb Major',
      'A Minor',
    ];
    const modes: KeyboardScaleMode[] = ['pentatonic', 'diatonic', 'blues'];

    for (const key of keys) {
      const [tonic] = key.split(' ');
      const rootChroma = Note.chroma(tonic) ?? 0;

      for (const mode of modes) {
        const intervals = getScaleIntervals(key, mode);
        const allowedChromas = new Set(
          intervals.map((iv) => (rootChroma + iv) % 12),
        );

        const seq = getScaleNotes(key, mode, 4, 15);
        expect(seq).toHaveLength(15);

        const layout = buildKeyboardScaleMap(key, mode, 4);
        expect(layout.all).toHaveLength(28);

        for (const mapping of [...seq, ...layout.all]) {
          expect(allowedChromas.has(mapping.midi % 12)).toBe(true);
          expect(mapping.midi).toBeGreaterThanOrEqual(MIN_LIVE_MIDI);
          expect(mapping.midi).toBeLessThanOrEqual(MAX_LIVE_MIDI);
          expect(mapping.note).toBe(Note.fromMidi(mapping.midi));
        }
      }
    }
  });

  it('produces ordered octaves by event.code within [48, 96]', () => {
    const layout = buildKeyboardScaleMap('C Major', 'diatonic', 3);

    expect(layout.bottomRow[0].code).toBe('KeyZ');
    expect(layout.bottomRow[0].note).toBe('C3');
    expect(layout.middleRow[0].code).toBe('KeyA');
    expect(layout.middleRow[0].note).toBe('C4');
    expect(layout.topRow[0].code).toBe('KeyQ');
    expect(layout.topRow[0].note).toBe('C5');

    expect(layout.middleRow[0].midi - layout.bottomRow[0].midi).toBe(12);
    expect(layout.topRow[0].midi - layout.middleRow[0].midi).toBe(12);

    for (const row of [layout.bottomRow, layout.middleRow, layout.topRow]) {
      for (let i = 1; i < row.length; i++) {
        expect(row[i].midi).toBeGreaterThan(row[i - 1].midi);
      }
    }

    const consecutive = getScaleNotes('C Major', 'pentatonic', 3, 12);
    for (let i = 1; i < consecutive.length; i++) {
      expect(consecutive[i].midi).toBeGreaterThan(consecutive[i - 1].midi);
    }
  });

  it('releases the originally triggered note even after octave or scale changes mid-hold', () => {
    const tracker = new ActiveKeyTracker();
    const initial = buildKeyboardScaleMap('C Major', 'pentatonic', 4);
    const keyA = initial.byCode.get('KeyA')!;

    expect(tracker.press('KeyA', keyA.note)).toBe(true);
    expect(tracker.press('KeyA', keyA.note)).toBe(false);

    // Simulate user shifting octave up while holding KeyA
    const shifted = buildKeyboardScaleMap('C Major', 'blues', 5);
    const shiftedA = shifted.byCode.get('KeyA')!;
    expect(shiftedA.note).not.toBe(keyA.note);

    // Releasing KeyA must still yield the original note ('C5'), not the shifted note ('C6')
    const released = tracker.release('KeyA');
    expect(released).toBe(keyA.note);
    expect(tracker.size).toBe(0);
  });
});
