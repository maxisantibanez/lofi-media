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
  type TrackInfo,
} from '../types/music';
import { defaultBend } from './bend';
import { FILL_STEPS, pickFill, type FillStep } from './drumEngine';
import { arrange, type ScheduledNote } from './roll';
import { resolveProgression } from './voiceLeading';

export const MAX_PATTERNS = 256;
export const MAX_CLIPS = 2048;
/** Far beyond any real song; it only keeps a damaged file from opening. */
export const MAX_TRACKS = 256;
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

const DEFAULT_TRACKS: readonly TrackInfo[] = tracks.map((kind) => ({
  id: kind,
  kind,
  name: kind[0].toUpperCase() + kind.slice(1),
}));
/** Every track of a song, from top to bottom. */
export const tracksOf = (song: Pick<Song, 'tracks'>): readonly TrackInfo[] =>
  song.tracks ?? DEFAULT_TRACKS;
/** First track of a kind: the one that leads and that generated songs are written on. */
export const mainTrack = (song: Pick<Song, 'tracks'>, kind: Track) =>
  tracksOf(song).find((t) => t.kind === kind);
/** The track field of a clip: nothing on a default track. */
export const onTrack = ({ id, kind }: Pick<TrackInfo, 'id' | 'kind'>) =>
  id === kind ? {} : { track: id };
export const findTrack = (song: Pick<Song, 'tracks'>, id: string) =>
  tracksOf(song).find((t) => t.id === id);

/** Id of the track that a clip plays on. */
export const clipTrack = (song: Song, clip: Clip): string =>
  clip.track ?? findPattern(song, clip.patternId).track;

/** Pattern that a track works on: the one a click adds, and the one that loops. */
export function openPatternId(song: Song, track: TrackInfo): string {
  const id = song.opens?.[track.id];
  return id && song.patterns.some((p) => p.id === id)
    ? id
    : song.active[track.kind];
}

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
  /** Chord tracks only. */
  readonly bend?: Bend;
  readonly slotIndex?: number;
}
export interface DrumPlace {
  readonly track: string;
  readonly drums: Drums;
  readonly step: number;
  readonly bar: number;
  /** Set on the last sixteenths of a clip that ends with a fill. */
  readonly fill: FillStep | false;
}
export interface TimelineTick {
  readonly notes: readonly ScheduledNote[];
  readonly drums: readonly DrumPlace[];
  /** Of the chords that lead: the topmost chord track that plays here. */
  readonly bend: Bend;
  readonly slotIndex: number;
  /** What every track is playing here, by track id. */
  readonly at: Readonly<Record<string, TickPlace>>;
}
export interface Timeline {
  readonly ticks: readonly TimelineTick[];
  readonly lanes: ReadonlyMap<string, readonly AutomationPoint[]>;
}

type Draft = {
  -readonly [K in keyof TimelineTick]: K extends 'notes'
    ? ScheduledNote[]
    : K extends 'drums'
      ? DrumPlace[]
      : K extends 'at'
        ? Record<string, TickPlace>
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

/** The chords that bass and melody follow: upper tracks lead, lower ones fill their gaps. */
function leadingClips(song: Song, clips: readonly Clip[]): Clip[] {
  const out: Clip[] = [];
  for (const { id, kind } of tracksOf(song)) {
    if (kind !== 'chords') continue;
    for (const clip of clips.filter((c) => clipTrack(song, c) === id)) {
      let parts = [{ start: clip.start, end: clipEnd(clip) }];
      for (const taken of out)
        parts = parts.flatMap(({ start, end }) =>
          [
            { start, end: Math.min(end, taken.start) },
            { start: Math.max(start, clipEnd(taken)), end },
          ].filter((part) => part.start < part.end),
        );
      for (const { start, end } of parts)
        out.push({
          ...clip,
          start,
          length: end - start,
          offset: (clip.offset ?? 0) + start - clip.start,
        });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Chords over the whole song. Where no clip plays, the open pattern lends its harmony. */
function harmony(
  state: SerializedLabState,
  clips: readonly Clip[],
  total: number,
): ResolvedChord[] {
  const out: ResolvedChord[] = [];
  const lead = mainTrack(state.song, 'chords');
  const openSlots = lead
    ? patternContent(
        state,
        findPattern(state.song, openPatternId(state.song, lead)),
      ).slots
    : state.slots;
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
      lay({ id: '', patternId: '', start: at, length: end - at }, openSlots);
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

/**
 * Lays patterns on the sixteenth grid that sound, screen and MIDI export share.
 * `section` loops what a track works on, or what all of them do when none is given.
 */
export function compileTimeline(
  state: SerializedLabState,
  mode: 'section' | 'song',
  only?: string,
): Timeline {
  const { song, bpm } = state;
  const inSong = mode === 'song';
  let total: number;
  let clips: Clip[];
  if (inSong) {
    total = songBeats(song);
    clips = [...song.clips].sort((a, b) => a.start - b.start);
  } else {
    const open = tracksOf(song)
      .filter((track) => !only || track.id === only)
      .map((track) => ({
        track,
        pattern: findPattern(song, openPatternId(song, track)),
      }));
    total = Math.max(0.25, ...open.map((o) => patternBeats(state, o.pattern)));
    clips = open.map(({ track, pattern }) => ({
      id: `open-${track.id}-${pattern.id}`,
      patternId: pattern.id,
      ...onTrack(track),
      start: 0,
      length: total,
    }));
  }
  const ticks: Draft[] = Array.from({ length: Math.round(total * 4) }, () => ({
    notes: [],
    drums: [],
    bend: defaultBend,
    slotIndex: -1,
    at: {},
  }));
  const beatSec = 60 / bpm;
  // A muted chord clip keeps guiding the bass and the melody.
  const chordClips = leadingClips(song, clips);
  const chords = harmony(state, chordClips, total);

  clips.forEach((clip, clipIndex) => {
    if (clip.muted) return;
    const pattern = findPattern(song, clip.patternId);
    const { track } = pattern;
    const id = clipTrack(song, clip);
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
        trackId: id,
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
      tick.at[id] = {
        clipId: clip.id,
        patternId: pattern.id,
        step,
        ...(track === 'chords' ? { bend: content.bend, slotIndex: -1 } : {}),
      };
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
              tick.at[id] = {
                ...tick.at[id],
                slotIndex: resolved.indexOf(chord),
              };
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
        tick.drums.push({
          track: id,
          drums: content.drums,
          step,
          bar: Math.floor(first / 16) + Math.floor(step / 16),
          fill: !!clip.fill && i >= fillFrom && { variant, column: i - fillFrom },
        });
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

  const chordTracks = tracksOf(song).filter((t) => t.kind === 'chords');
  for (const tick of ticks) {
    const lead = chordTracks.find((t) => tick.at[t.id]);
    if (!lead) continue;
    tick.bend = tick.at[lead.id].bend!;
    tick.slotIndex = tick.at[lead.id].slotIndex!;
  }

  return {
    ticks,
    lanes: new Map(
      inSong
        ? Object.entries(song.automation).filter(([, points]) => points.length)
        : [],
    ),
  };
}
