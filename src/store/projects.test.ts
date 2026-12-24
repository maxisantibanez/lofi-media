import { beforeEach, describe, expect, it } from 'vitest';
import { chainPresets, createChain } from '../data/fxPresets';
import { ALL_SYNTH_PRESETS } from '../data/synthPresets';
import { FX_PLUGINS } from '../engine/fx/fxRegistry';
import { readUserPatches, saveUserPatch } from './patchLibrary';
import {
  makeProject,
  parseProject,
  readProjects,
  saveProject,
} from './projects';
import {
  buildShareUrl,
  deserializeLabState,
  extractSerializableState,
  SHARE_LIMIT,
  useLabStore,
} from './useLabStore';

describe('studio library', () => {
  beforeEach(() => {
    localStorage.clear();
    useLabStore.getState().loadPreset('late-night-walk');
  });
  it('round trips edited sessions and limits storage to twelve slots', () => {
    const store = useLabStore.getState();
    store.duplicateProgression();
    store.duplicateProgression();
    store.updateSynthPatch('bass', { analogDrift: 0.42 });
    store.loadChain('master', 0);
    store.setMelody({ enabled: true, phrases: { 'slot-1': [75, null, 72] } });
    const state = useLabStore.getState();
    const project = makeProject(state, 'Late take');
    saveProject(11, project);
    expect(readProjects()[11]?.state).toEqual(extractSerializableState(state));
    expect(() => saveProject(12, project)).toThrow();
    const url = new URL(buildShareUrl(state));
    expect(url.href.length).toBeLessThanOrEqual(SHARE_LIMIT);
    expect(deserializeLabState(url.searchParams.get('p')!)).toEqual(
      project.state,
    );
  });
  it('loads pre-roll v1 files and preserves fractional locks, recorded doubles and edited notes', () => {
    const store = useLabStore.getState();
    const legacy = makeProject(store, 'Old');
    const { customChordNotes, ...old } = legacy.state;
    expect(
      parseProject(JSON.stringify({ ...legacy, state: old }))?.state
        .customChordNotes,
    ).toBeNull();
    store.updateSlot(store.slots[0].id, {
      beats: 3.5,
      locked: true,
      compPattern: 'double',
    });
    store.clearMelodyPhrases();
    useLabStore.setState({
      snap: 0.5,
      keyboardRecordEnabled: true,
      isPlaying: true,
      playhead: { beat: 1.75, drum: 7, melody: 3 },
    });
    store.recordLiveMelodyStep(72);
    store.recordLiveMelodyStep(76);
    useLabStore.setState({ isPlaying: false, keyboardRecordEnabled: false });
    const notes = useLabStore.getState().melody.notes!;
    expect(notes.map((n) => n.startBeat)).toEqual([1.5, 1.5]);
    store.setRoll('chords', notes);
    const project = makeProject(useLabStore.getState(), 'Take');
    const url = new URL(buildShareUrl(project.state));
    expect(deserializeLabState(url.searchParams.get('p')!)).toEqual(
      project.state,
    );
    expect(
      parseProject(
        JSON.stringify({
          ...project,
          state: {
            ...project.state,
            customChordNotes: [{ ...notes[0], startBeat: 0.3 }],
          },
        }),
      ),
    ).toBeNull();
  });

  it('rejects corrupt, incomplete or incompatible projects and reads legacy sessions', () => {
    const project = makeProject(useLabStore.getState(), 'Test');
    const { synths, fxRack, ...legacy } = project.state;
    expect(parseProject(JSON.stringify(legacy))?.state.synths).toBeDefined();
    expect(parseProject('{broken')).toBeNull();
    for (const bad of [
      { version: 2 },
      { state: legacy },
      {
        state: {
          ...legacy,
          synths,
          fxRack: { ...fxRack, bass: [{ type: 'unknown' }] },
        },
      },
      { state: { ...project.state, bpm: 800 } },
      { state: { ...project.state, synths: { ...synths, chords: {} } } },
    ]) {
      expect(parseProject(JSON.stringify({ ...project, ...bad }))).toBeNull();
    }
  });
  it('saves user patches for each instrument without changing factory sounds', () => {
    const before = JSON.stringify(ALL_SYNTH_PRESETS);
    for (const p of ALL_SYNTH_PRESETS) {
      const patch = saveUserPatch(p, p.name);
      expect(readUserPatches(p.track)).toContainEqual(patch);
      useLabStore.getState().loadSynthPreset(p.track, patch.id);
      expect(useLabStore.getState().synths[p.track]).toEqual(patch);
    }
    expect(JSON.stringify(ALL_SYNTH_PRESETS)).toBe(before);
  });
  it('builds independent insert chains and leaves the factory params unchanged', () => {
    const before = JSON.stringify(FX_PLUGINS);
    chainPresets.forEach((_, i) => {
      const a = createChain('chords', i);
      const b = createChain('chords', i);
      expect(a[0].params).not.toBe(b[0].params);
      const store = useLabStore.getState();
      store.loadChain('chords', i);
      const [first] = useLabStore.getState().fxRack.chords;
      store.toggleFx('chords', first.id);
      expect(first.enabled).toBe(true);
      expect(useLabStore.getState().fxRack.chords[0].enabled).toBe(false);
    });
    expect(JSON.stringify(FX_PLUGINS)).toBe(before);
  });
});
