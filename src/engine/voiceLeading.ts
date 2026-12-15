import { Chord, Note } from 'tonal';
import type { ChordSlot, ResolvedChord } from '../types/music';

export const BASS_MIN_MIDI = 36;
export const BASS_MAX_MIDI = 52;
export const VOICING_MIN_MIDI = 48;
export const VOICING_MAX_MIDI = 76;
export const TONAL_CENTER_MIDI = 60;

export interface ParsedChord {
  readonly root: string;
  readonly rootChroma: number;
  readonly bassChroma: number;
  readonly bassMidi: number;
  readonly bassNote: string;
  readonly chromas: readonly number[];
}

const JAZZ_QUALITY_INTERVALS: Record<string, readonly string[]> = {
  '': ['1P', '3M', '5P'],
  maj: ['1P', '3M', '5P'],
  M: ['1P', '3M', '5P'],
  m: ['1P', '3m', '5P'],
  min: ['1P', '3m', '5P'],
  '-': ['1P', '3m', '5P'],
  maj7: ['1P', '3M', '5P', '7M'],
  M7: ['1P', '3M', '5P', '7M'],
  maj9: ['1P', '3M', '5P', '7M', '9M'],
  M9: ['1P', '3M', '5P', '7M', '9M'],
  m7: ['1P', '3m', '5P', '7m'],
  min7: ['1P', '3m', '5P', '7m'],
  '-7': ['1P', '3m', '5P', '7m'],
  m9: ['1P', '3m', '5P', '7m', '9M'],
  min9: ['1P', '3m', '5P', '7m', '9M'],
  '-9': ['1P', '3m', '5P', '7m', '9M'],
  m11: ['1P', '3m', '7m', '9M', '11P'],
  min11: ['1P', '3m', '7m', '9M', '11P'],
  '7': ['1P', '3M', '5P', '7m'],
  '9': ['1P', '3M', '5P', '7m', '9M'],
  '13': ['1P', '3M', '7m', '9M', '13M'],
  '7alt': ['1P', '3M', '5d', '7m', '9m'],
  alt: ['1P', '3M', '5d', '7m', '9m'],
  '7#9': ['1P', '3M', '5P', '7m', '9A'],
  '7b9': ['1P', '3M', '5P', '7m', '9m'],
  m7b5: ['1P', '3m', '5d', '7m'],
  dim7: ['1P', '3m', '5d', '6M'],
  dim: ['1P', '3m', '5d'],
  sus4: ['1P', '4P', '5P'],
  '7sus4': ['1P', '4P', '5P', '7m'],
  '6': ['1P', '3M', '5P', '6M'],
  '6/9': ['1P', '3M', '5P', '6M', '9M'],
  add9: ['1P', '3M', '5P', '9M'],
  m6: ['1P', '3m', '5P', '6M'],
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return TONAL_CENTER_MIDI;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

function normalizeRootName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'C';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function deduplicateChromas(
  notes: readonly string[],
  rootChroma: number,
): number[] {
  const seen = new Set<number>();
  const chromas: number[] = [];

  for (const note of notes) {
    const c = Note.chroma(note);
    if (c !== undefined && !seen.has(c)) {
      seen.add(c);
      chromas.push(c);
    }
  }

  if (chromas.length === 0) {
    return [rootChroma, (rootChroma + 4) % 12, (rootChroma + 7) % 12];
  }

  // Keep Rhodes voicings focused (<= 5 notes) by omitting the perfect 5th on 6+ note chords
  if (chromas.length >= 6) {
    const fifthChroma = (rootChroma + 7) % 12;
    const withoutFifth = chromas.filter((c) => c !== fifthChroma);
    if (withoutFifth.length >= 4) {
      return withoutFifth.slice(0, 5);
    }
    return chromas.slice(0, 5);
  }

  return chromas;
}

export function parseChordSymbol(symbol: string): ParsedChord {
  const trimmed = symbol.trim();
  const slashIndex = trimmed.search(/\/[A-Ga-g][#b]?$/);
  const chordPartRaw = slashIndex >= 0 ? trimmed.slice(0, slashIndex) : trimmed;
  const slashBassRaw = slashIndex >= 0 ? trimmed.slice(slashIndex + 1).trim() : '';

  const chordPart = chordPartRaw.trim() || 'C';
  const tonalChord = Chord.get(chordPart);

  let root = 'C';
  let notes: string[] = [];

  if (!tonalChord.empty && tonalChord.notes.length > 0 && tonalChord.tonic) {
    root = normalizeRootName(tonalChord.tonic);
    notes = tonalChord.notes;
  } else {
    const match = /^([A-Ga-g][#b]?)(.*)$/.exec(chordPart);
    if (match) {
      root = normalizeRootName(match[1]);
      const quality = match[2].trim();
      const intervals = JAZZ_QUALITY_INTERVALS[quality] ?? ['1P', '3M', '5P'];
      notes = intervals
        .map((interval) => Note.transpose(root, interval))
        .filter((n) => n.length > 0);
    }
  }

  const parsedRootChroma = Note.chroma(root);
  const rootChroma = parsedRootChroma !== undefined ? parsedRootChroma : 0;
  const chromas = deduplicateChromas(notes, rootChroma);

  const slashChroma = slashBassRaw.length > 0 ? Note.chroma(slashBassRaw) : undefined;
  const bassChroma = slashChroma !== undefined ? slashChroma : rootChroma;
  const bassMidi = clamp(36 + bassChroma, BASS_MIN_MIDI, BASS_MAX_MIDI);
  const bassNote = Note.fromMidi(bassMidi);

  return {
    root,
    rootChroma,
    bassChroma,
    bassMidi,
    bassNote,
    chromas,
  };
}

function foldIntoVoicingRange(midis: readonly number[]): number[] {
  const folded: number[] = [];
  const used = new Set<number>();

  for (const raw of midis) {
    let m = raw;
    while (m < VOICING_MIN_MIDI) m += 12;
    while (m > VOICING_MAX_MIDI) m -= 12;

    if (used.has(m)) {
      if (m + 12 <= VOICING_MAX_MIDI && !used.has(m + 12)) {
        m += 12;
      } else if (m - 12 >= VOICING_MIN_MIDI && !used.has(m - 12)) {
        m -= 12;
      } else {
        continue;
      }
    }

    used.add(m);
    folded.push(m);
  }

  return folded.sort((a, b) => a - b);
}

export function buildRootPositionVoicing(
  chromas: readonly number[],
  octaveOffset = 0,
): number[] {
  if (chromas.length === 0) {
    return [60, 64, 67];
  }

  const clampedOffset = clamp(Math.round(octaveOffset), -1, 1);
  const baseOctaveMidi = VOICING_MIN_MIDI + clampedOffset * 12;

  const stacked: number[] = [];
  let prev = baseOctaveMidi + chromas[0] - 1;
  for (const chroma of chromas) {
    let candidate = Math.floor(prev / 12) * 12 + chroma;
    while (candidate <= prev) {
      candidate += 12;
    }
    stacked.push(candidate);
    prev = candidate;
  }

  const minNote = stacked[0];
  const maxNote = stacked[stacked.length - 1];

  if (minNote >= VOICING_MIN_MIDI && maxNote <= VOICING_MAX_MIDI) {
    return stacked;
  }

  if (minNote - 12 >= VOICING_MIN_MIDI && maxNote - 12 <= VOICING_MAX_MIDI) {
    return stacked.map((m) => m - 12);
  }

  if (minNote + 12 >= VOICING_MIN_MIDI && maxNote + 12 <= VOICING_MAX_MIDI) {
    return stacked.map((m) => m + 12);
  }

  return foldIntoVoicingRange(stacked);
}

export function generateValidInversions(chromas: readonly number[]): number[][] {
  if (chromas.length === 0) {
    return [[60, 64, 67]];
  }

  const results: number[][] = [];
  const seen = new Set<string>();
  const len = chromas.length;

  for (let rotation = 0; rotation < len; rotation++) {
    const rotated = chromas.map((_, idx) => chromas[(rotation + idx) % len]);

    for (const baseMidi of [36, 48, 60]) {
      const voicing: number[] = [];
      let prev = baseMidi + rotated[0] - 1;

      for (const chroma of rotated) {
        let candidate = Math.floor(prev / 12) * 12 + chroma;
        while (candidate <= prev) {
          candidate += 12;
        }
        voicing.push(candidate);
        prev = candidate;
      }

      const inRange = voicing.every(
        (m) => m >= VOICING_MIN_MIDI && m <= VOICING_MAX_MIDI,
      );
      if (inRange) {
        const key = voicing.join(',');
        if (!seen.has(key)) {
          seen.add(key);
          results.push(voicing);
        }
      }
    }
  }

  if (results.length === 0) {
    results.push(buildRootPositionVoicing(chromas, 0));
  }

  return results;
}

export function voicingDistance(
  a: readonly number[],
  b: readonly number[],
): number {
  if (a.length === 0 || b.length === 0) return 0;

  if (a.length === b.length) {
    let total = 0;
    for (let i = 0; i < a.length; i++) {
      total += Math.abs(a[i] - b[i]);
    }
    return total / a.length;
  }

  let sumAtoB = 0;
  for (const x of a) {
    let minD = Infinity;
    for (const y of b) {
      const d = Math.abs(x - y);
      if (d < minD) minD = d;
    }
    sumAtoB += minD;
  }

  let sumBtoA = 0;
  for (const y of b) {
    let minD = Infinity;
    for (const x of a) {
      const d = Math.abs(y - x);
      if (d < minD) minD = d;
    }
    sumBtoA += minD;
  }

  return (sumAtoB / a.length + sumBtoA / b.length) / 2;
}

export function measureAverageVoiceDistance(
  chords: readonly ResolvedChord[],
): number {
  const active = chords.filter((c) => !c.muted);
  if (active.length < 2) return 0;

  let total = 0;
  for (let i = 1; i < active.length; i++) {
    total += voicingDistance(active[i - 1].voicingMidis, active[i].voicingMidis);
  }
  return total / (active.length - 1);
}

export function resolveProgression(
  slots: readonly ChordSlot[],
  enableVoiceLeading: boolean,
): ResolvedChord[] {
  const resolved: ResolvedChord[] = [];
  let currentBeat = 0;
  let prevActiveVoicing: readonly number[] | null = null;

  for (const slot of slots) {
    const parsed = parseChordSymbol(slot.symbol);
    const durationBeats = Math.max(0.25, Math.round(slot.beats * 4) / 4);
    let chosenVoicing: number[];

    if (!enableVoiceLeading) {
      chosenVoicing = buildRootPositionVoicing(parsed.chromas, slot.octaveOffset);
    } else {
      const candidates = generateValidInversions(parsed.chromas);
      const targetCenter = clamp(
        TONAL_CENTER_MIDI + slot.octaveOffset * 12,
        52,
        68,
      );

      if (prevActiveVoicing === null) {
        chosenVoicing = candidates[0];
        let bestScore = Infinity;
        for (const cand of candidates) {
          let distSum = 0;
          for (const m of cand) {
            distSum += Math.abs(m - targetCenter);
          }
          const score = distSum / cand.length;
          if (score < bestScore) {
            bestScore = score;
            chosenVoicing = cand;
          }
        }
      } else {
        chosenVoicing = candidates[0];
        let bestScore = Infinity;
        for (const cand of candidates) {
          const score =
            voicingDistance(prevActiveVoicing, cand) +
            0.05 * Math.abs(mean(cand) - targetCenter);
          if (score < bestScore) {
            bestScore = score;
            chosenVoicing = cand;
          }
        }
      }
    }

    if (!slot.muted) {
      prevActiveVoicing = chosenVoicing;
    }

    resolved.push({
      slotId: slot.id,
      symbol: slot.symbol.trim() || 'C',
      root: parsed.root,
      bassNote: parsed.bassNote,
      bassMidi: parsed.bassMidi,
      voicingMidis: chosenVoicing,
      voicingNotes: chosenVoicing.map((m) => Note.fromMidi(m)),
      startBeat: currentBeat,
      durationBeats,
      muted: slot.muted,
      compPattern: slot.compPattern,
    });

    currentBeat += durationBeats;
  }

  return resolved;
}
