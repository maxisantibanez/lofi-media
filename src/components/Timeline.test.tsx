import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../engine/audioEngine', async () => {
  const { useLabStore } = await import('../store/useLabStore');
  return {
    audioEngine: {
      getSongBeat: () => useLabStore.getState().cursorBeat,
      seek: vi.fn((cursorBeat: number) => useLabStore.setState({ cursorBeat })),
    },
  };
});

import { findPattern } from '../engine/song';
import { clearHistory, undo } from '../store/history';
import { deleteClips, duplicateTrack } from '../store/songActions';
import { useLabStore } from '../store/useLabStore';
import type { Track } from '../types/music';
import { Browser } from './Browser';
import { InstrumentPicker } from './InstrumentPicker';
import { Timeline } from './Timeline';

const initial = useLabStore.getState();
const state = () => useLabStore.getState();
const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>('button', { name });
const spans = (track: Track) =>
  state()
    .song.clips.filter((c) => findPattern(state().song, c.patternId).track === track)
    .map((c) => [c.start, c.length]);
/** Pixels per beat on screen. jsdom lays nothing out, so every lane starts at zero. */
const zoom = () =>
  parseFloat(
    document.querySelector<HTMLElement>('.tl-grid')!.style.getPropertyValue('--beat'),
  );
const lanes = () => document.querySelector('.tl-lanes')!;
const lane = (track: Track) =>
  document.querySelector(`.tl-lane[data-track="${track}"]`)!;
const clip = (name: string) => button(new RegExp(`^${name}, `));

// jsdom has no pointer events, so they would arrive without coordinates.
class TestPointerEvent extends MouseEvent {
  readonly pointerId = 1;
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? 'mouse';
  }
}
beforeEach(() => {
  vi.stubGlobal('PointerEvent', TestPointerEvent);
  Element.prototype.setPointerCapture = vi.fn();
  useLabStore.setState(initial, true);
  state().loadPreset('late-night-walk');
  clearHistory();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('drawing', () => {
  const drag = (target: Element, from: number, to: number, more = {}) => {
    // Far from the edges, where dragging also scrolls.
    document.querySelector('.tl-scroll')!.getBoundingClientRect = () =>
      ({ left: -1000, right: 8000 }) as DOMRect;
    const at = (beat: number) => ({ clientX: beat * zoom(), button: 0, ...more });
    fireEvent.pointerDown(target, at(from));
    fireEvent.pointerMove(lanes(), at(to));
    fireEvent.pointerUp(lanes(), at(to));
  };

  it('adds the open pattern where an empty lane is clicked', () => {
    render(<Timeline />);
    fireEvent.pointerDown(lane('melody'), { clientX: 6 * zoom(), button: 0 });
    fireEvent.pointerUp(lanes(), { clientX: 6 * zoom() });
    expect(spans('melody')[0]).toEqual([4, 16]);
    expect(state().activeChannel).toBe('melody');
    act(() => undo());
    expect(spans('melody')[0]).toEqual([32, 16]);
  });

  it('moves clips by whole steps, and copies them with Alt', () => {
    render(<Timeline />);
    drag(clip('Bridge beat'), 70, 119);
    expect(spans('drums').at(-1)).toEqual([112, 16]);
    drag(clip('Bridge beat'), 120, 136, { altKey: true });
    expect(spans('drums').slice(-2)).toEqual([
      [112, 16],
      [128, 16],
    ]);
  });

  it('leaves a clip alone when it is only clicked', () => {
    render(<Timeline />);
    const { song } = state();
    drag(clip('Bridge beat'), 70, 70.1);
    expect(state().song.clips).toBe(song.clips);
    expect(state().selectedClipIds).toHaveLength(1);
  });

  it('answers the keys of the selection', () => {
    render(<Timeline />);
    drag(clip('Bridge beat'), 70, 70);
    fireEvent.keyDown(document.body, { key: 'd', ctrlKey: true });
    expect(state().song.clips.filter((c) => c.start === 80)).toHaveLength(4);
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(spans('drums').some(([start]) => start === 80)).toBe(false);
    act(() => undo());
    expect(spans('drums').some(([start]) => start === 80)).toBe(true);
  });

  it('keeps its keys out of text fields', () => {
    render(<Timeline />);
    drag(clip('Bridge beat'), 70, 70);
    fireEvent.contextMenu(clip('Bridge beat'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename pattern' }));
    const field = screen.getByLabelText<HTMLInputElement>('Pattern name');
    const count = state().song.clips.length;
    fireEvent.keyDown(field, { key: 'Delete' });
    expect(state().song.clips).toHaveLength(count);
    fireEvent.change(field, { target: { value: 'Dust' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(clip('Dust')).toBeTruthy();
  });
});

describe('touch', () => {
  const at = (beat: number) => ({
    clientX: beat * zoom(),
    clientY: 0,
    button: 0,
    pointerType: 'touch',
  });
  const tap = (target: Element, beat: number) => {
    fireEvent.pointerDown(target, at(beat));
    fireEvent.pointerUp(target, at(beat));
  };

  it('adds a clip with a tap and nothing when the finger scrolls', () => {
    render(<Timeline />);
    const { clips } = state().song;
    fireEvent.pointerDown(lane('melody'), at(4));
    fireEvent.pointerMove(lane('melody'), at(14));
    fireEvent.pointerCancel(lane('melody'), at(14));
    fireEvent.pointerDown(clip('Bridge beat'), at(70));
    fireEvent.pointerMove(clip('Bridge beat'), at(119));
    fireEvent.pointerUp(lanes(), at(119));
    expect(state().song.clips).toBe(clips);
    tap(lane('melody'), 6);
    expect(spans('melody')[0]).toEqual([4, 16]);
  });

  it('drags a clip only once it is selected, and opens it with two taps', () => {
    render(<Timeline />);
    document.querySelector('.tl-scroll')!.getBoundingClientRect = () =>
      ({ left: -1000, right: 8000 }) as DOMRect;
    tap(clip('Bridge beat'), 70);
    expect(state().selectedClipIds).toHaveLength(1);
    act(() => state().setActiveChannel('drums', 'fx'));
    fireEvent.pointerDown(clip('Bridge beat'), at(70));
    fireEvent.pointerMove(lanes(), at(119));
    fireEvent.pointerUp(lanes(), at(119));
    expect(spans('drums').at(-1)).toEqual([112, 16]);
    tap(clip('Bridge beat'), 115);
    tap(clip('Bridge beat'), 115);
    expect(state().channelSubView).toBe('main');
  });

  it('opens the menu when the finger stays', () => {
    vi.useFakeTimers();
    render(<Timeline />);
    fireEvent.pointerDown(clip('Bridge beat'), at(70));
    act(() => vi.advanceTimersByTime(500));
    fireEvent.pointerUp(clip('Bridge beat'), at(70));
    expect(screen.getByRole('menuitem', { name: /^Edit pattern/ })).toBeTruthy();
    vi.useRealTimers();
  });
});

describe('tracks', () => {
  it('adds, renames, mutes and deletes a track', () => {
    render(<Timeline />);
    act(() => void duplicateTrack('melody'));
    const track = state().song.tracks!.at(-1)!;
    act(() => deleteClips(state().song.clips.map((c) => c.id)));
    const own = () => document.querySelector(`[data-lane="${track.id}"]`)!;
    fireEvent.pointerDown(own(), { clientX: 0, button: 0 });
    fireEvent.pointerUp(lanes(), { clientX: 0 });
    expect(state().song.clips.filter((c) => c.track === track.id)).toHaveLength(1);
    fireEvent.click(button('Mute Melody 2'));
    expect(state().mix[track.id].muted).toBe(true);
    expect(state().mix.melody.muted).toBe(false);

    fireEvent.click(button('Melody 2 options'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const field = screen.getByLabelText('Track name');
    fireEvent.change(field, { target: { value: 'Bells' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(button('Bells options'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete track' }));
    expect(own()).toBeNull();
    expect(state().activeChannel).toBe('melody');
  });
});

describe('instruments', () => {
  it('finds one, loads it on a new track and replaces it', () => {
    render(
      <>
        <Timeline />
        <InstrumentPicker />
      </>,
    );
    fireEvent.click(button('+ Add instrument'));
    fireEvent.change(screen.getByLabelText('Search instruments'), {
      target: { value: 'koto' },
    });
    const add = () =>
      document.querySelector<HTMLButtonElement>('.picker-add')!;
    fireEvent.click(add());
    const track = state().song.tracks!.at(-1)!;
    expect(track).toMatchObject({ kind: 'melody', name: 'Cyber Koto' });
    expect(state().activeChannel).toBe(track.id);
    expect(state().melody.notes).toEqual([]);

    fireEvent.click(button('Cyber Koto options'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change the instrument' }));
    fireEvent.change(screen.getByLabelText('Search instruments'), {
      target: { value: 'reese' },
    });
    fireEvent.click(add());
    expect(state().song.tracks).toHaveLength(5);
    expect(state().synths[track.id].id).toBe('night-reese');
  });
});

describe('browser', () => {
  it('creates a pattern, adds it to the song and repeats ideas instead of copying them', () => {
    render(<Browser />);
    fireEvent.click(button('New drums pattern'));
    const { song, activeChannel } = state();
    expect(activeChannel).toBe('drums');
    expect(findPattern(song, song.active.drums).name).toBe('New beat');
    fireEvent.click(button('Add New beat to the song'));
    expect(spans('drums')[0]).toEqual([0, 4]);

    fireEvent.click(button('Library'));
    const idea = button(/^House Four/);
    fireEvent.click(idea);
    fireEvent.click(idea);
    expect(
      state().song.patterns.filter((p) => p.name.startsWith('House Four')),
    ).toHaveLength(1);
    expect(spans('drums').slice(-2).map(([, length]) => length)).toContain(8);
  });
});

describe('keyboard', () => {
  const ruler = () => screen.getByRole('slider', { name: 'Playhead' });
  const press = (key: string, more = {}) =>
    fireEvent.keyDown(ruler(), { key, ...more });

  it('moves the cursor by beat and by bar', () => {
    render(<Timeline />);
    press('ArrowRight', { shiftKey: true });
    press('ArrowRight', { shiftKey: true });
    press('ArrowRight');
    expect(state().cursorBeat).toBe(9);
    expect(ruler().getAttribute('aria-valuetext')).toBe('Bar 3, beat 2');
    press('ArrowLeft');
    expect(state().cursorBeat).toBe(8);
    press('End');
    press('ArrowRight');
    expect(String(state().cursorBeat)).toBe(ruler().getAttribute('aria-valuemax'));
    press('Home');
    press('ArrowLeft');
    expect(state().cursorBeat).toBe(0);
  });

  it('sets and clears the loop range from keys and buttons', () => {
    render(<Timeline />);
    act(() => useLabStore.setState({ cursorBeat: 4 }));
    press('i');
    act(() => useLabStore.setState({ cursorBeat: 12 }));
    press('o');
    expect(state().loop).toEqual({ enabled: true, start: 4, end: 12 });
    press('Delete');
    expect(state().loop).toEqual({ enabled: true, start: 0, end: 0 });
    fireEvent.click(button('End loop at playhead'));
    expect(state().loop).toEqual({ enabled: true, start: 0, end: 12 });
    fireEvent.click(button('Clear loop range'));
    expect(state().loop.end).toBe(0);
  });

  it('keeps ruler keys away from the window shortcuts', () => {
    const heard = vi.fn();
    window.addEventListener('keydown', heard);
    render(<Timeline />);
    press('i');
    press('ArrowUp');
    window.removeEventListener('keydown', heard);
    expect(heard).not.toHaveBeenCalled();
  });

  it('starts automation in an empty lane and focuses the new point', () => {
    useLabStore.setState({ cursorBeat: 9 });
    render(<Timeline />);
    fireEvent.click(button('Add point'));
    const dot = document.activeElement as HTMLElement;
    expect(dot.getAttribute('aria-label')).toMatch(/^Chords volume, bar 3, beat 2: /);
    const level = Math.round(state().mix.chords.volume * 100);
    expect(dot.getAttribute('data-value')).toBe(`${level}%`);
    fireEvent.click(button('Add point'));
    expect(document.querySelectorAll('[data-point]')).toHaveLength(1);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement!.getAttribute('aria-label')).toContain('beat 2.5');
    fireEvent.keyDown(document.activeElement!, { key: 'Delete' });
    expect(document.querySelectorAll('[data-point]')).toHaveLength(0);
    expect(document.activeElement).toBe(button('Add point'));
  });
});

