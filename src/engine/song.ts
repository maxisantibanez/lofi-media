import type {
  AutomationPoint,
  ChordSlot,
  Drums,
  PianoRollNote,
  SectionContent,
  SerializedLabState,
  Song,
  SongBlock,
  SongSection,
  Track,
  Bend,
} from '../types/music';
import { defaultBend } from './bend';
import { FILL_STEPS, patterns, pickFill, type FillStep } from './drumEngine';
import { arrange, type ScheduledNote } from './roll';
import { parseChordSymbol, resolveProgression } from './voiceLeading';
import { Note } from 'tonal';

export const MAX_SECTIONS = 16;
export const MAX_BLOCKS = 64;

export const pickContent = (s: SectionContent): SectionContent => ({
  slots: s.slots,
  customChordNotes: s.customChordNotes ?? null,
  melody: s.melody,
  drums: s.drums,
  bassStyle: s.bassStyle,
  bend: s.bend,
});

type SongState = SectionContent & { readonly song: Song };

/** Content of any section; the active one is read from the live editor state. */
export function sectionContent(state: SongState, id: string): SectionContent {
  return state.song.sections.find((s) => s.id === id)?.content ?? state;
}

export const sectionBeats = (content: Pick<SectionContent, 'slots'>) =>
  content.slots.reduce((sum, slot) => sum + slot.beats, 0);

export interface PlacedBlock {
  readonly block: SongBlock;
  readonly section: SongSection;
  readonly content: SectionContent;
  readonly start: number;
  readonly beats: number;
}

export function placeBlocks(state: SongState): PlacedBlock[] {
  let start = 0;
  return state.song.blocks.map((block) => {
    const section = state.song.sections.find((s) => s.id === block.sectionId)!;
    const content = sectionContent(state, section.id);
    const beats = sectionBeats(content);
    const placed = { block, section, content, start, beats };
    start += beats;
    return placed;
  });
}

export interface TimelineTick {
  readonly notes: readonly ScheduledNote[];
  readonly drums: Drums | null;
  /** Set on the last sixteenths of a block that ends with a fill. */
  readonly fill: FillStep | false;
  readonly bend: Bend;
  /** Sixteenth counted from the start of the section. */
  readonly step: number;
  readonly slotIndex: number;
  readonly slotStep: number;
  readonly sectionId: string;
  readonly blockIndex: number;
}

export interface Timeline {
  readonly ticks: readonly TimelineTick[];
  readonly lanes: ReadonlyMap<string, readonly AutomationPoint[]>;
}

function compileSection(
  state: SerializedLabState,
  content: SectionContent,
  sectionId: string,
  block?: SongBlock,
  blockIndex = -1,
  startBeat = 0,
): TimelineTick[] {
  const chords = resolveProgression(content.slots, state.voiceLeading);
  const muted = (track: Track) => !!block?.muted.includes(track);
  // Each block gets its own humanization, so a repeated section is never an exact copy.
  const humanize = {
    ...state.humanize,
    seed: state.humanize.seed + Math.max(0, blockIndex) * 613,
  };
  const steps = arrange(chords, state.bpm, humanize, {
    ...content,
    key: state.key,
  });
  const drums = content.drums.enabled && !muted('drums') ? content.drums : null;
  const fillStart = steps.length - FILL_STEPS;
  // Chosen once per block, as a bar line of the song can fall inside the fill.
  const variant = pickFill(
    state.humanize.seed,
    Math.floor((startBeat * 4 + steps.length - 1) / 16),
  );
  let slotIndex = 0;
  let slotStep = 0;
  return steps.map((notes, step) => {
    if (slotStep >= content.slots[slotIndex].beats * 4) {
      slotIndex++;
      slotStep = 0;
    }
    return {
      notes: notes.filter((n) => !muted(n.track)),
      drums,
      fill:
        !!block?.fill &&
        step >= fillStart && { variant, column: step - fillStart },
      bend: content.bend,
      step,
      slotIndex,
      slotStep: slotStep++,
      sectionId,
      blockIndex,
    };
  });
}

/** Lanes in song beats, joined from the envelopes that travel with each block. */
export function songLanes(placed: readonly PlacedBlock[]) {
  const lanes = new Map<string, AutomationPoint[]>();
  for (const { block, start, beats } of placed)
    for (const [key, points] of Object.entries(block.automation))
      for (const p of points)
        if (p.beat < beats)
          lanes.set(key, [
            ...(lanes.get(key) ?? []),
            { beat: start + p.beat, value: p.value },
          ]);
  return lanes;
}

export function compileTimeline(
  state: SerializedLabState,
  mode: 'section' | 'song',
): Timeline {
  if (mode === 'section')
    return {
      ticks: compileSection(state, state, state.song.activeId),
      lanes: new Map(),
    };
  const placed = placeBlocks(state);
  return {
    ticks: placed.flatMap(({ block, section, content, start }, i) =>
      compileSection(state, content, section.id, block, i, start),
    ),
    lanes: songLanes(placed),
  };
}

export const singleSong = (name = 'Section A'): Song => ({
  activeId: 'section-1',
  sections: [{ id: 'section-1', name }],
  blocks: [
    {
      id: 'block-1',
      sectionId: 'section-1',
      muted: [],
      fill: false,
      automation: {},
    },
  ],
});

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
  verse: SectionContent,
  chorusPattern = 'Open Hook',
): Song {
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
    melody: verse.melody.enabled
      ? lead
      : { ...lead, style: 'pentatonic', density: 0.7 },
    drums: {
      ...verse.drums,
      enabled: true,
      pattern: patterns[chorusPattern],
      variation: 0.45,
    },
    bassStyle: 'octaves',
  };
  const bridge: SectionContent = {
    ...verse,
    customChordNotes: null,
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
      pattern: patterns['Rim Break'],
      variation: 0.3,
    },
    bassStyle: 'sustain',
    bend: {
      ...defaultBend,
      enabled: true,
      shape: 'worn-tape',
      lengthBeats: 8,
      depth: 0.6,
      random: 0.3,
    },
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
  return {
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
  };
}
