import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const knob = vi.hoisted(() => vi.fn(() => null));
vi.mock('../engine/audioEngine', () => ({ audioEngine: {} }));
vi.mock('./KnobControl', () => ({ KnobControl: knob }));

import { useLabStore } from '../store/useLabStore';
import { DrumDeck } from './DrumDeck';

const initial = useLabStore.getState();
const play = (drum: number) =>
  act(() => useLabStore.setState({ playhead: { drum, melody: -1 } }));
const lit = () =>
  [...document.querySelectorAll('[data-current="true"]')].map((el) =>
    el.getAttribute('data-step'),
  );
const playingBar = () =>
  document.querySelector('[data-playing="true"]')?.getAttribute('data-bar');

beforeEach(() => {
  useLabStore.setState(initial, true);
  const { drums } = initial;
  const row = '1000000000000000'.repeat(2);
  useLabStore.setState({
    drums: {
      ...drums,
      enabled: true,
      pattern: Object.fromEntries(
        Object.keys(drums.pattern).map((ch) => [ch, row]),
      ) as typeof drums.pattern,
    },
  });
});
afterEach(cleanup);

it('moves the playhead without rendering the deck', () => {
  const commit = vi.fn();
  render(
    <Profiler id="deck" onRender={commit}>
      <DrumDeck />
    </Profiler>,
  );
  commit.mockClear();
  knob.mockClear();
  for (let step = 0; step < 40; step++) play(step);
  expect(commit).not.toHaveBeenCalled();
  expect(knob).not.toHaveBeenCalled();
  expect(lit()).toEqual(Array(5).fill('7'));
  expect(playingBar()).toBe('0');
});

it('keeps the marks right across pages, edits, resizing and stop', () => {
  render(<DrumDeck />);
  play(17);
  expect(lit()).toEqual([]);
  expect(playingBar()).toBe('1');
  fireEvent.click(screen.getByRole('button', { name: 'Bar 2' }));
  expect(lit()).toEqual(Array(5).fill('17'));
  fireEvent.click(screen.getByRole('button', { name: /^KICK 18,/ }));
  expect(lit()).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: 'Halve' }));
  expect(lit()).toEqual(Array(5).fill('1'));
  play(-1);
  expect(lit()).toEqual([]);
  expect(playingBar()).toBeUndefined();
});
