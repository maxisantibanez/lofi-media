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

import { MAX_SECTIONS, pickContent } from '../engine/song';
import { clearHistory, undo } from '../store/history';
import { buildSong, renameSection } from '../store/songActions';
import { useLabStore } from '../store/useLabStore';
import { Timeline } from './Timeline';

const initial = useLabStore.getState();
const state = () => useLabStore.getState();
const button = (name: string | RegExp) =>
  screen.getByRole<HTMLButtonElement>('button', { name });

/** Adds sections that no block uses. */
const addUnused = (count: number) =>
  useLabStore.setState((s) => ({
    song: {
      ...s.song,
      sections: [
        ...s.song.sections,
        ...Array.from({ length: count }, (_, i) => ({
          id: `spare-${i}`,
          name: `Spare ${i}`,
          content: pickContent(s),
        })),
      ],
    },
  }));

beforeEach(() => {
  useLabStore.setState(initial, true);
  buildSong();
  clearHistory();
});
afterEach(cleanup);

describe('section list', () => {
  it('explains why no variation can be made when the song is full', () => {
    render(<Timeline />);
    expect(button('Make variation').disabled).toBe(false);
    act(() => addUnused(MAX_SECTIONS - state().song.sections.length));
    expect(button('Make variation').disabled).toBe(true);
    expect(button('Make variation').title).toContain('Delete an unused one');
  });

  it('lists unused sections and deletes them, keeping keyboard focus', () => {
    addUnused(2);
    render(<Timeline />);
    fireEvent.click(button('Unused (2)'));
    fireEvent.click(button('Delete unused section Spare 0'));
    expect(state().song.sections.some((s) => s.name === 'Spare 0')).toBe(false);
    expect(document.activeElement).toBe(button('Delete unused section Spare 1'));
    fireEvent.click(button('Delete unused section Spare 1'));
    expect(screen.queryByRole('button', { name: /^Unused/ })).toBeNull();
  });
});

describe('section name', () => {
  const field = () => screen.getByLabelText<HTMLInputElement>('Section');

  it('follows undo and does not apply the old text again on blur', () => {
    render(<Timeline />);
    fireEvent.change(field(), { target: { value: 'Hook' } });
    fireEvent.blur(field());
    expect(field().value).toBe('Hook');
    act(() => undo());
    expect(field().value).toBe('Verse');
    const { song } = state();
    fireEvent.focus(field());
    fireEvent.blur(field());
    expect(state().song).toBe(song);
  });

  it('drops a draft on Escape, on empty text and on an outside rename', () => {
    render(<Timeline />);
    const { song } = state();
    fireEvent.change(field(), { target: { value: 'Oops' } });
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(field().value).toBe('Verse');
    fireEvent.change(field(), { target: { value: '  ' } });
    fireEvent.blur(field());
    expect(state().song).toBe(song);
    fireEvent.change(field(), { target: { value: 'Half' } });
    act(() => renameSection('verse', 'Refrain'));
    fireEvent.blur(field());
    expect(field().value).toBe('Refrain');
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
    expect(dot.getAttribute('aria-label')).toMatch(/^chords volume, bar 3, beat 2: /);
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

it('gives every arrangement button its own name', () => {
  render(<Timeline />);
  const names = [
    ...document.querySelectorAll('.section-head, .clip-face, .clip-power'),
  ].map((el) => el.getAttribute('aria-label'));
  expect(new Set(names).size).toBe(names.length);
  expect(button('Edit chords in Verse, block 2')).toBeTruthy();
  expect(button('Play chords in Verse, block 3')).toBeTruthy();
  expect(button('Verse, block 3, Fill')).toBeTruthy();
});
