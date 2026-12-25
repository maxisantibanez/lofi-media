import { arrangeSong } from '../engine/arranger';
import {
  MAX_CLIPS,
  MAX_PATTERNS,
  MAX_SONG_BEATS,
  clipEnd,
  findPattern,
  liveContent,
  patternBeats,
  songBeats,
  trackContent,
} from '../engine/song';
import type {
  AutomationPoint,
  Clip,
  LiveContent,
  Marker,
  Pattern,
  Song,
  Track,
} from '../types/music';
import { withoutHistory } from './history';
import { useLabStore, type LabState } from './useLabStore';

const { getState, setState } = useLabStore;

const freshId = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const updateSong = (change: (song: Song, state: LabState) => Partial<Song>) =>
  setState((s) => ({ song: { ...s.song, ...change(s.song, s) } }));
const trackOf = (song: Song, clip: Clip) =>
  findPattern(song, clip.patternId).track;

/** Puts the open pattern of a track back in the song and brings another to the editors. */
function open(s: LabState, song: Song, id: string): Partial<LabState> {
  const next = findPattern(song, id);
  const { track } = next;
  if (!next.content) return { song };
  const content = { ...next.content };
  if (content.melody)
    // The instrument belongs to the project's synth, not to the pattern.
    content.melody = {
      ...content.melody,
      instrument: s.melody.instrument,
    };
  return {
    ...content,
    song: {
      ...song,
      active: { ...song.active, [track]: id },
      patterns: song.patterns.map((p) => {
        if (p.id === id) {
          const { content: _live, ...rest } = p;
          return rest;
        }
        return p.id === song.active[track]
          ? { ...p, content: trackContent(s, track) }
          : p;
      }),
    },
    ...(track === 'chords'
      ? {
          selectedSlotId: content.slots![0].id,
          activeSlotIndex: -1,
          activePadBank: 0 as const,
        }
      : {}),
  };
}

export const openPattern = (id: string) =>
  withoutHistory(() => setState((s) => open(s, s.song, id)));

/** Selects clips and opens their patterns, with the chords that play under them. */
export function selectClips(ids: readonly string[]) {
  withoutHistory(() =>
    setState((s) => {
      const clips = s.song.clips.filter((c) => ids.includes(c.id));
      let next = s;
      const show = (patternId: string) => {
        next = { ...next, ...open(next, next.song, patternId) };
      };
      for (const clip of clips) {
        if (trackOf(s.song, clip) !== 'chords') {
          const under = s.song.clips.find(
            (c) =>
              trackOf(s.song, c) === 'chords' &&
              c.start <= clip.start &&
              clipEnd(c) > clip.start,
          );
          if (under) show(under.patternId);
        }
      }
      for (const clip of clips) show(clip.patternId);
      return { ...next, selectedClipIds: ids };
    }),
  );
}

// ---------------------------------------------------------------- patterns

export const renamePattern = (id: string, name: string) =>
  updateSong((song) => ({
    patterns: song.patterns.map((p) =>
      p.id === id ? { ...p, name: name.trim().slice(0, 32) || p.name } : p,
    ),
  }));

export function uniqueName(song: Song, name: string) {
  const base = name.replace(/ \d+$/, '').slice(0, 28);
  if (!song.patterns.some((p) => p.name === name)) return name.slice(0, 32);
  let n = 2;
  while (song.patterns.some((p) => p.name === `${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Adds a pattern and opens it. Without content it starts as a copy of the open one. */
export function addPattern(
  track: Track,
  name: string,
  content?: Partial<LiveContent>,
  beats?: number,
): string | null {
  const s = getState();
  if (s.song.patterns.length >= MAX_PATTERNS) return null;
  const id = freshId(track);
  const source = findPattern(s.song, s.song.active[track]);
  const length = content ? beats : source.beats;
  const pattern: Pattern = {
    id,
    track,
    name: uniqueName(s.song, name),
    ...(length ? { beats: length } : {}),
    content: { ...trackContent(s, track), ...content },
  };
  setState((now) =>
    open(now, { ...now.song, patterns: [...now.song.patterns, pattern] }, id),
  );
  return id;
}

export function duplicatePattern(id: string) {
  const s = getState();
  const { track, name, beats, content } = findPattern(s.song, id);
  return addPattern(track, name, content ?? trackContent(s, track), beats);
}

/** Deletes a pattern and its clips. A track always keeps one pattern. */
export function deletePattern(id: string) {
  setState((s) => {
    const { track } = findPattern(s.song, id);
    const other = s.song.patterns.find((p) => p.track === track && p.id !== id);
    if (!other) return s;
    const opened =
      s.song.active[track] === id
        ? { ...s, ...open(s, s.song, other.id) }
        : s;
    return {
      ...opened,
      song: {
        ...opened.song,
        patterns: opened.song.patterns.filter((p) => p.id !== id),
        clips: opened.song.clips.filter((c) => c.patternId !== id),
      },
    };
  });
}

export const setPatternBeats = (id: string, beats: number) =>
  updateSong((song) => ({
    patterns: song.patterns.map((p) => (p.id === id ? { ...p, beats } : p)),
  }));

// ------------------------------------------------------------------- clips

/** Makes room: the clips in `ids` win over whatever they cover on their track. */
export function carve(song: Song, ids: readonly string[]): Clip[] {
  const winners = song.clips.filter((c) => ids.includes(c.id));
  let rest = song.clips.filter((c) => !ids.includes(c.id));
  for (const top of winners) {
    const track = trackOf(song, top);
    rest = rest.flatMap((clip) => {
      if (
        trackOf(song, clip) !== track ||
        clipEnd(clip) <= top.start ||
        clip.start >= clipEnd(top)
      )
        return [clip];
      const parts: Clip[] = [];
      if (clip.start < top.start)
        parts.push({ ...clip, length: top.start - clip.start, fill: undefined });
      if (clipEnd(clip) > clipEnd(top))
        parts.push(tailOf(song, clip, clipEnd(top), parts.length > 0));
      return parts.map(clean);
    });
  }
  return [...rest, ...winners].sort((a, b) => a.start - b.start);
}

const clean = ({ offset, muted, fill, ...clip }: Clip): Clip => ({
  ...clip,
  ...(offset ? { offset } : {}),
  ...(muted ? { muted } : {}),
  ...(fill ? { fill } : {}),
});

/** What is left of a clip from a beat on, still in phase with its pattern. */
function tailOf(song: Song, clip: Clip, beat: number, newId = true): Clip {
  const loop = patternBeats(getState(), findPattern(song, clip.patternId));
  return {
    ...clip,
    ...(newId ? { id: freshId('clip') } : {}),
    start: beat,
    length: clipEnd(clip) - beat,
    offset: ((clip.offset ?? 0) + beat - clip.start) % loop,
  };
}

/** Writes edited clips back; they cover what they were dropped on. */
export function commitClips(edited: readonly Clip[], select = true) {
  if (!edited.length) return;
  const ids = edited.map((c) => c.id);
  const byId = new Map(edited.map((c) => [c.id, clean(c)]));
  setState((s) => {
    const known = new Set(s.song.clips.map((c) => c.id));
    const clips = [
      ...s.song.clips.map((c) => byId.get(c.id) ?? c),
      ...[...byId.values()].filter((c) => !known.has(c.id)),
    ];
    if (
      clips.length > MAX_CLIPS ||
      edited.some((c) => c.start < 0 || clipEnd(c) > MAX_SONG_BEATS)
    )
      return s;
    const song = { ...s.song, clips };
    return {
      song: { ...song, clips: carve(song, ids) },
      ...(select ? { selectedClipIds: ids } : {}),
    };
  });
}

export const newClip = (patternId: string, start: number, length?: number): Clip => {
  const s = getState();
  return {
    id: freshId('clip'),
    patternId,
    start,
    length: length ?? patternBeats(s, findPattern(s.song, patternId)),
  };
};

/** First place at or after a beat where a clip fits without covering another. */
export function freePlace(track: Track, from: number, length: number) {
  const { song } = getState();
  let at = from;
  for (const clip of song.clips) {
    if (trackOf(song, clip) !== track) continue;
    if (clip.start < at + length && clipEnd(clip) > at) at = clipEnd(clip);
  }
  return at;
}

/** Adds a pattern to the song next to the playhead, wherever it fits. */
export function placePattern(patternId: string) {
  const { song, cursorBeat } = getState();
  const clip = newClip(patternId, 0);
  const start = freePlace(
    findPattern(song, patternId).track,
    Math.floor(cursorBeat / 4) * 4,
    clip.length,
  );
  commitClips([{ ...clip, start }]);
  selectClips([clip.id]);
}

const chosen = (ids: readonly string[]) =>
  getState().song.clips.filter((c) => ids.includes(c.id));

export const deleteClips = (ids: readonly string[]) =>
  setState((s) => ({
    song: { ...s.song, clips: s.song.clips.filter((c) => !ids.includes(c.id)) },
    selectedClipIds: [],
  }));

/** Copies clips so that they start at a beat, keeping the distance between them. */
export function pasteClips(clips: readonly Clip[], at: number) {
  const { song } = getState();
  const alive = clips.filter((c) =>
    song.patterns.some((p) => p.id === c.patternId),
  );
  const first = Math.min(...alive.map((c) => c.start));
  commitClips(
    alive.map((c) => ({
      ...c,
      id: freshId('clip'),
      start: c.start - first + at,
    })),
  );
}

/** Repeats the selection right after itself. */
export function duplicateClips(ids: readonly string[]) {
  const clips = chosen(ids);
  if (clips.length) pasteClips(clips, Math.max(...clips.map(clipEnd)));
}

export function splitClips(ids: readonly string[], beat: number) {
  setState((s) => ({
    song: {
      ...s.song,
      clips: s.song.clips.flatMap((clip) =>
        ids.includes(clip.id) && beat > clip.start && beat < clipEnd(clip)
          ? [
              clean({ ...clip, length: beat - clip.start, fill: undefined }),
              clean(tailOf(s.song, clip, beat)),
            ]
          : [clip],
      ),
    },
  }));
}

const patchClips = (ids: readonly string[], change: (clip: Clip) => Clip) =>
  updateSong((song) => ({
    clips: song.clips.map((c) => (ids.includes(c.id) ? clean(change(c)) : c)),
  }));

export const toggleClipMute = (ids: readonly string[]) => {
  const muted = chosen(ids).some((c) => !c.muted);
  patchClips(ids, (c) => ({ ...c, muted }));
};
export const toggleClipFill = (ids: readonly string[]) => {
  const { song } = getState();
  const drums = chosen(ids).filter((c) => trackOf(song, c) === 'drums');
  const fill = drums.some((c) => !c.fill);
  patchClips(
    drums.map((c) => c.id),
    (c) => ({ ...c, fill }),
  );
};

/** Gives a clip its own copy of the pattern, so editing it leaves the others alone. */
export function makeUnique(id: string) {
  const [clip] = chosen([id]);
  if (!clip) return;
  const patternId = duplicatePattern(clip.patternId);
  if (patternId) patchClips([id], (c) => ({ ...c, patternId }));
}

// ----------------------------------------------------- markers, lanes, form

export const setMarkers = (markers: readonly Marker[]) =>
  updateSong(() => ({
    markers: [...markers]
      .map((m) => ({ ...m, name: m.name.trim().slice(0, 24) || 'Part' }))
      .sort((a, b) => a.beat - b.beat),
  }));

/** Everything that plays between a marker and the next one. */
export function clipsInPart(beat: number): string[] {
  const { song } = getState();
  const end =
    song.markers.find((m) => m.beat > beat)?.beat ??
    Math.max(songBeats(song), beat);
  return song.clips
    .filter((c) => c.start >= beat && c.start < end)
    .map((c) => c.id);
}

export function setLane(key: string, points: readonly AutomationPoint[]) {
  updateSong((song) => {
    const { [key]: _old, ...others } = song.automation;
    return { automation: points.length ? { ...others, [key]: points } : others };
  });
}

/** Replaces the arrangement with a full song built around the open patterns. */
export function buildSong() {
  setState((s) => {
    const { live, song } = arrangeSong(liveContent(s));
    return {
      ...live,
      song: { ...song, automation: s.song.automation },
      selectedClipIds: [],
      cursorBeat: 0,
      loop: { ...s.loop, start: 0, end: 0 },
      playMode: 'song',
    };
  });
}
