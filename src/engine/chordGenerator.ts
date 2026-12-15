import { Note } from 'tonal';
import type { ChordSlot } from '../types/music';
import { createRng } from './humanizer';
import { parseChordSymbol } from './voiceLeading';

export const moods = [
  'nostalgic',
  'neo-soul',
  'jazz-ii-v-i',
  'melancholic',
  'dreamy',
  'dark-lofi',
] as const;
export const rhythms = [
  'straight',
  'turnaround',
  'anticipated',
  'passing-chords',
  'syncopated',
] as const;
export interface GeneratorSettings {
  mood: (typeof moods)[number];
  rhythm: (typeof rhythms)[number];
  complexity: 'chill' | 'lush' | 'jazz-rich';
  bars: 4 | 8 | 12 | 16;
  slashBassAmount: number;
  harmonicTension: number;
  seed: number;
}
export const defaults: GeneratorSettings = {
  mood: 'nostalgic',
  rhythm: 'anticipated',
  complexity: 'lush',
  bars: 4,
  slashBassAmount: 0.35,
  harmonicTension: 0.4,
  seed: 1974,
};
const degrees = {
  nostalgic: [4, 5, 3, 6, 2, 5, 1],
  'neo-soul': [2, 3, 4, 6, 2, 5, 1],
  'jazz-ii-v-i': [2, 5, 1, 6],
  melancholic: [6, 4, 1, 5, 3, 6],
  dreamy: [1, 3, 4, 2, 6, 5],
  'dark-lofi': [6, 3, 2, 5, 6, 4],
};
const patterns = {
  straight: [4],
  turnaround: [4, 4, 4, 2, 2],
  anticipated: [3.5, 0.5, 2.5, 1.5],
  'passing-chords': [3, 1, 4, 2, 2],
  syncopated: [2.5, 1.5, 3.5, 0.5],
};

function durations(opts: GeneratorSettings, slots: readonly ChordSlot[]) {
  const longPatterns = {
    straight: [4],
    turnaround: [4, 8, 2, 2],
    anticipated: [3.5, 0.5, 6, 6],
    'passing-chords': [3, 1, 8, 4],
    syncopated: [2.5, 1.5, 5.5, 6.5],
  };
  const pattern = (opts.bars > 8 ? longPatterns : patterns)[opts.rhythm];
  let remaining = opts.bars * 4;
  const result: number[] = [];
  let cursor = 0;
  for (let i = 0; i < 16 && remaining > 0; i++) {
    const later = slots.slice(i + 1);
    const last = later.reduce((n, s, j) => (s.locked ? j + 1 : n), 0);
    const reserved = later
      .slice(0, last)
      .reduce((n, s) => n + (s.locked ? s.beats : 0.25), 0);
    const max = Math.min(16, remaining - reserved);
    const min = Math.max(
      0.25,
      remaining -
        (15 - i) * 16 +
        later.reduce((n, s) => n + (s.locked ? 16 - s.beats : 0), 0),
    );
    if (max < min) break;
    // Reserve enough room for short passing chords even on a 16-bar loop.
    const wanted = pattern[cursor % pattern.length];
    const beats = slots[i]?.locked
      ? slots[i].beats
      : Math.max(min, Math.min(max, wanted));
    if (beats > max || beats < min) break;
    if (!slots[i]?.locked) cursor++;
    result.push(beats);
    remaining -= beats;
  }
  if (remaining || slots.slice(result.length).some((s) => s.locked))
    throw new Error('Locked pads do not fit. Increase bars or unlock a pad.');
  return result;
}

export function generateProgression(
  key: string,
  opts: GeneratorSettings,
  slots: readonly ChordSlot[] = [],
): ChordSlot[] {
  const rng = createRng(opts.seed);
  const pick = <T>(items: T[]) => items[Math.floor(rng() * items.length)];
  const [tonic, mode] = key.split(' ');
  const root = Note.chroma(tonic) ?? 0;
  const minor = mode === 'Minor';
  const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const name = (n: number) => Note.fromMidi(60 + ((n + 12) % 12)).slice(0, -1);
  const order = degrees[opts.mood];
  const lengths = durations(opts, slots);
  const rich = opts.complexity === 'jazz-rich';
  const chill = opts.complexity === 'chill';
  const used = new Set(slots.map((s) => s.id));
  let lastBass = root;
  let degreeIndex = 0;
  return lengths.map((beats, i) => {
    if (slots[i]?.locked) {
      lastBass = parseChordSymbol(slots[i].symbol).bassChroma;
      return slots[i];
    }
    const passing =
      opts.rhythm === 'passing-chords' && beats <= 2 && i < lengths.length - 1;
    const degree = order[degreeIndex % order.length];
    if (!passing) degreeIndex++;
    const next = order[degreeIndex % order.length];
    let pc = root + scale[degree - 1];
    const isMinor = (minor ? [1, 4] : [2, 3, 6]).includes(degree);
    const diminished = degree === (minor ? 2 : 7);
    const tense = rng() < opts.harmonicTension;
    let quality = isMinor
      ? pick(chill ? ['m', 'm7'] : ['m9', 'm11'])
      : pick(chill ? ['', 'maj7', 'add9'] : ['maj9', '6/9']);
    if (diminished) quality = 'm7b5';
    if (degree === 5)
      quality = rich && tense ? pick(['13', '7alt', '7#9']) : chill ? '7' : '9';
    if (passing) {
      const target = slots[i + 1]?.locked
        ? parseChordSymbol(slots[i + 1].symbol).rootChroma
        : root + scale[next - 1];
      pc = target + (tense ? 7 : -1);
      quality = tense ? (rich ? '7alt' : '7') : 'dim7';
    } else if (rich && tense && degree === 5 && next === 1) {
      pc = root + 1;
      quality = '7';
    } else if (rich && tense && (next === 2 || next === 6) && degree !== 1) {
      pc = root + scale[next - 1] + 7;
      quality = pick(['13', '7alt', '7#9']);
    } else if (tense && degree === 4 && !minor) {
      quality = chill ? 'm7' : 'm9';
    } else if (tense && degree === 6 && !minor) {
      pc = root + pick([8, 10]);
      quality = chill ? 'maj7' : 'maj9';
    }
    let symbol = name(pc) + quality;
    const tones = parseChordSymbol(symbol).chromas;
    const bass = [lastBass - 1, lastBass + 1, lastBass - 2, lastBass + 2]
      .map((n) => (n + 12) % 12)
      .find((n) => tones.includes(n) && n !== pc % 12);
    const invert = rng() < opts.slashBassAmount;
    if (i && bass !== undefined && invert) symbol += '/' + name(bass);
    lastBass = parseChordSymbol(symbol).bassChroma;
    let id = slots[i]?.id;
    if (!id) {
      let n = i + 1;
      while (used.has(`slot-${n}`)) n++;
      id = `slot-${n}`;
      used.add(id);
    }
    return {
      id,
      symbol,
      beats,
      octaveOffset: 0,
      muted: false,
      compPattern:
        opts.rhythm === 'syncopated' ? (i % 2 ? 'push' : 'syncopated') : 'hold',
    };
  });
}
