import { Note } from 'tonal';
import type { Melody, ResolvedChord } from '../types/music';
import { createRng } from './humanizer';

export const melodyRange = Array.from({ length: 20 }, (_, i) => 67 + i);
export const defaultMelody: Melody = {
  enabled: false,
  instrument: 'lofi-bell',
  style: 'pentatonic',
  density: 0.65,
  seed: 1974,
  lockedSlots: [],
  phrases: {},
};

export function melodyPhrase(
  chord: ResolvedChord,
  key: string,
  melody: Melody,
) {
  const length = Math.round(chord.durationBeats * 2);
  const stored = melody.phrases[chord.slotId];
  const [tonic, mode] = key.split(' ');
  const root = Note.chroma(tonic) ?? 0;
  const scale = mode === 'Minor' ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
  const passing = melodyRange.filter((n) =>
    scale.includes((n - root + 12) % 12),
  );
  const tones = melodyRange.filter((n) =>
    chord.voicingMidis.some((m) => m % 12 === n % 12),
  );
  const guides = tones.filter((n) =>
    [2, 3, 4, 10, 11].includes((n - (Note.chroma(chord.root) ?? 0) + 12) % 12),
  );
  const anchors = guides.length ? guides : tones.length ? tones : passing;
  const rng = createRng(melody.seed + (chord.patternBeat ?? chord.startBeat) * 7919);
  let previous = anchors[Math.floor(rng() * anchors.length)];
  let arp = Math.floor(rng() * tones.length);
  let run = 0;
  return Array.from({ length }, (_, step): number | null => {
    if (Array.isArray(stored) && step < stored.length) return stored[step];
    const chance = melody.density * (melody.style === 'sparse' ? 0.55 : 1);
    if (run >= 3 || rng() >= chance * (step % 2 ? 0.78 : 1.2)) {
      run = 0;
      return null;
    }
    run++;
    if (melody.style === 'arp' && tones.length)
      return tones[arp++ % tones.length];
    const pool = step % 2 && rng() < 0.75 ? passing : anchors;
    const nearby = pool.filter((n) => Math.abs(n - previous) <= 7);
    const choices = nearby.length ? nearby : pool;
    previous = choices[Math.floor(rng() * choices.length)];
    return previous;
  });
}

export function reroll(melody: Melody): Melody {
  return {
    ...melody,
    seed: (melody.seed + 1) >>> 0,
    phrases: Object.fromEntries(
      Object.entries(melody.phrases).filter(([id]) =>
        melody.lockedSlots.includes(id),
      ),
    ),
  };
}

export const noteLength = (bpm: number) => (0.42 * 60) / bpm;
