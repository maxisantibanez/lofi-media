import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearHistory, redo, undo, useHistory } from './history';
import { removeSection } from './songActions';
import { useLabStore } from './useLabStore';

const lab = () => useLabStore.getState();
const steps = () => {
  let n = 0;
  while (useHistory.getState().canUndo) {
    undo();
    n++;
  }
  return n;
};

describe('undo history', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    lab().loadPreset('late-night-walk');
    clearHistory();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);

  it('undoes a mute and a solo made 90 ms apart one at a time', () => {
    lab().setMix('chords', { muted: true });
    wait(90);
    lab().setMix('bass', { solo: true });
    undo();
    expect(lab().mix.bass.solo).toBe(false);
    expect(lab().mix.chords.muted).toBe(true);
    undo();
    expect(lab().mix.chords.muted).toBe(false);
  });

  it('undoes two recorded notes 171 ms apart one at a time', () => {
    useLabStore.setState({
      isPlaying: true,
      keyboardRecordEnabled: true,
      playMode: 'section',
      playhead: { drum: 0, melody: 0, beat: 0 },
    });
    lab().clearMelodyPhrases();
    clearHistory();
    lab().recordLiveMelodyStep(72);
    wait(171);
    lab().recordLiveMelodyStep(74);
    expect(lab().melody.notes).toHaveLength(2);
    undo();
    expect(lab().melody.notes?.map((n) => n.midi)).toEqual([72]);
    undo();
    expect(lab().melody.notes).toEqual([]);
    useLabStore.setState({ isPlaying: false, keyboardRecordEnabled: false });
  });

  it('keeps different faders, drum steps and added effects apart', () => {
    const { pattern } = lab().drums;
    lab().setMix('chords', { volume: 0.5 });
    lab().setMix('bass', { volume: 0.5 });
    lab().setDrums({ pattern: { ...pattern, KICK: '1000000000000001' } });
    lab().setDrums({ pattern: { ...pattern, KICK: '1000000000000011' } });
    lab().addFx('bass', 'tape');
    lab().addFx('bass', 'tape');
    expect(steps()).toBe(6);
  });

  const drag = (move: (i: number) => void) => {
    for (let i = 1; i <= 20; i++) {
      move(i / 20);
      wait(16);
    }
  };
  it('keeps every continuous drag as one step', () => {
    const tape = lab().fxRack.master.find((f) => f.type === 'tape')!;
    const drags: ((n: number) => void)[] = [
      (n) => lab().setMix('chords', { volume: 1 - n }),
      (n) => lab().setMasterMix({ volume: 1 - n }),
      (n) => lab().updateFxParam('master', tape.id, 'tone', 300 + n * 15000),
      (n) => lab().setFx({ reverbWet: n }),
      (n) => lab().updateSynthPatch('bass', { analogDrift: n }),
      ...[0, 1, 2, 3].map(
        (index) => (n: number) => lab().setSynthMacro('chords', index, { value: n }),
      ),
      // The first move of a bend point also switches the bend on and creates the heights.
      (n) => lab().setBend({ enabled: true, heights: [0, -n, 0] }),
    ];
    for (const move of drags) {
      const before = lab();
      drag(move);
      wait(1000);
      undo();
      expect(useHistory.getState().canUndo).toBe(false);
      for (const key of ['mix', 'masterMix', 'fx', 'fxRack', 'synths', 'bend'] as const)
        expect(lab()[key]).toBe(before[key]);
      redo();
      clearHistory();
    }
  });

  it('does not record changes that change nothing', () => {
    lab().setMix('chords', { volume: lab().mix.chords.volume });
    removeSection(lab().song.activeId);
    expect(useHistory.getState().canUndo).toBe(false);
  });

  it('keeps the cursor and the loop inside the restored song', () => {
    const { blocks } = lab().song;
    useLabStore.setState((s) => ({ song: { ...s.song, blocks: blocks.slice(0, 1) } }));
    clearHistory();
    useLabStore.setState((s) => ({ song: { ...s.song, blocks } }));
    const total = lab().slots.reduce((sum, s) => sum + s.beats, 0);
    useLabStore.setState({
      cursorBeat: total * 3,
      loop: { enabled: true, start: total / 2, end: total * 2 },
    });
    undo();
    expect(lab().cursorBeat).toBeLessThan(total);
    expect(lab().loop).toEqual({ enabled: true, start: total / 2, end: total });
    redo();
    useLabStore.setState({ loop: { enabled: true, start: total, end: total * 2 } });
    undo();
    expect(lab().loop).toEqual({ enabled: true, start: 0, end: 0 });
  });

  it('undoes a typed chord symbol as a whole', () => {
    const { updateSlot, slots } = useLabStore.getState();
    const before = slots[0].symbol;
    for (const symbol of ['D', 'Dm', 'Dm9'])
      updateSlot(slots[0].id, { symbol });
    undo();
    expect(useLabStore.getState().slots[0].symbol).toBe(before);
  });
});
