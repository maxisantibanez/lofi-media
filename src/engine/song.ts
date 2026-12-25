import {
  tracks,
  type AutomationPoint,
  type Bend,
  type ChordSlot,
  type Clip,
  type Drums,
  type LiveContent,
  type Pattern,
  type ResolvedChord,
  type SerializedLabState,
  type Song,
  type Track,
} from '../types/music';
import { defaultBend } from './bend';
import { FILL_STEPS, pickFill, type FillStep } from './drumEngine';
import { arrange, type ScheduledNote } from './roll';
import { resolveProgression } from './voiceLeading';

export const MAX_PATTERNS = 256;
export const MAX_CLIPS = 2048;
/** 1024 bars. */
export const MAX_SONG_BEATS = 4096;

export const TRACK_KEYS = {
  chords: ['slots', 'customChordNotes', 'bend'],
  bass: ['bassStyle', 'bassNotes'],
  melody: ['melody'],
  drums: ['drums'],
} as const satisfies Record<Track, readonly (keyof LiveContent)[]>;

export const chordBeats = (slots: readonly ChordSlot[]) =>
  slots.reduce((sum, slot) => sum + slot.beats, 0);

/** The part of the live content that belongs to one track. */
export const trackContent = (
  state: LiveContent,
  track: Track,
): Partial<LiveContent> =>
  Object.fromEntries(
    TRACK_KEYS[track].map((key) => [key, state[key] ?? null]),
  );

export const findPattern = (song: Song, id: string): Pattern =>
  song.patterns.find((p) => p.id === id)!;

/** Content of a pattern; what it does not own, or all of it when open, is the live one. */
export const patternContent = (
  state: LiveContent,
  pattern: Pattern,
): LiveContent =>
  pattern.content
    ? {
        ...liveContent(state),
        ...pattern.content,
      }
    : state;

export const liveContent = (state: LiveContent): LiveContent => ({
  slots: state.slots,
  customChordNotes: state.customChordNotes ?? null,
  bend: state.bend,
  bassStyle: state.bassStyle,
  bassNotes: state.bassNotes ?? null,
  melody: state.melody,
  drums: state.drums,
});

/** Length after which a pattern repeats. Generated bass and melody last as long as the chords. */
export function patternBeats(state: LiveContent, pattern: Pattern): number {
  const content = patternContent(state, pattern);
  if (pattern.track === 'drums') return content.drums.pattern.KICK.length / 4;
  const drawn =
    pattern.track === 'bass'
      ? content.bassNotes
      : pattern.track === 'melody' && content.melody.notes;
  return (drawn && pattern.beats) || chordBeats(content.slots);
}

export const clipEnd = (clip: Clip) => clip.start + clip.length;
export const songBeats = (song: Song) =>
  song.clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0) || 16;

export interface TickPlace {
  readonly clipId: string;
  readonly patternId: string;
  /** Sixteenth inside the pattern. */
  readonly step: number;
}
export interface TimelineTick {
  readonly notes: readonly ScheduledNote[];
  readonly drums: {
    readonly drums: Drums;
    readonly step: number;
    readonly bar: number;
    /** Set on the last sixteenths of a clip that ends with a fill. */
    readonly fill: FillStep | false;
  } | null;
  readonly bend: Bend;
  readonly slotIndex: number;
  /** What every track is playing here. */
  readonly at: Readonly<Partial<Record<Track, TickPlace>>>;
}
export interface Timeline {
  readonly ticks: readonly TimelineTick[];
  readonly lanes: ReadonlyMap<string, readonly AutomationPoint[]>;
}

type Draft = {
  -readonly [K in keyof TimelineTick]: K extends 'notes'
    ? ScheduledNote[]
    : K extends 'at'
      ? Partial<Record<Track, TickPlace>>
      : TimelineTick[K];
};

/** Calls back with the start of every repetition of a pattern that a clip touches. */
function eachRepeat(
  clip: Clip,
  beats: number,
  visit: (start: number, repeat: number) => void,
) {
  const offset = (clip.offset ?? 0) % beats;
  let repeat = 0;
  for (let at = clip.start - offset; at < clipEnd(clip); at += beats)
    visit(at, repeat++);
}

/** Chords over the whole song. Where no clip plays, the open pattern lends its harmony. */
function harmony(
  state: SerializedLabState,
  clips: readonly Clip[],
  total: number,
): ResolvedChord[] {
  const out: ResolvedChord[] = [];
  const lay = (clip: Clip, slots: readonly ChordSlot[]) => {
    const chords = resolveProgression(slots, state.voiceLeading);
    eachRepeat(clip, chordBeats(slots), (base) => {
      for (const chord of chords) {
        const from = Math.max(clip.start, base + chord.startBeat);
        const to = Math.min(
          clipEnd(clip),
          base + chord.startBeat + chord.durationBeats,
        );
        if (from < to)
          out.push({
            ...chord,
            startBeat: from,
            durationBeats: to - from,
            patternBeat: chord.startBeat,
          });
      }
    });
  };
  let at = 0;
  const gap = (end: number) => {
    if (end > at)
      lay({ id: '', patternId: '', start: at, length: end - at }, state.slots);
  };
  for (const clip of clips) {
    gap(clip.start);
    lay(clip, patternContent(state, findPattern(state.song, clip.patternId)).slots);
    at = clipEnd(clip);
  }
  gap(total);
  return out;
}

const SILENT_MELODY = { enabled: false } as const;

/** Lays patterns on the sixteenth grid that sound, screen and MIDI export share. */
export function compileTimeline(
  state: SerializedLabState,
  mode: 'section' | 'song',
): Timeline {
  const { song, bpm } = state;
  const inSong = mode === 'song';
  let total: number;
  let clips: Clip[];
  if (inSong) {
    total = songBeats(song);
    clips = [...song.clips].sort((a, b) => a.start - b.start);
  } else {
    // The open patterns together, as long as the longest of them.
    const open = tracks.map((t) => findPattern(song, song.active[t]));
    total = Math.max(...open.map((p) => patternBeats(state, p)));
    clips = open.map((p) => ({
      id: `open-${p.id}`,
      patternId: p.id,
      start: 0,
      length: total,
    }));
  }
  const ticks: Draft[] = Array.from({ length: Math.round(total * 4) }, () => ({
    notes: [],
    drums: null,
    bend: defaultBend,
    slotIndex: -1,
    at: {},
  }));
  const beatSec = 60 / bpm;
  const trackOf = (clip: Clip) => findPattern(song, clip.patternId).track;
  // A muted chord clip keeps guiding the bass and the melody.
  const chordClips = clips.filter((c) => trackOf(c) === 'chords');
  const chords = harmony(state, chordClips, total);

  clips.forEach((clip, clipIndex) => {
    if (clip.muted) return;
    const pattern = findPattern(song, clip.patternId);
    const { track } = pattern;
    const content = patternContent(state, pattern);
    const beats = patternBeats(state, pattern);
    const end = clipEnd(clip);
    const put = (note: ScheduledNote, beat: number) => {
      if (beat < clip.start || beat >= end) return;
      const left = end - beat;
      ticks[Math.round(beat * 4)]?.notes.push({
        ...note,
        startBeat: beat,
        durationBeats: Math.min(note.durationBeats, left),
        durationSec: Math.min(note.durationSec, left * beatSec),
        clipId: clip.id,
      });
    };
    // Every clip and repetition is played a little differently, but always the same way.
    const feel = (repeat: number) => ({
      ...state.humanize,
      seed: state.humanize.seed + clipIndex * 613 + repeat * 101,
    });
    const groove = {
      key: state.key,
      customChordNotes: null,
      drums: content.drums,
      melody: { ...content.melody, ...SILENT_MELODY },
      bassStyle: content.bassStyle,
    };

    for (let i = 0; i < clip.length * 4; i++) {
      const tick = ticks[Math.round(clip.start * 4) + i];
      if (!tick) break;
      const step = (i + Math.round((clip.offset ?? 0) * 4)) % (beats * 4);
      tick.at[track] = { clipId: clip.id, patternId: pattern.id, step };
      if (track === 'chords') tick.bend = content.bend;
    }

    if (track === 'chords') {
      const resolved = resolveProgression(content.slots, state.voiceLeading);
      eachRepeat(clip, beats, (base, repeat) => {
        const steps = arrange(resolved, bpm, feel(repeat), {
          ...groove,
          customChordNotes:
            content.customChordNotes?.map((n) => ({
              ...n,
              voice: 'chords' as const,
            })) ?? null,
        });
        for (const note of steps.flat())
          if (note.track === 'chords') put(note, base + note.startBeat);
        for (const chord of resolved)
          for (let i = 0; i < chord.durationBeats * 4; i++) {
            const beat = base + chord.startBeat + i / 4;
            const tick = ticks[Math.round(beat * 4)];
            if (tick && beat >= clip.start && beat < end)
              tick.slotIndex = resolved.indexOf(chord);
          }
      });
      return;
    }

    if (track === 'drums') {
      const fillFrom = clip.length * 4 - FILL_STEPS;
      const first = Math.round(clip.start * 4);
      const variant = pickFill(
        state.humanize.seed,
        Math.floor((first + clip.length * 4 - 1) / 16),
      );
      for (let i = 0; i < clip.length * 4; i++) {
        const tick = ticks[first + i];
        if (!tick) break;
        const step = i + Math.round((clip.offset ?? 0) * 4);
        tick.drums = {
          drums: content.drums,
          step,
          bar: Math.floor(first / 16) + Math.floor(step / 16),
          fill: !!clip.fill && i >= fillFrom && { variant, column: i - fillFrom },
        };
      }
      return;
    }

    const drawn = track === 'bass' ? content.bassNotes : content.melody.notes;
    if (drawn) {
      eachRepeat(clip, beats, (base) => {
        for (const n of drawn)
          if (n.startBeat < beats) {
            const length = Math.min(n.durationBeats, beats - n.startBeat);
            put(
              {
                ...n,
                track,
                durationBeats: length,
                offsetSec: 0,
                durationSec: Math.max(0.02, length * beatSec),
              },
              base + n.startBeat,
            );
          }
      });
      return;
    }
    const under = chords.flatMap((c) => {
      const from = Math.max(c.startBeat, clip.start);
      const to = Math.min(c.startBeat + c.durationBeats, end);
      return from < to
        ? [{ ...c, startBeat: from - clip.start, durationBeats: to - from }]
        : [];
    });
    const steps = arrange(under, bpm, feel(0), {
      ...groove,
      melody: { ...content.melody, enabled: track === 'melody' },
    });
    for (const note of steps.flat())
      if (note.track === track) put(note, clip.start + note.startBeat);
  });

  return {
    ticks,
    lanes: new Map(
      inSong
        ? Object.entries(song.automation).filter(([, points]) => points.length)
        : [],
    ),
  };
}
