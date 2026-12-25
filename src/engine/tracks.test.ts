import { Midi } from '@tonejs/midi';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistory, redo, undo } from '../store/history';
import {
  addTrack,
  buildSong,
  changeInstrument,
  commitClips,
  deleteClips,
  deletePattern,
  duplicateTrack,
  newClip,
  newProject,
  placePattern,
  removeTrack,
  setLane,
} from '../store/songActions';
import {
  deserializeLabState,
  extractSerializableState,
  patternTrack,
  readLabState,
  serializeLabState,
  useLabStore,
} from '../store/useLabStore';
import { buildSongMidi } from './midiExporter';
import { makeProject, parseProject } from '../store/projects';
import { clipTrack, compileTimeline, tracksOf } from './song';

const state = () => useLabStore.getState();
const clipsOn = (id: string) =>
  state().song.clips.filter((c) => clipTrack(state().song, c) === id);
const played = (id: string) =>
  compileTimeline(state(), 'song')
    .ticks.flatMap((t) => t.notes)
    .filter((n) => n.trackId === id)
    .map((n) => [n.startBeat, n.midi]);
const note = { id: 'n', midi: 77, startBeat: 0, durationBeats: 1, velocity: 0.8 };
const addCounter = () =>
  addTrack({
    kind: 'melody',
    name: 'Tape Flute',
    sound: 'tape-flute',
    pattern: {
      name: 'Counter',
      content: { melody: { ...state().melody, notes: [note] } },
      beats: 4,
    },
  })!;

beforeEach(() => {
  state().loadPreset('late-night-walk');
  state().setActiveChannel('chords');
  clearHistory();
});

describe('added tracks', () => {
  it('play their own clips next to the built-in ones, in one undo step', () => {
    const before = played('melody');
    const id = addCounter();
    expect(state().activeChannel).toBe(id);
    expect(state().melody.notes).toEqual([note]);
    commitClips([newClip(state().song.active.melody, 32, 16)]);
    expect(clipsOn(id)).toHaveLength(1);
    expect(played(id).map(([at]) => at)).toEqual([32, 36, 40, 44]);
    expect(played('melody')).toEqual(before);
    undo();
    undo();
    expect(state().song.tracks).toBeUndefined();
    expect(state().mix[id]).toBeUndefined();
    expect(state().activeChannel).toBe('melody');
    redo();
    expect(state().synths[id].track).toBe('melody');
  });

  it('keep what they work on while another one is selected', () => {
    const verse = state().song.active.melody;
    const id = addTrack({
      kind: 'melody',
      name: 'Two',
      sound: 'neon-lead',
      pattern: { name: 'Two', content: {} },
    })!;
    const two = state().song.active.melody;
    state().setMelody({ density: 0.11 });
    state().setActiveChannel('melody');
    expect(state().song.active.melody).toBe(verse);
    expect(state().melody.density).not.toBe(0.11);
    state().setActiveChannel(id);
    expect(state().song.active.melody).toBe(two);
    expect(state().melody.density).toBe(0.11);
    // Both loop together while working on patterns.
    const { at } = compileTimeline(state(), 'section').ticks[0];
    expect([at.melody.patternId, at[id].patternId]).toEqual([verse, two]);
    deletePattern(two);
    expect(state().song.opens?.[id]).not.toBe(two);
  });

  it('let the upper chords lead and the lower ones fill their gaps', () => {
    const [lead] = clipsOn('chords');
    const bass = played('bass');
    const id = addTrack({ kind: 'chords', name: 'Pad', sound: 'glass-pad' })!;
    commitClips([newClip(state().song.active.chords, 0, 32, id)]);
    expect(played('bass').map(([, midi]) => midi)).toEqual(
      bass.map(([, midi]) => midi),
    );
    deleteClips([lead.id]);
    const [tick] = compileTimeline(state(), 'song').ticks;
    expect(tick.at.chords).toBeUndefined();
    expect(tick.slotIndex).toBe(0);
    expect(played(id).length).toBeGreaterThan(0);
  });

  it('can be copied with sound and clips, and leave nothing behind', () => {
    state().addFx('bass', 'tape');
    const id = duplicateTrack('bass')!;
    expect(clipsOn(id)).toHaveLength(clipsOn('bass').length);
    expect(state().fxRack[id][0].id).not.toBe(state().fxRack.bass[0].id);
    for (const track of [id, 'bass'])
      setLane(`vol:${track}`, [{ beat: 0, value: 0.5 }]);
    removeTrack(id);
    expect(clipsOn(id)).toEqual([]);
    expect(Object.keys(state().song.automation)).toEqual(['vol:bass']);
    for (const part of [state().mix, state().synths, state().fxRack])
      expect(part).not.toHaveProperty(id);
    expect(state().activeChannel).toBe('bass');
  });

  it('are all removable, down to an empty project that is saved too', () => {
    for (const { id } of tracksOf(state().song)) removeTrack(id);
    expect(state().song.clips).toEqual([]);
    expect(state().activeChannel).toBe('master');
    newProject();
    const read = () => {
      const snapshot = extractSerializableState(state());
      expect(deserializeLabState(serializeLabState(snapshot))).toEqual(snapshot);
      expect(parseProject(JSON.stringify(makeProject(snapshot, 'x')))).toBeTruthy();
    };
    read();
    for (const mode of ['song', 'section'] as const)
      expect(compileTimeline(state(), mode).ticks.length).toBeGreaterThan(0);
    const id = addCounter();
    expect(tracksOf(state().song).map((t) => t.id)).toEqual([id]);
    placePattern(state().song.active.melody);
    expect(played(id)).toHaveLength(1);
    buildSong();
    expect(new Set(state().song.clips.map((c) => c.track))).toEqual(new Set([id]));
    read();
  });

  it('take any sound, whatever they are written with', () => {
    const id = addTrack({ kind: 'melody', name: 'Lo-Fi 808', sound: 'glide-808' })!;
    expect(state().synths[id]).toMatchObject({ id: 'glide-808', track: 'melody' });
    const clips = clipsOn('chords');
    changeInstrument('chords', 'Neon Lead', 'neon-lead');
    expect(state().synths.chords).toMatchObject({ id: 'neon-lead', track: 'chords' });
    expect(tracksOf(state().song)[0].name).toBe('Neon Lead');
    expect(clipsOn('chords')).toEqual(clips);
    changeInstrument('drums', 'Techno', 'techno');
    expect(state().drumKit).toBe('techno');
    const snapshot = extractSerializableState(state());
    expect(deserializeLabState(serializeLabState(snapshot))).toEqual(snapshot);
  });

  it('can be as many as the song needs, also as a MIDI file', () => {
    for (let i = 0; i < 40; i++)
      expect(duplicateTrack(['chords', 'bass', 'melody', 'drums'][i % 4])).toBeTruthy();
    const all = tracksOf(state().song);
    expect(all).toHaveLength(44);
    expect(new Set(all.map((t) => t.name)).size).toBe(44);
    const midi = new Midi(buildSongMidi(state(), 'song').toArray());
    expect(new Set(midi.tracks.map((t) => t.name)).size).toBe(44);
    for (const { channel } of midi.tracks) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThan(16);
    }
    const snapshot = extractSerializableState(state());
    expect(readLabState(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
  });

  it('loop alone in Pattern mode', () => {
    for (const { id, kind } of tracksOf(state().song)) {
      const { ticks } = compileTimeline(state(), 'section', id);
      const heard = new Set(ticks.flatMap((t) => t.notes.map((n) => n.trackId)));
      for (const t of ticks) for (const d of t.drums) heard.add(d.track);
      expect([...heard]).toEqual([id]);
      if (kind === 'drums') expect(ticks).toHaveLength(32);
    }
    const file = new Midi(
      buildSongMidi(state(), 'section', { only: 'bass' }).toArray(),
    );
    expect(file.tracks.map((t) => t.name)).toEqual(['Bass']);
    state().setActiveChannel('bass');
    state().setActiveChannel('mix');
    expect(patternTrack(state())?.id).toBe('bass');
  });

  it('are saved whole, and rejected when they do not add up', () => {
    const id = addTrack({
      kind: 'drums',
      name: 'Tops',
      sound: 'house',
      pattern: { name: 'Tops', content: {} },
    })!;
    state().setDrumKit('techno', id);
    placePattern(state().song.active.drums);
    duplicateTrack('chords');
    const snapshot = extractSerializableState(state());
    expect(deserializeLabState(serializeLabState(snapshot))).toEqual(snapshot);
    const { song } = snapshot;
    expect(song.tracks?.find((t) => t.id === id)?.kit).toBe('techno');
    expect(state().drumKit).toBe('lofi');
    const clip = song.clips.find((c) => c.track === id)!;
    for (const broken of [
      { ...song, tracks: [] },
      { ...song, tracks: [...song.tracks!, song.tracks![0]] },
      { ...song, tracks: song.tracks!.map((t) => ({ ...t, kit: 'missing' })) },
      { ...song, clips: [{ ...clip, patternId: song.active.bass }] },
      { ...song, opens: { ...song.opens, [id]: song.active.bass } },
    ])
      expect(readLabState({ ...snapshot, song: broken })).toBeNull();
  });

  it('survive building a new song', () => {
    const id = addCounter();
    commitClips([newClip(state().song.active.melody, 0, 8)]);
    const own = played(id);
    buildSong();
    expect(own).toHaveLength(2);
    expect(played(id)).toEqual(own);
    expect(state().activeChannel).toBe('melody');
    expect(state().melody.notes).toBeUndefined();
    const snapshot = extractSerializableState(state());
    expect(readLabState(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
  });

  it('get their own MIDI track and channel', () => {
    state().setBend({ enabled: true, mode: 'mpe', depth: 2 });
    for (const from of ['chords', 'bass', 'melody', 'drums']) duplicateTrack(from);
    const midi = new Midi(buildSongMidi(state(), 'song').toArray());
    const names = midi.tracks.map((t) => t.name);
    for (const name of ['Chords 2', 'Bass 2', 'Melody 2', 'Drums 2'])
      expect(names).toContain(name);
    const tonal = midi.tracks
      .filter((t) => t.channel !== 9)
      .map((t) => t.channel);
    expect(new Set(tonal).size).toBe(tonal.length);
    expect(midi.tracks.filter((t) => t.channel === 9)).toHaveLength(2);
  });
});
