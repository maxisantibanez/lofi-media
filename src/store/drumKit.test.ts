/// <reference types="vite/client" />
import { expect, it } from 'vitest';
import { DRUM_KITS } from '../engine/drumKits';
import { redo, undo } from './history';
import { makeProject } from './projects';
import { readLabState, useLabStore } from './useLabStore';

const files = Object.keys(
  import.meta.glob('../../public/samples/**/*.wav', { query: '?url' }),
);

it('saves and undoes the kit, and opens older files with Lo-Fi', () => {
  const store = useLabStore.getState();
  store.loadPreset('late-night-walk');
  store.setDrumKit('techno-clap');
  undo();
  expect(useLabStore.getState().drumKit).toBe('lofi');
  redo();
  const { state } = makeProject(useLabStore.getState(), 'Kit');
  expect(readLabState(state)?.drumKit).toBe('techno-clap');
  expect(readLabState({ ...state, drumKit: undefined })?.drumKit).toBe('lofi');
  expect(readLabState({ ...state, drumKit: 'missing' })).toBeNull();
});

it('points every sound of every kit to a file that ships', () => {
  expect(files.length).toBeGreaterThan(20);
  for (const kit of DRUM_KITS)
    for (const url of Object.values(kit.urls))
      expect(files).toContain(`../../public${url}`);
});
