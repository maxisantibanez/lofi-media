import { beforeEach, describe, expect, it } from 'vitest';
import { clearHistory, undo, useHistory } from './history';
import { addPattern, duplicatePattern, setLane } from './songActions';
import { extractSerializableState, useLabStore } from './useLabStore';

const lab = () => useLabStore.getState();
const laneKeys = () =>
  Object.keys(lab().song.automation);

beforeEach(() => {
  lab().loadPreset('late-night-walk');
  useLabStore.setState({ isPlaying: false, keyboardRecordEnabled: false, countingIn: false });
  clearHistory();
});

it('gives every pattern a name of its own', () => {
  for (let i = 0; i < 4; i++) duplicatePattern(lab().song.active.chords);
  addPattern('drums', 'Verse chords');
  const names = lab().song.patterns.map((p) => p.name);
  expect(new Set(names).size).toBe(names.length);
});

describe('effect lanes', () => {
  const addAutomated = () => {
    lab().addFx('chords', 'tape');
    const { id } = lab().fxRack.chords[lab().fxRack.chords.length - 1];
    setLane(`fx:chords:mix:${id}`, [
      { beat: 0, value: 0.5 },
      { beat: 40, value: 0.2 },
    ]);
    return id;
  };
  it('removes an effect with its lanes in one step and never reuses its id', () => {
    const id = addAutomated();
    setLane('vol:chords', [{ beat: 0, value: 1 }]);
    expect(laneKeys()).toHaveLength(2);
    clearHistory();
    lab().removeFx('chords', id);
    expect(laneKeys()).toEqual(['vol:chords']);
    undo();
    expect(useHistory.getState().canUndo).toBe(false);
    expect(laneKeys()).toHaveLength(2);
    expect(lab().fxRack.chords[0].id).toBe(id);
    lab().removeFx('chords', id);
    lab().addFx('chords', 'tape');
    expect(lab().fxRack.chords[0].id).not.toBe(id);
  });
  it('does not attach orphan lanes of older projects to a new effect', () => {
    const keys = Array.from({ length: 12 }, (_, i) => `fx:chords:mix:chords-tape-${i + 1}`);
    for (const key of keys) setLane(key, [{ beat: 0, value: 0.5 }]);
    const attached = () =>
      lab().fxRack.chords.some((f) => laneKeys().some((key) => key.endsWith(`:${f.id}`)));
    lab().addFx('chords', 'tape');
    expect(attached()).toBe(false);
    lab().loadChain('chords', 0);
    expect(attached()).toBe(false);
  });
  it('drops the lanes of effects replaced by a chain or a reset', () => {
    addAutomated();
    lab().loadChain('chords', 0);
    expect(laneKeys()).toEqual([]);
    addAutomated();
    lab().resetFxRack('chords');
    expect(laneKeys()).toEqual([]);
    const tape = lab().fxRack.master[0].id;
    setLane(`fx:master:mix:${tape}`, [{ beat: 0, value: 0.5 }]);
    addAutomated();
    lab().resetFxRack();
    // The default tape is still there, so its lane is too.
    expect(laneKeys()).toEqual([`fx:master:mix:${tape}`]);
  });
});

it('ignores notes played during the count-in', () => {
  useLabStore.setState({
    isPlaying: true,
    keyboardRecordEnabled: true,
    countingIn: true,
    playMode: 'section',
    playhead: { drum: -1, melody: -1 },
  });
  const { melody } = lab();
  lab().recordLiveMelodyStep(72);
  expect(lab().melody).toBe(melody);
  useLabStore.setState({ countingIn: false });
  lab().recordLiveMelodyStep(72);
  expect(lab().melody.notes?.some((n) => n.midi === 72)).toBe(true);
});

describe('bend scope', () => {
  const lab = () => useLabStore.getState();
  const depths = () =>
    lab()
      .song.patterns.filter((p) => p.track === 'chords')
      .map(({ content }) => (content ?? lab()).bend!.depth);
  beforeEach(() => {
    lab().loadPreset('late-night-walk');
    clearHistory();
  });

  it('reaches every chord pattern by default, and a drag is still one undo step', () => {
    for (const depth of [2, 3, 4]) lab().setBend({ enabled: true, depth });
    expect(depths()).toEqual([4, 4, 4, 4]);
    expect(
      lab().song.patterns.find((p) => p.track === 'chords' && p.content)?.content
        ?.bend?.enabled,
    ).toBe(true);
    undo();
    expect(depths()).toEqual([1, 1, 1, 1]);
    expect(useHistory.getState().canUndo).toBe(false);
  });

  it('can stay in one pattern and does not overwrite it after reloading', () => {
    lab().setBendScope('section');
    lab().setBend({ depth: 5 });
    expect(depths()).toEqual([5, 1, 1, 1]);
    lab().hydrateFromSerialized(extractSerializableState(lab()));
    expect(lab().bendScope).toBe('section');
    lab().setBendScope('song');
    expect(depths()).toEqual([5, 5, 5, 5]);
    undo();
    expect(depths()).toEqual([5, 1, 1, 1]);
    expect(lab().bendScope).toBe('section');
  });
});
