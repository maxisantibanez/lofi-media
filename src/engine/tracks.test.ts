import { Midi } from '@tonejs/midi';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistory, redo, undo } from '../store/history';
import {
  addTrack,
  buildSong,
  commitClips,
  deleteClips,
  deletePattern,
  duplicateTrack,
  newClip,
  placePattern,
  removeTrack,
  setLane,
} from '../store/songActions';
import {
  deserializeLabState,
  extractSerializableState,
  readLabState,
  serializeLabState,
  useLabStore,
} from '../store/useLabStore';
import { buildSongMidi } from './midiExporter';
import { clipTrack, compileTimeline } from './song';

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
  addTrack('melody', {
    name: 'Counter',
    content: { melody: { ...state().melody, notes: [note] } },
    beats: 4,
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
    expect(state().activeChannel).toBe('chords');
    redo();
    expect(state().synths[id].track).toBe('melody');
  });

  it('keep what they work on while another one is selected', () => {
    const verse = state().song.active.melody;
    const id = addTrack('melody', { name: 'Two', content: {} })!;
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
    const id = addTrack('chords')!;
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
    removeTrack('bass');
    expect(state().mix.bass).toBeTruthy();
  });

  it('are saved whole, and rejected when they do not add up', () => {
    const id = addTrack('drums', { name: 'Tops', content: {} })!;
    state().setDrumKit('techno', id);
    placePattern(state().song.active.drums);
    duplicateTrack('chords');
    const snapshot = extractSerializableState(state());
    expect(deserializeLabState(serializeLabState(snapshot))).toEqual(snapshot);
    const { song } = snapshot;
    expect(song.tracks?.[0].kit).toBe('techno');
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
