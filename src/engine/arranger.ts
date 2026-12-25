import { Note } from 'tonal';
import {
  tracks,
  type AutomationPoint,
  type ChordSlot,
  type Clip,
  type LiveContent,
  type Pattern,
  type PianoRollNote,
  type Song,
  type Track,
} from '../types/music';
import { patterns as grooves } from './drumEngine';
import { TRACK_KEYS, chordBeats } from './song';
import { parseChordSymbol } from './voiceLeading';

/**
 * Songs used to be rows of sections that carried all four tracks. Older files still are,
 * and it remains the shortest way to describe a full form, so both become clips here.
 */
export type SectionContent = LiveContent;
export interface Section {
  readonly id: string;
  readonly name: string;
  /** Missing on the open section, whose content is the live one. */
  readonly content?: SectionContent;
}
export interface Block {
  readonly id: string;
  readonly sectionId: string;
  readonly muted: readonly Track[];
  readonly fill: boolean;
  /** Beats counted from the start of the block. */
  readonly automation: Readonly<Record<string, readonly AutomationPoint[]>>;
}
export interface SectionSong {
  readonly activeId: string;
  readonly sections: readonly Section[];
  readonly blocks: readonly Block[];
}

const NAMES: Record<Track, string> = {
  chords: 'chords',
  bass: 'bass',
  melody: 'lead',
  drums: 'beat',
};

/** The old chord roll also held the bass notes. */
function splitRoll(content: SectionContent): SectionContent {
  const notes = content.customChordNotes;
  if (!notes || content.bassNotes) return content;
  const isBass = (n: PianoRollNote) =>
    (n.voice ?? (n.midi < 48 ? 'bass' : 'chords')) === 'bass';
  return {
    ...content,
    customChordNotes: notes
      .filter((n) => !isBass(n))
      .map((n) => ({ ...n, voice: 'chords' as const })),
    bassNotes: notes
      .filter(isBass)
      .map((n) => ({ ...n, voice: 'bass' as const })),
  };
}

export function fromSections(
  live: SectionContent,
  old: SectionSong,
): { live: LiveContent; song: Song } {
  const patterns: Pattern[] = [];
  const known = new Map<string, string>();
  const ids = new Map<string, Record<Track, string>>();
  // The open section goes first, so patterns shared with others stay open.
  const order = [...old.sections].sort(
    (a, b) => Number(b.id === old.activeId) - Number(a.id === old.activeId),
  );
  const contents = new Map(
    order.map((s) => [s.id, splitRoll(s.content ?? live)]),
  );
  for (const section of order) {
    const content = contents.get(section.id)!;
    const mine = {} as Record<Track, string>;
    for (const track of tracks) {
      const own: Record<string, unknown> = {};
      for (const key of TRACK_KEYS[track]) own[key] = content[key] ?? null;
      if (track === 'melody') own.melody = { ...content.melody, enabled: true };
      if (track === 'drums') own.drums = { ...content.drums, enabled: true };
      const drawn =
        track === 'melody'
          ? !!content.melody.notes
          : track === 'bass' && !!content.bassNotes;
      const beats = drawn ? chordBeats(content.slots) : undefined;
      const print = JSON.stringify([track, own, beats]);
      let id = known.get(print);
      if (!id) {
        id = `${track}-${section.id}`;
        known.set(print, id);
        patterns.push({
          id,
          track,
          name: `${section.name} ${NAMES[track]}`,
          ...(beats ? { beats } : {}),
          ...(section.id === old.activeId
            ? {}
            : { content: own as Partial<LiveContent> }),
        });
      }
      mine[track] = id;
    }
    ids.set(section.id, mine);
  }

  const clips: Clip[] = [];
  const automation: Record<string, AutomationPoint[]> = {};
  const markers: { beat: number; name: string }[] = [];
  let start = 0;
  for (const block of old.blocks) {
    const section = old.sections.find((s) => s.id === block.sectionId)!;
    const content = contents.get(section.id)!;
    const length = chordBeats(content.slots);
    const silent: Track[] = [...block.muted];
    if (!content.melody.enabled) silent.push('melody');
    if (!content.drums.enabled) silent.push('drums');
    for (const track of tracks)
      if (!silent.includes(track))
        clips.push({
          id: `clip-${clips.length + 1}`,
          patternId: ids.get(section.id)![track],
          start,
          length,
          ...(track === 'drums' && block.fill ? { fill: true } : {}),
        });
    for (const [key, points] of Object.entries(block.automation))
      for (const p of points)
        if (p.beat < length)
          (automation[key] ??= []).push({ beat: start + p.beat, value: p.value });
    markers.push({ beat: start, name: section.name });
    start += length;
  }
  const open = contents.get(old.activeId)!;
  // Patterns nobody plays only clutter the browser, unless they are the open ones.
  const used = new Set(clips.map((c) => c.patternId));
  const active = ids.get(old.activeId)!;
  return {
    live: {
      ...open,
      melody: { ...open.melody, enabled: true },
      drums: { ...open.drums, enabled: true },
    },
    song: {
      active,
      patterns: patterns.filter(
        (p) => used.has(p.id) || active[p.track] === p.id,
      ),
      clips,
      markers,
      automation,
    },
  };
}

export const singleSection: SectionSong = {
  activeId: 'a',
  sections: [{ id: 'a', name: 'Loop' }],
  blocks: [{ id: 'a', sectionId: 'a', muted: [], fill: false, automation: {} }],
};

/** Replaces the second half of the last chord with the dominant of the first one. */
export function addTurnaround(slots: readonly ChordSlot[]): ChordSlot[] {
  const last = slots[slots.length - 1];
  const half = Math.floor(last.beats * 2) / 4;
  if (slots.length >= 16 || last.beats < 2) return [...slots];
  const root = parseChordSymbol(slots[0].symbol).rootChroma;
  const name = Note.fromMidi(60 + ((root + 7) % 12)).slice(0, -1);
  const used = new Set(slots.map((s) => s.id));
  let n = slots.length + 1;
  while (used.has(`slot-${n}`)) n++;
  return [
    ...slots.slice(0, -1),
    { ...last, beats: last.beats - half },
    {
      id: `slot-${n}`,
      symbol: `${name}7#9`,
      beats: half,
      octaveOffset: 0,
      muted: false,
      compPattern: 'hold',
    },
  ];
}

const comp = (
  slots: readonly ChordSlot[],
  ...cycle: NonNullable<ChordSlot['compPattern']>[]
) =>
  slots.map((slot, i) => ({ ...slot, compPattern: cycle[i % cycle.length] }));

/** Builds a full form around one loop. The loop itself becomes the verse, untouched. */
export function arrangeSong(
  live: LiveContent,
  chorusPattern = 'Open Hook',
): { live: LiveContent; song: Song } {
  const verse: SectionContent = live;
  const manual: PianoRollNote[] | null = verse.customChordNotes ?? null;
  const lead = { ...verse.melody, enabled: true };
  const intro: SectionContent = {
    ...verse,
    customChordNotes: manual,
    slots: comp(verse.slots, 'hold'),
    drums: { ...verse.drums, enabled: false },
    melody: { ...verse.melody, enabled: false },
    bassStyle: 'sustain',
  };
  const chorus: SectionContent = {
    ...verse,
    customChordNotes: manual,
    // Hand-drawn notes belong to the original chords, so keep those as they are.
    slots: manual
      ? verse.slots
      : comp(addTurnaround(verse.slots), 'syncopated', 'push', 'charleston'),
    melody: verse.melody.notes
      ? lead
      : {
          ...lead,
          style: 'pentatonic',
          density: 0.7,
          seed: (verse.melody.seed + 3) >>> 0,
        },
    drums: {
      ...verse.drums,
      enabled: true,
      pattern: grooves[chorusPattern],
      variation: 0.45,
    },
    bassStyle: 'octaves',
  };
  const bridge: SectionContent = {
    ...verse,
    customChordNotes: null,
    bassNotes: null,
    slots: comp(verse.slots, 'broken', 'broken', 'broken', 'hold'),
    melody: {
      ...lead,
      notes: undefined,
      phrases: {},
      lockedSlots: [],
      style: 'sparse',
      density: 0.5,
      seed: (verse.melody.seed + 7) >>> 0,
    },
    drums: {
      ...verse.drums,
      enabled: true,
      pattern: grooves['Rim Break'],
      variation: 0.3,
    },
    bassStyle: 'sustain',
  };
  const form: [string, readonly Track[], boolean][] = [
    ['intro', [], false],
    ['verse', ['melody'], false],
    ['verse', [], true],
    ['chorus', [], true],
    ['bridge', [], false],
    ['verse', [], true],
    ['chorus', [], true],
    ['intro', ['bass'], false],
  ];
  return fromSections(live, {
    activeId: 'verse',
    sections: [
      { id: 'intro', name: 'Intro', content: intro },
      { id: 'verse', name: 'Verse' },
      { id: 'chorus', name: 'Chorus', content: chorus },
      { id: 'bridge', name: 'Bridge', content: bridge },
    ],
    blocks: form.map(([sectionId, muted, fill], i) => ({
      id: `block-${i + 1}`,
      sectionId,
      muted,
      fill,
      automation: {},
    })),
  });
}
