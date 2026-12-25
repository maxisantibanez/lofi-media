import { arrangeSong } from '../engine/arranger';
import { cloneSynthPatch } from '../data/synthPresets';
import {
  MAX_ADDED_TRACKS,
  MAX_CLIPS,
  MAX_PATTERNS,
  MAX_SONG_BEATS,
  clipEnd,
  clipTrack,
  findPattern,
  findTrack,
  liveContent,
  openPatternId,
  patternContent,
  patternBeats,
  songBeats,
  trackContent,
  tracksOf,
} from '../engine/song';
import {
  tracks,
  type AutomationPoint,
  type Clip,
  type LiveContent,
  type Marker,
  type Pattern,
  type Song,
  type Track,
} from '../types/music';
import { withoutHistory } from './history';
import {
  channelKind,
  defaultMix,
  dropStaleLanes,
  freshFxId,
  newTrackSound,
  trackFor,
  useLabStore,
  type LabState,
} from './useLabStore';

const { getState, setState } = useLabStore;

const freshId = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const updateSong = (change: (song: Song, state: LabState) => Partial<Song>) =>
  setState((s) => ({ song: { ...s.song, ...change(s.song, s) } }));

/** Remembers what each track works on. A single track of a kind simply has the open one. */
function noteOpen(song: Song, trackId: string, id: string): Song {
  const { track: kind } = findPattern(song, id);
  const same = tracksOf(song).filter((t) => t.kind === kind);
  if (same.length < 2 || !same.some((t) => t.id === trackId)) return song;
  const opens = { ...song.opens };
  for (const t of same) opens[t.id] = openPatternId(song, t);
  opens[trackId] = id;
  return { ...song, opens };
}

/** Puts the open pattern of a track back in the song and brings another to the editors. */
function open(
  s: LabState,
  before: Song,
  id: string,
  trackId = trackFor(s, findPattern(before, id).track),
): Partial<LabState> {
  const song = noteOpen(before, trackId, id);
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

// The editors always show what the selected track works on, also after an undo.
useLabStore.subscribe((state, previous) => {
  if (state.activeChannel === previous.activeChannel && state.song === previous.song)
    return;
  const track = findTrack(state.song, state.activeChannel);
  if (!track) return;
  const id = openPatternId(state.song, track);
  if (id !== state.song.active[track.kind])
    withoutHistory(() => setState((s) => open(s, s.song, id, track.id)));
});

/** Selects clips and opens their patterns, with the chords that play under them. */
export function selectClips(ids: readonly string[]) {
  withoutHistory(() =>
    setState((s) => {
      const clips = s.song.clips.filter((c) => ids.includes(c.id));
      let next = s;
      const kindOf = (clip: Clip) => findPattern(s.song, clip.patternId).track;
      const show = (clip: Clip) => {
        next = {
          ...next,
          ...open(next, next.song, clip.patternId, clipTrack(s.song, clip)),
        };
      };
      for (const clip of clips) {
        if (kindOf(clip) !== 'chords') {
          const under = s.song.clips.find(
            (c) =>
              kindOf(c) === 'chords' &&
              c.start <= clip.start &&
              clipEnd(c) > clip.start,
          );
          if (under) show(under);
        }
      }
      for (const clip of clips) show(clip);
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

export interface NewPattern {
  readonly name: string;
  readonly content: Partial<LiveContent>;
  /** Length of hand-drawn notes. */
  readonly beats?: number;
}

function insertPattern(
  s: LabState,
  track: Track,
  { name, content, beats }: NewPattern,
  trackId?: string,
) {
  const id = freshId(track);
  const pattern: Pattern = {
    id,
    track,
    name: uniqueName(s.song, name),
    ...(beats ? { beats } : {}),
    content: { ...trackContent(s, track), ...content },
  };
  const song = { ...s.song, patterns: [...s.song.patterns, pattern] };
  return { id, next: { ...s, ...open(s, song, id, trackId) } };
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
  const { id, next } = insertPattern(s, track, {
    name,
    content: content ?? {},
    beats: content ? beats : findPattern(s.song, s.song.active[track]).beats,
  });
  setState(next);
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
        ...(opened.song.opens
          ? {
              opens: Object.fromEntries(
                Object.entries(opened.song.opens).map(([t, p]) => [
                  t,
                  p === id ? other.id : p,
                ]),
              ),
            }
          : {}),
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
    const track = clipTrack(song, top);
    rest = rest.flatMap((clip) => {
      if (
        clipTrack(song, clip) !== track ||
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

const clean = ({ offset, muted, fill, track, ...clip }: Clip): Clip => ({
  ...clip,
  ...(track ? { track } : {}),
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

/** The track field of a clip: nothing on a built-in track. */
export const onTrack = (trackId: string) =>
  tracks.includes(trackId as Track) ? {} : { track: trackId };

export const newClip = (
  patternId: string,
  start: number,
  length?: number,
  trackId = trackFor(getState(), findPattern(getState().song, patternId).track),
): Clip => {
  const s = getState();
  return {
    id: freshId('clip'),
    patternId,
    ...onTrack(trackId),
    start,
    length: length ?? patternBeats(s, findPattern(s.song, patternId)),
  };
};

/** First place at or after a beat where a clip fits without covering another. */
export function freePlace(track: string, from: number, length: number) {
  const { song } = getState();
  let at = from;
  for (const clip of song.clips) {
    if (clipTrack(song, clip) !== track) continue;
    if (clip.start < at + length && clipEnd(clip) > at) at = clipEnd(clip);
  }
  return at;
}

/** Adds a pattern to the song next to the playhead, wherever it fits. */
export function placePattern(patternId: string) {
  const { song, cursorBeat } = getState();
  const clip = newClip(patternId, 0);
  const start = freePlace(
    clipTrack(song, clip),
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
    song.patterns.some((p) => p.id === c.patternId) &&
    (!c.track || findTrack(song, c.track)),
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
  const drums = chosen(ids).filter(
    (c) => findPattern(song, c.patternId).track === 'drums',
  );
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

// ------------------------------------------------------------------ tracks

function trackName(song: Song, kind: Track) {
  const names = tracksOf(song).map((t) => t.name);
  const base = kind[0].toUpperCase() + kind.slice(1);
  let n = 2;
  while (names.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Adds a track with a sound of its own and, when given, a new pattern to work on. */
export function addTrack(kind: Track, pattern?: NewPattern): string | null {
  const s = getState();
  if (
    (s.song.tracks?.length ?? 0) >= MAX_ADDED_TRACKS ||
    (pattern && s.song.patterns.length >= MAX_PATTERNS)
  )
    return null;
  const id = freshId(kind);
  const added: LabState = {
    ...s,
    mix: { ...s.mix, [id]: { ...defaultMix[kind], volume: 0.7 } },
    fxRack: { ...s.fxRack, [id]: [] },
    synths:
      kind === 'drums' ? s.synths : { ...s.synths, [id]: newTrackSound(kind) },
    song: {
      ...s.song,
      tracks: [
        ...(s.song.tracks ?? []),
        {
          id,
          kind,
          name: trackName(s.song, kind),
          ...(kind === 'drums' ? { kit: s.drumKit } : {}),
        },
      ],
    },
  };
  setState(
    pattern
      ? insertPattern(added, kind, pattern, id).next
      : { ...added, song: noteOpen(added.song, id, s.song.active[kind]) },
  );
  getState().setActiveChannel(id, 'main');
  return id;
}

/** A second track with the same sound, effects and clips, to layer or to vary. */
export function duplicateTrack(from: string): string | null {
  const s = getState();
  const source = findTrack(s.song, from);
  if (!source || (s.song.tracks?.length ?? 0) >= MAX_ADDED_TRACKS) return null;
  const { kind } = source;
  const copies = s.song.clips.filter((c) => clipTrack(s.song, c) === from);
  if (s.song.clips.length + copies.length > MAX_CLIPS) return null;
  const id = freshId(kind);
  const song: Song = {
    ...s.song,
    tracks: [
      ...(s.song.tracks ?? []),
      {
        id,
        kind,
        name: trackName(s.song, kind),
        ...(kind === 'drums' ? { kit: source.kit ?? s.drumKit } : {}),
      },
    ],
    clips: [
      ...s.song.clips,
      ...copies.map((c) => ({ ...c, id: freshId('clip'), track: id })),
    ].sort((a, b) => a.start - b.start),
  };
  setState({
    mix: { ...s.mix, [id]: { ...s.mix[from], solo: false } },
    fxRack: {
      ...s.fxRack,
      [id]: s.fxRack[from].map((fx) => ({ ...fx, id: freshFxId(id, fx.type) })),
    },
    ...(kind === 'drums'
      ? {}
      : { synths: { ...s.synths, [id]: cloneSynthPatch(s.synths[from]) } }),
    song: noteOpen(song, id, openPatternId(s.song, source)),
  });
  getState().setActiveChannel(id);
  return id;
}

export const renameTrack = (id: string, name: string) =>
  updateSong((song) => ({
    tracks: song.tracks?.map((t) =>
      t.id === id ? { ...t, name: name.trim().slice(0, 24) || t.name } : t,
    ),
  }));

const without = <T,>(items: Readonly<Record<string, T>>, id: string) =>
  Object.fromEntries(Object.entries(items).filter(([key]) => key !== id));

/** Removes an added track with its clips. Its patterns stay, as other tracks can play them. */
export function removeTrack(id: string) {
  setState((s) => {
    const track = findTrack(s.song, id);
    if (!track?.added) return s;
    const fxRack = without(s.fxRack, id);
    const { tracks: added = [], opens = {}, ...song } = s.song;
    const left = added.filter((t) => t.id !== id);
    const next: Song = {
      ...song,
      ...(left.length ? { tracks: left, opens: without(opens, id) } : {}),
      clips: song.clips.filter((c) => c.track !== id),
    };
    return {
      song: dropStaleLanes(next, fxRack),
      mix: without(s.mix, id),
      synths: without(s.synths, id),
      fxRack,
      selectedClipIds: [],
      ...(s.activeChannel === id
        ? { activeChannel: track.kind, channelSubView: 'main' as const }
        : {}),
    };
  });
}

/** Replaces the arrangement of the built-in tracks with a song around their open patterns. */
export function buildSong() {
  setState((s) => {
    const base = Object.assign(
      {},
      ...tracksOf(s.song)
        .filter((t) => !t.added)
        .map((t) =>
          trackContent(
            patternContent(s, findPattern(s.song, openPatternId(s.song, t))),
            t.kind,
          ),
        ),
    ) as LiveContent;
    const { live, song } = arrangeSong(liveContent(base));
    const { tracks: added } = s.song;
    const kept = s.song.clips.filter((c) => c.track);
    // Added tracks keep their clips, and with them the patterns they play.
    const needed = new Set([
      ...kept.map((c) => c.patternId),
      ...(added ?? []).map((t) =>
        openPatternId(s.song, { ...t, added: true }),
      ),
    ]);
    const renamed = new Map(
      [...needed].map((id) => [
        id,
        song.patterns.some((p) => p.id === id)
          ? freshId(findPattern(s.song, id).track)
          : id,
      ]),
    );
    const extra = [...needed].map((id): Pattern => {
      const pattern = findPattern(s.song, id);
      return {
        ...pattern,
        id: renamed.get(id)!,
        content: pattern.content ?? trackContent(s, pattern.track),
      };
    });
    return {
      ...live,
      song: {
        ...song,
        automation: s.song.automation,
        ...(added
          ? {
              tracks: added,
              opens: {
                ...song.active,
                ...Object.fromEntries(
                  added.map((t) => [
                    t.id,
                    renamed.get(openPatternId(s.song, { ...t, added: true }))!,
                  ]),
                ),
              },
              patterns: [...song.patterns, ...extra],
              clips: [
                ...song.clips,
                ...kept.map((c) => ({
                  ...c,
                  id: freshId('clip'),
                  patternId: renamed.get(c.patternId)!,
                })),
              ].sort((a, b) => a.start - b.start),
            }
          : {}),
      },
      selectedClipIds: [],
      cursorBeat: 0,
      loop: { ...s.loop, start: 0, end: 0 },
      playMode: 'song',
      // The editors show the patterns of the built-in tracks now.
      activeChannel: channelKind(s.song, s.activeChannel) ?? 'chords',
    };
  });
}
