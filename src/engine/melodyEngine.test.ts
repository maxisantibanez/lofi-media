import { describe, expect, it } from 'vitest';
import { PRESETS } from '../data/presets';
import { defaultMelody, melodyPhrase, reroll } from './melodyEngine';
import { resolveProgression } from './voiceLeading';

describe('melody phrases', () => {
  const chords = resolveProgression(PRESETS[0].slots, true);
  const melody = { ...defaultMelody, enabled: true, density: 1 };

  it('is reproducible, leaves space and respects the chord and key', () => {
    for (const chord of chords) {
      const notes = melodyPhrase(chord, 'C Major', melody);
      expect(notes).toEqual(melodyPhrase(chord, 'C Major', { ...melody }));
      expect(notes).toHaveLength(chord.durationBeats * 2);
      expect(notes).toContain(null);
      expect(notes.some((n) => n !== null)).toBe(true);
      const allowed = [0, 2, 4, 7, 9, ...chord.voicingMidis.map((n) => n % 12)];
      for (const n of notes) {
        if (n === null) continue;
        expect(n).toBeGreaterThanOrEqual(67);
        expect(n).toBeLessThanOrEqual(86);
        expect(allowed).toContain(n % 12);
      }
    }
  });

  it('keeps locked edits and regenerates unlocked pads', () => {
    const [first, second] = chords;
    const edited = [67, null, 79, 80, null, 85, null, 71];
    const next = reroll({
      ...melody,
      lockedSlots: [first.slotId],
      phrases: { [first.slotId]: edited, [second.slotId]: edited },
    });
    expect(melodyPhrase(first, 'C Major', next)).toEqual(edited);
    expect(melodyPhrase(second, 'C Major', next)).not.toEqual(edited);
    expect(melodyPhrase(second, 'C Major', next)).not.toEqual(
      melodyPhrase(second, 'C Major', melody),
    );
  });

  it('supports silence and arpeggiates only resolved chord tones', () => {
    const chord = chords[2];
    expect(
      melodyPhrase(chord, 'C Major', { ...melody, density: 0 }).every(
        (n) => n === null,
      ),
    ).toBe(true);
    const arp = melodyPhrase(chord, 'C Major', { ...melody, style: 'arp' });
    for (const n of arp)
      if (n !== null)
        expect(chord.voicingMidis.map((m) => m % 12)).toContain(n % 12);
  });
});
