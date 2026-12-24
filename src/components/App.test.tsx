import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const toggle = vi.hoisted(() => vi.fn());
vi.mock('../engine/audioEngine', () => ({ audioEngine: { toggle } }));
vi.mock('./BendView', () => ({ BendView: () => null }));
vi.mock('./Deck', () => ({ Deck: () => null, MidiLabel: () => null }));
vi.mock('./KeyboardPlayController', () => ({
  KeyboardPlayController: () => null,
}));
vi.mock('./MixView', () => ({ MixView: () => null }));
vi.mock('./Oscilloscope', () => ({ Oscilloscope: () => null }));
vi.mock('./SynthView', () => ({ SynthView: () => null }));
vi.mock('./TransportBar', () => ({ TransportBar: () => null }));
vi.mock('./ViewBar', () => ({ ViewBar: () => null }));
vi.mock('./fx/FxRackView', () => ({ FxRackView: () => null }));
vi.mock('./Timeline', () => ({
  Timeline: () => (
    <>
      <button>Mute</button>
      <button>Solo</button>
      <div role="slider" tabIndex={0} aria-valuenow={0} />
      <input aria-label="Name" />
    </>
  ),
}));

import { App } from '../App';

/** fireEvent returns false when the default action was prevented. */
const space = (el: Element, more = {}) =>
  fireEvent.keyDown(el, { code: 'Space', key: ' ', ...more });
const release = (el: Element) => fireEvent.keyUp(el, { code: 'Space', key: ' ' });
const tabTo = (el: HTMLElement) => {
  fireEvent.keyDown(document.activeElement!, { key: 'Tab', code: 'Tab' });
  act(() => el.focus());
};
const clickOn = (el: HTMLElement) => {
  fireEvent.pointerDown(el);
  act(() => el.focus());
  fireEvent.click(el);
};

beforeEach(() => {
  toggle.mockClear();
  render(<App />);
});
afterEach(cleanup);

it('leaves Space to a button reached with the keyboard', () => {
  const mute = screen.getByText('Mute');
  tabTo(mute);
  expect(space(mute)).toBe(true);
  expect(release(mute)).toBe(true);
  expect(toggle).not.toHaveBeenCalled();
});

it('plays after a mouse click, without activating the button again', () => {
  const mute = screen.getByText('Mute');
  clickOn(mute);
  expect(space(mute)).toBe(false);
  expect(space(mute, { repeat: true })).toBe(false);
  expect(release(mute)).toBe(false);
  expect(toggle).toHaveBeenCalledTimes(1);
  // Still mouse focus on the second press.
  space(mute);
  expect(toggle).toHaveBeenCalledTimes(2);
});

it('follows the user from mouse to keyboard and through a window switch', () => {
  const [mute, solo] = [screen.getByText('Mute'), screen.getByText('Solo')];
  clickOn(mute);
  fireEvent.keyDown(mute, { key: 'c', code: 'KeyC' });
  fireEvent.blur(window);
  fireEvent.focusIn(mute);
  space(mute);
  expect(toggle).toHaveBeenCalledTimes(1);
  release(mute);
  tabTo(solo);
  expect(space(solo)).toBe(true);
  expect(toggle).toHaveBeenCalledTimes(1);
});

it('plays from the page, never from a text field or a keyboard-focused slider', () => {
  space(document.body);
  expect(toggle).toHaveBeenCalledTimes(1);
  expect(space(screen.getByLabelText('Name'))).toBe(true);
  const slider = screen.getByRole('slider');
  tabTo(slider);
  space(slider);
  expect(toggle).toHaveBeenCalledTimes(1);
});
