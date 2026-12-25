import { Midi } from '@tonejs/midi';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistory, redo, undo, useHistory } from '../store/history';
import {
  addPattern,
  buildSong,
  clipsInPart,
  commitClips,
  deleteClips,
  deletePattern,
  duplicateClips,
  makeUnique,
  newClip,
  pasteClips,
  placePattern,
  selectClips,
  setLane,
  splitClips,
  toggleClipMute,
} from '../store/songActions';
import {
  deserializeLabState,
  extractSerializableState,
  readLabState,
  serializeLabState,
  useLabStore,
} from '../store/useLabStore';
import type { Clip, Track } from '../types/music';
import { fromSections } from './arranger';
import { automationAt } from './automation';
import {
  BEND_SHAPES,
  MAX_BEND_DEPTH,
  bendAt,
  defaultBend,
  sampleBend,
} from './bend';
import { defaultDrums, drumHits, patterns } from './drumEngine';
import { buildSongMidi } from './midiExporter';
import { chordNotes } from './roll';
import {
  clipEnd,
  compileTimeline,
  findPattern,
  liveContent,
  songBeats,
} from './song';
import { resolveProgression } from './voiceLeading';

const state = () => useLabStore.getState();
const on = (track: Track) =>
  state().song.clips.filter(
    (c) => findPattern(state().song, c.patternId).track === track,
  );
const spans = (track: Track) =>
  on(track).map((c) => [
    findPattern(state().song, c.patternId).name,
    c.start,
    c.length,
    ...(c.offset ? [c.offset] : []),
  ]);
const clipAt = (track: Track, beat: number): Clip =>
  on(track).find((c) => c.start <= beat && clipEnd(c) > beat)!;
const heard = (track: Track, from: number, to: number) =>
  compileTimeline(state(), 'song')
    .ticks.slice(from * 4, to * 4)
    .flatMap((t) => t.notes.filter((n) => n.track === track))
    .map((n) => [n.startBeat - from, n.midi, n.durationBeats]);

beforeEach(() => {
  state().loadPreset('late-night-walk');
  clearHistory();
});

describe('clips', () => {
  it('plays every track on its own, only where it has clips', () => {
    const { ticks } = compileTimeline(state(), 'song');
    expect(ticks).toHaveLength(8 * 4 * 16);
    expect(ticks[16].slotIndex).toBe(1);
    expect(heard('melody', 16, 32)).toEqual([]);
    expect(heard('melody', 32, 48).length).toBeGreaterThan(0);
    expect(ticks[0].drums).toEqual([]);
    const before = heard('bass', 32, 48);
    toggleClipMute([clipAt('melody', 32).id]);
    expect(heard('melody', 32, 48)).toEqual([]);
    deleteClips([clipAt('chords', 32).id]);
    expect(heard('chords', 32, 48)).toEqual([]);
    // Without chords the bass keeps the harmony of the open pattern.
    expect(heard('bass', 32, 48)).toEqual(before);
  });

  it('follows mixed pad lengths', () => {
    const [a, b, c] = state().slots;
    useLabStore.setState({
      slots: [
        { ...a, beats: 2 },
        { ...b, beats: 0.5 },
        { ...c, beats: 5.5 },
      ],
    });
    const { ticks } = compileTimeline(state(), 'section');
    expect(ticks.map((t) => t.slotIndex)).toEqual([
      ...Array(8).fill(0),
      ...Array(2).fill(1),
      ...Array(22).fill(2),
    ]);
  });

  it('repeats a pattern to fill a longer clip and cuts notes at a shorter one', () => {
    const clip = clipAt('bass', 16);
    const once = heard('bass', 16, 32);
    deleteClips(state().song.clips.filter((c) => c.start >= 32).map((c) => c.id));
    const chords = clipAt('chords', 16);
    commitClips([
      { ...clip, length: 40 },
      { ...chords, length: 40 },
    ]);
    expect(heard('bass', 32, 48)).toEqual(once);
    commitClips([{ ...state().song.clips.find((c) => c.id === chords.id)!, length: 3 }]);
    for (const [start, , length] of heard('chords', 16, 32))
      expect(start + length).toBeLessThanOrEqual(3);
  });

  it('starts inside the pattern when a clip is split or trimmed', () => {
    const whole = heard('chords', 16, 32);
    const { id } = clipAt('chords', 16);
    splitClips([id], 24);
    expect(spans('chords').slice(1, 3)).toEqual([
      ['Verse chords', 16, 8],
      ['Verse chords', 24, 8, 8],
    ]);
    expect(heard('chords', 16, 32).map(([at, midi]) => [at, midi])).toEqual(
      whole.map(([at, midi]) => [at, midi]),
    );
  });

  it('lets a dropped clip cover others on its track only', () => {
    const clip = newClip(state().song.active.drums, 40, 16);
    commitClips([clip]);
    expect(spans('drums').slice(1, 4)).toEqual([
      ['Verse beat', 32, 8],
      ['Verse beat', 40, 16],
      ['Chorus beat', 56, 8],
    ]);
    expect(spans('chords')).toHaveLength(8);
    // Two bars into a two-bar beat is its beginning again.
    expect(clipAt('drums', 56).offset).toBeUndefined();
    const ends: Partial<Record<Track, number>> = {};
    for (const c of state().song.clips) {
      const { track } = findPattern(state().song, c.patternId);
      expect(c.start).toBeGreaterThanOrEqual(ends[track] ?? 0);
      ends[track] = clipEnd(c);
    }
  });

  it('duplicates and pastes a selection with its distances', () => {
    const part = clipsInPart(64);
    expect(part).toHaveLength(4);
    selectClips(part);
    const clips = state().song.clips.filter((c) => part.includes(c.id));
    pasteClips(clips, 200);
    expect(on('drums').at(-1)?.start).toBe(200);
    expect(songBeats(state().song)).toBe(216);
    duplicateClips(state().selectedClipIds);
    expect(songBeats(state().song)).toBe(232);
    expect(state().selectedClipIds).toHaveLength(4);
  });

  it('adds a pattern at the playhead, or after what is already there', () => {
    const { melody } = state().song.active;
    useLabStore.setState({ cursorBeat: 5 });
    placePattern(melody);
    expect(clipAt('melody', 4).start).toBe(4);
    placePattern(melody);
    expect(on('melody').at(-1)?.start).toBe(112);
  });
});

describe('patterns', () => {
  it('keeps edits when another pattern opens, and shares them between clips', () => {
    state().updateSlot('slot-1', { symbol: 'Dm9' });
    selectClips([clipAt('chords', 48).id]);
    expect(state().slots).toHaveLength(5);
    selectClips([clipAt('chords', 32).id]);
    expect(state().slots[0].symbol).toBe('Dm9');
    const { id } = clipAt('chords', 32);
    makeUnique(id);
    state().updateSlot('slot-1', { symbol: 'Gm7' });
    expect(findPattern(state().song, clipAt('chords', 32).patternId).name).toBe(
      'Verse chords 2',
    );
    selectClips([clipAt('chords', 16).id]);
    expect(state().slots[0].symbol).toBe('Dm9');
  });

  it('opens the chords that play under a melody clip', () => {
    selectClips([clipAt('melody', 48).id]);
    const { song } = state();
    expect(findPattern(song, song.active.melody).name).toBe('Chorus lead');
    expect(findPattern(song, song.active.chords).name).toBe('Chorus chords');
  });

  it('deletes a pattern with its clips, but never the last one', () => {
    const id = state().song.active.drums;
    deletePattern(id);
    expect(spans('drums').some(([name]) => name === 'Verse beat')).toBe(false);
    for (const p of state().song.patterns.filter((x) => x.track === 'drums'))
      deletePattern(p.id);
    const left = state().song.patterns.filter((p) => p.track === 'drums');
    expect(left).toHaveLength(1);
    expect(left[0].content).toBeUndefined();
    expect(state().song.active.drums).toBe(left[0].id);
  });

  it('gives drawn bass and melody a loop of their own', () => {
    state().setRoll('bass', [
      { id: 'x', midi: 40, startBeat: 0, durationBeats: 1, velocity: 0.8 },
    ]);
    const id = state().song.active.bass;
    expect(findPattern(state().song, id).beats).toBe(16);
    useLabStore.setState((s) => ({
      song: {
        ...s.song,
        patterns: s.song.patterns.map((p) => (p.id === id ? { ...p, beats: 4 } : p)),
      },
    }));
    expect(heard('bass', 16, 32)).toEqual(
      [0, 4, 8, 12].map((at) => [at, 40, 1]),
    );
    // A loop shorter than the chords is not cut when they change.
    state().updateSlot('slot-1', { beats: 2 });
    expect(state().bassNotes).toHaveLength(1);
  });
});

describe('project', () => {
  it('round-trips a song and rejects broken ones', () => {
    state().setBend({ enabled: true, shape: 'scoop', heights: [-0.5, 0, 0] });
    setLane('fx:master:mix:master-lofi-reverb-2', [{ beat: 3, value: 0.4 }]);
    addPattern('melody', 'Mine', undefined);
    splitClips([clipAt('chords', 0).id], 5);
    const snapshot = extractSerializableState(state());
    expect(deserializeLabState(serializeLabState(snapshot))).toEqual(snapshot);
    const { song } = snapshot;
    const [first, second] = song.clips;
    for (const broken of [
      { ...song, clips: [{ ...first, patternId: 'missing' }] },
      { ...song, clips: [first, { ...first, id: 'over', start: 2 }] },
      { ...song, clips: [first, { ...second, id: first.id }] },
      { ...song, clips: [{ ...first, start: 0.1 }] },
      { ...song, clips: [{ ...first, length: 0 }] },
      { ...song, patterns: song.patterns.filter((p) => p.track !== 'bass') },
      { ...song, patterns: song.patterns.map(({ content: _c, ...p }) => p) },
    ])
      expect(readLabState({ ...snapshot, song: broken })).toBeNull();
  });

  it('turns songs made of sections into clips', () => {
    const live = liveContent(state());
    const { song: _song, ...rest } = extractSerializableState(state());
    const quiet = { ...live, melody: { ...live.melody, enabled: false } };
    const old = {
      ...rest,
      song: {
        activeId: 'a',
        sections: [
          { id: 'a', name: 'Verse' },
          { id: 'b', name: 'Break', content: quiet },
        ],
        blocks: [
          { id: '1', sectionId: 'a', muted: ['bass'], fill: true, automation: {} },
          {
            id: '2',
            sectionId: 'b',
            muted: [],
            fill: false,
            automation: { 'vol:drums': [{ beat: 2, value: 0.5 }] },
          },
        ],
      },
    };
    const { song } = readLabState(old)!;
    expect(song.markers).toEqual([
      { beat: 0, name: 'Verse' },
      { beat: 16, name: 'Break' },
    ]);
    expect(song.automation).toEqual({ 'vol:drums': [{ beat: 18, value: 0.5 }] });
    const tracks = (start: number) =>
      song.clips
        .filter((c) => c.start === start)
        .map((c) => findPattern(song, c.patternId).track);
    expect(tracks(0)).toEqual(['chords', 'melody', 'drums']);
    expect(tracks(16)).toEqual(['chords', 'bass', 'drums']);
    // Equal parts of different sections are one pattern.
    expect(song.patterns.filter((p) => p.track === 'chords')).toHaveLength(1);
    expect(song.clips.filter((c) => c.fill)).toHaveLength(1);
    // Files from before sections existed are a single loop.
    const { song: _old, bend: _bend, bassStyle: _style, bassNotes: _notes, ...oldest } = old;
    const opened = readLabState(oldest)!;
    expect(songBeats(opened.song)).toBe(16);
    expect(opened.bassStyle).toBe('sustain');
  });

  it('undoes and redoes edits, but not opening patterns', () => {
    state().setBpm(100);
    selectClips([clipAt('chords', 48).id]);
    undo();
    expect(state().bpm).toBe(82);
    expect(state().slots).toHaveLength(4);
    expect(useHistory.getState()).toEqual({ canUndo: false, canRedo: true });
    redo();
    expect(state().bpm).toBe(100);
    buildSong();
    const { clips } = state().song;
    deleteClips([clips[0].id]);
    undo();
    expect(state().song.clips).toEqual(clips);
  });
});

describe('groove', () => {
  it('writes bass lines from chord tones on the sixteenth grid', () => {
    const chords = resolveProgression(state().slots, true);
    for (const style of ['pulse', 'octaves', 'syncopated', 'walking'] as const) {
      const bass = chordNotes(chords, style).filter((n) => n.voice === 'bass');
      expect(bass.length).toBeGreaterThan(8);
      for (const n of bass) {
        expect(Number.isInteger(n.startBeat * 4)).toBe(true);
        expect(Number.isInteger(n.durationBeats * 4)).toBe(true);
      }
    }
  });

  it('varies the drums per bar, repeats them exactly and fills on demand', () => {
    const drums = {
      ...defaultDrums,
      pattern: patterns['Boom Bap Ghost'],
      variation: 1,
    };
    const bar = (n: number, fill = false) =>
      JSON.stringify(
        Array.from({ length: 16 }, (_, i) =>
          drumHits(drums, i, 82, { bar: n, fill, seed: 5 }),
        ),
      );
    expect(new Set([0, 1, 2, 3].map((n) => bar(n))).size).toBe(4);
    expect(bar(2)).toBe(bar(2));
    expect(bar(2, true)).not.toBe(bar(2));
    for (const pattern of Object.values(patterns))
      for (const row of Object.values(pattern))
        expect(row).toMatch(/^([0-3]{16}){1,4}$/);
  });
});

describe('clip fills', () => {
  const silent = {
    ...defaultDrums,
    enabled: true,
    pattern: Object.fromEntries(
      Object.keys(defaultDrums.pattern).map((c) => [c, '0'.repeat(16)]),
    ) as typeof defaultDrums.pattern,
  };
  /** The second half of a 4/4 bar with a fill. */
  const wholeFill = (bar: number) =>
    Array.from({ length: 8 }, (_, i) =>
      drumHits(silent, 8 + i, 82, { bar, fill: true, seed: 5 }).map((h) => [
        h.channel,
        h.velocity,
      ]),
    );
  /** What one block plays per sixteenth over an empty pattern, so only fills sound. */
  const played = (lengths: number[], target: number) => {
    const [slot] = state().slots;
    const content = (beats: number) => ({
      ...liveContent(state()),
      slots: [{ ...slot, beats }],
      drums: silent,
      customChordNotes: null,
    });
    const { live, song } = fromSections(content(lengths[0]), {
      activeId: 's0',
      sections: lengths.map((beats, i) => ({
        id: `s${i}`,
        name: `S${i}`,
        content: i ? content(beats) : undefined,
      })),
      blocks: lengths.map((_, i) => ({
        id: `b${i}`,
        sectionId: `s${i}`,
        muted: [],
        fill: i === target,
        automation: {},
      })),
    });
    useLabStore.setState({
      ...live,
      song,
      humanize: { ...state().humanize, seed: 5 },
    });
    const start = lengths.slice(0, target).reduce((a, b) => a + b, 0) * 4;
    return compileTimeline(state(), 'song')
      .ticks.slice(start, start + lengths[target] * 4)
      .map((tick) => {
        const { drums, step, bar, fill } = tick.drums[0];
        return drumHits(drums, step, 82, { bar, fill, seed: 5 }).map((h) => [
          h.channel,
          h.velocity,
        ]);
      });
  };

  it.each([0.25, 1, 2, 4, 5, 6, 7, 8])(
    'ends the fill with the last sixteenth of a clip of %s beats',
    (beats) => {
      const steps = played([beats], 0);
      const size = Math.min(8, beats * 4);
      expect(steps).toHaveLength(beats * 4);
      expect(steps.slice(-size)).toEqual(
        wholeFill(Math.ceil(beats / 4) - 1).slice(-size),
      );
      expect(steps.at(-1)).not.toEqual([]);
      expect(steps.slice(0, -size).every((hits) => !hits.length)).toBe(true);
    },
  );

  it('plays a single fill even when a bar line of the song crosses it', () => {
    const fills = [0, 1, 2, 3].map(wholeFill);
    for (const lead of [1, 2, 3, 5, 6, 7])
      expect(fills).toContainEqual(played([lead, 4], 1).slice(-8));
  });
});

describe('chord bend', () => {
  it('keeps every shape in range and passes through all of its points', () => {
    expect(BEND_SHAPES).toHaveLength(27);
    expect(
      BEND_SHAPES.filter((s) => s.points.every(([, y]) => y === 0)),
    ).toHaveLength(1);
    for (const { id, points } of BEND_SHAPES) {
      const once = { ...defaultBend, shape: id, lengthBeats: 1 };
      for (const [x, y] of points.slice(0, -1))
        expect(bendAt(once, x, 1)).toBeCloseTo(y);
      expect(points[0][0]).toBe(0);
      expect(points.at(-1)![0]).toBe(1);
      for (let i = 0; i <= 32; i++)
        expect(
          Math.abs(bendAt({ ...defaultBend, shape: id }, i / 8, 1)),
        ).toBeLessThanOrEqual(1);
    }
  });

  it('runs on in Global, restarts in Retrigger and splits voices in MPE', () => {
    const bend = { ...defaultBend, enabled: true, depth: 2 };
    const note = { startBeat: 1, durationBeats: 1, voice: 0, seed: 3 };
    const first = (mode: 'global' | 'retrigger' | 'mpe', voice = 0) =>
      sampleBend({ ...bend, mode }, { ...note, voice })![0];
    expect(first('global')).toBeCloseTo(2);
    expect(first('retrigger')).toBeCloseTo(0);
    expect(first('mpe', 2)).not.toBeCloseTo(first('mpe', 1));
    expect(sampleBend({ ...bend, enabled: false }, note)).toBeNull();
    expect(
      sampleBend({ ...bend, chance: 0 }, note)!.every((n) => n === 0),
    ).toBe(true);
  });

  it('exports the bend, its range and the section markers', () => {
    state().setBend({
      enabled: true,
      tuning: 'free',
      shape: 'rise',
      mode: 'retrigger',
      lengthBeats: 4,
      depth: 3,
    });
    const single = new Midi(buildSongMidi(state(), 'section').toArray());
    const chords = single.tracks[0];
    const top = Math.max(...chords.pitchBends.map((p) => p.value));
    expect(top).toBeCloseTo(3 / MAX_BEND_DEPTH, 1);
    expect(Math.round(chords.controlChanges[6][0].value * 127)).toBe(
      MAX_BEND_DEPTH,
    );
    state().setBend({ mode: 'mpe' });
    const song = new Midi(buildSongMidi(state(), 'song').toArray());
    const channels = song.tracks.map((t) => t.channel);
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels).toContain(3);
    expect(
      song.header.meta.filter((m) => m.type === 'marker').map((m) => m.text),
    ).toEqual(state().song.markers.map((m) => m.name));
  });
});

it('reads automation lanes between and beyond their points', () => {
  const lane = [
    { beat: 4, value: 0 },
    { beat: 8, value: 1 },
  ];
  expect([0, 4, 6, 8, 20].map((b) => automationAt(lane, b))).toEqual([
    0, 0, 0.5, 1, 1,
  ]);
});
