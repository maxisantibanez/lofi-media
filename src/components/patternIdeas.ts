import { Note } from 'tonal';
import { PRESETS } from '../data/presets';
import { patterns as grooves } from '../engine/drumEngine';
import { addPattern, type NewPattern } from '../store/songActions';
import { useLabStore } from '../store/useLabStore';
import {
  BASS_STYLES,
  type ChordSlot,
  type LiveContent,
  type Track,
} from '../types/music';

export interface Idea {
  readonly track: Track;
  readonly name: string;
  readonly detail: string;
  readonly content: () => Partial<LiveContent>;
}

const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const chroma = (key: string) => Note.chroma(key.split(' ')[0]) ?? 0;

/** Moves chord symbols, slash basses included, from one key to another. */
export function transposeSlots(
  slots: readonly ChordSlot[],
  from: string,
  to: string,
): ChordSlot[] {
  const shift = (chroma(to) - chroma(from) + 12) % 12;
  const move = (name: string) =>
    NOTE_NAMES[((Note.chroma(name) ?? 0) + shift) % 12];
  return slots.map((slot) => ({
    ...slot,
    symbol: slot.symbol
      .replace(/^[A-G][#b]?/, move)
      .replace(/\/([A-G][#b]?)$/, (_, bass: string) => `/${move(bass)}`),
  }));
}

const STYLE_NAMES: Record<string, string> = {
  sustain: 'Held roots',
  pulse: 'Pulse',
  octaves: 'Octaves',
  syncopated: 'Syncopated',
  walking: 'Walking',
};

/** Ready-made patterns that fit the key of the project. */
export function ideasFor(track: Track, key: string): Idea[] {
  const live = () => useLabStore.getState();
  if (track === 'drums')
    return Object.entries(grooves).map(([name, pattern]) => ({
      track,
      name,
      detail: `${pattern.KICK.length / 16} bar${pattern.KICK.length > 16 ? 's' : ''}`,
      content: () => ({ drums: { ...live().drums, pattern } }),
    }));
  if (track === 'chords')
    return PRESETS.filter((p) => p.key.split(' ')[1] === key.split(' ')[1]).map(
      (p) => {
        const slots = transposeSlots(p.slots, p.key, key);
        return {
          track,
          name: p.name,
          detail: slots.map((s) => s.symbol).join(' '),
          content: () => ({ slots, customChordNotes: null }),
        };
      },
    );
  if (track === 'bass')
    return BASS_STYLES.map((bassStyle) => ({
      track,
      name: STYLE_NAMES[bassStyle],
      detail: 'Follows the chords',
      content: () => ({ bassStyle, bassNotes: null }),
    }));
  return (
    [
      ['Sparse', 'sparse', 0.5],
      ['Pentatonic', 'pentatonic', 0.7],
      ['Arpeggio', 'arp', 0.8],
    ] as const
  ).map(([name, style, density]) => ({
    track,
    name,
    detail: 'Follows the chords',
    content: () => ({
      melody: {
        ...live().melody,
        notes: undefined,
        phrases: {},
        lockedSlots: [],
        style,
        density,
        seed: Math.floor(Math.random() * 1e6),
      },
    }),
  }));
}

/** A blank pattern to write from scratch. */
export function emptyPattern(track: Track): NewPattern {
  const { key, drums, melody } = useLabStore.getState();
  const [tonic, mode] = key.split(' ');
  if (track === 'drums') {
    const row = '0'.repeat(16);
    return {
      name: 'New beat',
      content: {
        drums: {
          ...drums,
          pattern: { KICK: row, SNARE: row, RIM: row, CH: row, OH: row },
        },
      },
    };
  }
  if (track === 'chords')
    return {
      name: 'New chords',
      content: {
      customChordNotes: null,
      slots: Array.from({ length: 4 }, (_, i) => ({
        id: `slot-${i + 1}`,
        symbol: tonic + (mode === 'Minor' ? 'm7' : 'maj7'),
        beats: 4,
        octaveOffset: 0,
        muted: false,
      })),
      },
    };
  if (track === 'bass')
    return { name: 'New bass', content: { bassNotes: [] }, beats: 16 };
  return {
    name: 'New lead',
    content: { melody: { ...melody, notes: [], phrases: {}, lockedSlots: [] } },
    beats: 16,
  };
}

export function addEmptyPattern(track: Track) {
  const { name, content, beats } = emptyPattern(track);
  return addPattern(track, name, content, beats);
}
